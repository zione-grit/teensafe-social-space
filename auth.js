// Sign-up, login and logout.
// Passwords are never stored: only a scrambled version (scrypt) that can't be turned back.
// After login the browser gets a cookie with a random token; the database keeps only its fingerprint.

import crypto from "node:crypto";
import { promisify } from "node:util";
import { query, one } from "./db.js";

const scrypt = promisify(crypto.scrypt);
const SESSION_DAYS = 7;
const sha256 = (s) => crypto.createHash("sha256").update(s).digest("hex");

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, 64);
  return `scrypt:${salt.toString("hex")}:${key.toString("hex")}`;
}

export async function checkPassword(password, stored) {
  const [, saltHex, keyHex] = String(stored).split(":");
  if (!saltHex || !keyHex) return false;
  const key = await scrypt(password, Buffer.from(saltHex, "hex"), 64);
  return crypto.timingSafeEqual(key, Buffer.from(keyHex, "hex"));
}

export async function startSession(userId) {
  const token = crypto.randomBytes(32).toString("base64url");
  await query(
    `insert into sessions (token_hash, user_id, expires_at) values ($1, $2, now() + interval '${SESSION_DAYS} days')`,
    [sha256(token), userId]);
  return token;
}

export async function endSession(token) {
  if (token) await query("delete from sessions where token_hash = $1", [sha256(token)]);
}

// Who is making this request? Returns the full user row (for the server only), or null.
export async function currentUser(req) {
  const token = readCookie(req, "ts_session");
  if (!token) return null;
  return one(
    `select u.* from sessions s join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [sha256(token)]);
}

export function readCookie(req, name) {
  const found = String(req.headers.cookie || "").split(";").map((c) => c.trim().split("=")).find(([k]) => k === name);
  return found ? decodeURIComponent(found.slice(1).join("=")) : "";
}

// httpOnly: page scripts can't read it. SameSite=Lax: other websites can't use it to post as you.
export function sessionCookie(token, secure) {
  const maxAge = token ? SESSION_DAYS * 86400 : 0;
  return `ts_session=${token || ""}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

// Too many wrong passwords from one place: slow down (10 tries per 15 minutes).
const tries = new Map();
export function tooManyTries(key) {
  const now = Date.now();
  const list = (tries.get(key) || []).filter((t) => now - t < 15 * 60_000);
  list.push(now);
  tries.set(key, list);
  return list.length > 10;
}

// What other people may see about a user. NEVER email, password or date of birth.
export const publicUser = (u) => u && ({ id: Number(u.id), username: u.username, displayName: u.display_name, bio: u.bio, avatar: u.avatar });

// What you see about yourself.
export const myAccount = (u) => u && ({ ...publicUser(u), email: u.email, role: u.role, status: u.status, isMentor: !!u.is_mentor });
