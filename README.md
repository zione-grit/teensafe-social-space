# TeenSafe Social Space

A safety-first social space for teenagers: friends-only sharing, moderated groups, and a help centre. Built from the team's **TeenSafe Barebones Plan**, one stage at a time.

## Run it on your laptop

You need **Node.js** (version 20.12 or newer).

```
npm install
npm start
```

Open **http://localhost:3000**. On a laptop the database is PGlite, a small Postgres saved in the `data` folder, so there's nothing else to install. To start again with an empty database, stop the server and delete the `data` folder.

## Settings

| Name | What it is |
|---|---|
| `DATABASE_URL` | Online only: the Postgres link from Neon. Use a **new** database, not the Safe Space one. |
| `ADMIN_EMAILS` | Emails that become **ADMIN** when they sign up, separated by commas. |
| `PORT` | Optional. Default 3000. |

## Build stages (from the plan)

| Stage | What | Status |
|---|---|---|
| 1 | Database (all the plan's tables), sign up, log in, profile | ✅ Done |
| 2 | Friends: search by username, requests, accept or decline, block | ✅ Done |
| 3 | Friends feed: posts, likes, comments, delete (hide) | To do |
| 4 | Groups and group moderators | To do |
| 5 | Resource Centre | To do |
| 6 | Report, admin queue, suspend and hide | To do |
| 7 | Demo data and demo script | To do |

## Safety built in

- **Private details stay private.** Email, password and date of birth are never sent to other people. A public profile shows only username, display name, bio and avatar.
- **Passwords** are stored only as a scrambled version (scrypt) that can't be turned back.
- **Logins** use a cookie that page scripts can't read. The database keeps only a fingerprint of it.
- **Nobody can make themselves an admin.** Profile edits can only change display name, bio and avatar. Admins come from `ADMIN_EMAILS`.
- **Ages 13 to 19** only (admins excepted).
- **Too many wrong passwords** (10 in 15 minutes) slow down.
- **Other websites can't post as you:** changes must be sent as JSON, and the cookie is SameSite.
- **No SQL tricks:** every query uses placeholders (`$1`, `$2`), never typed text glued into SQL.

## Files

| File | What it does |
|---|---|
| `server.js` | The server: pages and the API |
| `auth.js` | Passwords, logins and what others may see about a user |
| `db.js` | Connects to Postgres (online) or PGlite (laptop) |
| `schema.sql` | All the tables from the plan's ERD |
| `features/friends.js` | Stage 2: friends, requests, block |
| `TEAMWORK.md` | How teams build together: branches, pull requests, merging |
| `public/` | The app: `index.html`, `app.js`, `styles.css` |

## Different from the plan, and why

- **`sessions` table:** every login system needs one, though it isn't in the ERD.
- **`blocks` table:** the plan's friend-request check says "not blocked", so blocking needs somewhere to live.
- **Ids** are numbers made by the database, as in the plan.
