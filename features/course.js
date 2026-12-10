// The moderator safety course: 5 short lessons, one question each. Pass = 4 out of 5.
// Anyone can take it. Only people who passed can be made group moderators.
// A group opens when 2 trained moderators look after it, at least one of them an adult (mentor or admin).
// GRIT's team can change the wording below. Keep "answer" as the number of the right choice (0 = first).

import { query, one } from "../db.js";

export const LESSONS = [
  {
    title: "1. Be kind and fair",
    text: "As a moderator you help everyone feel welcome. Treat everyone the same, even people you don't like. When someone breaks a rule, deal with the post, not the person: remove what's hurtful and remind them of the group rules kindly, in private if you can.",
    question: "Someone posts a joke making fun of a classmate's body. What do you do?",
    choices: ["Leave it, it's only a joke", "Delete the post and kindly remind the writer of the group rules", "Reply with a joke about the writer"],
    answer: 1,
  },
  {
    title: "2. When to remove someone",
    text: "Most people stop after one reminder. Remove someone from the group when they keep being hurtful after a reminder, or straight away if they threaten, share private pictures, or try to get someone to meet or chat privately in a way that feels wrong.",
    question: "A member keeps posting mean comments after you reminded them of the rules. What do you do?",
    choices: ["Remove them from the group", "Ignore it and hope they stop", "Post their name in another group so people know"],
    answer: 0,
  },
  {
    title: "3. Some things go to an adult straight away",
    text: "You are never alone with something serious. If someone says they are being hurt, are in danger, want to hurt themselves, or if you see private pictures of someone under 18, tell a GRIT adult straight away using Report. Don't try to handle it yourself, and don't talk about it in the group.",
    question: "A member writes that someone at home hurts them. What do you do?",
    choices: ["Ask them for details in the group", "Tell them to stop posting sad things", "Report it so a GRIT adult can help, and be kind to them"],
    answer: 2,
  },
  {
    title: "4. What you see stays private",
    text: "Moderators see things other people don't: deleted posts, who was removed, reports. Never share any of it, not even with friends. People need to trust that the group is safe.",
    question: "A friend asks you what a removed member posted. What do you say?",
    choices: ["Tell them, they're your friend", "Say you can't share moderator things", "Send them a screenshot"],
    answer: 1,
  },
  {
    title: "5. Look after yourself",
    text: "Moderating can be hard. If something you saw upsets you, take a break and talk to a GRIT mentor or someone you trust. You can also call Childline on 116, free, any time. You can stop being a moderator whenever you want.",
    question: "You saw something upsetting while moderating. What's a good thing to do?",
    choices: ["Keep it to yourself", "Take a break and talk to a mentor or Childline 116", "Keep moderating all night until it's fixed"],
    answer: 1,
  },
];

export const isTrained = async (userId) => !!(await one("select 1 from course_completions where user_id = $1", [userId]));

export async function courseApi(req, res, url, me, { send, readBody }) {
  const p = url.pathname;

  // The lessons and questions (without the answers)
  if (req.method === "GET" && p === "/api/course") {
    const done = await one("select score, passed_at from course_completions where user_id = $1", [me.id]);
    return send(res, 200, {
      passed: !!done, score: done?.score ?? null, total: LESSONS.length,
      lessons: LESSONS.map(({ title, text, question, choices }) => ({ title, text, question, choices })),
    }), true;
  }

  // Check the answers. Pass mark: 4 out of 5.
  if (req.method === "POST" && p === "/api/course") {
    const { answers } = await readBody(req);
    if (!Array.isArray(answers) || answers.length !== LESSONS.length) return send(res, 400, { error: "Answer every question." }), true;
    const results = LESSONS.map((l, i) => ({ correct: Number(answers[i]) === l.answer, rightAnswer: l.choices[l.answer] }));
    const score = results.filter((r) => r.correct).length;
    const passed = score >= LESSONS.length - 1;
    if (passed) await query("insert into course_completions (user_id, score) values ($1, $2) on conflict (user_id) do update set score = $2, passed_at = now()", [me.id, score]);
    return send(res, 200, { score, total: LESSONS.length, passed, results }), true;
  }

  return false;
}
