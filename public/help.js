// Stage 5 and 6 for young people: the Help page (Resource Centre), the report window,
// and the help window shown when a post or comment was kept private.

async function helpScreen() {
  let categories = [];
  try { ({ categories } = await api("GET", "/api/resources")); } catch { /* still show the numbers below */ }
  screen.innerHTML = `
    <h1>Resource Centre</h1>
    <p class="muted">Help, tips and people you can talk to. You can open this page without logging in.</p>
    <div class="card help-now">
      <h2>Call now</h2>
      <a class="call" href="tel:116">📞 Childline <b>116</b><span>Free, 24 hours, for anyone under 18</span></a>
      <a class="call" href="tel:10111">🚓 Police emergency <b>10111</b><span>If you're in danger right now</span></a>
    </div>
    ${categories.filter((c) => c.resources.length).map((c) => `
      <div class="card">
        <h2>${esc(c.name)}</h2>
        ${c.description ? `<p class="muted small">${esc(c.description)}</p>` : ""}
        ${c.resources.map((r) => `
          <details class="resource">
            <summary><b>${esc(r.title)}</b><span class="muted small">${esc(r.summary)}</span></summary>
            <p>${esc(r.content)}</p>
            ${r.url ? `<p><a href="${esc(r.url)}" target="_blank" rel="noopener">Open website ↗</a></p>` : ""}
          </details>`).join("")}
      </div>`).join("")}
    <p class="muted small">Something on TeenSafe upset you? Tap ⋯ on the post and choose Report. A trusted adult at GRIT will look at it.</p>`;
}

// A pop-up window (uses the browser's built-in <dialog>)
function popup(html) {
  const d = document.createElement("dialog");
  d.className = "popup";
  d.innerHTML = html;
  document.body.append(d);
  d.addEventListener("close", () => d.remove());
  d.showModal();
  return d;
}

let reasons = [];
async function openReport(type, id, label) {
  if (!reasons.length) ({ reasons } = await api("GET", "/api/reports/reasons"));
  const d = popup(`
    <form method="dialog" class="report-form">
      <h2>Report ${esc(label)}</h2>
      <p class="muted small">What's wrong? They won't know who reported them.</p>
      ${reasons.map((r, i) => `<label class="choice"><input type="radio" name="reason" value="${esc(r)}" ${i === 0 ? "required" : ""}> ${esc(r)}</label>`).join("")}
      <label>Anything else? (optional) <textarea name="details" maxlength="300" rows="2"></textarea></label>
      <p class="error" aria-live="polite"></p>
      <div class="row"><button value="send">Send report</button><button value="cancel" formnovalidate class="small-btn soft">Cancel</button></div>
    </form>`);
  const form = d.querySelector("form");
  form.onsubmit = async (e) => {
    if (e.submitter?.value === "cancel") return;
    e.preventDefault();
    try {
      const r = await api("POST", "/api/reports", { targetType: type, targetId: Number(id), ...formData(form) });
      d.innerHTML = `<h2>Report sent ✓</h2><p>${esc(r.message)}</p><p class="muted small">You can also block them on the Friends page.</p><form method="dialog"><button>OK</button></form>`;
    } catch (err) { form.querySelector(".error").textContent = err.message; }
  };
}

// Shown when a post or comment had help words: kept private, and here's where to get help.
function showHelp(data, after) {
  const d = popup(`
    <h2>We're here for you 💜</h2>
    <p>${esc(data.message)}</p>
    <div class="help-now">
      ${data.numbers.map((n) => `<a class="call" href="tel:${esc(n.phone.replace(/\s/g, ""))}">📞 <b>${esc(n.phone)}</b><span>${esc(n.name)}</span></a>`).join("")}
    </div>
    <p><a href="#resources">Open the Resource Centre</a></p>
    <form method="dialog"><button>OK</button></form>`);
  d.addEventListener("close", () => after && after());
}
