-- Reflect. のクラウド保存先。Supabase の SQL Editor に全文を貼り付けて1回実行する。
create table if not exists public.records (
  user_id    uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  id         text        not null,
  kind       text        not null check (kind in ('memo','insight','hypothesis','question','action','conversation','message','report')),
  data       jsonb       not null,
  created_at timestamptz not null,
  updated_at timestamptz not null,
  deleted    boolean     not null default false,
  server_at  timestamptz not null default clock_timestamp(),
  primary key (user_id, id)
);
create index if not exists records_pull on public.records (user_id, server_at, id);

-- 本人の行だけを読み書きできるようにする（RLS）
alter table public.records enable row level security;
revoke all on public.records from anon;
grant select, insert, update, delete on public.records to authenticated;
drop policy if exists "own records" on public.records;
create policy "own records" on public.records for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

-- 古い内容で新しい内容を上書きしない。受信時刻も記録する
create or replace function public.records_guard() returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.updated_at < old.updated_at then
    return null;
  end if;
  new.server_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists records_guard on public.records;
create trigger records_guard before insert or update on public.records
  for each row execute function public.records_guard();
