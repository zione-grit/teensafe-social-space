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
    <p class="muted small">Something on Ama2K upset you? Tap ⋯ on the post and choose Report. A trusted adult at GRIT will look at it.</p>`;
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

// ---------- SOS (panic) button ----------
// Shown on every screen, even before logging in. It does NOT alert anyone by itself (that needs a paid
// SMS service later). It puts the free emergency numbers one tap away, and shows the teen where they are
// so they can tell the person on the phone. The location stays on the phone: it is never sent to our server.
function openSOS() {
  const d = popup(`
    <h2>🆘 Are you in danger right now?</h2>
    <p class="muted small">Tap a number to call. These calls are free.</p>
    <div class="help-now">
      <a class="call" href="tel:10111">🚓 Police <b>10111</b><span>If you're in danger right now</span></a>
      <a class="call" href="tel:112">📱 Emergency from any cellphone <b>112</b><span>Works even without airtime</span></a>
      <a class="call" href="tel:116">☎️ Childline <b>116</b><span>Free, 24 hours, for anyone under 18</span></a>
      <a class="call" href="tel:0800428428">💜 GBV Command Centre <b>0800 428 428</b><span>Free, 24 hours</span></a>
    </div>
    <div class="card where">
      <button type="button" id="whereBtn" class="block">📍 Show where I am</button>
      <div id="where" aria-live="polite"></div>
    </div>
    <p class="muted small">This button doesn't send an alert by itself. Call a number above, or send your location to someone you trust.</p>
    <form method="dialog"><button class="small-btn soft block">Close</button></form>`);
  d.classList.add("sos-panel");

  d.querySelector("#whereBtn").onclick = () => {
    const where = d.querySelector("#where");
    if (!navigator.geolocation) { where.innerHTML = `<p class="error">This phone can't share its location.</p>`; return; }
    where.innerHTML = `<p class="muted small">Finding you…</p>`;
    navigator.geolocation.getCurrentPosition((pos) => {
      const lat = pos.coords.latitude.toFixed(5), lon = pos.coords.longitude.toFixed(5);
      const map = `https://www.google.com/maps?q=${lat},${lon}`;
      const text = `I need help. This is where I am: ${map}`;
      where.innerHTML = `
        <p><b>You are here:</b> ${lat}, ${lon}<br><span class="muted small">Accurate to about ${Math.round(pos.coords.accuracy)} metres. Read these numbers to the person on the phone.</span></p>
        <div class="row">
          <a class="button soft" href="${map}" target="_blank" rel="noopener">Open in Maps</a>
          <button type="button" id="shareBtn">Send to someone I trust</button>
        </div>`;
      d.querySelector("#shareBtn").onclick = () => {
        if (navigator.share) navigator.share({ text }).catch(() => {});
        else window.open("https://wa.me/?text=" + encodeURIComponent(text), "_blank", "noopener");
      };
    }, () => {
      where.innerHTML = `<p class="error">We couldn't find your location. Turn on location for this site, or tell the person on the phone the nearest street or place.</p>`;
    }, { enableHighAccuracy: true, timeout: 15000 });
  };
}
document.getElementById("sosButton").onclick = openSOS;
