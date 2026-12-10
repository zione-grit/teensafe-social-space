// The database.
// Online (Render): a real Postgres database from Neon, set in DATABASE_URL.
// On your laptop: if DATABASE_URL is empty, it uses PGlite, a small Postgres that runs inside
// Node and saves to the "data" folder. Same SQL, nothing to install.

import { readFile, mkdir } from "node:fs/promises";

let run; // run(sql, params) -> rows

export async function connect() {
  if (process.env.DATABASE_URL) {
    const { default: pg } = await import("pg");
    const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
    run = async (sql, params = []) => (await pool.query(sql, params)).rows;
    console.log("Database: Postgres (DATABASE_URL)");
  } else {
    const { PGlite } = await import("@electric-sql/pglite");
    await mkdir("./data", { recursive: true });
    const db = new PGlite("./data/pglite");
    run = async (sql, params = []) => (await db.query(sql, params)).rows;
    console.log("Database: PGlite on this laptop (data/pglite)");
  }
  // Make sure every table exists.
  const schema = await readFile(new URL("./schema.sql", import.meta.url), "utf8");
  for (const statement of schema.split(";").map((s) => s.trim()).filter((s) => s && !/^(--[^\n]*\n?)*$/.test(s))) {
    await run(statement);
  }
}

// Every query uses $1, $2… placeholders, never text glued into the SQL, so nobody can sneak SQL in.
export const query = (sql, params) => run(sql, params);
export const one = async (sql, params) => (await run(sql, params))[0] || null;
