# Building together: one repository, many teams

## Which way?

| Option | How | Use it? |
|---|---|---|
| **A. One repository, everyone a collaborator** | One person owns the repository and adds everyone. Each team works on its own **branch** and merges with a **pull request**. | **Yes, for the hackathon.** Simplest and fastest. |
| B. Forks | Everyone copies ("forks") the repository to their own account and sends pull requests back. | Only if you don't want to give people access. More steps. |
| C. Separate repositories, combined at the end | Each team builds alone, then copies code together. | **No.** Combining at the end is painful and breaks things. |

**The golden rules:**
- **Agree first** on the shared parts: the tables (`schema.sql`), the names of the API addresses, and who owns which files.
- **Each team works in its own files,** so two teams never edit the same lines.
- **Merge small pieces often** (every hour), not one big merge at the end.

---

## 1. Set up (the owner, once: 5 minutes)

1. Create the repository on GitHub (or use the existing one).
2. Go to **Settings → Collaborators → Add people**, type each person's **GitHub username**, and click **Add**.
3. Each person **accepts the invite**: it's in their email or at github.com/notifications.
4. Optional but good: **Settings → Branches → Add rule** for `main`, and tick **Require a pull request before merging**. Then nobody can break `main` by accident.

## 2. Connect a laptop to the repository (each person, once)

1. On the repository page: green **Code** button → **HTTPS** → copy.
2. In the VS Code terminal:

```
cd ~/Documents
git clone https://github.com/OWNER/REPO-NAME.git
cd REPO-NAME
npm install
```

3. Open the folder in VS Code (**File → Open Folder**).
4. The first `git push` opens a GitHub sign-in window. Choose **Sign in with your browser**.

**No laptop setup?** On the repository page: **Code → Codespaces → Create codespace**. Everything runs in the browser.

## 3. Work on your team's branch

A **branch** is your team's own copy to work on, without touching `main`.

**Start of the day (or before each new piece of work):**

```
git checkout main
git pull
git checkout -b friends-team
```

`friends-team` is your branch name. Use your feature, for example `posts-team` or `groups-team`.

**While working: save often.**

```
git add .
git commit -m "Accept and decline friend requests"
git push -u origin friends-team
```

After the first push, `git push` is enough.

## 4. Merge: a pull request

1. After pushing, GitHub shows a yellow bar: **Compare & pull request**. Click it. (Or go to **Pull requests → New pull request**, and choose your branch.)
2. Write what you did in one or two lines, then click **Create pull request**.
3. **What it looks like:** the **Files changed** tab shows your changes, with green lines added and red lines removed. Someone from another team reads it and tries it.
4. If GitHub says **"No conflicts with base branch"**, click **Merge pull request**, then **Confirm merge**. Done: your work is in `main`.
5. **Everyone** then gets the new `main`:

```
git checkout main
git pull
git checkout friends-team
git merge main
```

## 5. When there's a conflict

A **conflict** means two teams changed the same lines. GitHub says **"This branch has conflicts that must be resolved"**.

**On GitHub:** click **Resolve conflicts**. You'll see:

```
<<<<<<< friends-team
your version
=======
the other version
>>>>>>> main
```

Keep the right lines (often **both**), delete the three marker lines (`<<<<<<<`, `=======`, `>>>>>>>`), click **Mark as resolved**, then **Commit merge**.

**In VS Code:** run `git merge main` on your branch. VS Code highlights each conflict with buttons: **Accept Current**, **Accept Incoming** or **Accept Both**. Choose, save, then:

```
git add .
git commit -m "Merge main"
git push
```

**Stuck?** Don't guess. Ask a mentor. `git merge --abort` cancels a merge that went wrong.

## 6. The database and going online

- **On laptops:** each team uses its own small local database (PGlite in the `data` folder). It's created automatically with `npm start`. Nobody shares one while building.
- **Online:** **one** person connects Render to the repository (**New → Web Service** → choose the repository → add `DATABASE_URL` and `ADMIN_EMAILS`).
  - Render puts `main` online every time something is merged, so **only merged work goes live**.
  - The database link (`DATABASE_URL`) is a secret. Never put it on GitHub or WhatsApp. Only the Render owner types it, into Render.
- **New table or column?** Add it to `schema.sql` in your pull request. Use `create table if not exists` or `alter table … add column if not exists`, so it never breaks anyone else's database.

## 7. Who owns what (TeenSafe example)

| Team | Branch | Files |
|---|---|---|
| Accounts | `accounts-team` | `auth.js`, the sign-up, login and profile screens |
| Friends | `friends-team` | `features/friends.js`, the Friends screen |
| Posts | `posts-team` | `features/posts.js`, the Feed screen |
| Groups | `groups-team` | `features/groups.js`, the Groups screen |
| Help and safety | `safety-team` | `features/resources.js`, `features/reports.js`, the Help and admin screens |

`server.js` only plugs each feature in, with one line per team, so it rarely conflicts.
