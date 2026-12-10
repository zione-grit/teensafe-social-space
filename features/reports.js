// Stage 6: reports and the admin queue (plan diagram 5.4).
// Anyone logged in can report a post, comment, person or group. Admins see the queue and can
// hide what was reported, pause (suspend) the person, or dismiss the report.
// Posts and comments kept private because of help words arrive here first, marked HELP.

import { query, one } from "../db.js";
import { publicUser } from "../auth.js";
import { canSee } from "./posts.js";

const REASONS = ["Bullying or being mean", "Makes me feel unsafe", "Sexual content", "Sharing private information", "Spam or a scam", "Pretending to be someone", "Something else"];
const TYPES = ["POST", "COMMENT", "USER", "GROUP"];

// What is being reported? Returns { preview, ownerId } or null if it doesn't exist or isn't visible.
async function findTarget(me, type, id) {
  if (type === "POST") {
    const p = await one("select p.*, u.username, u.display_name, u.avatar, u.bio, u.status as user_status from posts p join users u on u.id = p.author_id where p.id = $1", [id]);
    if (!p || !(await canSee(me, p))) return null;
    return { ownerId: Number(p.author_id), owner: publicUser(p), ownerStatus: p.user_status, preview: p.content, status: p.status, postId: Number(p.id), groupId: p.group_id ? Number(p.group_id) : null };
  }
  if (type === "COMMENT") {
    const c = await one("select c.*, u.username, u.display_name, u.avatar, u.bio, u.status as user_status from comments c join users u on u.id = c.author_id where c.id = $1", [id]);
    if (!c) return null;
    const post = await one("select * from posts where id = $1", [c.post_id]);
    if (me.role !== "ADMIN" && (c.status !== "ACTIVE" || !(await canSee(me, post)))) return null;
    return { ownerId: Number(c.author_id), owner: publicUser(c), ownerStatus: c.user_status, preview: c.content, status: c.status, postId: Number(c.post_id), groupId: post?.group_id ? Number(post.group_id) : null };
  }
  if (type === "USER") {
    const u = await one("select * from users where id = $1", [id]);
    if (!u) return null;   // people you blocked can still be reported: block AND report is a good idea
    return { ownerId: Number(u.id), owner: publicUser(u), ownerStatus: u.status, preview: u.bio ? `Bio: ${u.bio}` : "" };
  }
  if (type === "GROUP") {
    const g = await one("select * from groups where id = $1", [id]);
    if (!g) return null;
    return { ownerId: null, owner: null, preview: `Group: ${g.name}`, groupId: Number(g.id) };
  }
  return null;
}

export async function reportsApi(req, res, url, me, { send, readBody }) {
  const p = url.pathname;
  let m;

  // The reasons people can pick
  if (req.method === "GET" && p === "/api/reports/reasons") return send(res, 200, { reasons: REASONS }), true;

  // Make a report. Works for paused accounts too: reporting is a safety tool.
  if (req.method === "POST" && p === "/api/reports") {
    const b = await readBody(req);
    const type = String(b.targetType || "").toUpperCase();
    const id = Number(b.targetId);
    const reason = REASONS.includes(b.reason) ? b.reason : null;
    if (!TYPES.includes(type) || !Number.isInteger(id) || !reason) return send(res, 400, { error: "Choose what's wrong." }), true;
    if (type === "USER" && id === Number(me.id)) return send(res, 400, { error: "You can't report yourself." }), true;
    if (!(await findTarget(me, type, id))) return send(res, 404, { error: "That isn't there anymore." }), true;
    const recent = await one("select count(*)::int as n from reports where reporter_id = $1 and created_at > now() - interval '1 hour'", [me.id]);
    if (recent.n >= 20) return send(res, 429, { error: "You've sent a lot of reports. A GRIT adult is looking at them." }), true;
    const details = String(b.details || "").replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, 300);
    const already = await one("select 1 from reports where reporter_id = $1 and target_type = $2 and target_id = $3 and status = 'OPEN'", [me.id, type, id]);
    if (!already) await query("insert into reports (reporter_id, target_type, target_id, reason) values ($1, $2, $3, $4)", [me.id, type, id, details ? `${reason}: ${details}` : reason]);
    return send(res, 201, { ok: true, message: "Thank you. A trusted adult at GRIT will look at this. The person won't know who reported them." }), true;
  }

  if (!p.startsWith("/api/admin/")) return false;
  if (me.role !== "ADMIN") return send(res, 403, { error: "Admins only." }), true;

  // The queue: open reports, HELP ones first, then oldest first.
  if (req.method === "GET" && p === "/api/admin/reports") {
    const rows = await query(
      `select r.*, u.username as reporter from reports r join users u on u.id = r.reporter_id
       where r.status = 'OPEN' order by (r.reason like 'HELP:%') desc, (r.reason like 'AI:%') desc, r.created_at limit 100`);
    const reports = [];
    for (const r of rows) {
      const t = await findTarget(me, r.target_type, r.target_id);
      reports.push({ id: Number(r.id), type: r.target_type, targetId: Number(r.target_id), reason: r.reason,
        help: r.reason.startsWith("HELP:"), ai: r.reason.startsWith("AI"),
        reporter: r.reason.startsWith("HELP:") || r.reason.startsWith("AI") ? null : r.reporter, createdAt: r.created_at,
        target: t ? { preview: t.preview, owner: t.owner, ownerStatus: t.ownerStatus, status: t.status, postId: t.postId || null, groupId: t.groupId || null } : null });
    }
    const suspended = (await query("select * from users where status = 'SUSPENDED' order by username")).map(publicUser);
    return send(res, 200, { reports, suspended }), true;
  }

  // Act on a report: hide, restore, suspend, dismiss, done
  if (req.method === "POST" && (m = p.match(/^\/api\/admin\/reports\/(\d+)$/))) {
    const r = await one("select * from reports where id = $1", [m[1]]);
    if (!r) return send(res, 404, { error: "Not found." }), true;
    const action = (await readBody(req)).action;
    const table = { POST: "posts", COMMENT: "comments" }[r.target_type];
    const t = await findTarget(me, r.target_type, r.target_id);
    if (action === "hide" || action === "restore") {
      if (!table) return send(res, 400, { error: "Only posts and comments can be hidden." }), true;
      await query(`update ${table} set status = $1 where id = $2`, [action === "hide" ? "HIDDEN" : "ACTIVE", r.target_id]);
    } else if (action === "suspend") {
      if (!t?.ownerId) return send(res, 400, { error: "There's no person to pause here." }), true;
      const u = await one("select role from users where id = $1", [t.ownerId]);
      if (u.role === "ADMIN") return send(res, 403, { error: "Admins can't be paused." }), true;
      await query("update users set status = 'SUSPENDED' where id = $1", [t.ownerId]);
    } else if (!["dismiss", "done"].includes(action)) return send(res, 400, { error: "Unknown action." }), true;
    // Close every open report about the same thing, so admins don't handle it twice.
    await query("update reports set status = $1, reviewed_by = $2 where target_type = $3 and target_id = $4 and status = 'OPEN'",
      [action === "dismiss" ? "DISMISSED" : "REVIEWED", me.id, r.target_type, r.target_id]);
    return send(res, 200, { ok: true }), true;
  }

  // Un-pause a person
  if (req.method === "POST" && (m = p.match(/^\/api\/admin\/users\/(\d+)\/unsuspend$/))) {
    await query("update users set status = 'ACTIVE' where id = $1", [m[1]]);
    return send(res, 200, { ok: true }), true;
  }

  return false;
}
