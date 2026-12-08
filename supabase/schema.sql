-- 記帳本：Supabase 資料表
-- 在 Supabase 後台 → SQL Editor 貼上整段執行一次即可。

create table if not exists public.transactions (
  id                uuid primary key,
  user_id           uuid not null default auth.uid() references auth.users (id) on delete cascade,
  type              text not null check (type in ('expense', 'income', 'invest')),
  amount            numeric(14, 2) not null check (amount >= 0),
  category          text not null,
  date              date not null,
  note              text not null default '',
  updated_at        timestamptz not null,           -- 裝置上最後修改的時間（決定誰蓋過誰）
  deleted           boolean not null default false, -- 軟刪除，讓刪除也能同步到其他裝置
  server_updated_at timestamptz not null default now() -- 伺服器收到的時間（用來增量下載）
);
create index if not exists transactions_user_sync_idx on public.transactions (user_id, server_updated_at);

create table if not exists public.user_settings (
  user_id           uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  data              jsonb not null,                 -- 分類、預算
  updated_at        timestamptz not null,
  server_updated_at timestamptz not null default now()
);

-- 舊版資料表升級：允許「投資」類型
alter table public.transactions drop constraint if exists transactions_type_check;
alter table public.transactions add constraint transactions_type_check check (type in ('expense', 'income', 'invest'));

-- 每次寫入都由伺服器蓋上時間戳
create or replace function public.touch_server_updated_at() returns trigger
language plpgsql as $$
begin
  new.server_updated_at := clock_timestamp();
  return new;
end $$;

drop trigger if exists transactions_touch on public.transactions;
create trigger transactions_touch before insert or update on public.transactions
  for each row execute function public.touch_server_updated_at();

drop trigger if exists user_settings_touch on public.user_settings;
create trigger user_settings_touch before insert or update on public.user_settings
  for each row execute function public.touch_server_updated_at();

-- 只能讀寫自己的資料
alter table public.transactions  enable row level security;
alter table public.user_settings enable row level security;

drop policy if exists "own transactions" on public.transactions;
create policy "own transactions" on public.transactions
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists "own settings" on public.user_settings;
create policy "own settings" on public.user_settings
  for all using (user_id = auth.uid()) with check (user_id = auth.uid());
