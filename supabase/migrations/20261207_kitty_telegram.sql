-- Kitty Finance Diary: Telegram integration.
-- Every table is closed to the public API (RLS on, no policies). Only the kitty-bot
-- Edge Function reads and writes them, with the service role, after checking the
-- caller's device secret or Telegram's webhook secret.

create table if not exists public.kitty_accounts (
  id uuid primary key default gen_random_uuid(),
  secret_hash text not null,
  created_at timestamptz not null default now(),
  -- Telegram link: set only by the webhook after a valid one-time token.
  tg_chat_id bigint unique,
  tg_name text,
  linked_at timestamptz,
  auto_backup boolean not null default true,
  auto_messages boolean not null default true,
  daily_stats boolean not null default false,
  daily_time text not null default '21:00' check (daily_time ~ '^[0-2][0-9]:[0-5][0-9]$'),
  tz text not null default 'Europe/Warsaw',
  last_daily_date date,
  last_backup_at timestamptz,
  last_backup_hash text,
  summary jsonb,
  summary_at timestamptz
);

create table if not exists public.kitty_link_tokens (
  token_hash text primary key,
  account_id uuid not null references public.kitty_accounts(id) on delete cascade,
  expires_at timestamptz not null,
  used_at timestamptz
);
create index if not exists kitty_link_tokens_account on public.kitty_link_tokens (account_id);

create table if not exists public.kitty_backups (
  id bigserial primary key,
  account_id uuid not null references public.kitty_accounts(id) on delete cascade,
  client_id text not null,
  created_at timestamptz not null default now(),
  content_hash text not null,
  filename text not null,
  content jsonb not null,
  unique (account_id, client_id)
);
create index if not exists kitty_backups_account on public.kitty_backups (account_id, created_at desc);

create table if not exists public.kitty_outbox (
  id bigserial primary key,
  account_id uuid not null references public.kitty_accounts(id) on delete cascade,
  kind text not null check (kind in ('text', 'document')),
  text text,
  backup_id bigint references public.kitty_backups(id) on delete set null,
  dedupe_key text not null unique,
  status text not null default 'pending' check (status in ('pending', 'sent', 'failed', 'skipped')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  locked_until timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists kitty_outbox_due on public.kitty_outbox (next_attempt_at) where status = 'pending';
create index if not exists kitty_outbox_account on public.kitty_outbox (account_id, status);
create index if not exists kitty_outbox_backup on public.kitty_outbox (backup_id);

create table if not exists public.kitty_tg_updates (
  update_id bigint primary key,
  received_at timestamptz not null default now()
);

create table if not exists public.kitty_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  account_id uuid,
  level text not null,
  message text not null
);

create table if not exists public.kitty_config (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table public.kitty_accounts enable row level security;
alter table public.kitty_link_tokens enable row level security;
alter table public.kitty_backups enable row level security;
alter table public.kitty_outbox enable row level security;
alter table public.kitty_tg_updates enable row level security;
alter table public.kitty_log enable row level security;
alter table public.kitty_config enable row level security;
revoke all on public.kitty_accounts, public.kitty_link_tokens, public.kitty_backups, public.kitty_outbox,
  public.kitty_tg_updates, public.kitty_log, public.kitty_config from anon, authenticated;

-- Takes due jobs for one worker: rows are locked for a minute so two workers never send the same job.
create or replace function public.kitty_claim_jobs(n int)
returns setof public.kitty_outbox
language sql
security invoker
set search_path = public
as $$
  update public.kitty_outbox o
     set locked_until = now() + interval '60 seconds', attempts = o.attempts + 1
   where o.id in (
     select id from public.kitty_outbox
      where status = 'pending' and next_attempt_at <= now()
        and (locked_until is null or locked_until < now())
      order by id
      limit n
      for update skip locked)
  returning o.*;
$$;
revoke execute on function public.kitty_claim_jobs(int) from public, anon, authenticated;
