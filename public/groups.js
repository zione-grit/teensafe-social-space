// Stage 4: groups. The list of groups, one group's page, and moderator tools.

async function groupsScreen() {
  const { groups, canCreate } = await api("GET", "/api/groups");
  screen.innerHTML = `
    <h1>Groups</h1>
    ${groups.map((g) => `
      <a class="card group-row" href="#group/${g.id}">
        <span class="avatar">${esc(g.theme || "👥")}</span>
        <span class="who"><b>${esc(g.name)}</b><span class="muted small">${esc(g.description)}</span>
          <span class="muted small">${g.members} member${g.members === 1 ? "" : "s"}${g.myRole ? ` · You're a ${g.myRole === "MODERATOR" ? "moderator" : "member"}` : ""}</span></span>
      </a>`).join("") || `<p class="muted">No groups yet.</p>`}
    ${canCreate ? `
      <form class="card" id="newGroup">
        <h2>New group (admins)</h2>
        <label>Name <input name="name" maxlength="60" required></label>
        <label>What it's for <input name="description" maxlength="300"></label>
        <label>Emoji <input name="theme" maxlength="8" placeholder="📚"></label>
        <p class="error" id="groupError"></p>
        <button>Create group</button>
      </form>` : ""}`;
  const form = document.getElementById("newGroup");
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    try { const { id } = await api("POST", "/api/groups", formData(form)); location.hash = "group/" + id; }
    catch (err) { document.getElementById("groupError").textContent = err.message; }
  };
}

async function groupScreen(id) {
  const reload = () => groupScreen(id);
  const g = await api("GET", `/api/groups/${id}`);
  const member = !!g.myRole;
  screen.innerHTML = `
    <p><a href="#groups">← Groups</a></p>
    <div class="card">
      <h1>${esc(g.group.theme)} ${esc(g.group.name)}</h1>
      <p class="muted">${esc(g.group.description)}</p>
      ${g.banned ? `<p class="warn">A moderator removed you from this group.</p>`
        : member ? `<p class="muted small">You're a ${g.myRole === "MODERATOR" ? "moderator" : "member"}.</p><button class="small-btn soft" data-group="leave">Leave group</button>`
        : `<button data-group="join">Join group</button>`}
      <button class="link small" data-group="report">Report this group</button>
    </div>
    ${member && me.status !== "SUSPENDED" ? postBox("Share something with the group") : ""}
    ${member || g.isAdmin ? (g.posts.map(postCard).join("") || `<p class="muted">No posts yet.</p>`) : `<p class="muted">Join to see and share posts.</p>`}
    ${g.isModerator ? `
      <div class="card">
        <h2>Members (moderator view)</h2>
        <ul class="people">${g.members.map((u) => personRow(u, u.id === me.id ? `<span class="muted small">You</span>` :
          `<span class="muted small">${u.status === "BANNED" ? "Removed" : u.role === "MODERATOR" ? "Moderator" : ""}</span>
           ${u.status === "BANNED" ? btn("Let back in", "unban", u.id, "soft") : btn("Remove", "ban", u.id, "danger")}
           ${g.isAdmin && u.status === "ACTIVE" ? (u.role === "MODERATOR" ? btn("Make member", "member", u.id, "soft") : btn("Make moderator", "moderator", u.id, "soft")) : ""}`)).join("")}</ul>
      </div>` : ""}`;
  wireComposer(`/api/groups/${id}/posts`, reload);
  screen.onclick = async (e) => {
    const g2 = e.target.closest("[data-group]");
    if (g2) {
      const what = g2.dataset.group;
      if (what === "report") return openReport("GROUP", id, "this group");
      if (what === "leave" && !confirm("Leave this group?")) return;
      try { await api("POST", `/api/groups/${id}/${what}`, {}); reload(); } catch (err) { alert(err.message); }
      return;
    }
    const m = e.target.closest("button[data-action]");
    if (m) {
      if (m.dataset.action === "ban" && !confirm("Remove this person from the group? They won't be able to rejoin unless a moderator lets them back in.")) return;
      try { await api("POST", `/api/groups/${id}/members/${m.dataset.value}`, { action: m.dataset.action }); reload(); } catch (err) { alert(err.message); }
      return;
    }
    postClicks(e, reload);
  };
}
