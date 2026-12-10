// Stage 4: groups. The list of groups, one group's page, and moderator tools.

// "Getting ready · 1 of 2 moderators trained" or "Open · 12 of 25 members"
const groupStatus = (g) => !g.open
  ? `<span class="badge wait">Getting ready · ${g.trainedCount} of ${g.needed} moderators trained</span>`
  : g.full ? `<span class="badge full">Full · ${g.members} of ${g.max}</span>` : `<span class="badge open">Open · ${g.members} of ${g.max} members</span>`;

async function groupsScreen() {
  const { groups, canCreate } = await api("GET", "/api/groups");
  screen.innerHTML = `
    <h1>Groups</h1>
    ${groups.map((g) => `
      <a class="card group-row" href="#group/${g.id}">
        <span class="avatar">${esc(g.theme || "👥")}</span>
        <span class="who"><b>${esc(g.name)}</b><span class="muted small">${esc(g.description)}</span>
          <span>${groupStatus(g)}${g.myRole ? ` <span class="muted small">· You're a ${g.myRole === "MODERATOR" ? "moderator" : "member"}</span>` : ""}</span></span>
      </a>`).join("") || `<p class="muted">No groups yet.</p>`}
    ${canCreate ? `
      <form class="card" id="newGroup">
        <h2>New group (admins)</h2>
        <label>Name <input name="name" maxlength="60" required></label>
        <label>What it's for <span class="muted small">(required: people see this before they join)</span>
          <textarea name="description" maxlength="300" rows="2" minlength="10" required placeholder="For example: help each other with homework and tests"></textarea></label>
        <label>Group rules <textarea name="rules" maxlength="1000" rows="3" placeholder="For example: Be kind. No sharing other people's pictures. Report anything that worries you."></textarea></label>
        <div class="row">
          <label class="grow">Emoji <input name="theme" maxlength="8" placeholder="📚"></label>
          <label class="grow">Member limit <input name="maxMembers" type="number" min="5" max="200" value="25"></label>
        </div>
        <p class="muted small">The group opens when 2 moderators who passed the safety course look after it, at least one of them an adult mentor or admin. You're its first moderator.</p>
        <p class="error" id="groupError"></p>
        <button>Create group</button>
      </form>` : ""}`;
  const form = document.getElementById("newGroup");
  if (form) form.onsubmit = async (e) => {
    e.preventDefault();
    try { const { id } = await api("POST", "/api/groups", formData(form)); go("group/" + id); }
    catch (err) { document.getElementById("groupError").textContent = err.message; }
  };
}

async function groupScreen(id, message = "") {
  const reload = (msg) => groupScreen(id, typeof msg === "string" ? msg : "");
  const g = await api("GET", `/api/groups/${id}`);
  const member = !!g.myRole;
  const status = { open: g.open, trainedCount: g.trainedCount, needed: g.needed, full: g.full, members: g.membersCount, max: g.group.max };
  screen.innerHTML = `
    <p><a href="#groups">← Groups</a></p>
    <div class="card">
      <h1>${esc(g.group.theme)} ${esc(g.group.name)}</h1>
      <p>${esc(g.group.description)}</p>
      ${g.group.rules ? `<div class="rules"><b>Group rules</b><p>${esc(g.group.rules)}</p></div>` : ""}
      <p>${groupStatus(status)}</p>
      <p class="muted small">Moderators: ${g.moderators.map((m) => `${esc(m.avatar)} ${esc(m.displayName)}${m.adult ? " (adult)" : ""}${m.trained ? "" : " · course not done yet"}`).join(", ") || "none yet"}</p>
      ${!g.open ? `<p class="muted small">This group opens when ${g.needed} moderators have passed the safety course, at least one of them an adult.${g.adultTrained ? "" : " No adult has finished it yet."}</p>` : ""}
      ${g.banned ? `<p class="warn">A moderator removed you from this group.</p>`
        : member ? `<p class="muted small">You're a ${g.myRole === "MODERATOR" ? "moderator" : "member"}.</p>${g.myRole === "MEMBER" ? `<button class="small-btn soft" data-group="leave">Leave group</button>` : ""}`
        : !g.open ? "" : g.full ? `<p class="muted">This group is full.</p>` : `<button data-group="join">Join group</button>`}
      <button class="link small" data-group="report">Report this group</button>
    </div>
    <p class="ok" aria-live="polite">${esc(message)}</p>
    ${g.isModerator && !g.iAmTrained ? `<div class="card warn-card"><b>Take the safety course</b><p class="muted small">You're a moderator here, but you haven't passed the safety course yet. It takes about 10 minutes.</p><a class="button" href="#course">Start the course</a></div>` : ""}
    ${member && g.open && me.status !== "SUSPENDED" ? postBox("Share something with the group") : ""}
    ${member || g.isAdmin ? (g.posts.map(postCard).join("") || `<p class="muted">No posts yet.</p>`) : g.open ? `<p class="muted">Join to see and share posts.</p>` : ""}
    ${g.isModerator ? `
      <div class="card">
        <h2>Moderator tools</h2>
        <form id="addMod" class="row">
          <input name="username" placeholder="Add a moderator: their username" required class="grow">
          <button class="small-btn">Add</button>
        </form>
        <p class="muted small">They need to have passed the safety course (Me → Safety course).</p>
        <p class="error" id="modError"></p>
        <details><summary>Edit what it's for and the rules</summary>
          <form id="settings">
            <label>What it's for <textarea name="description" maxlength="300" rows="2" required minlength="10">${esc(g.group.description)}</textarea></label>
            <label>Group rules <textarea name="rules" maxlength="1000" rows="3">${esc(g.group.rules)}</textarea></label>
            ${g.isAdmin ? `<label>Member limit <input name="maxMembers" type="number" min="5" max="200" value="${g.group.max}"></label>` : ""}
            <button class="small-btn">Save</button>
          </form>
        </details>
        <h2>Members</h2>
        <ul class="people">${g.members.map((u) => personRow(u, u.id === me.id ? `<span class="muted small">You</span>` :
          `<span class="muted small">${u.status === "BANNED" ? "Removed" : u.role === "MODERATOR" ? "Moderator" : ""}</span>
           ${u.status === "BANNED" ? btn("Let back in", "unban", u.id, "soft") : btn("Remove", "ban", u.id, "danger")}
           ${u.status === "ACTIVE" && u.role === "MEMBER" && u.trained ? btn("Make moderator", "moderator", u.id, "soft") : ""}
           ${g.isAdmin && u.status === "ACTIVE" && u.role === "MODERATOR" ? btn("Make member", "member", u.id, "soft") : ""}`)).join("")}</ul>
      </div>` : ""}`;
  wireComposer(`/api/groups/${id}/posts`, reload);

  const addMod = document.getElementById("addMod");
  if (addMod) addMod.onsubmit = async (e) => {
    e.preventDefault();
    try { await api("POST", `/api/groups/${id}/moderators`, formData(addMod)); reload("Moderator added ✓"); }
    catch (err) { document.getElementById("modError").textContent = err.message; }
  };
  const settings = document.getElementById("settings");
  if (settings) settings.onsubmit = async (e) => {
    e.preventDefault();
    try { await api("POST", `/api/groups/${id}/settings`, formData(settings)); reload("Saved ✓"); }
    catch (err) { document.getElementById("modError").textContent = err.message; }
  };

  screen.onclick = async (e) => {
    const g2 = e.target.closest("[data-group]");
    if (g2) {
      const what = g2.dataset.group;
      if (what === "report") return openReport("GROUP", id, "this group");
      if (what === "join" && g.group.rules && !confirm(`Group rules:\n\n${g.group.rules}\n\nDo you agree to follow them?`)) return;
      if (what === "leave" && !confirm("Leave this group?")) return;
      try { await api("POST", `/api/groups/${id}/${what}`, {}); reload(what === "join" ? "Welcome to the group! 👋" : ""); } catch (err) { alert(err.message); }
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
