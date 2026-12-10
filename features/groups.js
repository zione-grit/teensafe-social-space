// Stage 4: groups and group moderators.
// Follows the plan's sequence diagram 5.3: a moderator can hide posts and ban members.
//
// Safety choices:
// - Only admins create groups (so every group has a trusted adult behind it). The creator becomes MODERATOR.
// - Only admins make someone a moderator.
// - A banned member can't rejoin until a moderator unbans them.
// - Only active members see a group's posts.

import { query, one } from "../db.js";
import { publicUser } from "../auth.js";
import { loadPosts, createPost, isModerator, isActiveMember } from "./posts.js";

const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u001F\u007F]/g, " ").trim().slice(0, max);

export async function groupsApi(req, res, url, me, { send, readBody }) {
  const p = url.pathname;
  let m;

  // All groups, with how many members and my place in each.
  if (req.method === "GET" && p === "/api/groups") {
    const rows = await query(
      `select g.*,
         (select count(*)::int from group_memberships gm where gm.group_id = g.id and gm.status = 'ACTIVE') as members,
         (select gm.role from group_memberships gm where gm.group_id = g.id and gm.user_id = $1) as my_role,
         (select gm.status from group_memberships gm where gm.group_id = g.id and gm.user_id = $1) as my_status
       from groups g order by g.name`, [me.id]);
    return send(res, 200, { canCreate: me.role === "ADMIN", groups: rows.map((g) => ({
      id: Number(g.id), name: g.name, description: g.description, theme: g.theme, members: g.members,
      myRole: g.my_status === "ACTIVE" ? g.my_role : null, banned: g.my_status === "BANNED",
    })) }), true;
  }

  // Create a group (admins only)
  if (req.method === "POST" && p === "/api/groups") {
    if (me.role !== "ADMIN") return send(res, 403, { error: "Only GRIT admins can create groups." }), true;
    const b = await readBody(req);
    const name = clean(b.name, 60);
    if (!name) return send(res, 400, { error: "Give the group a name." }), true;
    const g = await one("insert into groups (name, description, theme, created_by) values ($1, $2, $3, $4) returning id",
      [name, clean(b.description, 300), clean(b.theme, 8), me.id]);
    await query("insert into group_memberships (group_id, user_id, role) values ($1, $2, 'MODERATOR')", [g.id, me.id]);
    return send(res, 201, { id: Number(g.id) }), true;
  }

  // One group: details, posts (members only), members list (moderators only)
  if (req.method === "GET" && (m = p.match(/^\/api\/groups\/(\d+)$/))) {
    const g = await one("select * from groups where id = $1", [m[1]]);
    if (!g) return send(res, 404, { error: "That group isn't there anymore." }), true;
    const mine = await one("select * from group_memberships where group_id = $1 and user_id = $2", [g.id, me.id]);
    const member = mine?.status === "ACTIVE";
    const mod = await isModerator(me, g.id);
    const posts = member || me.role === "ADMIN"
      ? await loadPosts(me, `p.group_id = $2 and p.status = 'ACTIVE'
          and not exists(select 1 from blocks b where (b.blocker_id = $1 and b.blocked_id = p.author_id) or (b.blocker_id = p.author_id and b.blocked_id = $1))`, [g.id])
      : [];
    const members = mod
      ? (await query(`select gm.role, gm.status, u.* from group_memberships gm join users u on u.id = gm.user_id
                      where gm.group_id = $1 order by gm.status, gm.role desc, u.display_name`, [g.id]))
          .map((r) => ({ ...publicUser(r), role: r.role, status: r.status }))
      : [];
    return send(res, 200, {
      group: { id: Number(g.id), name: g.name, description: g.description, theme: g.theme },
      myRole: member ? mine.role : null, banned: mine?.status === "BANNED",
      isModerator: mod, isAdmin: me.role === "ADMIN", posts, members,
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
      await query("insert into group_memberships (group_id, user_id) values ($1, $2) on conflict do nothing", [g.id, me.id]);
    } else {
      await query("delete from group_memberships where group_id = $1 and user_id = $2", [g.id, me.id]);
    }
    return send(res, 200, { ok: true }), true;
  }

  // Post in a group (active members only)
  if (req.method === "POST" && (m = p.match(/^\/api\/groups\/(\d+)\/posts$/))) {
    if (!(await isActiveMember(me, m[1]))) return send(res, 403, { error: "Join the group to post." }), true;
    const [status, body] = await createPost(me, (await readBody(req)).content, Number(m[1]));
    return send(res, status, body), true;
  }

  // Moderator tools: ban, unban. Admin only: make moderator, make member.
  if (req.method === "POST" && (m = p.match(/^\/api\/groups\/(\d+)\/members\/(\d+)$/))) {
    const [, groupId, userId] = m;
    const action = (await readBody(req)).action;
    if (!(await isModerator(me, groupId))) return send(res, 403, { error: "Only moderators can do that." }), true;
    const target = await one("select gm.*, u.role as user_role from group_memberships gm join users u on u.id = gm.user_id where gm.group_id = $1 and gm.user_id = $2", [groupId, userId]);
    if (!target) return send(res, 404, { error: "They're not in this group." }), true;
    if (Number(userId) === Number(me.id)) return send(res, 400, { error: "You can't do that to yourself." }), true;
    if (["ban", "unban"].includes(action)) {
      if (target.role === "MODERATOR" && me.role !== "ADMIN") return send(res, 403, { error: "Only an admin can remove a moderator." }), true;
      if (target.user_role === "ADMIN") return send(res, 403, { error: "Admins can't be removed." }), true;
      await query("update group_memberships set status = $1, role = 'MEMBER' where id = $2", [action === "ban" ? "BANNED" : "ACTIVE", target.id]);
    } else if (["moderator", "member"].includes(action)) {
      if (me.role !== "ADMIN") return send(res, 403, { error: "Only an admin can choose moderators." }), true;
      if (target.status !== "ACTIVE") return send(res, 400, { error: "Unban them first." }), true;
      await query("update group_memberships set role = $1 where id = $2", [action === "moderator" ? "MODERATOR" : "MEMBER", target.id]);
    } else return send(res, 400, { error: "Unknown action." }), true;
    return send(res, 200, { ok: true }), true;
  }

  return false;
}
