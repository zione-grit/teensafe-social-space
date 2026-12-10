# Ama2K

Ama2K is a safety-first social space for teens: friends-only sharing, moderated groups, and a help centre. Built from the team's **TeenSafe Barebones Plan**, one stage at a time.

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
| `MENTOR_EMAILS` | Adult mentors' emails, separated by commas. They can sign up at any age and moderate groups, but have no admin powers. |
| `OPENAI_API_KEY` | Turns on the AI check of posts and comments (OpenAI's moderation model, which is free). Without it, the check is skipped. |
| `APP_URL` | The app's web address, used in reset links in emails, for example `https://teensafe-social-space.onrender.com`. |
| `EMAIL_FROM`, `BREVO_API_KEY` or `RESEND_API_KEY` | Turn on "Forgot password?" emails (Brevo and Resend both have free plans). Without them, an admin makes the reset link instead. |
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
- **Forgot password:** an email link that works once, for 30 minutes (same answer whether or not the email has an account, max 3 emails an hour). Until email is switched on, an admin makes a link (works once, for 24 hours) and gives it to the teen in person; the admin never sees the password. Using a link logs the account out everywhere.
- **Logins** use a cookie that page scripts can't read. The database keeps only a fingerprint of it.
- **Nobody can make themselves an admin.** Profile edits can only change display name, bio and avatar. Admins come from `ADMIN_EMAILS`.
- **Age check at sign-up** (13 to 19; admins and mentors excepted). The range isn't shown anywhere: people outside it just see "Sorry, you don't qualify to join Ama2K."
- **Friends only:** the feed shows only your posts and your friends' posts. Group posts only reach group members.
- **Help words** (for example "want to die", "hits me", "not safe at home") are never shown to others. The post is kept private, the writer sees free helplines straight away, and it goes to the top of the admins' queue for a kind check-in.
- **No phone numbers** in posts or comments.
- **Report everywhere:** posts, comments, people and groups. Reporters stay anonymous.
- **Admins** hide posts and pause accounts. Paused people can still read and get help.
- **Groups:** only admins create them, and each must say what it's for. A group opens when **2 moderators who passed the safety course** look after it, at least one an adult (mentor or admin). Moderators add other trained moderators by username, edit the rules, remove posts and members. **25 members** at most unless an admin changes it.
- **Safety course** (`features/course.js`): 5 short lessons with a question each, pass with 4 of 5. Needed to be a moderator.
- **AI oversight** (`features/aimod.js`): every post and comment is checked. Clearly harmful ones are held back and sent to the admins with a link; "not sure" ones show but admins get a note; self-harm is treated like help words. People decide, never the AI.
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
| `features/course.js` | The moderator safety course (lessons and questions) |
| `features/aimod.js` | The AI check of posts and comments |
| `public/feed.js`, `groups.js`, `help.js`, `admin.js`, `course.js` | The screens, one file per feature |
| `tests/` | Tests for every stage |
| `TEAMWORK.md` | How teams build together: branches, pull requests, merging |
| `public/` | The app: `index.html`, `app.js`, `styles.css` |

## Different from the plan, and why

- **`sessions` table:** every login system needs one, though it isn't in the ERD.
- **`blocks` table:** the plan's friend-request check says "not blocked", so blocking needs somewhere to live.
- **Ids** are numbers made by the database, as in the plan.
