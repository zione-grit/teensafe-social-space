// Stage 6 and 7 for admins: the reports queue, paused accounts, the Resource Centre editor, demo data.

async function adminScreen(message = "") {
  if (me.role !== "ADMIN") { location.hash = "home"; return; }
  const [{ reports, suspended }, res] = await Promise.all([api("GET", "/api/admin/reports"), api("GET", "/api/admin/resources")]);
  const catName = Object.fromEntries(res.categories.map((c) => [c.id, c.name]));
  screen.innerHTML = `
    <h1>Admin</h1>
    <p class="ok" id="adminMsg" aria-live="polite">${esc(message)}</p>

    <div class="card">
      <h2>Reports to check (${reports.length})</h2>
      ${reports.map((r) => `
        <div class="report ${r.help ? "help" : r.ai ? "ai" : ""}" data-report="${r.id}">
          <p>${r.help ? `<b>💜 Needs a kind check-in.</b> ${esc(r.reason.replace(/^HELP: /, ""))}`
            : r.ai ? `<b>🤖 ${esc(r.reason)}</b>`
            : `<b>${esc(r.type.toLowerCase())}</b> reported by @${esc(r.reporter)}: ${esc(r.reason)}`}
            <span class="muted small"> · ${timeAgo(r.createdAt)}</span></p>
          ${r.target ? `
            <blockquote>${r.target.owner ? `${esc(r.target.owner.avatar)} <b>@${esc(r.target.owner.username)}</b>${r.target.ownerStatus === "SUSPENDED" ? " (paused)" : ""}<br>` : ""}${esc(r.target.preview)}
              ${r.target.status === "HIDDEN" ? `<span class="muted small"> (hidden)</span>` : ""}</blockquote>
            ${r.target.postId ? `<p><a href="#post/${r.target.postId}">Open it, with its comments ↗</a>${r.target.groupId ? ` · <a href="#group/${r.target.groupId}">Open the group ↗</a>` : ""}</p>`
              : r.target.groupId ? `<p><a href="#group/${r.target.groupId}">Open the group ↗</a></p>` : ""}`
            : `<p class="muted small">This was deleted.</p>`}
          <div class="row">
            ${r.help ? `${btn("Checked in, done", "done", r.id)} ${btn("Fine to show", "restore", r.id, "soft")}`
              : `${["POST", "COMMENT"].includes(r.type) && r.target?.status !== "HIDDEN" ? btn("Hide it", "hide", r.id, "danger") : ""}
                 ${["POST", "COMMENT"].includes(r.type) && r.target?.status === "HIDDEN" ? btn("Fine to show", "restore", r.id, "soft") : ""}
                 ${r.target?.owner && r.target.ownerStatus !== "SUSPENDED" ? btn("Pause account", "suspend", r.id, "danger") : ""}
                 ${btn("Done", "done", r.id)} ${btn("Dismiss", "dismiss", r.id, "soft")}`}
          </div>
        </div>`).join("") || `<p class="muted">Nothing to check. 🎉</p>`}
    </div>

    ${suspended.length ? `<div class="card"><h2>Paused accounts</h2><p class="muted small">They can read and get help, but not post, comment, like or add friends.</p>
      <ul class="people">${suspended.map((u) => personRow(u, btn("Un-pause", "unsuspend", u.id, "soft"))).join("")}</ul></div>` : ""}

    ${resetCard()}

    <div class="card">
      <h2>Resource Centre</h2>
      <ul class="people">${res.resources.map((r) => `
        <li class="person"><span class="who"><b>${esc(r.title)}</b><span class="muted small">${esc(catName[r.categoryId] || "")} · ${r.published ? "Published" : "Not published"}</span></span>
          <span class="actions">${btn("Edit", "edit-resource", r.id, "soft")}</span></li>`).join("")}</ul>
      <form id="resourceForm" class="resource-form">
        <h2 id="resourceTitle">Add a resource</h2>
        <input type="hidden" name="id">
        <label>Category <select name="categoryId" required>${res.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join("")}</select></label>
        <label>Title <input name="title" maxlength="120" required></label>
        <label>Short summary <input name="summary" maxlength="300"></label>
        <label>More detail <textarea name="content" maxlength="3000" rows="3"></textarea></label>
        <label>Website (optional, https://) <input name="url" maxlength="300" type="url" pattern="https://.*"></label>
        <label class="choice"><input type="checkbox" name="published" value="yes"> Published (young people can see it)</label>
        <p class="error" id="resourceError"></p>
        <button>Save</button> <button type="reset" class="small-btn soft" id="resourceReset">Clear</button>
      </form>
      <form id="categoryForm" class="row">
        <input name="name" maxlength="60" placeholder="New category name" required>
        <button class="small-btn">Add category</button>
      </form>
    </div>

    <div class="card">
      <h2>Demo data</h2>
      <p class="muted small">Adds 4 made-up teens (they become your friends), 3 groups, posts, comments and likes, so there's something to show. Nobody can log in as them.</p>
      <div class="row">${btn("Add demo data", "demo-add", "")} ${btn("Remove demo data", "demo-remove", "", "soft")}</div>
    </div>`;

  // Report, pause and demo buttons
  screen.onclick = async (e) => {
    const b = e.target.closest("button[data-action]");
    if (!b) return;
    const { action, value } = b.dataset;
    try {
      if (["hide", "restore", "suspend", "done", "dismiss"].includes(action)) {
        if (action === "suspend" && !confirm("Pause this account? They'll still be able to read and get help.")) return;
        await api("POST", `/api/admin/reports/${value}`, { action });
        return adminScreen({ hide: "Hidden.", restore: "It's showing again.", suspend: "Account paused.", done: "Done.", dismiss: "Dismissed." }[action]);
      }
      if (action === "unsuspend") { await api("POST", `/api/admin/users/${value}/unsuspend`, {}); return adminScreen("Account un-paused."); }
      if (action === "demo-add" || action === "demo-remove") {
        if (action === "demo-remove" && !confirm("Remove all demo people, their posts and the demo groups?")) return;
        const r = await api("POST", "/api/admin/demo", { action: action === "demo-add" ? "add" : "remove" });
        return adminScreen(r.message);
      }
      if (action === "edit-resource") {
        const r = res.resources.find((x) => x.id === Number(value));
        const f = document.getElementById("resourceForm");
        f.id.value = r.id; f.categoryId.value = r.categoryId; f.title.value = r.title; f.summary.value = r.summary;
        f.content.value = r.content; f.url.value = r.url; f.published.checked = r.published;
        document.getElementById("resourceTitle").textContent = "Edit: " + r.title;
        f.scrollIntoView({ behavior: "smooth" });
      }
    } catch (err) { document.getElementById("adminMsg").textContent = err.message; }
  };

  wireResetCard();
  const rf = document.getElementById("resourceForm");
  rf.onsubmit = async (e) => {
    e.preventDefault();
    const d = formData(rf);
    try {
      await api("POST", d.id ? `/api/admin/resources/${d.id}` : "/api/admin/resources", { ...d, published: rf.published.checked });
      adminScreen("Resource saved.");
    } catch (err) { document.getElementById("resourceError").textContent = err.message; }
  };
  rf.onreset = () => { document.getElementById("resourceTitle").textContent = "Add a resource"; setTimeout(() => (rf.id.value = "")); };
  document.getElementById("categoryForm").onsubmit = async (e) => {
    e.preventDefault();
    try { await api("POST", "/api/admin/resources/categories", formData(e.target)); adminScreen("Category added."); }
    catch (err) { document.getElementById("adminMsg").textContent = err.message; }
  };
}
