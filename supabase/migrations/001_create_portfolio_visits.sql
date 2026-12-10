-- Portfolio anonymous IP-only visitor analytics schema
-- Stores strictly IP address, visited path, and timestamp (no names, emails, or cookies).

create table if not exists public.portfolio_visits (
  id bigint generated always as identity primary key,
  ip_address text not null,
  page_path text not null default '/',
  visited_at timestamptz not null default now()
);

create index if not exists idx_portfolio_visits_visited_at
  on public.portfolio_visits (visited_at desc);

create index if not exists idx_portfolio_visits_ip_visited_at
  on public.portfolio_visits (ip_address, visited_at desc);

-- Lock down direct PostgREST access: all reads/writes must go through the Edge Function
alter table public.portfolio_visits enable row level security;

revoke all on table public.portfolio_visits from public, anon, authenticated;
grant select, insert on table public.portfolio_visits to service_role;
grant usage, select on sequence public.portfolio_visits_id_seq to service_role;

-- Record a visit with per-IP deduplication window (default 15 minutes)
create or replace function public.record_portfolio_visit(
  p_ip text,
  p_path text default '/',
  p_dedupe_minutes int default 15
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
  v_recent_exists boolean := false;
  v_counted boolean := false;
  v_total bigint := 0;
  v_unique bigint := 0;
begin
  -- Serialize concurrent hits from the same IP so deduplication is race-free
  perform pg_advisory_xact_lock(hashtext(p_ip));

  if p_dedupe_minutes > 0 then
    select exists (
      select 1
      from public.portfolio_visits pv
      where pv.ip_address = p_ip
        and pv.visited_at >= now() - make_interval(mins => p_dedupe_minutes)
    ) into v_recent_exists;
  end if;

  if not v_recent_exists then
    insert into public.portfolio_visits (ip_address, page_path)
    values (p_ip, coalesce(nullif(p_path, ''), '/'));
    v_counted := true;
  end if;

  select
    count(*)::bigint,
    count(distinct pv.ip_address)::bigint
  into v_total, v_unique
  from public.portfolio_visits pv;

  return query select v_total, v_unique, v_counted;
end;
$$;

-- Return aggregate visit counters (safe for public + admin summaries)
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
    count(distinct pv.ip_address)::bigint as unique_visitors,
    count(*) filter (where pv.visited_at >= now() - interval '24 hours')::bigint as visits_today,
    count(*) filter (where pv.visited_at >= now() - interval '7 days')::bigint as visits_last_7d
  from public.portfolio_visits pv;
$$;

-- Return paginated unique visitor IPs ordered by most recent visit (admin only)
create or replace function public.get_unique_visitor_ips(
  p_limit int default 25,
  p_offset int default 0,
  p_search text default null
)
returns table (
  ip_address text,
  visit_count bigint,
  first_seen timestamptz,
  last_seen timestamptz,
  total_matching bigint
)
language sql
security definer
set search_path = public
as $$
  with grouped as (
    select
      pv.ip_address,
      count(*)::bigint as visit_count,
      min(pv.visited_at) as first_seen,
      max(pv.visited_at) as last_seen
    from public.portfolio_visits pv
    where p_search is null
       or p_search = ''
       or position(lower(p_search) in lower(pv.ip_address)) > 0
    group by pv.ip_address
  )
  select
    g.ip_address,
    g.visit_count,
    g.first_seen,
    g.last_seen,
    count(*) over ()::bigint as total_matching
  from grouped g
  order by g.last_seen desc, g.ip_address asc
  limit greatest(1, least(p_limit, 100))
  offset greatest(0, p_offset);
$$;

-- Return paginated chronological visit log (admin only)
create or replace function public.get_recent_visits(
  p_limit int default 25,
  p_offset int default 0,
  p_search text default null
)
returns table (
  id bigint,
  ip_address text,
  page_path text,
  visited_at timestamptz,
  total_matching bigint
)
language sql
security definer
set search_path = public
as $$
  select
    pv.id,
    pv.ip_address,
    pv.page_path,
    pv.visited_at,
    count(*) over ()::bigint as total_matching
  from public.portfolio_visits pv
  where p_search is null
     or p_search = ''
     or position(lower(p_search) in lower(pv.ip_address)) > 0
  order by pv.visited_at desc, pv.id desc
  limit greatest(1, least(p_limit, 100))
  offset greatest(0, p_offset);
$$;

-- Restrict all RPC execution exclusively to service_role
revoke all on function public.record_portfolio_visit(text, text, int) from public, anon, authenticated;
revoke all on function public.get_portfolio_stats() from public, anon, authenticated;
revoke all on function public.get_unique_visitor_ips(int, int, text) from public, anon, authenticated;
revoke all on function public.get_recent_visits(int, int, text) from public, anon, authenticated;

grant execute on function public.record_portfolio_visit(text, text, int) to service_role;
grant execute on function public.get_portfolio_stats() to service_role;
grant execute on function public.get_unique_visitor_ips(int, int, text) to service_role;
grant execute on function public.get_recent_visits(int, int, text) to service_role;
