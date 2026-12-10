// TeenSafe app: draws each screen and talks to the server.
// Screens are picked by the part after # in the address: #login, #signup, #home, #profile…

const screen = document.getElementById("screen");
let me = null;       // the logged-in person, or null
let avatars = [];

// Turn any text into safe text before putting it on the page, so nobody can sneak code in.
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Talk to the server. Throws an error with the server's message if something went wrong.
async function api(method, path, body) {
  const res = await fetch(path, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || "Something went wrong."), { status: res.status });
  return data;
}

// Read a form's fields into an object: { username: "...", password: "..." }
const formData = (form) => Object.fromEntries(new FormData(form).entries());

// ---------- Screens ----------

function loginScreen() {
  screen.innerHTML = `
    <h1>Welcome to TeenSafe</h1>
    <p class="muted">A safer place to share with your friends.</p>
    <form id="form" class="card">
      <label>Email <input name="email" type="email" autocomplete="email" required></label>
      <label>Password <input name="password" type="password" autocomplete="current-password" required></label>
      <p class="error" id="error" aria-live="polite"></p>
      <button>Log in</button>
    </form>
    <p>New here? <a href="#signup">Create an account</a></p>`;
  document.getElementById("form").onsubmit = async (e) => {
    e.preventDefault();
    try { ({ me } = await api("POST", "/api/login", formData(e.target))); location.hash = "home"; route(); }
    catch (err) { document.getElementById("error").textContent = err.message; }
  };
}

function signupScreen() {
  screen.innerHTML = `
    <h1>Create your account</h1>
    <form id="form" class="card">
      <label>Username <span class="muted small">(your friends find you by this; not your real name)</span>
        <input name="username" autocomplete="username" required minlength="3" maxlength="20" pattern="[A-Za-z0-9_.]+"></label>
      <label>Display name <span class="muted small">(what people see; a nickname is fine)</span>
        <input name="displayName" required maxlength="40"></label>
      <label>Email <span class="muted small">(private: nobody else sees it)</span>
        <input name="email" type="email" autocomplete="email" required></label>
      <label>Password <span class="muted small">(at least 8 characters)</span>
        <input name="password" type="password" autocomplete="new-password" required minlength="8"></label>
      <label>Date of birth <span class="muted small">(private: only to check you're 13 to 19)</span>
        <input name="dateOfBirth" type="date" required></label>
      <p class="error" id="error" aria-live="polite"></p>
      <button>Create account</button>
    </form>
    <p>Already have an account? <a href="#login">Log in</a></p>`;
  document.getElementById("form").onsubmit = async (e) => {
    e.preventDefault();
    try { ({ me } = await api("POST", "/api/signup", formData(e.target))); location.hash = "profile"; route(); }
    catch (err) { document.getElementById("error").textContent = err.message; }
  };
}

function homeScreen() {
  screen.innerHTML = `
    <h1>Hi ${esc(me.avatar)} ${esc(me.displayName)}</h1>
    ${me.status === "SUSPENDED" ? `<p class="card warn">Your account is paused. You can still read the Help page.</p>` : ""}
    <div class="card">
      <h2>Your friends feed</h2>
      <p class="muted">Coming in Stage 3: posts from you and your friends only. Never from strangers.</p>
    </div>`;
}

function profileScreen() {
  screen.innerHTML = `
    <h1>Me</h1>
    <form id="form" class="card">
      <p class="big-avatar">${esc(me.avatar)}</p>
      <fieldset class="avatars"><legend>Pick an avatar</legend>
        ${avatars.map((a) => `<label><input type="radio" name="avatar" value="${esc(a)}" ${a === me.avatar ? "checked" : ""}><span>${esc(a)}</span></label>`).join("")}
      </fieldset>
      <label>Display name <input name="displayName" value="${esc(me.displayName)}" maxlength="40" required></label>
      <label>Bio <textarea name="bio" maxlength="160" rows="2" placeholder="Something about you (no school, address or phone number)">${esc(me.bio)}</textarea></label>
      <p class="muted small">Username: <b>@${esc(me.username)}</b> · Email (private): ${esc(me.email)}${me.role === "ADMIN" ? " · <b>Admin</b>" : ""}</p>
      <p class="ok" id="saved" aria-live="polite"></p>
      <button>Save</button>
    </form>
    <button class="link" id="logout">Log out</button>`;
  document.getElementById("form").onsubmit = async (e) => {
    e.preventDefault();
    try { ({ me } = await api("POST", "/api/me", formData(e.target))); profileScreen(); document.getElementById("saved").textContent = "Saved ✓"; }
    catch (err) { document.getElementById("saved").textContent = err.message; }
  };
  document.getElementById("logout").onclick = async () => { await api("POST", "/api/logout", {}); me = null; location.hash = "login"; route(); };
}

function helpScreen() {
  screen.innerHTML = `
    <h1>Get help</h1>
    <div class="card help-now">
      <h2>Get help now</h2>
      <a class="call" href="tel:116">📞 Childline <b>116</b><span>Free, 24 hours, for anyone under 18</span></a>
      <a class="call" href="tel:10111">🚓 Police emergency <b>10111</b><span>If you're in danger right now</span></a>
    </div>
    <p class="muted">More help, guides and trusted websites are coming in Stage 5 (the Resource Centre).</p>`;
}

// ---------- Stage 2: Friends ----------
// One person's row: avatar, name, @username, and buttons on the right.
const personRow = (u, buttons) => `
  <li class="person">
    <span class="avatar">${esc(u.avatar)}</span>
    <span class="who"><b>${esc(u.displayName)}</b><span class="muted small">@${esc(u.username)}</span></span>
    <span class="actions">${buttons}</span>
  </li>`;
const btn = (label, action, value, cls = "") => `<button class="small-btn ${cls}" data-action="${action}" data-value="${esc(value)}">${esc(label)}</button>`;

async function friendsScreen(message = "") {
  const data = await api("GET", "/api/friends");
  screen.innerHTML = `
    <h1>Friends</h1>
    <div class="card">
      <label>Find a friend by username <input id="search" placeholder="Type at least 2 letters" autocomplete="off"></label>
      <ul class="people" id="results"></ul>
      <p class="muted small">Only add people you know in real life.</p>
    </div>
    <p class="ok" id="msg" aria-live="polite">${esc(message)}</p>
    ${data.incoming.length ? `<div class="card"><h2>Requests for you</h2><ul class="people">
      ${data.incoming.map((r) => personRow(r.from, btn("Accept", "accept", r.requestId) + btn("Decline", "decline", r.requestId, "soft"))).join("")}</ul></div>` : ""}
    <div class="card"><h2>Your friends (${data.friends.length})</h2>
      ${data.friends.length ? `<ul class="people">${data.friends.map((u) => personRow(u, btn("Unfriend", "unfriend", u.username, "soft") + btn("Block", "block", u.username, "danger"))).join("")}</ul>`
        : `<p class="muted">No friends yet. Search for someone you know above.</p>`}
    </div>
    ${data.outgoing.length ? `<div class="card"><h2>Waiting for an answer</h2><ul class="people">
      ${data.outgoing.map((r) => personRow(r.to, btn("Cancel", "cancel", r.requestId, "soft"))).join("")}</ul></div>` : ""}
    ${data.blocked.length ? `<div class="card"><h2>People you blocked</h2><p class="muted small">They can't find you or send you requests.</p><ul class="people">
      ${data.blocked.map((u) => personRow(u, btn("Unblock", "unblock", u.username, "soft"))).join("")}</ul></div>` : ""}`;

  // Search as you type (waits a moment after the last key, so we don't ask the server on every letter)
  let timer;
  document.getElementById("search").oninput = (e) => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      const { users } = await api("GET", "/api/users/search?q=" + encodeURIComponent(e.target.value));
      const label = { friend: `<span class="muted small">Friends ✓</span>`, sent: `<span class="muted small">Requested</span>`, received: `<span class="muted small">Sent you a request</span>` };
      document.getElementById("results").innerHTML = users.map((u) => personRow(u, label[u.connection] || btn("Add friend", "add", u.username))).join("")
        || (e.target.value.length >= 2 ? `<li class="muted small">No one found.</li>` : "");
    }, 300);
  };

  // One click handler for every button on this screen
  screen.onclick = async (e) => {
    const b = e.target.closest("button[data-action]");
    if (!b) return;
    const { action, value } = b.dataset;
    if (action === "block" && !confirm(`Block @${value}? You'll stop being friends, and they won't be able to find you.`)) return;
    if (action === "unfriend" && !confirm(`Unfriend @${value}?`)) return;
    b.disabled = true;
    const done = {
      add: ["POST", "/api/friends/request", { username: value }, "Request sent ✓"],
      accept: ["POST", `/api/friends/requests/${value}/accept`, {}, "You're now friends ✓"],
      decline: ["POST", `/api/friends/requests/${value}/decline`, {}, "Request declined"],
      cancel: ["POST", `/api/friends/requests/${value}/cancel`, {}, "Request cancelled"],
      unfriend: ["POST", "/api/friends/remove", { username: value }, "Unfriended"],
      block: ["POST", "/api/blocks", { username: value }, "Blocked"],
      unblock: ["POST", "/api/blocks/remove", { username: value }, "Unblocked"],
    }[action];
    try { await api(done[0], done[1], done[2]); friendsScreen(done[3]); }
    catch (err) { document.getElementById("msg").textContent = err.message; b.disabled = false; }
  };
}

function comingSoon(name, stage) {
  screen.innerHTML = `<h1>${esc(name)}</h1><p class="muted">Coming in Stage ${stage}.</p>`;
}

// ---------- Which screen? ----------
async function route() {
  screen.onclick = null; // each screen sets its own click handler
  const page = location.hash.slice(1) || "home";
  if (me === null) {
    try { ({ me, avatars } = await api("GET", "/api/me")); } catch { me = null; }
  }
  document.getElementById("tabs").hidden = !me;
  document.querySelectorAll("#tabs a").forEach((a) => a.classList.toggle("on", a.getAttribute("href") === "#" + page));
  if (page === "help") return helpScreen();
  if (!me) return page === "signup" ? signupScreen() : loginScreen();
  if (!avatars.length) ({ avatars } = await api("GET", "/api/me"));
  if (page === "profile") return profileScreen();
  if (page === "friends") return friendsScreen();
  if (page === "groups") return comingSoon("Groups", 4);
  return homeScreen();
}

window.addEventListener("hashchange", route);
route();
