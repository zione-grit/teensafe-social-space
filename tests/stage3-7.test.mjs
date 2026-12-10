// Stages 3 to 7 tests: feed, likes, comments, help words, groups, resources, reports, admin, demo data.
// Start the server with ADMIN_EMAILS=admin@example.test, then: node tests/stage3-7.test.mjs http://localhost:3000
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
async function person(name, email) {
  const b = browser();
  const r = await b("POST", "/api/signup", { username: `${name}_${stamp}`, email: email || `${name}${stamp}@example.test`, password: email ? "password-admin" : "password-123", displayName: name, dateOfBirth: dob(15) });
  if (r.status === 409 && email) await b("POST", "/api/login", { email, password: "password-admin" });  // same admin as the Stage 1 test
  else if (r.status !== 201) throw new Error("signup failed: " + JSON.stringify(r));
  b.id = (await b("GET", "/api/me")).me.id; b.username = (await b("GET", "/api/me")).me.username;
  return b;
}
const A = await person("amy"), Bo = await person("bo"), C = await person("cleo"), Admin = await person("admin", "admin@example.test");
const befriend = async (x, y) => { await x("POST", "/api/friends/request", { username: y.username }); const r = (await y("GET", "/api/friends")).incoming.find((i) => i.from.username === x.username); await y("POST", `/api/friends/requests/${r.requestId}/accept`, {}); };
await befriend(A, Bo);

// ---------- Stage 3: feed ----------
const p1 = await A("POST", "/api/posts", { content: "Hello friends! 👋" });
ok("A posts", p1.status === 201 && p1.id);
ok("B (friend) sees A's post", (await Bo("GET", "/api/feed")).posts.some((p) => p.id === p1.id));
ok("C (stranger) doesn't see it", !(await C("GET", "/api/feed")).posts.some((p) => p.id === p1.id));
ok("C can't like it", (await C("POST", `/api/posts/${p1.id}/like`, {})).status === 404);
ok("C can't read its comments", (await C("GET", `/api/posts/${p1.id}/comments`)).status === 404);
ok("empty post refused", (await A("POST", "/api/posts", { content: "   " })).status === 400);
ok("phone number refused", (await A("POST", "/api/posts", { content: "call me 082 123 4567" })).status === 400);
const feedB = (await Bo("GET", "/api/feed")).posts.find((p) => p.id === p1.id);
ok("post shows no email or birthday", !JSON.stringify(feedB).match(/@example|date_of_birth|password/));
const l1 = await Bo("POST", `/api/posts/${p1.id}/like`, {});
await Bo("POST", `/api/posts/${p1.id}/like`, {});
ok("liking twice still counts once", l1.likes === 1 && (await A("GET", "/api/feed")).posts.find((p) => p.id === p1.id).likes === 1);
ok("unlike", (await Bo("POST", `/api/posts/${p1.id}/unlike`, {})).likes === 0);
ok("B comments", (await Bo("POST", `/api/posts/${p1.id}/comments`, { content: "Hi Amy!" })).status === 201);
const cm = (await A("GET", `/api/posts/${p1.id}/comments`)).comments;
ok("A sees the comment and may delete it (her post)", cm.length === 1 && cm[0].canDelete === true);
ok("B can't delete A's post", (await Bo("POST", `/api/posts/${p1.id}/delete`, {})).status === 403);
ok("A deletes B's comment on her post", (await A("POST", `/api/comments/${cm[0].id}/delete`, {})).status === 200 && (await A("GET", `/api/posts/${p1.id}/comments`)).comments.length === 0);

// Help words: kept private, help shown, admins told
const h = await A("POST", "/api/posts", { content: "sometimes i want to die" });
ok("help words: kept private and help numbers shown", h.held === true && h.numbers.some((n) => n.phone === "116"));
ok("help-word post not in friend's feed", !(await Bo("GET", "/api/feed")).posts.some((p) => /want to die/.test(p.content)));
ok("'skills' and 'therapist' are not help words", (await A("POST", "/api/posts", { content: "learning new skills with my therapist" })).held === undefined);
const hc = await Bo("POST", `/api/posts/${p1.id}/comments`, { content: "my uncle hits me" });
ok("help words in a comment: kept private too", hc.held === true && (await A("GET", `/api/posts/${p1.id}/comments`)).comments.length === 0);

// Unfriend removes from feed
await befriend(C, Bo);
const pc = await C("POST", "/api/posts", { content: "Cleo's post" });
ok("new friend's post appears", (await Bo("GET", "/api/feed")).posts.some((p) => p.id === pc.id));
await Bo("POST", "/api/blocks", { username: C.username });
ok("after block it's gone", !(await Bo("GET", "/api/feed")).posts.some((p) => p.id === pc.id));

// ---------- Stage 4: groups, the safety course, moderators ----------
const PASS = [1, 0, 2, 1, 1];   // the right answers to the course
ok("teens can't create groups", (await A("POST", "/api/groups", { name: "Secret club", description: "A group for secrets" })).status === 403);
ok("a group must say what it's for", (await Admin("POST", "/api/groups", { name: "No purpose" })).status === 400);
const g = await Admin("POST", "/api/groups", { name: `Study ${stamp}`, description: "Homework help for everyone", rules: "Be kind.", theme: "📚", maxMembers: 5 });
ok("admin creates a group", g.status === 201);
const g0 = await A("GET", `/api/groups/${g.id}`);
ok("new group is 'getting ready', not open", g0.open === false && g0.trainedCount === 0 && g0.group.rules === "Be kind.");
ok("can't join a group that isn't open", (await A("POST", `/api/groups/${g.id}/join`, {})).status === 403);
const fail1 = await A("POST", "/api/course", { answers: [0, 1, 0, 0, 0] });
ok("course: 0 of 5 fails", fail1.passed === false && fail1.score === 0);
ok("course: 4 of 5 passes", (await A("POST", "/api/course", { answers: [1, 0, 2, 1, 0] })).passed === true);
ok("course answers aren't sent to the browser", !JSON.stringify(await C("GET", "/api/course")).includes('"answer"'));
ok("untrained person can't be added as moderator", (await Admin("POST", `/api/groups/${g.id}/moderators`, { username: C.username })).status === 400);
ok("admin adds trained A as moderator by username", (await Admin("POST", `/api/groups/${g.id}/moderators`, { username: "@" + A.username })).status === 200);
const g1 = await A("GET", `/api/groups/${g.id}`);
ok("1 trained teen moderator: still not open (needs 2, one adult)", g1.open === false && g1.trainedCount === 1 && g1.isModerator);
await Admin("POST", "/api/course", { answers: PASS });
const g2 = await A("GET", `/api/groups/${g.id}`);
ok("admin passes the course: group opens", g2.open === true && g2.trainedCount === 2);
ok("moderators listed for everyone", g2.moderators.length === 2 && g2.moderators.some((m) => m.adult));
ok("non-member can't post", (await C("POST", `/api/groups/${g.id}/posts`, { content: "hi" })).status === 403);
ok("non-member sees no posts", (await C("GET", `/api/groups/${g.id}`)).posts.length === 0);
await C("POST", `/api/groups/${g.id}/join`, {});
const gp = await C("POST", `/api/groups/${g.id}/posts`, { content: "Anyone done question 4?" });
ok("member posts in the group", gp.status === 201);
ok("moderator sees it", (await A("GET", `/api/groups/${g.id}`)).posts.some((p) => p.id === gp.id));
ok("group posts don't go into the friends feed", !(await C("GET", "/api/feed")).posts.some((p) => p.id === gp.id));
ok("members can't see the member list", (await C("GET", `/api/groups/${g.id}`)).members.length === 0);
ok("member can't ban", (await C("POST", `/api/groups/${g.id}/members/${A.id}`, { action: "ban" })).status === 403);
ok("member can't add moderators", (await C("POST", `/api/groups/${g.id}/moderators`, { username: A.username })).status === 403);
ok("moderator A sees members", (await A("GET", `/api/groups/${g.id}`)).members.length === 3);
ok("moderator edits rules", (await A("POST", `/api/groups/${g.id}/settings`, { description: "Homework help for everyone", rules: "Be kind. No pictures.", maxMembers: 100 })).status === 200
  && (await C("GET", `/api/groups/${g.id}`)).group.rules === "Be kind. No pictures." && (await C("GET", `/api/groups/${g.id}`)).group.max === 5);
ok("moderator hides C's group post", (await A("POST", `/api/posts/${gp.id}/delete`, {})).status === 200);
ok("moderator bans C", (await A("POST", `/api/groups/${g.id}/members/${C.id}`, { action: "ban" })).status === 200);
ok("banned C can't post", (await C("POST", `/api/groups/${g.id}/posts`, { content: "back!" })).status === 403);
ok("banned C can't rejoin", (await C("POST", `/api/groups/${g.id}/join`, {})).status === 403);
ok("banned C sees no posts", (await C("GET", `/api/groups/${g.id}`)).posts.length === 0);
ok("moderator can't ban the admin", (await A("POST", `/api/groups/${g.id}/members/${Admin.id}`, { action: "ban" })).status === 403);
// Member limit (this group: 5 members; moderators don't count)
const extra = [];
for (const n of ["d1", "d2", "d3", "d4", "d5", "d6"]) extra.push(await person(n));
const joins = [];
for (const x of extra) joins.push((await x("POST", `/api/groups/${g.id}/join`, {})).status);
ok("member limit: 5 join, the 6th is told it's full", joins.filter((s) => s === 200).length === 5 && joins[5] === 403);
ok("group shows as full", (await extra[5]("GET", "/api/groups")).groups.find((x) => x.id === g.id).full === true);

// ---------- Stage 5: Resource Centre ----------
const pub = await browser()("GET", "/api/resources");
ok("resources readable without logging in", pub.status === 200 && pub.categories.some((c) => c.resources.some((r) => /116/.test(r.title))));
ok("teens can't edit resources", (await A("GET", "/api/admin/resources")).status === 403);
const all = await Admin("GET", "/api/admin/resources");
const draft = await Admin("POST", "/api/admin/resources", { categoryId: all.categories[0].id, title: `Draft ${stamp}`, published: false });
ok("admin adds an unpublished resource", draft.status === 201);
ok("unpublished resource is hidden", !JSON.stringify(await browser()("GET", "/api/resources")).includes(`Draft ${stamp}`));
await Admin("POST", `/api/admin/resources/${draft.id}`, { categoryId: all.categories[0].id, title: `Draft ${stamp}`, published: true });
ok("after publishing it shows", JSON.stringify(await browser()("GET", "/api/resources")).includes(`Draft ${stamp}`));
ok("http (not https) links refused", (await Admin("POST", "/api/admin/resources", { categoryId: all.categories[0].id, title: "x", url: "javascript:alert(1)" })).status === 400);

// ---------- Stage 6: reports ----------
const bad = await Bo("POST", "/api/posts", { content: "everyone in grade 9 is stupid" });
ok("A reports B's post", (await A("POST", "/api/reports", { targetType: "POST", targetId: bad.id, reason: "Bullying or being mean" })).status === 201);
ok("can't report a post you can't see", (await C("POST", "/api/reports", { targetType: "POST", targetId: bad.id, reason: "Spam or a scam" })).status === 404);
ok("made-up reason refused", (await A("POST", "/api/reports", { targetType: "POST", targetId: bad.id, reason: "lol" })).status === 400);
ok("teens can't see the queue", (await A("GET", "/api/admin/reports")).status === 403);
const q = await Admin("GET", "/api/admin/reports");
ok("HELP reports are first in the queue", q.reports[0].help === true);
ok("HELP reports don't name a reporter", q.reports.filter((r) => r.help).every((r) => r.reporter === null));
const rep = q.reports.find((r) => r.type === "POST" && r.targetId === bad.id);
ok("queue shows the reported text", rep && /stupid/.test(rep.target.preview));
await Admin("POST", `/api/admin/reports/${rep.id}`, { action: "hide" });
ok("admin hides it: gone from feeds", !(await A("GET", "/api/feed")).posts.some((p) => p.id === bad.id));
const rep2 = await A("POST", "/api/reports", { targetType: "USER", targetId: Bo.id, reason: "Makes me feel unsafe" });
const q2 = (await Admin("GET", "/api/admin/reports")).reports.find((r) => r.type === "USER" && r.targetId === Bo.id);
await Admin("POST", `/api/admin/reports/${q2.id}`, { action: "suspend" });
ok("admin pauses B: B can't post", (await Bo("POST", "/api/posts", { content: "hi" })).status === 400);
ok("paused B can't like", (await Bo("POST", `/api/posts/${p1.id}/like`, {})).status === 403);
ok("paused B can still read help and report", (await Bo("GET", "/api/resources")).status === 200 && (await Bo("POST", "/api/reports", { targetType: "POST", targetId: p1.id, reason: "Spam or a scam" })).status === 201);
ok("paused B's old posts leave friends' feeds", !(await A("GET", "/api/feed")).posts.some((p) => p.author.username === Bo.username));
ok("unknown admin action refused", (await Admin("POST", `/api/admin/reports/${(await Admin("GET", "/api/admin/reports")).reports[0].id}`, { action: "nonsense" })).status === 400);
await Admin("POST", `/api/admin/users/${Bo.id}/unsuspend`, {});
ok("un-paused B can post again", (await Bo("POST", "/api/posts", { content: "I'm back, sorry" })).status === 201);
const helpRep = (await Admin("GET", "/api/admin/reports")).reports.find((r) => r.help && r.type === "POST");
await Admin("POST", `/api/admin/reports/${helpRep.id}`, { action: "done" });
ok("help report closed after check-in", !(await Admin("GET", "/api/admin/reports")).reports.some((r) => r.id === helpRep.id));

// ---------- Stage 7: demo data ----------
ok("teens can't add demo data", (await A("POST", "/api/admin/demo", { action: "add" })).status === 403);
ok("admin adds demo data", (await Admin("POST", "/api/admin/demo", { action: "add" })).status === 201);
ok("adding twice refused", (await Admin("POST", "/api/admin/demo", { action: "add" })).status === 409);
ok("admin's feed now has demo posts", (await Admin("GET", "/api/feed")).posts.filter((p) => p.author.username.startsWith("demo_")).length === 4);
ok("demo groups exist", (await Admin("GET", "/api/groups")).groups.filter((x) => ["Study buddies", "Football fans", "Art corner"].includes(x.name)).length === 3);
ok("nobody can log in as a demo teen", (await browser()("POST", "/api/login", { email: "lerato@demo.teensafe.test", password: "password" })).status === 401);
await Admin("POST", "/api/admin/demo", { action: "remove" });
ok("remove: demo posts and groups gone",
  !(await Admin("GET", "/api/feed")).posts.some((p) => p.author.username.startsWith("demo_"))
  && !(await Admin("GET", "/api/groups")).groups.some((x) => x.name === "Art corner")
  && (await Admin("GET", "/api/groups")).groups.some((x) => x.name === `Study ${stamp}`));

console.log(`\n${pass} passed, ${fail} failed`);
