-- =============================================================================
-- FinDeck v3.0 Cloud Materials & Polymorphic Analysis — Supabase Schema (Hardened)
-- Run once (or re-run safely) in Supabase Dashboard -> SQL Editor
-- =============================================================================

-- 1. Create private Storage bucket for original material files & .findeck.json packs (max 15 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'findeck-materials',
  'findeck-materials',
  false,
  15728640,
  array[
    'text/markdown',
    'text/plain',
    'text/html',
    'application/pdf',
    'application/json',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Create polymorphic materials metadata & structured analysis table
create table if not exists public.findeck_materials (
  id text primary key,
  title text not null,
  file_name text not null,
  format text not null,
  mime_type text not null,
  size_bytes integer not null,
  doc_type text not null default 'general',
  module_tag text not null default 'general',
  visibility text not null default 'public',
  passcode_hash text,
  storage_path text not null,
  analysis_json jsonb not null,
  raw_text text not null default '',
  created_at bigint not null,
  updated_at bigint not null
);

-- Safe idempotent migration & strict constraint reconciliation for existing deployments
alter table public.findeck_materials
  add column if not exists doc_type text not null default 'general';

update public.findeck_materials
  set doc_type = 'general'
  where doc_type is null or doc_type not in ('course', 'policy', 'general');

alter table public.findeck_materials drop constraint if exists findeck_materials_format_check;
alter table public.findeck_materials
  add constraint findeck_materials_format_check
  check (format in ('md', 'pdf', 'docx', 'html', 'txt', 'json'));

alter table public.findeck_materials drop constraint if exists findeck_materials_size_bytes_check;
alter table public.findeck_materials
  add constraint findeck_materials_size_bytes_check
  check (size_bytes > 0 and size_bytes <= 15728640);

alter table public.findeck_materials drop constraint if exists findeck_materials_doc_type_check;
alter table public.findeck_materials
  add constraint findeck_materials_doc_type_check
  check (doc_type in ('course', 'policy', 'general'));

alter table public.findeck_materials drop constraint if exists findeck_materials_module_tag_check;
alter table public.findeck_materials
  add constraint findeck_materials_module_tag_check
  check (module_tag in ('general', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6'));

alter table public.findeck_materials drop constraint if exists findeck_materials_visibility_check;
alter table public.findeck_materials
  add constraint findeck_materials_visibility_check
  check (visibility in ('public', 'private'));

alter table public.findeck_materials drop constraint if exists chk_findeck_visibility_passcode;
alter table public.findeck_materials
  add constraint chk_findeck_visibility_passcode check (
    (visibility = 'public' and passcode_hash is null)
    or (visibility = 'private' and passcode_hash is not null)
  );

create index if not exists idx_findeck_materials_updated
  on public.findeck_materials (updated_at desc);

create index if not exists idx_findeck_materials_visibility
  on public.findeck_materials (visibility);

create index if not exists idx_findeck_materials_doc_type
  on public.findeck_materials (doc_type, updated_at desc);

-- 3. Persistent rate-limiting table + atomic check-and-consume RPCs
create table if not exists public.findeck_auth_attempts (
  key_hash text primary key,
  attempts integer not null default 0,
  window_start bigint not null,
  locked_until bigint not null default 0
);

create or replace function public.findeck_record_auth_failure(
  p_key_hash text,
  p_now bigint,
  p_window_ms bigint,
  p_max_failures integer,
  p_lock_ms bigint
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempts integer;
  v_locked_until bigint;
begin
  insert into public.findeck_auth_attempts (key_hash, attempts, window_start, locked_until)
  values (p_key_hash, 1, p_now, 0)
  on conflict (key_hash) do update set
    attempts = case
      when p_now - public.findeck_auth_attempts.window_start > p_window_ms then 1
      else public.findeck_auth_attempts.attempts + 1
    end,
    window_start = case
      when p_now - public.findeck_auth_attempts.window_start > p_window_ms then p_now
      else public.findeck_auth_attempts.window_start
    end,
    locked_until = case
      when (
        case
          when p_now - public.findeck_auth_attempts.window_start > p_window_ms then 1
          else public.findeck_auth_attempts.attempts + 1
        end
      ) >= p_max_failures then p_now + p_lock_ms
      else 0
    end
  returning attempts, locked_until into v_attempts, v_locked_until;

  return coalesce(v_locked_until, 0);
end;
$$;

-- Atomic check-and-consume quota gate (prevents concurrent race bypass on AI endpoint)
create or replace function public.findeck_consume_rate_limit(
  p_key_hash text,
  p_now bigint,
  p_window_ms bigint,
  p_max_calls integer,
  p_lock_ms bigint
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.findeck_auth_attempts%rowtype;
  v_next_attempts integer;
begin
  insert into public.findeck_auth_attempts (key_hash, attempts, window_start, locked_until)
  values (p_key_hash, 0, p_now, 0)
  on conflict (key_hash) do nothing;

  select * into v_row
  from public.findeck_auth_attempts
  where key_hash = p_key_hash
  for update;

  if v_row.locked_until > p_now then
    return false;
  end if;

  if p_now - v_row.window_start > p_window_ms then
    v_next_attempts := 1;
    update public.findeck_auth_attempts
      set attempts = v_next_attempts,
          window_start = p_now,
          locked_until = case when v_next_attempts >= p_max_calls then p_now + p_lock_ms else 0 end
      where key_hash = p_key_hash;
    return true;
  end if;

  if v_row.attempts >= p_max_calls then
    update public.findeck_auth_attempts
      set locked_until = p_now + p_lock_ms
      where key_hash = p_key_hash;
    return false;
  end if;

  v_next_attempts := v_row.attempts + 1;
  update public.findeck_auth_attempts
    set attempts = v_next_attempts,
        locked_until = case when v_next_attempts >= p_max_calls then p_now + p_lock_ms else 0 end
    where key_hash = p_key_hash;
  return true;
end;
$$;

-- 4. Strict Row-Level Security (Explicit Deny-All: purge any stale policies + revoke all direct grants)
alter table public.findeck_materials enable row level security;
alter table public.findeck_auth_attempts enable row level security;
alter table public.findeck_materials force row level security;
alter table public.findeck_auth_attempts force row level security;

do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('findeck_materials', 'findeck_auth_attempts')
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

revoke all on table public.findeck_materials from public, anon, authenticated;
revoke all on table public.findeck_auth_attempts from public, anon, authenticated;
revoke execute on function public.findeck_record_auth_failure(text, bigint, bigint, integer, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_consume_rate_limit(text, bigint, bigint, integer, bigint) from public, anon, authenticated;
grant execute on function public.findeck_record_auth_failure(text, bigint, bigint, integer, bigint) to service_role;
grant execute on function public.findeck_consume_rate_limit(text, bigint, bigint, integer, bigint) to service_role;
