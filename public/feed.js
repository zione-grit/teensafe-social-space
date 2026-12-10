// Stage 3: the friends feed, and the post cards that groups use too.
// Uses api(), esc(), me and screen from app.js.

// "3 min ago", "2 h ago", "4 Dec"
function timeAgo(when) {
  const s = (Date.now() - new Date(when)) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return Math.floor(s / 60) + " min ago";
  if (s < 86400) return Math.floor(s / 3600) + " h ago";
  return new Date(when).toLocaleDateString(undefined, { day: "numeric", month: "short" });
}

// One post. Buttons carry data-act so one click handler can deal with all of them.
function postCard(p) {
  return `
  <article class="card post" data-post="${p.id}">
    <div class="post-head">
      <span class="avatar">${esc(p.author.avatar)}</span>
      <span class="who"><b>${esc(p.author.displayName)}</b><span class="muted small">@${esc(p.author.username)} · ${timeAgo(p.createdAt)}</span></span>
      <details class="more"><summary aria-label="More">⋯</summary>
        <div class="menu">
          ${p.canDelete ? `<button data-act="delete-post">Delete post</button>` : ""}
          ${!p.mine ? `<button data-act="report-post">Report post</button><button data-act="report-user" data-user="${p.author.id}" data-name="${esc(p.author.username)}">Report @${esc(p.author.username)}</button>` : ""}
        </div>
      </details>
    </div>
    <p class="post-text">${esc(p.content)}</p>
    <div class="post-actions">
      <button class="react ${p.liked ? "on" : ""}" data-act="like" aria-pressed="${p.liked}">${p.liked ? "💜" : "🤍"} <span>${p.likes}</span></button>
      <button class="react" data-act="comments">💬 <span>${p.comments}</span></button>
    </div>
    <div class="comments" hidden></div>
  </article>`;
}

function postBox(placeholder) {
  return `
  <form class="card composer" id="composer">
    <textarea name="content" rows="3" maxlength="1000" placeholder="${esc(placeholder)}" required></textarea>
    <p class="muted small">Don't share your phone number, address or school.</p>
    <p class="error" id="composeError" aria-live="polite"></p>
    <button>Post</button>
  </form>`;
}

// Send a new post (to the feed or a group). After posting, reload the screen.
function wireComposer(path, reload) {
  const form = document.getElementById("composer");
  if (!form) return;
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await api("POST", path, formData(form));
      if (data.held) return showHelp(data, reload);
      if (data.waiting) { alert(data.message); return reload(); }
      reload();
    } catch (err) { document.getElementById("composeError").textContent = err.message; }
  };
}

// Load and show the comments under a post
async function openComments(card) {
  const box = card.querySelector(".comments");
  const id = card.dataset.post;
  const { comments } = await api("GET", `/api/posts/${id}/comments`);
  box.innerHTML = `
    <ul class="comment-list">
      ${comments.map((c) => `
        <li data-comment="${c.id}">
          <span class="avatar small-av">${esc(c.author.avatar)}</span>
          <span class="bubble"><b>${esc(c.author.displayName)}</b> ${esc(c.content)}<span class="muted small"> · ${timeAgo(c.createdAt)}</span></span>
          ${c.canDelete ? `<button class="link small" data-act="delete-comment">Delete</button>` : ""}
          ${!c.mine ? `<button class="link small" data-act="report-comment">Report</button>` : ""}
        </li>`).join("") || `<li class="muted small">No comments yet.</li>`}
    </ul>
    <form class="comment-form">
      <input name="content" maxlength="500" placeholder="Write something kind…" required>
      <button class="small-btn">Send</button>
    </form>
    <p class="error small" aria-live="polite"></p>`;
  box.hidden = false;
  box.querySelector("form").onsubmit = async (e) => {
    e.preventDefault();
    try {
      const data = await api("POST", `/api/posts/${id}/comments`, formData(e.target));
      if (data.held) return showHelp(data, () => openComments(card));
      if (data.waiting) { alert(data.message); return openComments(card); }
      card.querySelector('[data-act="comments"] span').textContent = Number(card.querySelector('[data-act="comments"] span').textContent) + 1;
      openComments(card);
    } catch (err) { box.querySelector(".error").textContent = err.message; }
  };
}

// One click handler for all post buttons on a screen
async function postClicks(e, reload) {
  const b = e.target.closest("[data-act]");
  if (!b) return;
  const card = b.closest("[data-post]");
  const id = card?.dataset.post;
  const act = b.dataset.act;
  try {
    if (act === "like") {
      const liked = b.classList.contains("on");
      const r = await api("POST", `/api/posts/${id}/${liked ? "unlike" : "like"}`, {});
      b.classList.toggle("on", r.liked); b.setAttribute("aria-pressed", r.liked);
      b.innerHTML = `${r.liked ? "💜" : "🤍"} <span>${r.likes}</span>`;
    }
    if (act === "comments") { const box = card.querySelector(".comments"); box.hidden ? openComments(card) : (box.hidden = true); }
    if (act === "delete-post" && confirm("Delete this post?")) { await api("POST", `/api/posts/${id}/delete`, {}); reload(); }
    if (act === "delete-comment" && confirm("Delete this comment?")) { await api("POST", `/api/comments/${b.closest("[data-comment]").dataset.comment}/delete`, {}); openComments(card); }
    if (act === "report-post") openReport("POST", id, "this post");
    if (act === "report-comment") openReport("COMMENT", b.closest("[data-comment]").dataset.comment, "this comment");
    if (act === "report-user") openReport("USER", b.dataset.user, "@" + b.dataset.name);
    if (b.closest("details")) b.closest("details").open = false;
  } catch (err) { alert(err.message); }
}

// The feed screen
async function feedScreen() {
  const { posts } = await api("GET", "/api/feed");
  screen.innerHTML = `
    <h1>Hi ${esc(me.avatar)} ${esc(me.displayName)}</h1>
    ${me.status === "SUSPENDED" ? `<p class="card warn">Your account is paused for now, so you can read but not post. You can still use the Resource Centre.</p>` : postBox("What's on your mind?")}
    ${posts.map(postCard).join("") || `<div class="card"><p>Your feed is empty.</p><p class="muted">Only you and your friends' posts show here. <a href="#friends">Find your friends</a>.</p></div>`}`;
  wireComposer("/api/posts", feedScreen);
  screen.onclick = (e) => postClicks(e, feedScreen);
}

// One post on its own page, with its comments open. Admins reach it from the "Open" link in the queue.
async function postScreen(id) {
  const { post } = await api("GET", `/api/posts/${id}`);
  screen.innerHTML = `
    <p><a href="javascript:history.back()">← Back</a>${post.groupId ? ` · <a href="#group/${post.groupId}">Open the group</a>` : ""}</p>
    ${post.hidden ? `<p class="card warn-card">This post is hidden: only admins can see it.</p>` : ""}
    ${postCard(post)}`;
  openComments(screen.querySelector("[data-post]"));
  screen.onclick = (e) => postClicks(e, () => postScreen(id));
}
