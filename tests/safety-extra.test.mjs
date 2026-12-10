// Tests for the AI check, adult mentors and the age message.
// Start the server with: ADMIN_EMAILS=admin@example.test MENTOR_EMAILS=mentor@example.test AI_MODERATION_FAKE=1
// then: node tests/safety-extra.test.mjs http://localhost:3000
// (AI_MODERATION_FAKE pretends to be the AI: "[mean]" = clearly harmful, "[maybe]" = not sure, "[selfharm]" = self-harm.)
const B = process.argv[2] || "http://localhost:3000";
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
const stamp = Date.now().toString(36).slice(-4);
async function person(name, { email, age = 15, password = "password-123" } = {}) {
  const b = browser();
  const r = await b("POST", "/api/signup", { username: `${name}_${stamp}`, email: email || `${name}${stamp}@example.test`, password, displayName: name, dateOfBirth: dob(age) });
  if (r.status === 409 && email) await b("POST", "/api/login", { email, password });
  else if (r.status !== 201) throw new Error("signup failed: " + JSON.stringify(r));
  const me = (await b("GET", "/api/me")).me; b.id = me.id; b.username = me.username; b.me = me;
  return b;
}

// Age: the range is never shown
const young = await browser()("POST", "/api/signup", { username: `kid_${stamp}`, email: `kid${stamp}@example.test`, password: "password-123", displayName: "Kid", dateOfBirth: dob(10) });
ok("too young: 'you don't qualify', no age range in the message", young.status === 400 && /qualify/.test(young.error) && !/13|19/.test(young.error));
const page = await (await fetch(B + "/app.js")).text();
ok("sign-up page doesn't mention 13 to 19", !/13 to 19|13-19/.test(page));

// Mentors
const mentor = await person("mentor", { email: "mentor@example.test", age: 35, password: "password-mentor" });
ok("adult mentor can sign up", mentor.me.isMentor === true && mentor.me.role === "USER");
ok("mentor has no admin powers", (await mentor("GET", "/api/admin/reports")).status === 403 && (await mentor("POST", "/api/groups", { name: "x", description: "a group for testing" })).status === 403);

// A group run by a mentor and a trained teen
const admin = await person("admin", { email: "admin@example.test", password: "password-admin", age: 30 });
const teen = await person("teen"), other = await person("other");
const PASS = [1, 0, 2, 1, 1];
for (const p of [mentor, teen, admin]) await p("POST", "/api/course", { answers: PASS });
const g = await admin("POST", "/api/groups", { name: `Mentor group ${stamp}`, description: "A group to test mentors" });
await admin("POST", `/api/groups/${g.id}/moderators`, { username: mentor.username });
ok("mentor (adult) + admin trained: group opens", (await teen("GET", `/api/groups/${g.id}`)).open === true);
ok("mentor moderator adds a trained teen as moderator", (await mentor("POST", `/api/groups/${g.id}/moderators`, { username: teen.username })).status === 200);
await other("POST", `/api/groups/${g.id}/join`, {});

// AI check
const mean = await other("POST", `/api/groups/${g.id}/posts`, { content: "you are all losers [mean]" });
ok("clearly harmful: held back, writer told it's waiting (AI not mentioned)", mean.waiting === true && !/AI|robot|OpenAI/i.test(mean.message));
ok("held post not shown in the group", !(await teen("GET", `/api/groups/${g.id}`)).posts.some((p) => /losers/.test(p.content)));
const maybe = await other("POST", `/api/groups/${g.id}/posts`, { content: "that was a bit dumb [maybe]" });
ok("not sure: shows as normal", maybe.status === 201 && maybe.id && (await teen("GET", `/api/groups/${g.id}`)).posts.some((p) => p.id === maybe.id));
const sh = await other("POST", "/api/posts", { content: "nothing matters anymore [selfharm]" });
ok("self-harm: kept private with helplines", sh.held === true && sh.numbers.some((n) => n.phone === "116"));
const q = (await admin("GET", "/api/admin/reports")).reports;
const heldRep = q.find((r) => r.ai && /Held back/.test(r.reason) && /losers/.test(r.target?.preview || ""));
ok("admin queue: AI held post, with a link to the post and its group", heldRep && heldRep.target.postId && heldRep.target.groupId === g.id);
ok("admin queue: AI 'not sure' note", q.some((r) => r.ai && /not sure/.test(r.reason)));
ok("admin queue: help items first, then AI, then teens' reports", q[0].help === true);
ok("AI items don't show who 'reported' them", q.filter((r) => r.ai).every((r) => r.reporter === null));
ok("admin opens the held post on its own page", (await admin("GET", `/api/posts/${heldRep.target.postId}`)).post.hidden === true);
ok("teens can't open a held post", (await teen("GET", `/api/posts/${heldRep.target.postId}`)).status === 404);
await admin("POST", `/api/admin/reports/${heldRep.id}`, { action: "restore" });
ok("admin: 'fine to show' puts it back", (await teen("GET", `/api/groups/${g.id}`)).posts.some((p) => /losers/.test(p.content)));
const cm = await other("POST", `/api/posts/${maybe.id}/comments`, { content: "nobody likes you [mean]" });
ok("comments are checked too", cm.waiting === true);

console.log(`\n${pass} passed, ${fail} failed`);
