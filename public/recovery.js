// Getting back into your account: "Forgot password?", the "choose a new password" page,
// and the admin card that makes a reset link for someone who can't use email.

function forgotScreen() {
  screen.innerHTML = `
    <h1>Forgot your password?</h1>
    <p class="muted">Type the email you signed up with. We'll send you a link to choose a new password.</p>
    <form id="form" class="card">
      <label>Email <input name="email" type="email" autocomplete="email" required></label>
      <p class="error" id="error" aria-live="polite"></p>
      <button>Send me a link</button>
    </form>
    <div id="answer" aria-live="polite"></div>
    <p class="muted small">No access to your email? Ask a GRIT admin. They can give you a link in person.</p>
    <p><a href="#login">← Back to log in</a></p>`;
  const form = document.getElementById("form");
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await api("POST", "/api/password/forgot", formData(form));
      form.hidden = true;
      document.getElementById("answer").innerHTML = `<div class="card ${r.sent ? "ok-card" : "warn-card"}"><p>${esc(r.message)}</p></div>`;
    } catch (err) { document.getElementById("error").textContent = err.message; }
  };
}

function resetScreen(token) {
  screen.innerHTML = `
    <h1>Choose a new password</h1>
    <form id="form" class="card">
      <label>New password <span class="muted small">(at least 8 characters)</span>
        <input name="password" type="password" autocomplete="new-password" required minlength="8"></label>
      <label>Type it again <input name="password2" type="password" autocomplete="new-password" required minlength="8"></label>
      <p class="error" id="error" aria-live="polite"></p>
      <button>Save new password</button>
    </form>
    <p class="muted small">You'll be logged out on all your devices, in case someone else got into your account.</p>`;
  const form = document.getElementById("form");
  form.onsubmit = async (e) => {
    e.preventDefault();
    const { password, password2 } = formData(form);
    if (password !== password2) { document.getElementById("error").textContent = "The two passwords don't match."; return; }
    try {
      const r = await api("POST", "/api/password/reset", { token, password });
      me = null;
      go("login", { message: r.message });   // the link leaves the address bar
    } catch (err) { document.getElementById("error").textContent = err.message; }
  };
}

// Admin page card
const resetCard = () => `
  <div class="card">
    <h2>Help someone get back in</h2>
    <p class="muted small">For a teen who forgot their password and can't use email. Only do this when you're sure it's them (in person or on a call). You never see or choose their password.</p>
    <form id="resetForm" class="row">
      <input name="username" placeholder="Their username" required autocomplete="off" style="flex:1;min-width:160px;margin:0">
      <button class="small-btn">Make a reset link</button>
    </form>
    <div id="resetLink" aria-live="polite"></div>
  </div>`;

function wireResetCard() {
  const f = document.getElementById("resetForm");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const out = document.getElementById("resetLink");
    try {
      const r = await api("POST", "/api/admin/password-reset", formData(f));
      const link = `${location.origin}/#reset/${r.token}`;
      out.innerHTML = `
        <p class="ok">Link for @${esc(r.username)} ✓</p>
        <input readonly value="${esc(link)}" id="linkBox">
        <div class="row" style="margin-top:8px"><button type="button" class="small-btn" id="copyLink">Copy link</button></div>
        <p class="muted small">Give it only to them. It works once, for ${r.hours} hours. When they use it, they're logged out everywhere else.</p>`;
      document.getElementById("copyLink").onclick = async () => {
        try { await navigator.clipboard.writeText(link); document.getElementById("copyLink").textContent = "Copied ✓"; }
        catch { document.getElementById("linkBox").select(); }
      };
      f.reset();
    } catch (err) { out.innerHTML = `<p class="error">${esc(err.message)}</p>`; }
  };
}
