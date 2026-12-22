-- People's finished games per AI model (web/records.js, 전체 기록). Run once in the Supabase SQL editor; running it again changes nothing.
-- game_results.engine names the model a person played to the end ('ariadne', 'teichos', 'theseus', 'titanium', ...). The page leaves
-- it empty for AI-vs-AI games, games played on from a record, and games with an undo or a hint, so those are not counted.
-- Rows from before this file are not copied: their engine was also set for AI-vs-AI games, which cannot be told apart now.
create table if not exists public.model_totals (
  game text not null, model text not null, level text not null,
  w bigint not null default 0, l bigint not null default 0, d bigint not null default 0,   -- the person's wins, losses, draws
  primary key (game, model, level)
);
alter table public.model_totals enable row level security;
revoke all on public.model_totals from anon, authenticated;

create or replace function public.on_model_result() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.mode = 'ai' and new.engine ~ '^[a-z0-9:_-]{1,24}$' and new.result in ('win', 'loss', 'draw') then
    insert into public.model_totals (game, model, level, w, l, d)
    values (new.game, new.engine, coalesce(new.level, ''), (new.result = 'win')::int, (new.result = 'loss')::int, (new.result = 'draw')::int)
    on conflict (game, model, level) do update
      set w = public.model_totals.w + excluded.w, l = public.model_totals.l + excluded.l, d = public.model_totals.d + excluded.d;
  end if;
  return null;
end $$;
drop trigger if exists game_results_model on public.game_results;
create trigger game_results_model after insert on public.game_results for each row execute function public.on_model_result();

create or replace function public.model_stats(p_game text)
returns table (model text, level text, w bigint, l bigint, d bigint)
language sql stable security definer set search_path = '' as $$
  select model, level, w, l, d from public.model_totals where game = p_game;
$$;
revoke all on function public.on_model_result() from public, anon, authenticated;
revoke all on function public.model_stats(text) from public;
grant execute on function public.model_stats(text) to anon, authenticated;
