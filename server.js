// Ama2K server: sends the pages to the browser and answers the app's requests (the API).
// Plain Node.js, no framework, so every step is visible.
//
// Stage 1 (in this file): sign up, log in, log out, see and edit your profile.
// Each later stage lives in its own file in features/ and is plugged in below with ONE line,
// so teams can work on different files without getting in each other's way.

import http from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { connect, query, one } from "./db.js";
import { friendsApi, blockedEitherWay } from "./features/friends.js";
import { postsApi } from "./features/posts.js";
import { groupsApi } from "./features/groups.js";
import { resourcesApi, seedResources } from "./features/resources.js";
import { reportsApi } from "./features/reports.js";
import { demoApi } from "./features/demo.js";
import { courseApi } from "./features/course.js";
import { aiOn } from "./features/aimod.js";
import { recoveryApi } from "./features/recovery.js";
import { emailOn } from "./features/email.js";
import { hashPassword, checkPassword, startSession, endSession, currentUser, readCookie, sessionCookie, tooManyTries, publicUser, myAccount } from "./auth.js";

const PORT = process.env.PORT || 3000;
const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), "public");
// People with these emails become ADMIN when they sign up (set in the hosting settings).
const emailList = (v) => String(v || "").toLowerCase().split(",").map((e) => e.trim()).filter(Boolean);
const ADMIN_EMAILS = emailList(process.env.ADMIN_EMAILS);
// Adult mentors: can sign up (no age check) and moderate groups, but have no admin powers.
const MENTOR_EMAILS = emailList(process.env.MENTOR_EMAILS);
const AVATARS = ["🦁", "🐯", "🦊", "🐼", "🐨", "🐸", "🦉", "🐙", "🦋", "🌻", "⚽", "🎧", "🎨", "📚", "🚀", "🌈"];

// ---------- Small helpers ----------
function send(res, status, data, headers = {}) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store", ...headers });
  res.end(JSON.stringify(data));
}

async function readBody(req) {
  let size = 0; const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 20_000) throw Object.assign(new Error("Too much text."), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}"); }
  catch { throw Object.assign(new Error("Bad request."), { status: 400 }); }
}

const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, "").trim().slice(0, max);
const ageOn = (dob) => {
  const d = new Date(dob + "T00:00:00Z"), now = new Date();
  let age = now.getUTCFullYear() - d.getUTCFullYear();
  if (now.getUTCMonth() < d.getUTCMonth() || (now.getUTCMonth() === d.getUTCMonth() && now.getUTCDate() < d.getUTCDate())) age--;
  return age;
};

// ---------- The API ----------
async function api(req, res, url) {
  const p = url.pathname;
  const secure = req.headers["x-forwarded-proto"] === "https";

  // Only accept JSON for changes. Other websites can't send JSON to us without permission,
  // so this (with the SameSite cookie) stops them posting as you.
  if (req.method === "POST" && !String(req.headers["content-type"] || "").startsWith("application/json")) {
    return send(res, 415, { error: "Send JSON." });
  }

  // Sign up
  if (req.method === "POST" && p === "/api/signup") {
    const b = await readBody(req);
    const username = clean(b.username, 20).toLowerCase();
    const email = clean(b.email, 120).toLowerCase();
    const displayName = clean(b.displayName, 40);
    const password = String(b.password || "");
    const dob = clean(b.dateOfBirth, 10);
    const isAdmin = ADMIN_EMAILS.includes(email);
    const isMentor = MENTOR_EMAILS.includes(email);

    if (!/^[a-z0-9_.]{3,20}$/.test(username)) return send(res, 400, { error: "Username: 3 to 20 letters, numbers, _ or . (no spaces)." });
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return send(res, 400, { error: "Please enter a valid email." });
    if (!displayName) return send(res, 400, { error: "Please choose a display name." });
    if (password.length < 8) return send(res, 400, { error: "Password: at least 8 characters." });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dob) || isNaN(Date.parse(dob))) return send(res, 400, { error: "Please enter your date of birth." });
    const age = ageOn(dob);
    // The age range isn't shown anywhere, so nobody knows which birthday to type.
    if (!isAdmin && !isMentor && (age < 13 || age > 19)) return send(res, 400, { error: "Sorry, you don't qualify to join Ama2K." });

    if (await one("select 1 from users where username = $1", [username])) return send(res, 409, { error: "That username is taken. Try another." });
    if (await one("select 1 from users where email = $1", [email])) return send(res, 409, { error: "There's already an account with that email. Try logging in." });

    const user = await one(
      `insert into users (username, email, password_hash, display_name, date_of_birth, role, avatar, is_mentor)
       values ($1, $2, $3, $4, $5, $6, $7, $8) returning *`,
      [username, email, await hashPassword(password), displayName, dob, isAdmin ? "ADMIN" : "USER", AVATARS[Math.floor(Math.random() * AVATARS.length)], isMentor]);
    const token = await startSession(user.id);
    return send(res, 201, { me: myAccount(user) }, { "Set-Cookie": sessionCookie(token, secure) });
  }

  // Log in
  if (req.method === "POST" && p === "/api/login") {
    const b = await readBody(req);
    const email = clean(b.email, 120).toLowerCase();
    if (tooManyTries(`${req.socket.remoteAddress}|${email}`)) return send(res, 429, { error: "Too many tries. Wait 15 minutes and try again." });
    const user = await one("select * from users where email = $1", [email]);
    // Same message whether the email or the password is wrong, so nobody can test which emails have accounts.
    if (!user || !(await checkPassword(String(b.password || ""), user.password_hash))) return send(res, 401, { error: "Email or password is wrong." });
    const token = await startSession(user.id);
    return send(res, 200, { me: myAccount(user) }, { "Set-Cookie": sessionCookie(token, secure) });
  }

  // Log out
  if (req.method === "POST" && p === "/api/logout") {
    await endSession(readCookie(req, "ts_session"));
    return send(res, 200, { ok: true }, { "Set-Cookie": sessionCookie("", secure) });
  }

  let me = await currentUser(req);
  // Someone whose email was added to ADMIN_EMAILS after they signed up becomes admin now.
  if (me && me.role !== "ADMIN" && ADMIN_EMAILS.includes(me.email)) me = await one("update users set role = 'ADMIN' where id = $1 returning *", [me.id]);
  if (me && !me.is_mentor && MENTOR_EMAILS.includes(me.email)) me = await one("update users set is_mentor = true where id = $1 returning *", [me.id]);
  const tools = { send, readBody };

  // The Resource Centre works without logging in, so help is never behind a login.
  if (await resourcesApi(req, res, url, me, tools)) return;               // Stage 5: Resource Centre

  // Forgot password and admin reset links (forgot and reset work without logging in).
  if (await recoveryApi(req, res, url, me, tools)) return;

  // Everything below needs you to be logged in.
  if (!me) return send(res, 401, { error: "Please log in." });

  // ---------- Features: one line each ----------
  if (await friendsApi(req, res, url, me, tools)) return;                 // Stage 2: friends
  if (await postsApi(req, res, url, me, tools)) return;                   // Stage 3: feed, likes, comments
  if (await groupsApi(req, res, url, me, tools)) return;                  // Stage 4: groups
  if (await reportsApi(req, res, url, me, tools)) return;                 // Stage 6: reports and admin
  if (await demoApi(req, res, url, me, tools)) return;                    // Stage 7: demo data
  if (await courseApi(req, res, url, me, tools)) return;                  // Moderator safety course

  // Your own account
  if (req.method === "GET" && p === "/api/me") {
    const trained = !!(await one("select 1 from course_completions where user_id = $1", [me.id]));
    return send(res, 200, { me: { ...myAccount(me), trained }, avatars: AVATARS });
  }

  // Edit your profile: ONLY display name, bio and avatar. Role and status can never be changed here.
  if (req.method === "POST" && p === "/api/me") {
    const b = await readBody(req);
    const displayName = clean(b.displayName, 40) || me.display_name;
    const bio = clean(b.bio, 160);
    const avatar = AVATARS.includes(b.avatar) ? b.avatar : me.avatar;
    const user = await one("update users set display_name = $1, bio = $2, avatar = $3 where id = $4 returning *", [displayName, bio, avatar, me.id]);
    return send(res, 200, { me: myAccount(user) });
  }

  // Someone's public profile
  let m;
  if (req.method === "GET" && (m = p.match(/^\/api\/users\/([a-z0-9_.]{3,20})$/))) {
    const user = await one("select * from users where username = $1", [m[1]]);
    // Blocked either way? Act as if they don't exist.
    if (!user || (Number(user.id) !== Number(me.id) && await blockedEitherWay(me.id, user.id))) return send(res, 404, { error: "No one with that username." });
    return send(res, 200, { user: publicUser(user) });
  }

  return send(res, 404, { error: "Not found." });
}

// ---------- Pages and files ----------
const TYPES = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".svg": "image/svg+xml", ".png": "image/png", ".ico": "image/x-icon" };
async function file(res, pathname) {
  const target = path.normalize(path.join(PUBLIC, pathname === "/" ? "index.html" : pathname));
  if (!target.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }   // no ../ tricks
  try {
    const data = await readFile(target);
    // no-cache: the browser always checks for a newer version, so phones get updates straight after a deploy.
    res.writeHead(200, { "Content-Type": TYPES[path.extname(target)] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(data);
  } catch { res.writeHead(404); res.end("Not found"); }
}

await connect();
await seedResources();
console.log(aiOn() ? "AI check: on" : "AI check: off (add OPENAI_API_KEY to turn it on)");
console.log(emailOn() ? "Email: on" : "Email: off (password reset links come from an admin for now)");
http.createServer(async (req, res) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Frame-Options", "DENY");
  const url = new URL(req.url, "http://localhost");
  try {
    if (url.pathname.startsWith("/api/")) await api(req, res, url);
    else await file(res, decodeURIComponent(url.pathname));
  } catch (err) {
    if (!err.status) console.error(err);
    if (!res.headersSent) send(res, err.status || 500, { error: err.status ? err.message : "Something went wrong. Try again." });
  }
}).listen(PORT, () => console.log(`Ama2K running at http://localhost:${PORT}`));
