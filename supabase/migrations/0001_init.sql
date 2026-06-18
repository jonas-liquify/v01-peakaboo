-- Friends Map — initial schema (profiles, friendships, presence, locations, push, proximity)
-- Privacy model: raw locations are NEVER readable by other clients. Proximity is computed
-- server-side; clients only ever read proximity_state / proximity_events where they are the observer.

create extension if not exists postgis;

-- ============================================================
-- profiles
-- ============================================================
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text unique not null,
  display_name text,
  avatar_url text,
  created_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- Basic profile fields are readable by any authenticated user (needed to find & add friends).
create policy "profiles readable by authenticated"
  on public.profiles for select to authenticated using (true);
create policy "users insert own profile"
  on public.profiles for insert to authenticated with check (auth.uid() = id);
create policy "users update own profile"
  on public.profiles for update to authenticated using (auth.uid() = id);

-- ============================================================
-- friendships
-- ============================================================
create type friendship_status as enum ('pending', 'accepted', 'blocked');

create table public.friendships (
  id uuid primary key default gen_random_uuid(),
  requester_id uuid not null references public.profiles (id) on delete cascade,
  addressee_id uuid not null references public.profiles (id) on delete cascade,
  status friendship_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint friendship_distinct check (requester_id <> addressee_id),
  unique (requester_id, addressee_id)
);
alter table public.friendships enable row level security;
create index friendships_addressee_idx on public.friendships (addressee_id);
create index friendships_requester_idx on public.friendships (requester_id);

create policy "users see own friendships"
  on public.friendships for select to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);
create policy "users send friend requests"
  on public.friendships for insert to authenticated
  with check (auth.uid() = requester_id);
create policy "involved users update friendship"
  on public.friendships for update to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);
create policy "involved users delete friendship"
  on public.friendships for delete to authenticated
  using (auth.uid() = requester_id or auth.uid() = addressee_id);

-- Helper: are two users accepted friends?
create or replace function public.are_friends(a uuid, b uuid)
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.friendships f
    where f.status = 'accepted'
      and ((f.requester_id = a and f.addressee_id = b)
        or (f.requester_id = b and f.addressee_id = a))
  );
$$;

-- ============================================================
-- user_presence (mode + radius override)
-- ============================================================
create type presence_mode as enum ('normal', 'party', 'travel', 'stealth');

create table public.user_presence (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  mode presence_mode not null default 'normal',
  custom_radius_m integer,
  sharing_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.user_presence enable row level security;
create policy "users manage own presence"
  on public.user_presence for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================
-- locations (latest only — no history, by design)
-- ============================================================
create table public.locations (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  geog geography (Point, 4326) not null,
  accuracy_m real,
  updated_at timestamptz not null default now()
);
alter table public.locations enable row level security;
create index locations_geog_idx on public.locations using gist (geog);

-- Only the owner can read/write their own raw location. No cross-user read policy:
-- distance checks run in security-definer functions / the service role.
create policy "users manage own location"
  on public.locations for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================
-- push_tokens
-- ============================================================
create table public.push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  expo_token text not null,
  platform text,
  updated_at timestamptz not null default now(),
  unique (user_id, expo_token)
);
alter table public.push_tokens enable row level security;
create policy "users manage own push tokens"
  on public.push_tokens for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ============================================================
-- proximity_state (hysteresis / anti-spam, per observer->target pair)
-- ============================================================
create table public.proximity_state (
  observer_id uuid not null references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  is_near boolean not null default false,
  last_distance_m double precision,
  last_notified_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (observer_id, target_id)
);
alter table public.proximity_state enable row level security;
-- Clients may read their own observations; writes happen only via service role / definer fns.
create policy "users read own proximity state"
  on public.proximity_state for select to authenticated
  using (auth.uid() = observer_id);

-- ============================================================
-- proximity_events (log of triggered alerts)
-- ============================================================
create table public.proximity_events (
  id uuid primary key default gen_random_uuid(),
  observer_id uuid not null references public.profiles (id) on delete cascade,
  target_id uuid not null references public.profiles (id) on delete cascade,
  distance_m double precision,
  created_at timestamptz not null default now()
);
alter table public.proximity_events enable row level security;
create index proximity_events_observer_idx on public.proximity_events (observer_id, created_at desc);
create policy "users read own proximity events"
  on public.proximity_events for select to authenticated
  using (auth.uid() = observer_id);

-- ============================================================
-- Auto-provision profile + presence on signup
-- ============================================================
create or replace function public.handle_new_user()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  uname text;
begin
  uname := coalesce(new.raw_user_meta_data ->> 'username', split_part(new.email, '@', 1));
  -- Ensure uniqueness with a short id suffix if the desired username is taken.
  if exists (select 1 from public.profiles where username = uname) then
    uname := uname || '_' || substr(new.id::text, 1, 6);
  end if;

  insert into public.profiles (id, username, display_name)
  values (new.id, uname, coalesce(new.raw_user_meta_data ->> 'display_name', uname));

  insert into public.user_presence (user_id) values (new.id);
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();
