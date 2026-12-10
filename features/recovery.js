// Getting back into your account when you forget your password.
//
// Two ways:
// 1. "Forgot password?": we email a link that works once, for 30 minutes. (Only when email is switched on.)
// 2. An admin makes the link instead (works once, for 24 hours) and gives it to the teen in person.
//    The admin never sees or sets the password.
// Using a link changes the password and logs the account out everywhere, in case someone else got in.
// Like logins, only a fingerprint (hash) of each link is kept, so the database can't be used to reset anyone.

import crypto from "node:crypto";
import { query, one } from "../db.js";
import { hashPassword } from "../auth.js";
import { emailOn, sendEmail, APP_URL } from "./email.js";

const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

// Not too many emails: 3 per email address and 10 per device each hour.
const asked = new Map();
function tooMany(key, max) {
  const now = Date.now();
  const list = (asked.get(key) || []).filter((t) => now - t < 60 * 60_000);
  list.push(now);
  asked.set(key, list);
  return list.length > max;
}

async function makeLink(userId, minutes, madeBy = null) {
  const token = crypto.randomBytes(32).toString("base64url");
  await query(
    `insert into password_resets (token_hash, user_id, made_by, expires_at) values ($1, $2, $3, now() + interval '${minutes} minutes')`,
    [sha256(token), userId, madeBy]);
  return token;
}

const SENT = "If there's an account with that email, we've sent a link to reset your password. It works for 30 minutes. Check your spam folder too.";

export async function recoveryApi(req, res, url, me, { send, readBody }) {
  const p = url.pathname;
  if (req.method !== "POST") return false;

  // 1. Forgot password: always the same answer, so nobody can use this to find out who has an account.
  if (p === "/api/password/forgot") {
    const b = await readBody(req);
    const email = String(b.email || "").trim().toLowerCase().slice(0, 120);
    if (!emailOn()) {
      send(res, 200, { sent: false, message: "We can't send emails yet. Ask a GRIT admin to help you get back into your account." });
      return true;
    }
    const limited = tooMany(`ip|${req.socket.remoteAddress}`, 10) || tooMany(`email|${email}`, 3);
    const user = !limited && email ? await one("select * from users where email = $1", [email]) : null;
    if (user) {
      const token = await makeLink(user.id, 30);
      // Not awaited: the answer takes the same time whether or not the account exists.
      sendEmail({
        to: user.email,
        subject: "Reset your Ama2K password",
        text: `Hi ${user.display_name},\n\nSomeone asked to reset the password for your Ama2K account (@${user.username}).\n\nTo choose a new password, open this link. It works once, for 30 minutes:\n${APP_URL}/#reset/${token}\n\nDidn't ask for this? You can ignore this email. Your password stays the same.\n\nAma2K`,
      });
    }
    send(res, 200, { sent: true, message: SENT });
    return true;
  }

  // 2. Choose a new password with a link (from the email, or from an admin).
  if (p === "/api/password/reset") {
    const b = await readBody(req);
    const token = String(b.token || "");
    const password = String(b.password || "");
    if (tooMany(`reset|${req.socket.remoteAddress}`, 20)) { send(res, 429, { error: "Too many tries. Wait an hour and try again." }); return true; }
    if (password.length < 8) { send(res, 400, { error: "Password: at least 8 characters." }); return true; }
    const link = token && await one("select * from password_resets where token_hash = $1 and used_at is null and expires_at > now()", [sha256(token)]);
    if (!link) { send(res, 400, { error: "This link doesn't work any more. It may have been used already or be too old. Ask for a new one." }); return true; }
    await query("update users set password_hash = $1 where id = $2", [await hashPassword(password), link.user_id]);
    await query("update password_resets set used_at = now() where token_hash = $1", [link.token_hash]);
    await query("delete from password_resets where user_id = $1 and used_at is null", [link.user_id]);   // older links stop working
    await query("delete from sessions where user_id = $1", [link.user_id]);                               // logged out everywhere
    send(res, 200, { ok: true, message: "Password changed ✓ Log in with your new password." });
    return true;
  }

  // 3. Admin makes a reset link for someone who can't use email.
  if (p === "/api/admin/password-reset") {
    if (!me) { send(res, 401, { error: "Please log in." }); return true; }
    if (me.role !== "ADMIN") { send(res, 403, { error: "Only admins can do this." }); return true; }
    const b = await readBody(req);
    const username = String(b.username || "").trim().replace(/^@/, "").toLowerCase();
    const user = await one("select * from users where username = $1", [username]);
    if (!user) { send(res, 404, { error: "No one with that username." }); return true; }
    if (user.role === "ADMIN") { send(res, 403, { error: "Admins reset their own password with \"Forgot password?\"." }); return true; }
    const token = await makeLink(user.id, 24 * 60, me.id);
    send(res, 200, { token, username: user.username, hours: 24 });
    return true;
  }

  return false;
}
