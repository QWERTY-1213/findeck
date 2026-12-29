-- =============================================================================
-- FinDeck Cloud Materials & Analysis — Supabase Schema (Hardened v2.1)
-- Run once in Supabase Dashboard -> SQL Editor
-- =============================================================================

-- 1. Create private Storage bucket for original material files (max 15 MB)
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
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 2. Create materials metadata & structured analysis table
create table if not exists public.findeck_materials (
  id text primary key,
  title text not null,
  file_name text not null,
  format text not null check (format in ('md', 'pdf', 'docx', 'html', 'txt')),
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 15728640),
  module_tag text not null default 'general'
    check (module_tag in ('general', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6')),
  visibility text not null default 'public'
    check (visibility in ('public', 'private')),
  passcode_hash text,
  storage_path text not null,
  analysis_json jsonb not null,
  raw_text text not null default '',
  created_at bigint not null,
  updated_at bigint not null,
  constraint chk_findeck_visibility_passcode check (
    (visibility = 'public' and passcode_hash is null)
    or (visibility = 'private' and passcode_hash is not null)
  )
);

create index if not exists idx_findeck_materials_updated
  on public.findeck_materials (updated_at desc);

create index if not exists idx_findeck_materials_visibility
  on public.findeck_materials (visibility);

-- 3. Persistent rate-limiting table + atomic upsert RPC for failed auth attempts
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

-- 4. Strict Row-Level Security:
--    Enable RLS and grant ZERO direct public/anon/authenticated access.
--    All operations flow exclusively through the `findeck-materials` Edge Function.
alter table public.findeck_materials enable row level security;
alter table public.findeck_auth_attempts enable row level security;

revoke all on table public.findeck_materials from public, anon, authenticated;
revoke all on table public.findeck_auth_attempts from public, anon, authenticated;
revoke all on function public.findeck_record_auth_failure(text, bigint, bigint, integer, bigint) from public, anon, authenticated;
