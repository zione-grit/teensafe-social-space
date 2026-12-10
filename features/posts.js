// Stage 3: the friends feed. Posts, likes, comments, and deleting (hiding) them.
// Follows the plan's sequence diagram 5.2: load feed (friends only), like (one per person), comment.
//
// Who can see a post?
//   FRIENDS post: the writer and the writer's friends.
//   GROUP post:   active members of that group (see groups.js).
//   Admins:       everything, so they can check reports.
// Nothing is really deleted: "delete" sets status to HIDDEN, so admins can still check it if it's reported.

import { query, one } from "../db.js";
import { publicUser } from "../auth.js";
import { areFriends, blockedEitherWay } from "./friends.js";
import { checkText, screenText, reportIfNeeded } from "./safety.js";

const POST_MAX = 1000, COMMENT_MAX = 500;

// ---------- Helpers (groups.js uses these too) ----------

export async function isModerator(me, groupId) {
  if (me.role === "ADMIN") return true;
  if (!groupId) return false;
  return !!(await one("select 1 from group_memberships where group_id = $1 and user_id = $2 and role = 'MODERATOR' and status = 'ACTIVE'", [groupId, me.id]));
}

export async function isActiveMember(me, groupId) {
  return !!(await one("select 1 from group_memberships where group_id = $1 and user_id = $2 and status = 'ACTIVE'", [groupId, me.id]));
}

// Can this person see this post? (post = a row from the posts table)
export async function canSee(me, post) {
  if (!post) return false;
  if (me.role === "ADMIN") return true;
  if (post.status !== "ACTIVE") return false;
  if (Number(post.author_id) === Number(me.id)) return true;
  if (await blockedEitherWay(me.id, post.author_id)) return false;
  if (post.visibility === "GROUP") return isActiveMember(me, post.group_id);
  return areFriends(me.id, post.author_id);
}

// Load posts with their writer, like count, "did I like it", and comment count.
// "where" is extra SQL using $1 = my id and $2.. = params. Never put typed text into "where".
export async function loadPosts(me, where, params = []) {
  const rows = await query(
    `select p.*, u.username, u.display_name, u.avatar, u.bio,
       (select count(*)::int from post_likes l where l.post_id = p.id) as like_count,
       exists(select 1 from post_likes l where l.post_id = p.id and l.user_id = $1) as liked,
       (select count(*)::int from comments c where c.post_id = p.id and c.status = 'ACTIVE') as comment_count
     from posts p join users u on u.id = p.author_id
     where ${where}
     order by p.created_at desc limit 50`, [me.id, ...params]);
  const modGroups = new Set((await query("select group_id from group_memberships where user_id = $1 and role = 'MODERATOR' and status = 'ACTIVE'", [me.id])).map((r) => Number(r.group_id)));
  return rows.map((p) => ({
    id: Number(p.id),
    author: publicUser(p),
    content: p.content,
    groupId: p.group_id ? Number(p.group_id) : null,
    createdAt: p.created_at,
    likes: p.like_count,
    liked: p.liked,
    comments: p.comment_count,
    mine: Number(p.author_id) === Number(me.id),
    canDelete: Number(p.author_id) === Number(me.id) || me.role === "ADMIN" || (p.group_id && modGroups.has(Number(p.group_id))),
  }));
}

// Save a new post (friends or group). Returns what to send back.
export async function createPost(me, text, groupId = null) {
  const content = String(text || "").trim();
  const problem = checkText(me, content, POST_MAX);
  if (problem) return [400, { error: problem }];
  const recent = await one("select count(*)::int as n from posts where author_id = $1 and created_at > now() - interval '10 minutes'", [me.id]);
  if (recent.n >= 20) return [429, { error: "You're posting a lot. Take a short break and try again." }];
  const verdict = await screenText(content);   // help words and the AI check (safety.js)
  const post = await one(
    "insert into posts (author_id, group_id, content, visibility, status) values ($1, $2, $3, $4, $5) returning id",
    [me.id, groupId, content, groupId ? "GROUP" : "FRIENDS", verdict.status]);
  await reportIfNeeded(me.id, "POST", post.id, verdict);
  return [201, verdict.reply || { ok: true, id: Number(post.id) }];
}

// ---------- The API ----------
export async function postsApi(req, res, url, me, { send, readBody }) {
  const p = url.pathname;
  let m;

  // The feed: my posts and my friends' posts. Never strangers, never group posts, never paused accounts.
  if (req.method === "GET" && p === "/api/feed") {
    const posts = await loadPosts(me,
      `p.status = 'ACTIVE' and p.visibility = 'FRIENDS'
       and (p.author_id = $1 or (u.status = 'ACTIVE' and exists(select 1 from friendships f
         where f.user_a_id = least(p.author_id, $1) and f.user_b_id = greatest(p.author_id, $1))))`);
    return send(res, 200, { posts }), true;
  }

  // One post on its own (the "Open" link in the admin queue goes here)
  if (req.method === "GET" && (m = p.match(/^\/api\/posts\/(\d+)$/))) {
    const post = await one("select * from posts where id = $1", [m[1]]);
    if (!(await canSee(me, post))) return send(res, 404, { error: "That post isn't there anymore." }), true;
    const [shown] = await loadPosts(me, "p.id = $2", [post.id]);
    return send(res, 200, { post: { ...shown, hidden: post.status === "HIDDEN" } }), true;
  }

  // New friends post
  if (req.method === "POST" && p === "/api/posts") {
    const [status, body] = await createPost(me, (await readBody(req)).content);
    return send(res, status, body), true;
  }

  // Like and unlike (one like per person per post: the database won't allow two)
  if (req.method === "POST" && (m = p.match(/^\/api\/posts\/(\d+)\/(like|unlike)$/))) {
    const post = await one("select * from posts where id = $1", [m[1]]);
    if (!(await canSee(me, post))) return send(res, 404, { error: "That post isn't there anymore." }), true;
    if (me.status === "SUSPENDED") return send(res, 403, { error: "Your account is paused." }), true;
    if (m[2] === "like") await query("insert into post_likes (post_id, user_id) values ($1, $2) on conflict do nothing", [post.id, me.id]);
    else await query("delete from post_likes where post_id = $1 and user_id = $2", [post.id, me.id]);
    const { n } = await one("select count(*)::int as n from post_likes where post_id = $1", [post.id]);
    return send(res, 200, { likes: n, liked: m[2] === "like" }), true;
  }

  // Delete (hide) a post: the writer, a moderator of its group, or an admin.
  if (req.method === "POST" && (m = p.match(/^\/api\/posts\/(\d+)\/delete$/))) {
    const post = await one("select * from posts where id = $1", [m[1]]);
    if (!(await canSee(me, post))) return send(res, 404, { error: "That post isn't there anymore." }), true;
    if (Number(post.author_id) !== Number(me.id) && !(await isModerator(me, post.group_id))) return send(res, 403, { error: "You can only delete your own posts." }), true;
    await query("update posts set status = 'HIDDEN' where id = $1", [post.id]);
    return send(res, 200, { ok: true }), true;
  }

  // Comments on a post
  if (req.method === "GET" && (m = p.match(/^\/api\/posts\/(\d+)\/comments$/))) {
    const post = await one("select * from posts where id = $1", [m[1]]);
    if (!(await canSee(me, post))) return send(res, 404, { error: "That post isn't there anymore." }), true;
    const mod = Number(post.author_id) === Number(me.id) || await isModerator(me, post.group_id);
    const rows = await query(
      `select c.*, u.username, u.display_name, u.avatar, u.bio from comments c join users u on u.id = c.author_id
       where c.post_id = $1 and c.status = 'ACTIVE'
         and not exists(select 1 from blocks b where (b.blocker_id = $2 and b.blocked_id = c.author_id) or (b.blocker_id = c.author_id and b.blocked_id = $2))
       order by c.created_at limit 200`, [post.id, me.id]);
    return send(res, 200, { comments: rows.map((c) => ({
      id: Number(c.id), author: publicUser(c), content: c.content, createdAt: c.created_at,
      mine: Number(c.author_id) === Number(me.id),
      canDelete: mod || Number(c.author_id) === Number(me.id),
    })) }), true;
  }

  if (req.method === "POST" && (m = p.match(/^\/api\/posts\/(\d+)\/comments$/))) {
    const post = await one("select * from posts where id = $1", [m[1]]);
    if (!(await canSee(me, post)) || post.status !== "ACTIVE") return send(res, 404, { error: "That post isn't there anymore." }), true;
    const content = String((await readBody(req)).content || "").trim();
    const problem = checkText(me, content, COMMENT_MAX);
    if (problem) return send(res, 400, { error: problem }), true;
    const verdict = await screenText(content);
    const c = await one("insert into comments (post_id, author_id, content, status) values ($1, $2, $3, $4) returning id",
      [post.id, me.id, content, verdict.status]);
    await reportIfNeeded(me.id, "COMMENT", c.id, verdict);
    return send(res, 201, verdict.reply || { ok: true, id: Number(c.id) }), true;
  }

  // Delete (hide) a comment: its writer, the post's writer, a group moderator, or an admin.
  if (req.method === "POST" && (m = p.match(/^\/api\/comments\/(\d+)\/delete$/))) {
    const c = await one("select c.*, p.author_id as post_author, p.group_id, p.status as post_status, p.visibility from comments c join posts p on p.id = c.post_id where c.id = $1", [m[1]]);
    if (!c || c.status !== "ACTIVE") return send(res, 404, { error: "That comment isn't there anymore." }), true;
    const allowed = Number(c.author_id) === Number(me.id) || Number(c.post_author) === Number(me.id) || await isModerator(me, c.group_id);
    if (!allowed) return send(res, 403, { error: "You can't delete this comment." }), true;
    await query("update comments set status = 'HIDDEN' where id = $1", [c.id]);
    return send(res, 200, { ok: true }), true;
  }

  return false;
}
