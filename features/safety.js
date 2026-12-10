// Safety checks every feature uses before saving something people write.
//
// 1. Help words: if a post or comment sounds like someone is hurting or unsafe, it is NOT shown
//    to others. It's kept private, the writer sees where to get help straight away, and the
//    GRIT admins get it at the top of their queue so a trusted adult can check in kindly.
//    Help is never blocked: the writer always sees Childline and the other numbers.
// 2. Phone numbers: not allowed in posts or comments, to protect people's privacy.
// 3. Paused (suspended) accounts can read and get help, but can't post, comment, like or add friends.

import { query } from "../db.js";
import { aiCheck } from "./aimod.js";

// Whole words or phrases only, so "therapist" doesn't match "rapist" and "skill" doesn't match "kill".
const HELP_WORDS = [
  "suicide", "suicidal", "kill myself", "end my life", "want to die", "wanna die", "better off dead",
  "hurt myself", "hurting myself", "self harm", "self-harm", "cut myself", "cutting myself",
  "raped", "rape", "abused", "abusing me", "molested", "touched me", "touching me",
  "hits me", "beats me", "beat me up", "threatening me", "threatens me",
  "leaked my nudes", "sharing my nudes", "nudes of me", "sextortion",
  "not safe at home", "scared to go home", "run away from home",
];
const helpPattern = new RegExp(`(^|[^a-z])(${HELP_WORDS.map((w) => w.replace(/[-]/g, "[- ]?")).join("|")})(?=$|[^a-z])`, "i");
export const needsHelp = (text) => helpPattern.test(String(text || ""));

// 9 or more digits, allowing spaces, dashes and a leading +, e.g. 082 123 4567 or +27821234567
export const hasPhoneNumber = (text) => /(\+?\d[\d\s-]{7,}\d)/.test(String(text || "").replace(/\d{4}-\d{2}-\d{2}/g, ""));

// What the writer sees when their words were kept private.
export const HELP_MESSAGE = {
  held: true,
  message: "We kept this private, so only GRIT's trusted adults can see it. Someone will check in with you kindly. You don't have to go through this alone.",
  numbers: [
    { name: "Childline (free, 24 hours, under 18)", phone: "116" },
    { name: "GBV Command Centre (free, 24 hours)", phone: "0800 428 428" },
    { name: "SADAG Suicide Crisis Line (free, 24 hours)", phone: "0800 567 567" },
    { name: "Police emergency", phone: "10111" },
  ],
};

// Checks before saving any text people write. Returns an error message, or null if it's fine.
export function checkText(me, text, max) {
  if (me.status === "SUSPENDED") return "Your account is paused, so you can't post right now. You can still use the Resource Centre.";
  if (!text) return "Write something first.";
  if (text.length > max) return `Too long: ${max} characters at most.`;
  if (hasPhoneNumber(text)) return "For your safety, phone numbers can't be shared here.";
  return null;
}

// ---------- Before saving a post or comment: help words first, then the AI check ----------

const WAITING = { waiting: true, message: "Thanks! This will show once a moderator has checked it." };

// Decide what happens to new text. Returns { status: "ACTIVE" | "HIDDEN", reason (for the admins) or null, reply (for the writer) or null }
export async function screenText(text) {
  if (needsHelp(text)) return { status: "HIDDEN", reason: "HELP: help words, kept private. Please check in kindly.", reply: HELP_MESSAGE };
  const ai = await aiCheck(text);
  if (ai.action === "help") return { status: "HIDDEN", reason: "HELP: may be about self-harm, kept private. Please check in kindly.", reply: HELP_MESSAGE };
  if (ai.action === "hold") return { status: "HIDDEN", reason: `AI: ${ai.label}. Held back until someone checks it.`, reply: WAITING };
  if (ai.action === "note") return { status: "ACTIVE", reason: `AI (not sure): ${ai.label}. It's showing. Please have a look.`, reply: null };
  return { status: "ACTIVE", reason: null, reply: null };
}

// After saving: tell the admins if needed.
export async function reportIfNeeded(userId, targetType, targetId, verdict) {
  if (!verdict.reason) return;
  await query("insert into reports (reporter_id, target_type, target_id, reason) values ($1, $2, $3, $4)", [userId, targetType, targetId, verdict.reason]);
}
