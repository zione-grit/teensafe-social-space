// Stage 1 tests. Start the server with ADMIN_EMAILS=admin@example.test and an empty database, then: node tests/stage1.test.mjs http://localhost:3000
const B = process.argv[2] || "http://localhost:3995";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
const dobYearsAgo = (y) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - y); d.setUTCDate(d.getUTCDate() - 2); return d.toISOString().slice(0, 10); };

// A tiny "browser" that keeps its cookie.
function browser() {
  let cookie = "";
  return async (method, path, body, type = "application/json") => {
    const r = await fetch(B + path, { method, headers: { ...(body !== undefined ? { "content-type": type } : {}), ...(cookie ? { cookie } : {}) }, body: body !== undefined ? (type === "application/json" ? JSON.stringify(body) : body) : undefined });
    const set = r.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
    return { status: r.status, cookieHeader: set, ...(await r.json().catch(() => ({}))) };
  };
}

const a = browser(), b = browser(), admin = browser(), stranger = browser();
await new Promise((r) => setTimeout(r, 2500));

ok("not logged in: /api/me says log in", (await stranger("GET", "/api/me")).status === 401);
ok("under 13 refused", (await stranger("POST", "/api/signup", { username: "kid", email: "kid@example.test", password: "password123", displayName: "Kid", dateOfBirth: dobYearsAgo(11) })).status === 400);
ok("adult (25) refused", (await stranger("POST", "/api/signup", { username: "grown", email: "grown@example.test", password: "password123", displayName: "Grown", dateOfBirth: dobYearsAgo(25) })).status === 400);
ok("short password refused", (await stranger("POST", "/api/signup", { username: "shorty", email: "s@example.test", password: "123", displayName: "S", dateOfBirth: dobYearsAgo(15) })).status === 400);
ok("username with spaces refused", (await stranger("POST", "/api/signup", { username: "two words", email: "t@example.test", password: "password123", displayName: "T", dateOfBirth: dobYearsAgo(15) })).status === 400);

const sa = await a("POST", "/api/signup", { username: "TeenA", email: "teena@example.test", password: "password-a1", displayName: "Teen A", dateOfBirth: dobYearsAgo(15) });
ok("TeenA signs up (username saved in small letters)", sa.status === 201 && sa.me.username === "teena" && sa.me.role === "USER");
ok("cookie is HttpOnly and SameSite", /HttpOnly/.test(sa.cookieHeader) && /SameSite=Lax/.test(sa.cookieHeader));
ok("sign-up answer has no password or birthday", !JSON.stringify(sa).match(/password|date_of_birth|dateOfBirth|scrypt/i));
ok("same username refused", (await b("POST", "/api/signup", { username: "teena", email: "other@example.test", password: "password-b1", displayName: "X", dateOfBirth: dobYearsAgo(16) })).status === 409);
const sb = await b("POST", "/api/signup", { username: "teenb", email: "teenb@example.test", password: "password-b1", displayName: "Teen B", dateOfBirth: dobYearsAgo(16) });
ok("TeenB signs up", sb.status === 201);
const sAdmin = await admin("POST", "/api/signup", { username: "grit_admin", email: "admin@example.test", password: "password-admin", displayName: "GRIT admin", dateOfBirth: dobYearsAgo(30) });
ok("admin email becomes ADMIN (and age check skipped)", sAdmin.status === 201 && sAdmin.me.role === "ADMIN");

// Privacy: what B sees about A
const view = await b("GET", "/api/users/teena");
ok("B sees A's public profile", view.status === 200 && view.user.displayName === "Teen A");
ok("B can't see A's email, birthday, role or status", JSON.stringify(Object.keys(view.user).sort())===JSON.stringify(["avatar","bio","displayName","id","username"]), JSON.stringify(view));

// Editing: only own profile, only safe fields
const ed = await a("POST", "/api/me", { displayName: "Teen A 🌟", bio: "I like music", avatar: "🎧", role: "ADMIN", status: "ACTIVE", email: "hack@example.test" });
ok("A edits her own profile", ed.status === 200 && ed.me.displayName === "Teen A 🌟" && ed.me.bio === "I like music" && ed.me.avatar === "🎧");
ok("A can't make herself admin or change email", ed.me.role === "USER" && ed.me.email === "teena@example.test");
ok("bad avatar ignored", (await a("POST", "/api/me", { displayName: "Teen A", bio: "", avatar: "<script>" })).me.avatar === "🎧");

// Login / logout
const out = await a("POST", "/api/logout", {});
ok("logout works", out.status === 200 && (await a("GET", "/api/me")).status === 401);
ok("wrong password refused, same message as unknown email",
  (await a("POST", "/api/login", { email: "teena@example.test", password: "nope" })).error === (await a("POST", "/api/login", { email: "nobody@example.test", password: "nope" })).error);
const li = await a("POST", "/api/login", { email: "TeenA@Example.test", password: "password-a1" });
ok("login works (email in any capitals)", li.status === 200 && (await a("GET", "/api/me")).me.username === "teena");

// Other websites can't post as you
ok("form posts (not JSON) refused", (await a("POST", "/api/me", "displayName=hacked", "application/x-www-form-urlencoded")).status === 415);
// Too many wrong passwords
let last;
for (let i = 0; i < 12; i++) last = await stranger("POST", "/api/login", { email: "teenb@example.test", password: "guess" + i });
ok("12 wrong passwords: slowed down", last.status === 429);
// Files: no ../ tricks
const trick = await fetch(B + "/..%2F..%2Fserver.js");
ok("can't read server files", trick.status === 403 || trick.status === 404);

console.log(`\n${pass} passed, ${fail} failed`);
