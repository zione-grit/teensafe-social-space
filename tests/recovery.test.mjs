// Password recovery tests. Start the server (from the project folder) with
// ADMIN_EMAILS=admin@example.test EMAIL_FAKE=1 APP_URL=http://localhost:3995, after the Stage 1 test made the admin.
// Emails are written to data/outbox.json instead of being sent, so this test reads them from there.
import { readFile } from "node:fs/promises";
const B = process.argv[2] || "http://localhost:3995";
let pass = 0, fail = 0;
const ok = (name, cond, extra = "") => { cond ? pass++ : fail++; console.log((cond ? "PASS " : "FAIL ") + name + (extra ? "  " + extra : "")); };
const dob = (y) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - y); d.setUTCDate(d.getUTCDate() - 2); return d.toISOString().slice(0, 10); };
function browser() {
  let cookie = "";
  return async (method, path, body) => {
    const r = await fetch(B + path, { method, headers: { ...(body ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = r.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
    return { status: r.status, ...(await r.json().catch(() => ({}))) };
  };
}
const stamp = Date.now() % 1e6;
async function person(name) {
  const b = browser();
  const email = `${name}${stamp}@example.test`;
  const r = await b("POST", "/api/signup", { username: `${name}_${stamp}`, email, password: "password-123", displayName: name, dateOfBirth: dob(15) });
  if (r.status !== 201) throw new Error("signup failed: " + JSON.stringify(r));
  return { b, email, username: r.me.username };
}
const outbox = async () => JSON.parse(await readFile("./data/outbox.json", "utf8").catch(() => "[]"));
const linkIn = (mail) => (mail?.text.match(/#reset\/([A-Za-z0-9_-]+)/) || [])[1];

const lindi = await person("lindi");
const phone2 = browser();
await phone2("POST", "/api/login", { email: lindi.email, password: "password-123" });
ok("logged in on a second phone", (await phone2("GET", "/api/me")).status === 200);

// Forgot password
const before = (await outbox()).length;
const known = await browser()("POST", "/api/password/forgot", { email: lindi.email.toUpperCase() });
const unknown = await browser()("POST", "/api/password/forgot", { email: `nobody${stamp}@example.test` });
ok("same answer for a real and a made-up email", known.message === unknown.message && known.sent === true);
await new Promise((r) => setTimeout(r, 300));
const mails = (await outbox()).slice(before);
ok("one email sent, only to the real account", mails.length === 1 && mails[0].to === lindi.email);
const token = linkIn(mails[0]);
ok("email has a reset link with the app address", !!token && mails[0].text.includes("http://localhost:3995/#reset/"));
ok("email doesn't contain the password", !/password-123/.test(mails[0].text));

// Using the link
const stranger = browser();
ok("too-short new password refused", (await stranger("POST", "/api/password/reset", { token, password: "short" })).status === 400);
ok("made-up link refused", (await stranger("POST", "/api/password/reset", { token: "abc123", password: "new-password-1" })).status === 400);
const done = await stranger("POST", "/api/password/reset", { token, password: "new-password-1" });
ok("link changes the password (after a refused try, it still works)", done.status === 200);
ok("same link can't be used twice", (await stranger("POST", "/api/password/reset", { token, password: "hacker-pass-1" })).status === 400);
ok("old password stops working", (await browser()("POST", "/api/login", { email: lindi.email, password: "password-123" })).status === 401);
ok("new password works", (await browser()("POST", "/api/login", { email: lindi.email, password: "new-password-1" })).status === 200);
ok("logged out on every device", (await lindi.b("GET", "/api/me")).status === 401 && (await phone2("GET", "/api/me")).status === 401);

// Asking for a new link makes the older one stop working
const n0 = (await outbox()).length;
await browser()("POST", "/api/password/forgot", { email: lindi.email });
await browser()("POST", "/api/password/forgot", { email: lindi.email });
await new Promise((r) => setTimeout(r, 300));
const two = (await outbox()).slice(n0).map(linkIn);
ok("both links arrive", two.length === 2);
ok("the newest link works", (await browser()("POST", "/api/password/reset", { token: two[1], password: "newer-password-1" })).status === 200);
ok("the older link stopped working when the newest was used", (await browser()("POST", "/api/password/reset", { token: two[0], password: "older-password-1" })).status === 400);

// Not too many emails: 3 per email address per hour
const n1 = (await outbox()).length;
await browser()("POST", "/api/password/forgot", { email: lindi.email });
await new Promise((r) => setTimeout(r, 300));
ok("4th request in an hour: same answer, but no more emails", (await outbox()).length === n1);

// Admin reset
const teen = await person("sipho");
const admin = browser();
await admin("POST", "/api/login", { email: "admin@example.test", password: "password-admin" });
ok("a teen can't make reset links", (await teen.b("POST", "/api/admin/password-reset", { username: lindi.username })).status === 403);
ok("logged out: can't make reset links", (await browser()("POST", "/api/admin/password-reset", { username: lindi.username })).status === 401);
ok("admin can't reset another admin", (await admin("POST", "/api/admin/password-reset", { username: "grit_admin" })).status === 403);
ok("unknown username", (await admin("POST", "/api/admin/password-reset", { username: "nobody_here" })).status === 404);
const made = await admin("POST", "/api/admin/password-reset", { username: "@" + teen.username });
ok("admin gets a link for the teen", made.status === 200 && made.token?.length > 30 && made.hours === 24);
ok("admin link answer has no password or email", !JSON.stringify(made).match(/password|@example/));
ok("teen uses the admin link", (await browser()("POST", "/api/password/reset", { token: made.token, password: "sipho-new-pass" })).status === 200);
ok("teen logs in with the new password", (await browser()("POST", "/api/login", { email: teen.email, password: "sipho-new-pass" })).status === 200);
ok("admin link works only once", (await browser()("POST", "/api/password/reset", { token: made.token, password: "again-pass-1" })).status === 400);

console.log(`\n${pass} passed, ${fail} failed`);
