-- Proximity engine: given a user who just updated their location, find which
-- observers should now be notified about which targets, in BOTH directions.
--
-- Model (see PLAN.md §1): for an ordered pair (observer A, target B), notify A
-- about B when they are accepted friends, distance(A,B) <= A's effective radius,
-- B is visible (not stealth + sharing on), and this is a fresh far->near
-- transition (hysteresis + cooldown guard against spam).

-- Effective detection radius is the observer's setting: a custom override if set,
-- otherwise the default for their mode. Stealth still receives at the normal radius.
create or replace function public.effective_radius_m(p_mode presence_mode, p_custom integer)
returns integer
language sql
immutable
as $$
  select coalesce(
    p_custom,
    case p_mode
      when 'party' then 250
      when 'normal' then 2000
      when 'travel' then 50000
      when 'stealth' then 2000
      else 2000
    end
  );
$$;

-- A user is visible to others (can trigger their notifications) only when they
-- are sharing and not in stealth mode.
create or replace function public.is_visible(p_mode presence_mode, p_sharing boolean)
returns boolean
language sql
immutable
as $$
  select p_sharing and p_mode <> 'stealth';
$$;

-- Return column names are kept distinct from real table column names
-- (observer_id/target_id/distance_m) to avoid PL/pgSQL variable/column ambiguity.
drop function if exists public.check_proximity(uuid);
create function public.check_proximity(p_user uuid)
returns table (obs_id uuid, tgt_id uuid, dist_m double precision)
language plpgsql
security definer
set search_path = public
as $$
declare
  exit_factor constant double precision := 1.2; -- hysteresis: leave at radius*1.2
  cooldown constant interval := interval '30 minutes';
begin
  return query
  with me as (
    select l.user_id, l.geog, pr.mode, pr.custom_radius_m, pr.sharing_enabled
    from locations l
    join user_presence pr on pr.user_id = l.user_id
    where l.user_id = p_user
  ),
  friends as (
    select case when f.requester_id = p_user then f.addressee_id else f.requester_id end as friend_id
    from friendships f
    where f.status = 'accepted'
      and (f.requester_id = p_user or f.addressee_id = p_user)
  ),
  friend_data as (
    select fr.friend_id, l.geog, pr.mode, pr.custom_radius_m, pr.sharing_enabled
    from friends fr
    join locations l on l.user_id = fr.friend_id
    join user_presence pr on pr.user_id = fr.friend_id
  ),
  pairs as (
    -- direction 1: I observe each friend (observer = me)
    select
      me.user_id as obs,
      fd.friend_id as tgt,
      ST_Distance(me.geog, fd.geog) as dist,
      public.effective_radius_m(me.mode, me.custom_radius_m) as radius,
      public.is_visible(fd.mode, fd.sharing_enabled) as target_visible,
      me.sharing_enabled as observer_sharing
    from me cross join friend_data fd
    union all
    -- direction 2: each friend observes me (observer = friend)
    select
      fd.friend_id as obs,
      me.user_id as tgt,
      ST_Distance(fd.geog, me.geog) as dist,
      public.effective_radius_m(fd.mode, fd.custom_radius_m) as radius,
      public.is_visible(me.mode, me.sharing_enabled) as target_visible,
      fd.sharing_enabled as observer_sharing
    from me cross join friend_data fd
  ),
  evaluated as (
    select
      p.obs,
      p.tgt,
      p.dist,
      st.last_notified_at,
      -- hysteresis: once near, stay near until beyond radius*exit_factor
      (case when st.is_near then p.dist <= p.radius * exit_factor
            else p.dist <= p.radius end) as now_near,
      -- notify only on a fresh far->near transition, respecting the cooldown
      (case when st.is_near then p.dist <= p.radius * exit_factor
            else p.dist <= p.radius end)
        and not coalesce(st.is_near, false)
        and (st.last_notified_at is null or now() - st.last_notified_at > cooldown)
        as should_notify
    from pairs p
    left join proximity_state st on st.observer_id = p.obs and st.target_id = p.tgt
    where p.observer_sharing   -- observer must be sharing to receive alerts
      and p.target_visible     -- target must be visible to trigger them
  ),
  upsert_state as (
    insert into proximity_state (observer_id, target_id, is_near, last_distance_m, last_notified_at, updated_at)
    select
      e.obs, e.tgt, e.now_near, e.dist,
      case when e.should_notify then now() else e.last_notified_at end,
      now()
    from evaluated e
    on conflict (observer_id, target_id) do update
      set is_near = excluded.is_near,
          last_distance_m = excluded.last_distance_m,
          last_notified_at = excluded.last_notified_at,
          updated_at = now()
  ),
  log_events as (
    insert into proximity_events (observer_id, target_id, distance_m)
    select e.obs, e.tgt, e.dist from evaluated e where e.should_notify
  )
  select e.obs, e.tgt, e.dist from evaluated e where e.should_notify;
end;
$$;

-- Only the backend (service role / Edge Function) may run these.
revoke execute on function public.check_proximity(uuid) from public, anon, authenticated;
grant execute on function public.check_proximity(uuid) to service_role;
revoke execute on function public.effective_radius_m(presence_mode, integer) from public, anon, authenticated;
revoke execute on function public.is_visible(presence_mode, boolean) from public, anon, authenticated;
