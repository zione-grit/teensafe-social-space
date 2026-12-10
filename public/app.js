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

function comingSoon(name, stage) {
  screen.innerHTML = `<h1>${esc(name)}</h1><p class="muted">Coming in Stage ${stage}.</p>`;
}

// ---------- Which screen? ----------
async function route() {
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
  if (page === "friends") return comingSoon("Friends", 2);
  if (page === "groups") return comingSoon("Groups", 4);
  return homeScreen();
}

window.addEventListener("hashchange", route);
route();
