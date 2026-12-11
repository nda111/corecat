-- tabcat-server and bibcat-server 1.x (database version 2), as they were: for tests/test_migrate.py
create table if not exists users (
  id integer primary key,
  username text not null unique collate nocase,
  password text not null,          -- scrypt hash (see auth.py)
  admin integer not null default 0,
  disabled integer not null default 0,
  created_at real not null,
  last_seen real
);
create table if not exists sessions (
  token text primary key,          -- (stored hashed: see auth.py)
  user_id integer not null references users(id) on delete cascade,
  created_at real not null,
  expires_at real not null,
  agent text
);
create table if not exists invites (
  code text primary key,
  created_by integer references users(id) on delete set null,
  created_at real not null,
  expires_at real,
  used_by integer references users(id) on delete set null,
  used_at real
);
create table if not exists settings (key text primary key, value text not null);
-- sync (each account's tabcat data, kept here and passed between its browsers): changes in the order they came,
-- each numbered (seq) and applied once (its id); now and then a whole copy (a snapshot) the older changes fold into
create table if not exists sync_ops (
  user_id integer not null references users(id) on delete cascade,
  seq integer not null,
  op_id text not null,
  device text,
  at real not null,
  body text not null,
  primary key (user_id, seq),
  unique (user_id, op_id)
);
create table if not exists sync_snapshots (
  user_id integer primary key references users(id) on delete cascade,
  seq integer not null,
  at real not null,
  body text not null
);
create table if not exists device_tabs (  -- each of an account's browsers: its windows and tabs open, as it last said
  user_id integer not null references users(id) on delete cascade,
  device text not null,            -- (the browser's own id for itself, as sync gives it)
  name text not null default '',   -- (how it calls itself: "Chrome on Windows")
  at real not null,
  body text not null,              -- ({windows: [{focused, tabs: [{url, title, icon, pinned, active, group}], groups: [{id, title, color}]}]})
  label text not null default '',  -- (a name given it by the user, in place of its own)
  forgotten real,                  -- (hidden from the list, when: shown again by hand, or once it signs in again after)
  position integer,                -- (its place in the list, as the user put them; none yet: after those, as they came)
  session text,                    -- (the sign-in it last sent from, as the list of sign-ins knows it: to sign it out)
  primary key (user_id, device)
);
-- workspaces shared between accounts: each its own data, kept in step like an account's (its changes numbered,
-- now and then a whole copy), for its members to see and (owner, editors) change. Asked by mail to join.
create table if not exists shares (
  id text primary key,
  root text not null,              -- (the workspace's id, the same in each member's data)
  created_at real not null,
  name text not null default '',   -- (the workspace's name and symbol as last changed, for mail about it)
  symbol text not null default ''
);
create table if not exists share_members (
  share_id text not null references shares(id) on delete cascade,
  user_id integer not null references users(id) on delete cascade,
  role text not null,              -- owner (one) | manager | editor | viewer
  at real not null,
  primary key (share_id, user_id)
);
create table if not exists share_ops (
  share_id text not null references shares(id) on delete cascade,
  seq integer not null,
  op_id text not null,
  user_id integer,
  device text,
  at real not null,
  body text not null,
  primary key (share_id, seq),
  unique (share_id, op_id)
);
create table if not exists share_snapshots (
  share_id text primary key references shares(id) on delete cascade,
  seq integer not null,
  at real not null,
  body text not null
);
create table if not exists mail (  -- each account's mailbox: asked to join a share, and the answers to its own asking
  id integer primary key,
  to_id integer not null references users(id) on delete cascade,
  from_id integer references users(id) on delete set null,
  from_name text not null default '', -- (who sent it, as they were then: kept after their account goes)
  kind text not null,              -- invite | reply | removed (let go by its owner) | left (someone left the owner's)
  share_id text,                   -- (the share it's about; kept, by name, after it goes)
  ws_name text not null default '',
  ws_symbol text not null default '',
  role text,                       -- (an invite: as what)
  answer text,                     -- (an invite: accepted | declined once answered; a reply: which)
  invite_id integer,               -- (a reply: to which invite)
  at real not null,
  answered_at real,
  deleted real,                    -- (put away by its owner: kept a while, to be undone)
  seen real                        -- (when its owner first had the Mailbox open with it in: read)
);
create index if not exists mail_to on mail(to_id, at);
create index if not exists mail_share on mail(share_id, kind);  -- (a share's invites: asked, taken back, ended with it)
create index if not exists mail_from on mail(from_id, kind);    -- (an account's invites waiting: how many)
create index if not exists share_members_user on share_members(user_id);
create table if not exists events (  -- the security record (see app.log): sign-ins, changes, an admin's doings
  id integer primary key,
  at real not null,
  user_id integer,                 -- (the account it's about; kept after the account goes, by name)
  username text,
  kind text not null,
  ip text,
  agent text,
  actor text,                      -- (an admin's doing: whose)
  detail text,
  tried text                       -- (signing in: the username typed, which may be no account's)
);
create index if not exists events_at on events(at);
create index if not exists events_user on events(user_id, at);
create index if not exists sessions_user on sessions(user_id);
create index if not exists sessions_short on sessions(substr(token, 1, 16));
create index if not exists device_tabs_session on device_tabs(session);
create index if not exists device_tabs_device on device_tabs(device);
create index if not exists mail_deleted on mail(deleted) where deleted is not null;
create index if not exists invites_created_by on invites(created_by);
create index if not exists invites_used_by on invites(used_by);
-- (added by 1.x's _v1, for files from before: in every 1.x file at version 2)
alter table users add column space text;
alter table users add column totp_secret text;
alter table users add column totp_pending text;
alter table users add column totp_step integer;
alter table users add column recovery text;
alter table users add column name text;
alter table users add column avatar text;
alter table users add column avatar_at real;
alter table sessions add column ip text;
alter table sessions add column last_seen real;
create unique index if not exists users_space on users(space);
pragma user_version = 2;
