// The moderator safety course: 5 short lessons, one question each. Pass = 4 out of 5.

async function courseScreen() {
  const c = await api("GET", "/api/course");
  screen.innerHTML = `
    <h1>Safety course 🛡️</h1>
    <p class="muted">For anyone who wants to be a group moderator. ${c.total} short lessons, one question each. Get ${c.total - 1} or more right to pass.</p>
    ${c.passed ? `<p class="card ok-card">✅ You passed (${c.score} of ${c.total}). You can be made a moderator. You can take it again any time.</p>` : ""}
    <form id="course">
      ${c.lessons.map((l, i) => `
        <div class="card lesson">
          <h2>${esc(l.title)}</h2>
          <p>${esc(l.text)}</p>
          <fieldset><legend><b>${esc(l.question)}</b></legend>
            ${l.choices.map((ch, j) => `<label class="choice"><input type="radio" name="q${i}" value="${j}" required> ${esc(ch)}</label>`).join("")}
          </fieldset>
          <p class="feedback" id="fb${i}"></p>
        </div>`).join("")}
      <p class="error" id="courseError" aria-live="polite"></p>
      <button>Check my answers</button>
    </form>`;
  document.getElementById("course").onsubmit = async (e) => {
    e.preventDefault();
    const answers = c.lessons.map((_, i) => Number(e.target["q" + i].value));
    try {
      const r = await api("POST", "/api/course", { answers });
      r.results.forEach((x, i) => {
        const fb = document.getElementById("fb" + i);
        fb.className = "feedback " + (x.correct ? "ok" : "error");
        fb.textContent = x.correct ? "Right ✓" : `Not quite. The best answer: ${x.rightAnswer}`;
      });
      document.getElementById("courseError").innerHTML = r.passed
        ? `<span class="ok">🎉 You passed with ${r.score} of ${r.total}! A moderator or admin can now add you as a group moderator. <a href="#groups">Go to groups</a></span>`
        : `You got ${r.score} of ${r.total}. Read the lessons again and have another go. You need ${r.total - 1}.`;
      document.getElementById("courseError").scrollIntoView({ behavior: "smooth", block: "center" });
    } catch (err) { document.getElementById("courseError").textContent = err.message; }
  };
}
