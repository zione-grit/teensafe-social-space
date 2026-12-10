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
| `ADMIN_EMAILS` | Emails that become **ADMIN**, separated by commas. Works for people who already signed up too: they become admin the next time they open the app. |
| `PORT` | Optional. Default 3000. |

## Build stages (from the plan)

| Stage | What | Status |
|---|---|---|
| 1 | Database (all the plan's tables), sign up, log in, profile | ✅ Done |
| 2 | Friends: search by username, requests, accept or decline, block | ✅ Done |
| 3 | Friends feed: posts, likes, comments, delete (hide) | ✅ Done |
| 4 | Groups and group moderators | ✅ Done |
| 5 | Resource Centre | ✅ Done |
| 6 | Report, admin queue, suspend and hide | ✅ Done |
| 7 | Demo data and demo script ([DEMO.md](DEMO.md)) | ✅ Done |

## Safety built in

- **Private details stay private.** Email, password and date of birth are never sent to other people. A public profile shows only username, display name, bio and avatar.
- **Passwords** are stored only as a scrambled version (scrypt) that can't be turned back.
- **Logins** use a cookie that page scripts can't read. The database keeps only a fingerprint of it.
- **Nobody can make themselves an admin.** Profile edits can only change display name, bio and avatar. Admins come from `ADMIN_EMAILS`.
- **Ages 13 to 19** only (admins excepted).
- **Friends only:** the feed shows only your posts and your friends' posts. Group posts only reach group members.
- **Help words** (for example "want to die", "hits me", "not safe at home") are never shown to others. The post is kept private, the writer sees free helplines straight away, and it goes to the top of the admins' queue for a kind check-in.
- **No phone numbers** in posts or comments.
- **Report everywhere:** posts, comments, people and groups. Reporters stay anonymous.
- **Admins** hide posts and pause accounts. Paused people can still read and get help.
- **Only admins create groups and choose moderators.** Moderators remove posts and members.
- **Help works without logging in.**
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
| `features/safety.js` | Help words, no phone numbers, paused accounts |
| `features/posts.js` | Stage 3: feed, likes, comments |
| `features/groups.js` | Stage 4: groups and moderators |
| `features/resources.js` | Stage 5: Resource Centre |
| `features/reports.js` | Stage 6: reports and the admin queue |
| `features/demo.js` | Stage 7: demo data |
| `public/feed.js`, `groups.js`, `help.js`, `admin.js` | The screens, one file per feature |
| `tests/` | Tests for every stage |
| `TEAMWORK.md` | How teams build together: branches, pull requests, merging |
| `public/` | The app: `index.html`, `app.js`, `styles.css` |

## Different from the plan, and why

- **`sessions` table:** every login system needs one, though it isn't in the ERD.
- **`blocks` table:** the plan's friend-request check says "not blocked", so blocking needs somewhere to live.
- **Ids** are numbers made by the database, as in the plan.
