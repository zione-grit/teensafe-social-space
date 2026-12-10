// AI oversight: every post and comment is checked by OpenAI's moderation model before it shows.
// It's free, and only needs OPENAI_API_KEY on Render. Without the key, this check is skipped.
//
//   Clearly harmful (bullying, hate, threats, sexual):  held back, and sent to the admins with a link.
//   The AI isn't sure:                                  shows as normal, and the admins get a note to look.
//   Self-harm:                                          treated like help words (kept private, helplines shown).
//
// The AI never decides on its own: it only holds back and reports. People decide.
// It can miss slang and local languages, so reports from teens stay just as important.

const KEY = process.env.OPENAI_API_KEY;
const FAKE = process.env.AI_MODERATION_FAKE === "1";   // for tests: no internet, no key needed
const HOLD_AT = 0.7;    // the AI is quite sure
const NOTE_AT = 0.35;   // the AI is not sure

const LABELS = {
  harassment: "bullying or harassment", "harassment/threatening": "threats", hate: "hate", "hate/threatening": "hateful threats",
  sexual: "sexual content", "sexual/minors": "sexual content involving a child", violence: "violence", "violence/graphic": "graphic violence",
  illicit: "illegal activity", "illicit/violent": "violent illegal activity",
};
const SELF_HARM = ["self-harm", "self-harm/intent", "self-harm/instructions"];

export const aiOn = () => FAKE || !!KEY;

// Returns { action: "ok" | "note" | "hold" | "help", label }
export async function aiCheck(text) {
  let scores;
  if (FAKE) {
    scores = { harassment: text.includes("[mean]") ? 0.95 : text.includes("[maybe]") ? 0.5 : 0, "self-harm": text.includes("[selfharm]") ? 0.9 : 0 };
  } else if (KEY) {
    try {
      const r = await fetch("https://api.openai.com/v1/moderations", {
        method: "POST",
        headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "omni-moderation-latest", input: text }),
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) throw new Error("status " + r.status);
      scores = (await r.json()).results?.[0]?.category_scores || {};
    } catch (err) {
      // If the check fails, the post still goes up (teens' reports and moderators still work).
      console.log("AI check skipped:", err.message);
      return { action: "ok" };
    }
  } else return { action: "ok" };

  if (SELF_HARM.some((k) => (scores[k] || 0) >= HOLD_AT)) return { action: "help", label: "self-harm" };
  const [top, score] = Object.entries(scores).filter(([k]) => LABELS[k]).sort((a, b) => b[1] - a[1])[0] || [null, 0];
  if (score >= HOLD_AT) return { action: "hold", label: LABELS[top] };
  if (score >= NOTE_AT) return { action: "note", label: LABELS[top] };
  return { action: "ok" };
}
