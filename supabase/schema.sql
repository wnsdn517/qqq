-- Supabase backend for the web games (web/records.js, Cloud).
-- Run once in the Supabase SQL editor. The browser uses only the publishable (anon) key:
-- tables are closed to anon (RLS on, no policies, no grants); everything goes through the
-- SECURITY DEFINER functions below, which never return the ip column.

create table if not exists public.game_results (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  game text not null check (game ~ '^[a-z0-9]{1,24}$'),
  mode text not null check (mode in ('ai', 'local', 'online')),
  level text check (level is null or level ~ '^[a-z0-9_-]{1,24}$'),
  result text not null check (result in ('win', 'loss', 'draw', 'p1', 'p2')),
  engine text check (engine is null or length(engine) <= 40),
  rated boolean not null default true,          -- false: played on from a record, other engine, AI vs AI
  ip inet
);
create index if not exists game_results_ip_time on public.game_results (ip, created_at);

create table if not exists public.shared_records (
  id text primary key,
  created_at timestamptz not null default now(),
  game text not null check (game ~ '^[a-z0-9]{1,24}$'),
  record jsonb not null check (pg_column_size(record) < 200000),
  hash text generated always as (md5(record::text)) stored,
  ip inet
);
create index if not exists shared_records_hash on public.shared_records (game, hash);
create index if not exists shared_records_ip_time on public.shared_records (ip, created_at);

alter table public.game_results enable row level security;
alter table public.shared_records enable row level security;
revoke all on public.game_results, public.shared_records from anon, authenticated;

-- caller's IP from the API gateway headers (PostgREST request.headers)
create or replace function public.client_ip() returns inet
language plpgsql stable set search_path = '' as $$
declare h json; v text;
begin
  begin h := current_setting('request.headers', true)::json; exception when others then return null; end;
  v := coalesce(h->>'cf-connecting-ip', split_part(h->>'x-forwarded-for', ',', 1), h->>'x-real-ip');
  begin return nullif(trim(v), '')::inet; exception when others then return null; end;
end $$;

-- one finished game; silently ignored past 30 a minute from one IP
create or replace function public.submit_result(p_game text, p_mode text, p_level text, p_result text, p_engine text default null, p_rated boolean default true)
returns void language plpgsql security definer set search_path = '' as $$
declare v_ip inet := public.client_ip();
begin
  if v_ip is not null and (select count(*) from public.game_results where ip = v_ip and created_at > now() - interval '1 minute') >= 30 then return; end if;
  insert into public.game_results (game, mode, level, result, engine, rated, ip)
  values (p_game, p_mode, nullif(p_level, ''), p_result, nullif(p_engine, ''), coalesce(p_rated, true), v_ip);
end $$;

-- upload a record, returns its short id (the same id for the same record); 10 a minute per IP
create or replace function public.share_record(p_game text, p_record jsonb)
returns text language plpgsql security definer set search_path = '' as $$
declare v_ip inet := public.client_ip(); v_id text; i int;
begin
  select id into v_id from public.shared_records where game = p_game and hash = md5(p_record::text) limit 1;
  if v_id is not null then return v_id; end if;
  if v_ip is not null and (select count(*) from public.shared_records where ip = v_ip and created_at > now() - interval '1 minute') >= 10 then
    raise exception 'rate limited';
  end if;
  for i in 1..5 loop
    v_id := '';
    for j in 1..8 loop v_id := v_id || substr('23456789abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ', 1 + floor(random() * 55)::int, 1); end loop;
    begin
      insert into public.shared_records (id, game, record, ip) values (v_id, p_game, p_record, v_ip);
      return v_id;
    exception when unique_violation then null;
    end;
  end loop;
  raise exception 'no free id';
end $$;

create or replace function public.get_shared_record(p_id text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('game', game, 'record', record) from public.shared_records where id = p_id;
$$;

revoke all on function public.client_ip() from public, anon, authenticated;
revoke all on function public.submit_result(text, text, text, text, text, boolean), public.share_record(text, jsonb),
  public.get_shared_record(text) from public;
grant execute on function public.submit_result(text, text, text, text, text, boolean), public.share_record(text, jsonb),
  public.get_shared_record(text) to anon, authenticated;

-- ---- visits: one row per page load (vid = random id kept in the browser's localStorage) ----
create table if not exists public.visits (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  vid text not null check (vid ~ '^[A-Za-z0-9]{8,32}$'),
  page text not null check (page ~ '^[a-z0-9-]{1,32}$'),
  ip inet
);
create index if not exists visits_ip_time on public.visits (ip, created_at);

create or replace function public.log_visit(p_vid text, p_page text)
returns void language plpgsql security definer set search_path = '' as $$
declare v_ip inet := public.client_ip();
begin
  if v_ip is not null and (select count(*) from public.visits where ip = v_ip and created_at > now() - interval '1 minute') >= 60 then return; end if;
  insert into public.visits (vid, page, ip) values (p_vid, p_page, v_ip);
end $$;

-- ---- running totals: bumped by triggers on every insert, so reads never scan the raw rows ----
-- (the raw tables stay as the log with IPs; created while they were empty, so no backfill)
create table if not exists public.result_totals (
  game text not null, level text not null, w bigint not null default 0, l bigint not null default 0, d bigint not null default 0,
  primary key (game, level)
);
create table if not exists public.counters (       -- day '0001-01-01' = all time; "today" is the Korean calendar day
  day date not null, key text not null, n bigint not null default 0, primary key (day, key)
);
create table if not exists public.visitors (vid text primary key);
create table if not exists public.day_visitors (day date not null, vid text not null, primary key (day, vid));
alter table public.visits enable row level security;
alter table public.result_totals enable row level security;
alter table public.counters enable row level security;
alter table public.visitors enable row level security;
alter table public.day_visitors enable row level security;
revoke all on public.visits, public.result_totals, public.counters, public.visitors, public.day_visitors from anon, authenticated;

create or replace function public.bump(p_key text) returns void
language sql security definer set search_path = '' as $$
  insert into public.counters (day, key, n) values ((now() at time zone 'Asia/Seoul')::date, p_key, 1), ('0001-01-01', p_key, 1)
  on conflict (day, key) do update set n = public.counters.n + 1;
$$;

create or replace function public.on_result() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public.bump('plays');
  if new.mode = 'ai' and new.rated and new.level in ('easy', 'normal', 'hard') and new.result in ('win', 'loss', 'draw') then
    insert into public.result_totals (game, level, w, l, d)
    values (new.game, new.level, (new.result = 'win')::int, (new.result = 'loss')::int, (new.result = 'draw')::int)
    on conflict (game, level) do update set w = public.result_totals.w + excluded.w, l = public.result_totals.l + excluded.l, d = public.result_totals.d + excluded.d;
  end if;
  return null;
end $$;

create or replace function public.on_visit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare rc int;
begin
  perform public.bump('visits');
  insert into public.visitors (vid) values (new.vid) on conflict do nothing;
  get diagnostics rc = row_count;
  if rc > 0 then
    insert into public.counters (day, key, n) values ('0001-01-01', 'visitors', 1) on conflict (day, key) do update set n = public.counters.n + 1;
  end if;
  insert into public.day_visitors (day, vid) values ((now() at time zone 'Asia/Seoul')::date, new.vid) on conflict do nothing;
  get diagnostics rc = row_count;
  if rc > 0 then
    insert into public.counters (day, key, n) values ((now() at time zone 'Asia/Seoul')::date, 'visitors', 1) on conflict (day, key) do update set n = public.counters.n + 1;
  end if;
  return null;
end $$;

create or replace function public.on_share() returns trigger
language plpgsql security definer set search_path = '' as $$
begin perform public.bump('shared'); return null; end $$;

drop trigger if exists game_results_count on public.game_results;
create trigger game_results_count after insert on public.game_results for each row execute function public.on_result();
drop trigger if exists visits_count on public.visits;
create trigger visits_count after insert on public.visits for each row execute function public.on_visit();
drop trigger if exists shared_records_count on public.shared_records;
create trigger shared_records_count after insert on public.shared_records for each row execute function public.on_share();

-- everyone's results vs the AI per game and level (player's side: w = player won)
create or replace function public.global_stats()
returns table (game text, level text, w bigint, l bigint, d bigint)
language sql stable security definer set search_path = '' as $$
  select game, level, w, l, d from public.result_totals;
$$;

-- site counters: { today_|total_ + visitors, visits, plays, shared }
create or replace function public.site_stats()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_object_agg(case when day = '0001-01-01' then 'total_' else 'today_' end || key, n), '{}'::jsonb)
  from public.counters
  where day in ('0001-01-01', (now() at time zone 'Asia/Seoul')::date);
$$;

revoke all on function public.bump(text), public.on_result(), public.on_visit(), public.on_share() from public, anon, authenticated;
revoke all on function public.log_visit(text, text), public.site_stats(), public.global_stats() from public;
grant execute on function public.log_visit(text, text), public.site_stats(), public.global_stats() to anon, authenticated;
