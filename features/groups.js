// Stage 4: groups and group moderators.
// Follows the plan's sequence diagram 5.3: a moderator can hide posts and ban members.
//
// How a group works:
// - Only admins create groups. Every group must say what it's for, and can have rules.
// - A group is "Getting ready" until 2 TRAINED moderators look after it, at least one an adult
//   (a mentor or an admin). Trained = passed the safety course (course.js). Then it opens.
// - Moderators add other moderators by username. They must have passed the course too.
// - Groups have a member limit (25 unless an admin changes it). Moderators don't count towards it.
// - A removed (banned) member can't rejoin until a moderator lets them back in.
// - Only active members see a group's posts.

import { query, one } from "../db.js";
import { publicUser } from "../auth.js";
import { loadPosts, createPost, isModerator, isActiveMember } from "./posts.js";
import { isTrained } from "./course.js";

const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim().slice(0, max);
const TRAINED_NEEDED = 2;

// Who looks after a group, and is it open yet?
export async function groupState(groupId) {
  const mods = await query(
    `select u.*, exists(select 1 from course_completions c where c.user_id = u.id) as trained
     from group_memberships gm join users u on u.id = gm.user_id
     where gm.group_id = $1 and gm.role = 'MODERATOR' and gm.status = 'ACTIVE' order by u.display_name`, [groupId]);
  const trained = mods.filter((m) => m.trained);
  const adultTrained = trained.some((m) => m.role === "ADMIN" || m.is_mentor);
  const { n } = await one("select count(*)::int as n from group_memberships where group_id = $1 and role = 'MEMBER' and status = 'ACTIVE'", [groupId]);
  return {
    open: trained.length >= TRAINED_NEEDED && adultTrained,
    trainedCount: trained.length, needed: TRAINED_NEEDED, adultTrained, members: n,
    moderators: mods.map((m) => ({ ...publicUser(m), adult: m.role === "ADMIN" || m.is_mentor, trained: m.trained })),
  };
}

export async function groupsApi(req, res, url, me, { send, readBody }) {
  const p = url.pathname;
  let m;

  // All groups, with members, whether they're open, and my place in each.
  if (req.method === "GET" && p === "/api/groups") {
    const rows = await query(
      `select g.*,
         (select gm.role from group_memberships gm where gm.group_id = g.id and gm.user_id = $1) as my_role,
         (select gm.status from group_memberships gm where gm.group_id = g.id and gm.user_id = $1) as my_status
       from groups g order by g.name`, [me.id]);
    const groups = [];
    for (const g of rows) {
      const s = await groupState(g.id);
      groups.push({ id: Number(g.id), name: g.name, description: g.description, theme: g.theme,
        members: s.members, max: g.max_members, full: s.members >= g.max_members, open: s.open, trainedCount: s.trainedCount, needed: s.needed,
        myRole: g.my_status === "ACTIVE" ? g.my_role : null, banned: g.my_status === "BANNED" });
    }
    return send(res, 200, { canCreate: me.role === "ADMIN", groups }), true;
  }

  // Create a group (admins only). What it's for is required.
  if (req.method === "POST" && p === "/api/groups") {
    if (me.role !== "ADMIN") return send(res, 403, { error: "Only GRIT admins can create groups." }), true;
    const b = await readBody(req);
    const name = clean(b.name, 60), description = clean(b.description, 300);
    if (!name) return send(res, 400, { error: "Give the group a name." }), true;
    if (description.length < 10) return send(res, 400, { error: "Say what the group is for (at least a short sentence)." }), true;
    const max = Math.min(200, Math.max(5, Number(b.maxMembers) || 25));
    const g = await one("insert into groups (name, description, theme, rules, max_members, created_by) values ($1, $2, $3, $4, $5, $6) returning id",
      [name, description, clean(b.theme, 8), clean(b.rules, 1000), max, me.id]);
    await query("insert into group_memberships (group_id, user_id, role) values ($1, $2, 'MODERATOR')", [g.id, me.id]);
    return send(res, 201, { id: Number(g.id) }), true;
  }

  // One group: details, who moderates it, posts (members only), member list (moderators only)
  if (req.method === "GET" && (m = p.match(/^\/api\/groups\/(\d+)$/))) {
    const g = await one("select * from groups where id = $1", [m[1]]);
    if (!g) return send(res, 404, { error: "That group isn't there anymore." }), true;
    const mine = await one("select * from group_memberships where group_id = $1 and user_id = $2", [g.id, me.id]);
    const member = mine?.status === "ACTIVE";
    const mod = await isModerator(me, g.id);
    const s = await groupState(g.id);
    const posts = member || me.role === "ADMIN"
      ? await loadPosts(me, `p.group_id = $2 and p.status = 'ACTIVE'
          and not exists(select 1 from blocks b where (b.blocker_id = $1 and b.blocked_id = p.author_id) or (b.blocker_id = p.author_id and b.blocked_id = $1))`, [g.id])
      : [];
    const members = mod
      ? (await query(`select gm.role, gm.status, u.*, exists(select 1 from course_completions c where c.user_id = u.id) as trained
                      from group_memberships gm join users u on u.id = gm.user_id
                      where gm.group_id = $1 order by gm.status, gm.role desc, u.display_name`, [g.id]))
          .map((r) => ({ ...publicUser(r), role: r.role, status: r.status, trained: r.trained }))
      : [];
    return send(res, 200, {
      group: { id: Number(g.id), name: g.name, description: g.description, theme: g.theme, rules: g.rules, max: g.max_members },
      open: s.open, trainedCount: s.trainedCount, needed: s.needed, adultTrained: s.adultTrained,
      membersCount: s.members, full: s.members >= g.max_members,
      moderators: s.moderators.map(({ displayName, username, avatar, adult, trained }) => ({ displayName, username, avatar, adult, trained })),
      myRole: member ? mine.role : null, banned: mine?.status === "BANNED",
      isModerator: mod, isAdmin: me.role === "ADMIN", iAmTrained: await isTrained(me.id), posts, members,
    }), true;
  }

  // Join or leave
  if (req.method === "POST" && (m = p.match(/^\/api\/groups\/(\d+)\/(join|leave)$/))) {
    const g = await one("select * from groups where id = $1", [m[1]]);
    if (!g) return send(res, 404, { error: "That group isn't there anymore." }), true;
    const mine = await one("select * from group_memberships where group_id = $1 and user_id = $2", [g.id, me.id]);
    if (mine?.status === "BANNED") return send(res, 403, { error: "A moderator removed you from this group." }), true;
    if (m[2] === "join") {
      if (me.status === "SUSPENDED") return send(res, 403, { error: "Your account is paused." }), true;
      if (mine) return send(res, 200, { ok: true }), true;
      const s = await groupState(g.id);
      if (!s.open) return send(res, 403, { error: "This group isn't open yet. It opens when its moderators finish the safety course." }), true;
      if (s.members >= g.max_members) return send(res, 403, { error: "This group is full." }), true;
      await query("insert into group_memberships (group_id, user_id) values ($1, $2) on conflict do nothing", [g.id, me.id]);
    } else {
      await query("delete from group_memberships where group_id = $1 and user_id = $2", [g.id, me.id]);
    }
    return send(res, 200, { ok: true }), true;
  }

  // Post in a group (active members of an open group)
  if (req.method === "POST" && (m = p.match(/^\/api\/groups\/(\d+)\/posts$/))) {
    if (!(await isActiveMember(me, m[1]))) return send(res, 403, { error: "Join the group to post." }), true;
    if (!(await groupState(m[1])).open) return send(res, 403, { error: "This group isn't open yet." }), true;
    const [status, body] = await createPost(me, (await readBody(req)).content, Number(m[1]));
    return send(res, status, body), true;
  }

  // Edit what the group is for and its rules (moderators). Member limit: admins only.
  if (req.method === "POST" && (m = p.match(/^\/api\/groups\/(\d+)\/settings$/))) {
    const g = await one("select * from groups where id = $1", [m[1]]);
    if (!g) return send(res, 404, { error: "Not found." }), true;
    if (!(await isModerator(me, g.id))) return send(res, 403, { error: "Only moderators can do that." }), true;
    const b = await readBody(req);
    const description = clean(b.description, 300);
    if (description.length < 10) return send(res, 400, { error: "Say what the group is for (at least a short sentence)." }), true;
    const max = me.role === "ADMIN" && b.maxMembers ? Math.min(200, Math.max(5, Number(b.maxMembers) || g.max_members)) : g.max_members;
    await query("update groups set description = $1, rules = $2, max_members = $3 where id = $4", [description, clean(b.rules, 1000), max, g.id]);
    return send(res, 200, { ok: true }), true;
  }

  // Add a moderator by username (moderators and admins). They must have passed the safety course.
  if (req.method === "POST" && (m = p.match(/^\/api\/groups\/(\d+)\/moderators$/))) {
    const groupId = m[1];
    if (!(await isModerator(me, groupId))) return send(res, 403, { error: "Only moderators can add moderators." }), true;
    const u = await one("select * from users where username = $1", [String((await readBody(req)).username || "").toLowerCase().replace(/^@/, "").trim()]);
    if (!u) return send(res, 404, { error: "No one with that username." }), true;
    if (u.status === "SUSPENDED") return send(res, 400, { error: "That account is paused." }), true;
    if (!(await isTrained(u.id))) return send(res, 400, { error: `@${u.username} needs to pass the safety course first (Me → Safety course).` }), true;
    const existing = await one("select * from group_memberships where group_id = $1 and user_id = $2", [groupId, u.id]);
    if (existing?.status === "BANNED") return send(res, 400, { error: "They were removed from this group. Let them back in first." }), true;
    await query(`insert into group_memberships (group_id, user_id, role) values ($1, $2, 'MODERATOR')
                 on conflict (group_id, user_id) do update set role = 'MODERATOR'`, [groupId, u.id]);
    return send(res, 200, { ok: true }), true;
  }

  // Moderator tools for one member: remove (ban), let back in (unban), make moderator, make member.
  if (req.method === "POST" && (m = p.match(/^\/api\/groups\/(\d+)\/members\/(\d+)$/))) {
    const [, groupId, userId] = m;
    const action = (await readBody(req)).action;
    if (!(await isModerator(me, groupId))) return send(res, 403, { error: "Only moderators can do that." }), true;
    const target = await one("select gm.*, u.role as user_role from group_memberships gm join users u on u.id = gm.user_id where gm.group_id = $1 and gm.user_id = $2", [groupId, userId]);
    if (!target) return send(res, 404, { error: "They're not in this group." }), true;
    if (Number(userId) === Number(me.id)) return send(res, 400, { error: "You can't do that to yourself." }), true;
    if (target.user_role === "ADMIN" && me.role !== "ADMIN") return send(res, 403, { error: "Admins can't be changed by moderators." }), true;
    if (action === "ban" || action === "unban") {
      if (target.role === "MODERATOR" && me.role !== "ADMIN") return send(res, 403, { error: "Only an admin can remove a moderator." }), true;
      await query("update group_memberships set status = $1, role = 'MEMBER' where id = $2", [action === "ban" ? "BANNED" : "ACTIVE", target.id]);
    } else if (action === "moderator") {
      if (target.status !== "ACTIVE") return send(res, 400, { error: "Let them back in first." }), true;
      if (!(await isTrained(userId))) return send(res, 400, { error: "They need to pass the safety course first." }), true;
      await query("update group_memberships set role = 'MODERATOR' where id = $1", [target.id]);
    } else if (action === "member") {
      if (me.role !== "ADMIN") return send(res, 403, { error: "Only an admin can do that." }), true;
      await query("update group_memberships set role = 'MEMBER' where id = $1", [target.id]);
    } else return send(res, 400, { error: "Unknown action." }), true;
    return send(res, 200, { ok: true }), true;
  }

  return false;
}
