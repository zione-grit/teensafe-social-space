-- Ama2K database: the tables from the plan's ERD (section 4), plus "sessions" for logins.
-- Runs every time the server starts. "if not exists" means it never deletes anything.

create table if not exists users (
  id            bigint generated always as identity primary key,
  username      text not null unique,          -- public, shown to friends
  email         text not null unique,          -- PRIVATE: never sent to other people
  password_hash text not null,                 -- PRIVATE: never sent anywhere
  display_name  text not null,
  bio           text not null default '',
  avatar        text not null default '',      -- an emoji for now, no photos
  date_of_birth date,                          -- PRIVATE: only to check age at sign-up
  role          text not null default 'USER'   check (role in ('USER', 'ADMIN')),
  status        text not null default 'ACTIVE' check (status in ('ACTIVE', 'SUSPENDED')),
  created_at    timestamptz not null default now()
);

-- Not in the plan's diagram, but every login system needs it: who is logged in on which device.
-- Only a fingerprint (hash) of the login token is kept, so a stolen database can't log anyone in.
create table if not exists sessions (
  token_hash  text primary key,
  user_id     bigint not null references users(id) on delete cascade,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);

create table if not exists friend_requests (
  id          bigint generated always as identity primary key,
  sender_id   bigint not null references users(id) on delete cascade,
  receiver_id bigint not null references users(id) on delete cascade,
  status      text not null default 'PENDING' check (status in ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED')),
  created_at  timestamptz not null default now()
);

-- One row per pair of friends. user_a_id is always the smaller id, so a pair can't be saved twice.
create table if not exists friendships (
  id         bigint generated always as identity primary key,
  user_a_id  bigint not null references users(id) on delete cascade,
  user_b_id  bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_a_id, user_b_id),
  check (user_a_id < user_b_id)
);

-- Added: the plan's friend-request check says "not blocked", so blocking needs a table.
create table if not exists blocks (
  blocker_id bigint not null references users(id) on delete cascade,
  blocked_id bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);

create table if not exists groups (
  id          bigint generated always as identity primary key,
  name        text not null,
  description text not null default '',
  theme       text not null default '',
  created_by  bigint references users(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists group_memberships (
  id        bigint generated always as identity primary key,
  group_id  bigint not null references groups(id) on delete cascade,
  user_id   bigint not null references users(id) on delete cascade,
  role      text not null default 'MEMBER' check (role in ('MEMBER', 'MODERATOR')),
  status    text not null default 'ACTIVE' check (status in ('ACTIVE', 'BANNED')),
  joined_at timestamptz not null default now(),
  unique (group_id, user_id)
);

create table if not exists posts (
  id         bigint generated always as identity primary key,
  author_id  bigint not null references users(id) on delete cascade,
  group_id   bigint references groups(id) on delete cascade,   -- empty for friends posts
  content    text not null,
  visibility text not null default 'FRIENDS' check (visibility in ('FRIENDS', 'GROUP')),
  status     text not null default 'ACTIVE'  check (status in ('ACTIVE', 'HIDDEN')),
  created_at timestamptz not null default now()
);

create table if not exists comments (
  id         bigint generated always as identity primary key,
  post_id    bigint not null references posts(id) on delete cascade,
  author_id  bigint not null references users(id) on delete cascade,
  content    text not null,
  status     text not null default 'ACTIVE' check (status in ('ACTIVE', 'HIDDEN')),
  created_at timestamptz not null default now()
);

-- The plan's note: one like per person per post.
create table if not exists post_likes (
  id         bigint generated always as identity primary key,
  post_id    bigint not null references posts(id) on delete cascade,
  user_id    bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (post_id, user_id)
);

create table if not exists reports (
  id          bigint generated always as identity primary key,
  reporter_id bigint not null references users(id) on delete cascade,
  target_type text not null check (target_type in ('POST', 'COMMENT', 'USER', 'GROUP')),
  target_id   bigint not null,
  reason      text not null,
  status      text not null default 'OPEN' check (status in ('OPEN', 'REVIEWED', 'DISMISSED')),
  reviewed_by bigint references users(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists resource_categories (
  id          bigint generated always as identity primary key,
  name        text not null unique,
  description text not null default ''
);

create table if not exists resources (
  id           bigint generated always as identity primary key,
  category_id  bigint references resource_categories(id) on delete set null,
  title        text not null,
  summary      text not null default '',
  content      text not null default '',
  external_url text not null default '',
  published_by bigint references users(id) on delete set null,
  is_published boolean not null default false,
  created_at   timestamptz not null default now()
);

-- ---------- Added after the first version ----------
-- "alter ... add column if not exists" adds a column to a table that already has data, without losing anything.

-- Adult mentors (from MENTOR_EMAILS): can sign up at any age and be group moderators, but have no admin powers.
alter table users add column if not exists is_mentor boolean not null default false;

-- Every group says what it's for, has rules, and a limit on members (25 unless an admin changes it).
alter table groups add column if not exists rules text not null default '';
alter table groups add column if not exists max_members integer not null default 25;

-- Who passed the moderator safety course. A group opens when 2 trained moderators (at least 1 adult) look after it.
create table if not exists course_completions (
  user_id   bigint primary key references users(id) on delete cascade,
  score     integer not null,
  passed_at timestamptz not null default now()
);

-- Password reset links. Only a fingerprint (hash) of each link is kept. A link works once, and only until expires_at.
-- made_by: the admin who made it (empty when it came by email).
create table if not exists password_resets (
  token_hash  text primary key,
  user_id     bigint not null references users(id) on delete cascade,
  made_by     bigint references users(id) on delete set null,
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
