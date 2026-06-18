-- Client-facing entry point: the app calls this (via the report-location Edge
-- Function) to store its latest position and get back the proximity matches that
-- should trigger a push. SECURITY DEFINER so it can run check_proximity, which is
-- revoked from the authenticated role.
create or replace function public.report_location(
  p_lat double precision,
  p_lng double precision,
  p_accuracy real default null
)
returns table (obs_id uuid, tgt_id uuid, dist_m double precision)
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'not authenticated';
  end if;

  insert into locations (user_id, geog, accuracy_m, updated_at)
  values (uid, ST_SetSRID(ST_MakePoint(p_lng, p_lat), 4326)::geography, p_accuracy, now())
  on conflict (user_id) do update
    set geog = excluded.geog,
        accuracy_m = excluded.accuracy_m,
        updated_at = now();

  return query select * from public.check_proximity(uid);
end;
$$;

revoke execute on function public.report_location(double precision, double precision, real) from public, anon;
grant execute on function public.report_location(double precision, double precision, real) to authenticated;
