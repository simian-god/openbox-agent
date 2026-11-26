-- Sunder Salon's own tables. The core's are applied first (PKG-4), so
-- nothing here creates them.
--
-- Named `0001_demo-salon.sql`, after this agent's own `name` in
-- agent.config.ts, rather than `0001_agent.sql`, which is what the
-- skill's template is called. `ob_migrations` keys a migration by its
-- name alone, with no agent_id, so two agents sharing one database both
-- claim `agent/0001_agent.sql` and the second one refuses to migrate:
-- "A migration that has already run must never be edited." DATA-1 says a
-- database may hold several agents, so that is a real collision and not a
-- hypothetical one. Known K34, and checklist item 12. A migration named
-- after its agent cannot collide, because the name is already the agent's
-- id in every table. This file is the worked example of that.
--
-- DATA-5: row level security goes on every table, in the same migration
-- that creates it. `openbox migrate` reads the schema afterwards and
-- refuses to finish if any table has it off. No policies are added, so
-- nothing but the service key reads these: on Supabase the anon key is
-- public, and a table with security off is a table the internet reads.
--
-- DATA-1: every row carries `agent_id`, because one database can hold
-- several agents and a query that forgets the filter reads another
-- agent's data. `ctx.db` stamps it on the way in and filters it on the
-- way out, so no tool can forget.

-- The price list. The tools read price and length from here rather than
-- from code, so the owner can change a price without a deploy.
create table if not exists services (
  id           uuid        primary key default gen_random_uuid(),
  seq          bigserial,
  agent_id     text        not null,
  slug         text        not null,
  name         text        not null,
  duration_min integer     not null check (duration_min > 0),
  price_inr    integer     not null check (price_inr >= 0),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

-- One row per service per agent, which is what makes the seed safe to
-- run twice.
create unique index if not exists services_agent_slug_idx
  on services (agent_id, slug);

alter table services enable row level security;

-- The appointment book. One row per booking, cancelled rows kept rather
-- than deleted, so a cancellation is visible afterwards.
create table if not exists appointments (
  id             uuid        primary key default gen_random_uuid(),
  seq            bigserial,
  agent_id       text        not null,
  -- PRIV-3: erasing a person takes their bookings with them, rather than
  -- leaving rows behind that nobody thought to clear.
  person_id      uuid        not null references ob_people (id) on delete cascade,
  service_slug   text        not null,
  starts_at      timestamptz not null,
  ends_at        timestamptz not null,
  status         text        not null default 'booked'
                 check (status in ('booked', 'cancelled')),
  -- Which turn booked it, for reading a conversation back against the
  -- row it produced. Plain uuid and no foreign key: a turn can be swept
  -- by retention and that must not take the booking with it.
  booked_in_turn uuid,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (ends_at > starts_at)
);

-- Reading one person's bookings, which is get_my_appointments.
create index if not exists appointments_agent_person_idx
  on appointments (agent_id, person_id, starts_at desc);

-- Reading a day, which is every availability question.
create index if not exists appointments_agent_day_idx
  on appointments (agent_id, starts_at);

-- One chair, so one booked appointment can start at any given moment.
-- The tools check for overlaps before they write, and this is what holds
-- when two of them check at the same instant and both find it free.
-- Partial, so cancelled rows do not keep a slot reserved.
create unique index if not exists appointments_one_chair_idx
  on appointments (agent_id, starts_at)
  where status = 'booked';

alter table appointments enable row level security;

-- Time the owner has taken out of the day. Not a booking: nobody is
-- coming, the chair is simply not available.
create table if not exists slot_blocks (
  id         uuid        primary key default gen_random_uuid(),
  seq        bigserial,
  agent_id   text        not null,
  starts_at  timestamptz not null,
  ends_at    timestamptz not null,
  reason     text        not null,
  -- The operator who made it. `set null` and not `cascade`: a block is
  -- the salon's record, and erasing the owner must not quietly reopen a
  -- holiday the salon is closed for.
  created_by uuid        references ob_people (id) on delete set null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index if not exists slot_blocks_agent_day_idx
  on slot_blocks (agent_id, starts_at);

alter table slot_blocks enable row level security;
