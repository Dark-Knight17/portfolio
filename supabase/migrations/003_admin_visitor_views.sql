-- Admin views grouped by visitor (anonymous browser ID, falling back to IP),
-- so the dashboard table matches the unique-visitor count.

-- One row per visitor: visits, how many IPs they came from, and their latest IP.
create or replace function public.get_unique_visitors(
  p_limit int default 25,
  p_offset int default 0,
  p_search text default null
)
returns table (
  visitor_id text,
  latest_ip text,
  ip_count bigint,
  visit_count bigint,
  first_seen timestamptz,
  last_seen timestamptz,
  total_matching bigint
)
language sql
security definer
set search_path = public
as $$
  with keyed as (
    select
      pv.*,
      coalesce('v:' || pv.visitor_id, 'ip:' || pv.ip_address) as visitor_key
    from public.portfolio_visits pv
  ),
  matching_keys as (
    select distinct k.visitor_key
    from keyed k
    where p_search is null
       or p_search = ''
       or position(lower(p_search) in lower(k.ip_address)) > 0
       or position(lower(p_search) in coalesce(k.visitor_id, '')) > 0
  ),
  grouped as (
    select
      k.visitor_key,
      max(k.visitor_id) as visitor_id,
      (array_agg(k.ip_address order by k.visited_at desc, k.id desc))[1] as latest_ip,
      count(distinct k.ip_address)::bigint as ip_count,
      count(*)::bigint as visit_count,
      min(k.visited_at) as first_seen,
      max(k.visited_at) as last_seen
    from keyed k
    join matching_keys m on m.visitor_key = k.visitor_key
    group by k.visitor_key
  )
  select
    g.visitor_id,
    g.latest_ip,
    g.ip_count,
    g.visit_count,
    g.first_seen,
    g.last_seen,
    count(*) over ()::bigint as total_matching
  from grouped g
  order by g.last_seen desc, g.visitor_key asc
  limit greatest(1, least(p_limit, 100))
  offset greatest(0, p_offset);
$$;

-- Visit log now also returns the visitor ID and can be searched by it.
-- The return type changes, so the function has to be dropped first.
drop function if exists public.get_recent_visits(int, int, text);

create function public.get_recent_visits(
  p_limit int default 25,
  p_offset int default 0,
  p_search text default null
)
returns table (
  id bigint,
  ip_address text,
  page_path text,
  visited_at timestamptz,
  visitor_id text,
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
    pv.visitor_id,
    count(*) over ()::bigint as total_matching
  from public.portfolio_visits pv
  where p_search is null
     or p_search = ''
     or position(lower(p_search) in lower(pv.ip_address)) > 0
     or position(lower(p_search) in coalesce(pv.visitor_id, '')) > 0
  order by pv.visited_at desc, pv.id desc
  limit greatest(1, least(p_limit, 100))
  offset greatest(0, p_offset);
$$;

revoke all on function public.get_unique_visitors(int, int, text) from public, anon, authenticated;
revoke all on function public.get_recent_visits(int, int, text) from public, anon, authenticated;

grant execute on function public.get_unique_visitors(int, int, text) to service_role;
grant execute on function public.get_recent_visits(int, int, text) to service_role;
