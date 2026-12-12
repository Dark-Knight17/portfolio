-- Count unique visitors by an anonymous random ID kept in the visitor's browser
-- (localStorage), not only by IP. Mobile carriers using carrier-grade NAT hand the
-- same person a new public IP on almost every connection, which made every visit
-- look like a new visitor. The ID is a random UUID with no personal data; rows
-- without one (older rows, or browsers with storage disabled) fall back to IP.

alter table public.portfolio_visits
  add column if not exists visitor_id text;

alter table public.portfolio_visits
  drop constraint if exists portfolio_visits_visitor_id_format;

alter table public.portfolio_visits
  add constraint portfolio_visits_visitor_id_format
  check (visitor_id is null or visitor_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');

create index if not exists idx_portfolio_visits_visitor_visited_at
  on public.portfolio_visits (visitor_id, visited_at desc)
  where visitor_id is not null;

-- Replace the 3-argument version. The new p_visitor_id defaults to null, so an
-- edge function still calling with three named arguments keeps working.
drop function if exists public.record_portfolio_visit(text, text, int);

create or replace function public.record_portfolio_visit(
  p_ip text,
  p_path text default '/',
  p_dedupe_minutes int default 15,
  p_visitor_id text default null
)
returns table (
  total_visits bigint,
  unique_visitors bigint,
  counted boolean
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_visitor_id text := lower(nullif(trim(p_visitor_id), ''));
  v_recent_exists boolean := false;
  v_counted boolean := false;
  v_total bigint := 0;
  v_unique bigint := 0;
begin
  if v_visitor_id is not null
     and v_visitor_id !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    v_visitor_id := null;
  end if;

  -- Serialize concurrent hits from the same visitor so deduplication is race-free.
  -- Key 1 namespaces visitor IDs, key 2 namespaces IPs.
  if v_visitor_id is not null then
    perform pg_advisory_xact_lock(1, hashtext(v_visitor_id));
  else
    perform pg_advisory_xact_lock(2, hashtext(p_ip));
  end if;

  if p_dedupe_minutes > 0 then
    if v_visitor_id is not null then
      -- With an ID, dedupe on the ID only: other people can share this IP (CGNAT)
      select exists (
        select 1
        from public.portfolio_visits pv
        where pv.visitor_id = v_visitor_id
          and pv.visited_at >= now() - make_interval(mins => p_dedupe_minutes)
      ) into v_recent_exists;
    else
      select exists (
        select 1
        from public.portfolio_visits pv
        where pv.visitor_id is null
          and pv.ip_address = p_ip
          and pv.visited_at >= now() - make_interval(mins => p_dedupe_minutes)
      ) into v_recent_exists;
    end if;
  end if;

  if not v_recent_exists then
    insert into public.portfolio_visits (ip_address, page_path, visitor_id)
    values (p_ip, coalesce(nullif(p_path, ''), '/'), v_visitor_id);
    v_counted := true;
  end if;

  select
    count(*)::bigint,
    count(distinct coalesce('v:' || pv.visitor_id, 'ip:' || pv.ip_address))::bigint
  into v_total, v_unique
  from public.portfolio_visits pv;

  return query select v_total, v_unique, v_counted;
end;
$$;

create or replace function public.get_portfolio_stats()
returns table (
  total_visits bigint,
  unique_visitors bigint,
  visits_today bigint,
  visits_last_7d bigint
)
language sql
security definer
set search_path = public
as $$
  select
    count(*)::bigint as total_visits,
    count(distinct coalesce('v:' || pv.visitor_id, 'ip:' || pv.ip_address))::bigint as unique_visitors,
    count(*) filter (where pv.visited_at >= now() - interval '24 hours')::bigint as visits_today,
    count(*) filter (where pv.visited_at >= now() - interval '7 days')::bigint as visits_last_7d
  from public.portfolio_visits pv;
$$;

revoke all on function public.record_portfolio_visit(text, text, int, text) from public, anon, authenticated;
revoke all on function public.get_portfolio_stats() from public, anon, authenticated;

grant execute on function public.record_portfolio_visit(text, text, int, text) to service_role;
grant execute on function public.get_portfolio_stats() to service_role;
