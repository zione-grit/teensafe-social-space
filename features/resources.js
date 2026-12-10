// Stage 5: the Resource Centre (plan diagram 5.5).
// Anyone can read published resources, even before logging in, so help is never behind a login.
// Only admins add, edit, publish or unpublish them.

import { query, one } from "../db.js";

const clean = (s, max) => String(s ?? "").replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, " ").trim().slice(0, max);

// The first resources, added once when the database is empty. Admins can edit them on the Admin page.
const START = [
  { category: "Free helplines", description: "You can call any time. It costs nothing.", items: [
    { title: "Childline: 116", summary: "Free, 24 hours, for anyone under 18. Talk about anything.", content: "Call 116 from any phone, free. You can also chat online on the Childline website.", url: "https://www.childlinesa.org.za" },
    { title: "GBV Command Centre: 0800 428 428", summary: "Free, 24 hours, if you or someone you know is being hurt.", content: "Call 0800 428 428, or dial *120*7867# from a cellphone for a call back.", url: "" },
    { title: "SADAG Suicide Crisis Line: 0800 567 567", summary: "Free, 24 hours, if you're thinking about ending your life or feel you can't cope.", content: "You can also SMS 31393 and they'll call you back.", url: "https://www.sadag.org" },
    { title: "Police emergency: 10111", summary: "If you're in danger right now.", content: "From a cellphone you can also call 112.", url: "" },
  ] },
  { category: "Staying safe online", description: "Settings and tips for your accounts.", items: [
    { title: "Someone shared, or threatens to share, a private picture of you", summary: "It's not your fault, and you can get it taken down.", content: "Don't pay and don't send more. Keep screenshots of the messages. Tell a trusted adult or call Childline 116. StopNCII.org can help stop the picture being shared on many apps.", url: "https://stopncii.org" },
    { title: "Keep your account private", summary: "Only people you know should see what you post.", content: "Use a username that isn't your real name. Don't share your school, address or phone number. Only accept friend requests from people you know in real life.", url: "" },
  ] },
  { category: "Friendships and feelings", description: "When things feel hard.", items: [
    { title: "Being bullied online", summary: "Block, report, and tell someone.", content: "You don't have to answer. Block the person and report the post with the ⋯ button. Keep screenshots. Tell a trusted adult or a GRIT mentor.", url: "" },
  ] },
];

export async function seedResources() {
  const { n } = await one("select count(*)::int as n from resource_categories");
  if (n > 0) return;
  for (const c of START) {
    const cat = await one("insert into resource_categories (name, description) values ($1, $2) returning id", [c.category, c.description]);
    for (const r of c.items) {
      await query("insert into resources (category_id, title, summary, content, external_url, is_published) values ($1, $2, $3, $4, $5, true)",
        [cat.id, r.title, r.summary, r.content, r.url]);
    }
  }
  console.log("Resource Centre: added the first resources");
}

const shape = (r) => ({ id: Number(r.id), categoryId: r.category_id ? Number(r.category_id) : null, title: r.title, summary: r.summary, content: r.content, url: r.external_url, published: r.is_published });

// "me" may be null here (not logged in).
export async function resourcesApi(req, res, url, me, { send, readBody }) {
  const p = url.pathname;
  let m;

  if (req.method === "GET" && p === "/api/resources") {
    const cats = await query("select * from resource_categories order by id");
    const items = await query("select * from resources where is_published = true order by id");
    return send(res, 200, { categories: cats.map((c) => ({ id: Number(c.id), name: c.name, description: c.description,
      resources: items.filter((r) => Number(r.category_id) === Number(c.id)).map(shape) })) }), true;
  }

  if (!p.startsWith("/api/admin/resources")) return false;
  if (!me || me.role !== "ADMIN") return send(res, 403, { error: "Admins only." }), true;

  // Everything, published or not
  if (req.method === "GET" && p === "/api/admin/resources") {
    const cats = await query("select * from resource_categories order by id");
    const items = await query("select * from resources order by id");
    return send(res, 200, { categories: cats.map((c) => ({ id: Number(c.id), name: c.name })), resources: items.map(shape) }), true;
  }

  // New category
  if (req.method === "POST" && p === "/api/admin/resources/categories") {
    const b = await readBody(req);
    const name = clean(b.name, 60);
    if (!name) return send(res, 400, { error: "Give the category a name." }), true;
    if (await one("select 1 from resource_categories where name = $1", [name])) return send(res, 409, { error: "That category already exists." }), true;
    const c = await one("insert into resource_categories (name, description) values ($1, $2) returning id", [name, clean(b.description, 200)]);
    return send(res, 201, { id: Number(c.id) }), true;
  }

  // Add (no id) or edit (with id) a resource
  if (req.method === "POST" && (m = p.match(/^\/api\/admin\/resources(?:\/(\d+))?$/))) {
    const b = await readBody(req);
    const title = clean(b.title, 120);
    const link = clean(b.url, 300);
    if (!title) return send(res, 400, { error: "Give it a title." }), true;
    if (link && !/^https:\/\/[^\s]+$/.test(link)) return send(res, 400, { error: "Links must start with https://" }), true;
    const cat = await one("select id from resource_categories where id = $1", [Number(b.categoryId) || 0]);
    if (!cat) return send(res, 400, { error: "Choose a category." }), true;
    const values = [cat.id, title, clean(b.summary, 300), clean(b.content, 3000), link, !!b.published, me.id];
    if (m[1]) {
      const r = await one(`update resources set category_id = $1, title = $2, summary = $3, content = $4, external_url = $5, is_published = $6, published_by = $7
                           where id = $8 returning id`, [...values, m[1]]);
      if (!r) return send(res, 404, { error: "Not found." }), true;
      return send(res, 200, { id: Number(r.id) }), true;
    }
    const r = await one(`insert into resources (category_id, title, summary, content, external_url, is_published, published_by)
                         values ($1, $2, $3, $4, $5, $6, $7) returning id`, values);
    return send(res, 201, { id: Number(r.id) }), true;
  }

  return send(res, 404, { error: "Not found." }), true;
}
