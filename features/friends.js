// Stage 2: friends. Search by username, friend requests, friends list, unfriend, block.
// Follows the plan's sequence diagram 5.1: check "not friends / no pending request / not blocked",
// create FRIEND_REQUEST (PENDING), the other person accepts, then create FRIENDSHIP (A, B).
//
// How a feature plugs in: server.js calls friendsApi() for every request. If the address
// belongs to friends, this file answers and returns true. Otherwise it returns false.

import { query, one } from "../db.js";
import { publicUser } from "../auth.js";

// ---------- Helpers other features can use too (posts will need "are we friends?") ----------

// A friendship row always stores the smaller id first, so (5, 9) and (9, 5) are the same pair.
const pair = (x, y) => [Math.min(Number(x), Number(y)), Math.max(Number(x), Number(y))];

export async function areFriends(x, y) {
  const [a, b] = pair(x, y);
  return !!(await one("select 1 from friendships where user_a_id = $1 and user_b_id = $2", [a, b]));
}

// True if either person blocked the other.
export async function blockedEitherWay(x, y) {
  return !!(await one(
    "select 1 from blocks where (blocker_id = $1 and blocked_id = $2) or (blocker_id = $2 and blocked_id = $1)", [x, y]));
}

// Find a user by username, but act as if they don't exist if either blocked the other.
async function findVisible(me, username) {
  const user = await one("select * from users where username = $1", [String(username || "").toLowerCase().trim()]);
  if (!user || Number(user.id) === Number(me.id) || await blockedEitherWay(me.id, user.id)) return null;
  return user;
}

// ---------- The API ----------
export async function friendsApi(req, res, url, me, { send, readBody }) {
  const p = url.pathname;
  let m;

  // Search people by username (never by email). At least 2 letters, 10 results at most.
  // Hides yourself and anyone blocked either way. Says how you're connected to each person.
  if (req.method === "GET" && p === "/api/users/search") {
    const q = String(url.searchParams.get("q") || "").toLowerCase().replace(/[^a-z0-9_.]/g, "");
    if (q.length < 2) return send(res, 200, { users: [] }), true;
    const rows = await query(
      `select u.*,
         exists(select 1 from friendships f where (f.user_a_id = least(u.id, $1) and f.user_b_id = greatest(u.id, $1))) as is_friend,
         exists(select 1 from friend_requests r where r.sender_id = $1 and r.receiver_id = u.id and r.status = 'PENDING') as sent,
         exists(select 1 from friend_requests r where r.sender_id = u.id and r.receiver_id = $1 and r.status = 'PENDING') as received
       from users u
       where u.username like $2 and u.id <> $1
         and not exists(select 1 from blocks b where (b.blocker_id = $1 and b.blocked_id = u.id) or (b.blocker_id = u.id and b.blocked_id = $1))
       order by u.username limit 10`,
      [me.id, q + "%"]);
    const users = rows.map((u) => ({ ...publicUser(u), connection: u.is_friend ? "friend" : u.sent ? "sent" : u.received ? "received" : "none" }));
    return send(res, 200, { users }), true;
  }

  // Everything about my friends in one go: friends, requests in and out, people I blocked.
  if (req.method === "GET" && p === "/api/friends") {
    const friends = await query(
      `select u.* from friendships f join users u on u.id = case when f.user_a_id = $1 then f.user_b_id else f.user_a_id end
       where f.user_a_id = $1 or f.user_b_id = $1 order by u.display_name`, [me.id]);
    const incoming = await query(
      `select r.id as request_id, u.* from friend_requests r join users u on u.id = r.sender_id
       where r.receiver_id = $1 and r.status = 'PENDING' order by r.created_at`, [me.id]);
    const outgoing = await query(
      `select r.id as request_id, u.* from friend_requests r join users u on u.id = r.receiver_id
       where r.sender_id = $1 and r.status = 'PENDING' order by r.created_at`, [me.id]);
    const blocked = await query(
      "select u.* from blocks b join users u on u.id = b.blocked_id where b.blocker_id = $1 order by u.username", [me.id]);
    return send(res, 200, {
      friends: friends.map(publicUser),
      incoming: incoming.map((r) => ({ requestId: Number(r.request_id), from: publicUser(r) })),
      outgoing: outgoing.map((r) => ({ requestId: Number(r.request_id), to: publicUser(r) })),
      blocked: blocked.map(publicUser),
    }), true;
  }

  // Send a friend request (diagram 5.1, steps 1 to 5)
  if (req.method === "POST" && p === "/api/friends/request") {
    if (me.status === "SUSPENDED") return send(res, 403, { error: "Your account is paused, so you can't add friends right now." }), true;
    const other = await findVisible(me, (await readBody(req)).username);
    if (!other) return send(res, 404, { error: "No one with that username." }), true;
    if (await areFriends(me.id, other.id)) return send(res, 409, { error: "You're already friends." }), true;
    const pending = await one(
      `select sender_id from friend_requests where status = 'PENDING'
       and ((sender_id = $1 and receiver_id = $2) or (sender_id = $2 and receiver_id = $1))`, [me.id, other.id]);
    if (pending) {
      return send(res, 409, { error: Number(pending.sender_id) === Number(me.id)
        ? "You already sent a request. Wait for them to answer."
        : "They already sent you a request. Accept it under Requests." }), true;
    }
    // Not more than 30 requests an hour, so nobody can spam everyone.
    const recent = await one("select count(*)::int as n from friend_requests where sender_id = $1 and created_at > now() - interval '1 hour'", [me.id]);
    if (recent.n >= 30) return send(res, 429, { error: "That's a lot of requests. Try again later." }), true;
    await query("insert into friend_requests (sender_id, receiver_id) values ($1, $2)", [me.id, other.id]);
    return send(res, 201, { ok: true }), true;
  }

  // Answer a request: accept or decline (only the receiver), cancel (only the sender). Diagram 5.1, steps 10 to 13.
  if (req.method === "POST" && (m = p.match(/^\/api\/friends\/requests\/(\d+)\/(accept|decline|cancel)$/))) {
    const [, id, action] = m;
    const r = await one("select * from friend_requests where id = $1 and status = 'PENDING'", [id]);
    const mine = r && (action === "cancel" ? Number(r.sender_id) === Number(me.id) : Number(r.receiver_id) === Number(me.id));
    if (!mine) return send(res, 404, { error: "That request isn't there anymore." }), true;
    if (action === "accept") {
      if (await blockedEitherWay(r.sender_id, r.receiver_id)) return send(res, 404, { error: "That request isn't there anymore." }), true;
      const [a, b] = pair(r.sender_id, r.receiver_id);
      await query("update friend_requests set status = 'ACCEPTED' where id = $1", [id]);
      await query("insert into friendships (user_a_id, user_b_id) values ($1, $2) on conflict do nothing", [a, b]);
    } else {
      await query("update friend_requests set status = $1 where id = $2", [action === "decline" ? "DECLINED" : "CANCELLED", id]);
    }
    return send(res, 200, { ok: true }), true;
  }

  // Unfriend
  if (req.method === "POST" && p === "/api/friends/remove") {
    const other = await one("select * from users where username = $1", [String((await readBody(req)).username || "").toLowerCase()]);
    if (other) {
      const [a, b] = pair(me.id, other.id);
      await query("delete from friendships where user_a_id = $1 and user_b_id = $2", [a, b]);
    }
    return send(res, 200, { ok: true }), true;
  }

  // Block: ends the friendship, cancels requests both ways, and hides you from each other.
  if (req.method === "POST" && p === "/api/blocks") {
    const other = await one("select * from users where username = $1", [String((await readBody(req)).username || "").toLowerCase()]);
    if (!other || Number(other.id) === Number(me.id)) return send(res, 404, { error: "No one with that username." }), true;
    const [a, b] = pair(me.id, other.id);
    await query("insert into blocks (blocker_id, blocked_id) values ($1, $2) on conflict do nothing", [me.id, other.id]);
    await query("delete from friendships where user_a_id = $1 and user_b_id = $2", [a, b]);
    await query(
      `update friend_requests set status = 'CANCELLED' where status = 'PENDING'
       and ((sender_id = $1 and receiver_id = $2) or (sender_id = $2 and receiver_id = $1))`, [me.id, other.id]);
    return send(res, 200, { ok: true }), true;
  }

  // Unblock (you're not friends again: you'd need a new request)
  if (req.method === "POST" && p === "/api/blocks/remove") {
    const other = await one("select * from users where username = $1", [String((await readBody(req)).username || "").toLowerCase()]);
    if (other) await query("delete from blocks where blocker_id = $1 and blocked_id = $2", [me.id, other.id]);
    return send(res, 200, { ok: true }), true;
  }

  return false; // not a friends address: let the next feature try
}
