// Sending emails (for now only "reset your password").
// Off until an email service is connected in the hosting settings. Two free services work:
//   Brevo:  BREVO_API_KEY   or   Resend: RESEND_API_KEY
// plus EMAIL_FROM (for example no-reply@grit-gbv.org) and APP_URL (the app's web address, used in links).
// EMAIL_FAKE=1 is for tests on a laptop: emails are written to data/outbox.json instead of being sent.

import { readFile, writeFile, mkdir } from "node:fs/promises";

const env = process.env;
export const APP_URL = String(env.APP_URL || (env.EMAIL_FAKE ? "http://localhost:3000" : "")).replace(/\/+$/, "");
export const emailOn = () => !!APP_URL && (!!env.EMAIL_FAKE || (!!env.EMAIL_FROM && !!(env.BREVO_API_KEY || env.RESEND_API_KEY)));

let outbox = Promise.resolve();

// Sends one plain-text email. Never throws: a failed email is logged, and the person sees the same message.
export async function sendEmail({ to, subject, text }) {
  try {
    if (env.EMAIL_FAKE) {
      // One at a time, so two emails sent together don't overwrite each other.
      outbox = outbox.catch(() => {}).then(async () => {
        await mkdir("./data", { recursive: true });
        const box = JSON.parse(await readFile("./data/outbox.json", "utf8").catch(() => "[]"));
        box.push({ to, subject, text, at: new Date().toISOString() });
        await writeFile("./data/outbox.json", JSON.stringify(box, null, 2));
      });
      return await outbox;
    }
    const r = env.BREVO_API_KEY
      ? await fetch("https://api.brevo.com/v3/smtp/email", {
          method: "POST",
          headers: { "api-key": env.BREVO_API_KEY, "content-type": "application/json", accept: "application/json" },
          body: JSON.stringify({ sender: { email: env.EMAIL_FROM, name: "Ama2K" }, to: [{ email: to }], subject, textContent: text }),
          signal: AbortSignal.timeout(10_000),
        })
      : await fetch("https://api.resend.com/emails", {
          method: "POST",
          headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
          body: JSON.stringify({ from: `Ama2K <${env.EMAIL_FROM}>`, to: [to], subject, text }),
          signal: AbortSignal.timeout(10_000),
        });
    if (!r.ok) console.error("Email not sent:", r.status, await r.text().catch(() => ""));
  } catch (err) {
    console.error("Email not sent:", err.message);
  }
}
