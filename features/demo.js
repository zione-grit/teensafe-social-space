// Stage 7: demo data. An admin taps "Add demo data" on the Admin page to fill the app with
// made-up teens, friendships, posts, groups, comments and likes, so there's something to show.
// "Remove demo data" deletes all of it.
//
// Safety: demo accounts get a long random password that nobody knows, so nobody can log in as them.
// Their emails end in @demo.teensafe.test, which is how we find them to remove them.

import { randomBytes } from "node:crypto";
import { query, one } from "../db.js";
import { hashPassword } from "../auth.js";

const DOMAIN = "@demo.teensafe.test";
const PEOPLE = [
  { username: "demo_lerato", name: "Lerato", avatar: "🦋", bio: "Art, music and too much tea", age: 16 },
  { username: "demo_sipho", name: "Sipho", avatar: "⚽", bio: "Football every afternoon", age: 15 },
  { username: "demo_amahle", name: "Amahle", avatar: "📚", bio: "Maths is secretly fun", age: 17 },
  { username: "demo_kabelo", name: "Kabelo", avatar: "🎧", bio: "Making beats on my phone", age: 16 },
];
// A made-up adult mentor, and the teens who "passed" the safety course, so the demo groups are open.
const MENTOR = { username: "demo_mentor", name: "Thandi", avatar: "🌻", bio: "GRIT mentor", age: 30 };
const TRAINED = ["demo_mentor", "demo_amahle", "demo_sipho"];
const POSTS = [
  ["demo_lerato", "Finished my first painting this term 🎨 Took me three weeks but I'm proud of it!"],
  ["demo_sipho", "We won 2-1 today! Last minute goal 😅⚽"],
  ["demo_amahle", "Anyone else studying for the maths test on Friday? Happy to share my summary notes."],
  ["demo_kabelo", "Reminder: you don't have to reply to people who are mean online. Block, report, move on. 💜"],
];
const GROUPS = [
  { name: "Study buddies", theme: "📚", description: "Help each other with homework and tests.", mods: ["demo_mentor", "demo_amahle"], members: ["demo_lerato", "demo_sipho"],
    posts: [["demo_amahle", "Tip: explain the topic out loud to a friend. If you can teach it, you know it."]] },
  { name: "Football fans", theme: "⚽", description: "Matches, training and team news.", mods: ["demo_mentor", "demo_sipho"], members: ["demo_kabelo"],
    posts: [["demo_sipho", "Who's watching the derby on Saturday?"]] },
  { name: "Art corner", theme: "🎨", description: "Share what you make. Be kind about other people's work.", mods: ["demo_mentor", "demo_amahle"], members: ["demo_lerato", "demo_kabelo"],
    posts: [["demo_lerato", "Drawing challenge this week: draw your favourite place in your neighbourhood."]] },
];

const dobFor = (age) => { const d = new Date(); d.setUTCFullYear(d.getUTCFullYear() - age); d.setUTCMonth(0, 15); return d.toISOString().slice(0, 10); };
const pair = (x, y) => [Math.min(Number(x), Number(y)), Math.max(Number(x), Number(y))];

export async function addDemo(admin) {
  if (await one("select 1 from users where email like $1", ["%" + DOMAIN])) return false;
  const ids = {};
  for (const p of [...PEOPLE, MENTOR]) {
    const u = await one(`insert into users (username, email, password_hash, display_name, bio, avatar, date_of_birth, is_mentor)
                         values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`,
      [p.username, p.username.replace("demo_", "") + DOMAIN, await hashPassword(randomBytes(24).toString("hex")), p.name, p.bio, p.avatar, dobFor(p.age), p === MENTOR]);
    ids[p.username] = u.id;
  }
  for (const t of TRAINED) await query("insert into course_completions (user_id, score) values ($1, 5)", [ids[t]]);
  // Everyone is friends with each other and with the admin, so the admin's feed shows their posts.
  const everyone = [admin.id, ...PEOPLE.map((p) => ids[p.username])];
  for (let i = 0; i < everyone.length; i++) for (let j = i + 1; j < everyone.length; j++) {
    const [a, b] = pair(everyone[i], everyone[j]);
    await query("insert into friendships (user_a_id, user_b_id) values ($1, $2) on conflict do nothing", [a, b]);
  }
  for (const [who, text] of POSTS) {
    const post = await one("insert into posts (author_id, content) values ($1, $2) returning id", [ids[who], text]);
    for (const liker of PEOPLE.map((p) => p.username).filter((x) => x !== who).slice(0, 2)) {
      await query("insert into post_likes (post_id, user_id) values ($1, $2)", [post.id, ids[liker]]);
    }
    const commenter = PEOPLE.map((p) => p.username).find((x) => x !== who);
    await query("insert into comments (post_id, author_id, content) values ($1, $2, $3)", [post.id, ids[commenter], "Love this! 🙌"]);
  }
  for (const g of GROUPS) {
    const group = await one("insert into groups (name, description, theme, rules, created_by) values ($1, $2, $3, $4, $5) returning id",
      [g.name, g.description, g.theme, "Be kind. No sharing other people's pictures or private details. Report anything that worries you.", admin.id]);
    for (const m of g.mods) await query("insert into group_memberships (group_id, user_id, role) values ($1, $2, 'MODERATOR')", [group.id, ids[m]]);
    await query("insert into group_memberships (group_id, user_id, role) values ($1, $2, 'MODERATOR') on conflict do nothing", [group.id, admin.id]);
    for (const m of g.members) await query("insert into group_memberships (group_id, user_id) values ($1, $2)", [group.id, ids[m]]);
    for (const [who, text] of g.posts) await query("insert into posts (author_id, group_id, content, visibility) values ($1, $2, $3, 'GROUP')", [ids[who], group.id, text]);
  }
  return true;
}

export async function removeDemo() {
  // Groups that demo people are in and that have a demo group's name
  await query(`delete from groups where name = any($1) and id in
                 (select gm.group_id from group_memberships gm join users u on u.id = gm.user_id where u.email like $2)`,
    [GROUPS.map((g) => g.name), "%" + DOMAIN]);
  // Deleting the people also deletes their posts, comments, likes, friendships and reports (on delete cascade)
  await query("delete from users where email like $1", ["%" + DOMAIN]);
}

export async function demoApi(req, res, url, me, { send, readBody }) {
  if (url.pathname !== "/api/admin/demo" || req.method !== "POST") return false;
  if (me.role !== "ADMIN") return send(res, 403, { error: "Admins only." }), true;
  const { action } = await readBody(req);
  if (action === "add") {
    return (await addDemo(me))
      ? send(res, 201, { message: "Demo data added: 4 made-up teens (your friends now), a made-up mentor, 3 open groups, posts, comments and likes." })
      : send(res, 409, { error: "Demo data is already there." }), true;
  }
  if (action === "remove") { await removeDemo(); return send(res, 200, { message: "Demo data removed." }), true; }
  return send(res, 400, { error: "Unknown action." }), true;
}
