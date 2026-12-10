// Stage 2 tests: friends, requests, block. Start the server with an empty database, then:
// node tests/stage2.test.mjs http://localhost:3000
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
const person = async (name) => {
  const b = browser();
  const r = await b("POST", "/api/signup", { username: `${name}_${stamp}`, email: `${name}${stamp}@example.test`, password: "password-123", displayName: name, dateOfBirth: dob(15) });
  if (r.status !== 201) throw new Error("signup failed: " + JSON.stringify(r));
  b.username = `${name}_${stamp}`;
  return b;
};
const A = await person("amy"), Bo = await person("bo"), C = await person("cleo");

// Search
const s1 = await A("GET", `/api/users/search?q=bo_${stamp}`);
ok("A finds B by username", s1.users?.length === 1 && s1.users[0].connection === "none");
ok("search shows no email or birthday", !JSON.stringify(s1).match(/@example|date|password/i));
ok("search needs 2 letters", (await A("GET", "/api/users/search?q=b")).users.length === 0);
ok("search can't find yourself", (await A("GET", `/api/users/search?q=amy_${stamp}`)).users.length === 0);

// Request, duplicates, accept
ok("A sends B a request", (await A("POST", "/api/friends/request", { username: Bo.username })).status === 201);
ok("A can't send it twice", (await A("POST", "/api/friends/request", { username: Bo.username })).status === 409);
const back = await Bo("POST", "/api/friends/request", { username: A.username });
ok("B sending back is told to accept instead", back.status === 409 && /Accept/.test(back.error));
ok("A can't friend herself", (await A("POST", "/api/friends/request", { username: A.username })).status === 404);
ok("search now says 'sent'", (await A("GET", `/api/users/search?q=bo_${stamp}`)).users[0].connection === "sent");

const fb = await Bo("GET", "/api/friends");
ok("B sees the request from A", fb.incoming.length === 1 && fb.incoming[0].from.username === A.username);
const rid = fb.incoming[0].requestId;
ok("C can't accept a request meant for B", (await C("POST", `/api/friends/requests/${rid}/accept`, {})).status === 404);
ok("A (the sender) can't accept her own request", (await A("POST", `/api/friends/requests/${rid}/accept`, {})).status === 404);
ok("B accepts", (await Bo("POST", `/api/friends/requests/${rid}/accept`, {})).status === 200);
const fa = await A("GET", "/api/friends");
ok("A and B are friends, nothing pending", fa.friends.length === 1 && fa.friends[0].username === Bo.username && fa.outgoing.length === 0);
ok("accepting again does nothing", (await Bo("POST", `/api/friends/requests/${rid}/accept`, {})).status === 404);
ok("already friends: new request refused", (await A("POST", "/api/friends/request", { username: Bo.username })).status === 409);

// Decline and cancel
await C("POST", "/api/friends/request", { username: A.username });
const rc = (await A("GET", "/api/friends")).incoming[0].requestId;
ok("A declines C", (await A("POST", `/api/friends/requests/${rc}/decline`, {})).status === 200 && (await A("GET", "/api/friends")).incoming.length === 0);
await C("POST", "/api/friends/request", { username: Bo.username });
const rc2 = (await C("GET", "/api/friends")).outgoing[0].requestId;
ok("C cancels her request to B", (await C("POST", `/api/friends/requests/${rc2}/cancel`, {})).status === 200 && (await Bo("GET", "/api/friends")).incoming.length === 0);

// Block
ok("B blocks A", (await Bo("POST", "/api/blocks", { username: A.username })).status === 200);
ok("block ends the friendship", (await A("GET", "/api/friends")).friends.length === 0);
ok("A can't find B in search", (await A("GET", `/api/users/search?q=bo_${stamp}`)).users.length === 0);
ok("A can't open B's profile", (await A("GET", `/api/users/${Bo.username}`)).status === 404);
ok("A can't send B a request", (await A("POST", "/api/friends/request", { username: Bo.username })).status === 404);
ok("B sees A in her blocked list", (await Bo("GET", "/api/friends")).blocked[0]?.username === A.username);
ok("B unblocks A: findable again, not friends", (await Bo("POST", "/api/blocks/remove", { username: A.username })).status === 200
  && (await A("GET", `/api/users/search?q=bo_${stamp}`)).users[0]?.connection === "none");

// Must be logged in
ok("logged out: friends list refused", (await browser()("GET", "/api/friends")).status === 401);

console.log(`\n${pass} passed, ${fail} failed`);
