-- =============================================================================
-- FinDeck Wave 1A-Core Shared Cloud Foundation — Supabase Schema (Idempotent)
-- All timestamps strictly `bigint` epoch ms, parameterized via `p_now bigint`.
-- All tables enforce `ENABLE + FORCE RLS` + `REVOKE ALL FROM public, anon, authenticated`.
-- All SECURITY DEFINER RPCs revoke PUBLIC/anon/authenticated and grant ONLY `service_role`.
--
-- Seven-Table Total Lock Order (acquired strictly from Rank 0 upward):
--   0. public.system_flags ('write_mode': FOR SHARE on writes/sweep; FOR UPDATE on mode switch)
--   1. public.system_counters (key ASC)
--   2. public.findeck_intake_campaigns (id ASC)       [Wave 1A-Inbox]
--   3. public.upload_staging_leases (upload_id ASC)
--   4. public.findeck_submissions (id ASC)            [Wave 1A-Inbox]
--   5. public.findeck_materials (id ASC)
--   6. public.storage_delete_queue (id ASC)
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Private Storage bucket `findeck-materials` (all 9 canonical formats, <= 15 MB)
--    NEVER allow generic `application/octet-stream` in bucket MIME allowlists.
-- -----------------------------------------------------------------------------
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
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/msword',
    'application/vnd.ms-powerpoint'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- -----------------------------------------------------------------------------
-- 2. Polymorphic materials table (`public.findeck_materials`) + additive Wave 1A-Core columns
-- -----------------------------------------------------------------------------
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

alter table public.findeck_materials
  add column if not exists doc_type text not null default 'general';
alter table public.findeck_materials
  add column if not exists parse_status text not null default 'parsed';
alter table public.findeck_materials
  add column if not exists indexing_policy text not null default 'indexable';
alter table public.findeck_materials
  add column if not exists content_sha256 text;
alter table public.findeck_materials
  add column if not exists source_submission_id text;
alter table public.findeck_materials
  add column if not exists pepper_version smallint not null default 1;

-- Backfill safety before reconciling strict constraints
update public.findeck_materials
  set doc_type = 'general'
  where doc_type is null or doc_type not in ('course', 'policy', 'general');

update public.findeck_materials
  set parse_status = 'legacy_binary',
      indexing_policy = 'skip'
  where format in ('doc', 'ppt')
    and (parse_status <> 'legacy_binary' or indexing_policy <> 'skip');

update public.findeck_materials
  set parse_status = 'parsed'
  where parse_status not in ('parsed', 'legacy_binary', 'parse_failed');

update public.findeck_materials
  set indexing_policy = 'indexable'
  where indexing_policy not in ('indexable', 'skip');

update public.findeck_materials
  set pepper_version = 1
  where pepper_version not in (1, 2);

alter table public.findeck_materials drop constraint if exists findeck_materials_format_check;
alter table public.findeck_materials
  add constraint findeck_materials_format_check
  check (format in ('md', 'pdf', 'docx', 'pptx', 'doc', 'ppt', 'html', 'txt', 'json'));

alter table public.findeck_materials drop constraint if exists findeck_materials_parse_status_check;
alter table public.findeck_materials
  add constraint findeck_materials_parse_status_check
  check (parse_status in ('parsed', 'legacy_binary', 'parse_failed'));

alter table public.findeck_materials drop constraint if exists findeck_materials_indexing_policy_check;
alter table public.findeck_materials
  add constraint findeck_materials_indexing_policy_check
  check (indexing_policy in ('indexable', 'skip'));

alter table public.findeck_materials drop constraint if exists chk_findeck_legacy_parse_policy;
alter table public.findeck_materials
  add constraint chk_findeck_legacy_parse_policy check (
    (format in ('doc', 'ppt') and parse_status = 'legacy_binary' and indexing_policy = 'skip')
    or (format not in ('doc', 'ppt'))
  );

alter table public.findeck_materials drop constraint if exists findeck_materials_pepper_version_check;
alter table public.findeck_materials
  add constraint findeck_materials_pepper_version_check
  check (pepper_version in (1, 2));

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

create index if not exists idx_findeck_materials_storage_path
  on public.findeck_materials (storage_path);

create unique index if not exists idx_findeck_materials_source_submission
  on public.findeck_materials (source_submission_id)
  where source_submission_id is not null;

-- -----------------------------------------------------------------------------
-- 3. Persistent Rate-Limiting Table & Atomic Auth/Quota RPCs
-- -----------------------------------------------------------------------------
create table if not exists public.findeck_auth_attempts (
  key_hash text primary key,
  scope text,
  attempts integer not null default 0,
  window_start bigint not null,
  locked_until bigint not null default 0
);

alter table public.findeck_auth_attempts
  add column if not exists scope text;

create index if not exists idx_auth_attempts_scope
  on public.findeck_auth_attempts (scope)
  where scope is not null;

-- Drop legacy 5-argument overloads cleanly before defining 6-argument scoped versions
drop function if exists public.findeck_record_auth_failure(text, bigint, bigint, integer, bigint);
drop function if exists public.findeck_consume_rate_limit(text, bigint, bigint, integer, bigint);

create or replace function public.findeck_record_auth_failure(
  p_key_hash text,
  p_now bigint,
  p_window_ms bigint,
  p_max_failures integer,
  p_lock_ms bigint,
  p_scope text default null
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_attempts integer;
  v_locked_until bigint;
begin
  insert into public.findeck_auth_attempts (key_hash, scope, attempts, window_start, locked_until)
  values (p_key_hash, p_scope, 1, p_now, 0)
  on conflict (key_hash) do update set
    scope = coalesce(excluded.scope, public.findeck_auth_attempts.scope),
    attempts = case
      when public.findeck_auth_attempts.locked_until > p_now then public.findeck_auth_attempts.attempts + 1
      when p_now - public.findeck_auth_attempts.window_start > p_window_ms then 1
      else public.findeck_auth_attempts.attempts + 1
    end,
    window_start = case
      when public.findeck_auth_attempts.locked_until > p_now then public.findeck_auth_attempts.window_start
      when p_now - public.findeck_auth_attempts.window_start > p_window_ms then p_now
      else public.findeck_auth_attempts.window_start
    end,
    locked_until = case
      when public.findeck_auth_attempts.locked_until > p_now then public.findeck_auth_attempts.locked_until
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

create or replace function public.findeck_consume_rate_limit(
  p_key_hash text,
  p_now bigint,
  p_window_ms bigint,
  p_max_calls integer,
  p_lock_ms bigint,
  p_scope text default null
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.findeck_auth_attempts%rowtype;
  v_next_attempts integer;
begin
  insert into public.findeck_auth_attempts (key_hash, scope, attempts, window_start, locked_until)
  values (p_key_hash, p_scope, 0, p_now, 0)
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
      set scope = coalesce(p_scope, scope),
          attempts = v_next_attempts,
          window_start = p_now,
          locked_until = case when v_next_attempts >= p_max_calls then p_now + p_lock_ms else 0 end
      where key_hash = p_key_hash;
    return true;
  end if;

  if v_row.attempts >= p_max_calls then
    update public.findeck_auth_attempts
      set scope = coalesce(p_scope, scope),
          locked_until = p_now + p_lock_ms
      where key_hash = p_key_hash;
    return false;
  end if;

  v_next_attempts := v_row.attempts + 1;
  update public.findeck_auth_attempts
    set scope = coalesce(p_scope, scope),
        attempts = v_next_attempts,
        locked_until = case when v_next_attempts >= p_max_calls then p_now + p_lock_ms else 0 end
    where key_hash = p_key_hash;
  return true;
end;
$$;

-- -----------------------------------------------------------------------------
-- 4. Wave 1A-Core Shared Infrastructure Tables (5 tables)
-- -----------------------------------------------------------------------------

-- Rank 0: Database-level mutually-exclusive write fence (`open | draining | frozen`)
create table if not exists public.system_flags (
  key text primary key,
  text_val text not null,
  updated_at bigint not null,
  constraint chk_system_flags_write_mode check (
    key <> 'write_mode' or text_val in ('open', 'draining', 'frozen')
  )
);

insert into public.system_flags (key, text_val, updated_at)
values ('write_mode', 'open', (extract(epoch from now()) * 1000)::bigint)
on conflict (key) do nothing;

-- Admission concurrency throttle slots (1..5 fixed rows, default active cap 3, 60 s TTL)
create table if not exists public.upload_body_slots (
  slot_id integer primary key check (slot_id between 1 and 5),
  holder_token text,
  kind text check (kind is null or kind in ('submission_upload', 'approve_extract', 'material_upload')),
  expires_at bigint not null default 0,
  acquired_at bigint not null default 0
);

insert into public.upload_body_slots (slot_id, holder_token, kind, expires_at, acquired_at)
values
  (1, null, null, 0, 0),
  (2, null, null, 0, 0),
  (3, null, null, 0, 0),
  (4, null, null, 0, 0),
  (5, null, null, 0, 0)
on conflict (slot_id) do nothing;

-- Rank 1: Exclusive isolation-bucket counters (`bucket = 'findeck-submissions'` ONLY)
create table if not exists public.system_counters (
  key text primary key,
  val bigint not null default 0 check (val >= 0),
  updated_at bigint not null
);

insert into public.system_counters (key, val, updated_at)
values
  ('submissions_logical_count', 0, (extract(epoch from now()) * 1000)::bigint),
  ('submissions_logical_bytes', 0, (extract(epoch from now()) * 1000)::bigint),
  ('submissions_physical_bytes', 0, (extract(epoch from now()) * 1000)::bigint)
on conflict (key) do nothing;

-- Rank 3: Upload staging leases (5-state + single-release flags + deleting tombstone)
create table if not exists public.upload_staging_leases (
  upload_id text primary key,
  bucket text not null check (bucket in ('findeck-materials', 'findeck-submissions')),
  campaign_id text,
  client_idempotency_key text,
  receipt_token_hash text,
  content_sha256 text,
  storage_path text not null unique,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 15728640),
  status text not null check (status in ('reserved', 'committed', 'expiring_cleanup', 'deleting', 'aborted')),
  logical_released boolean not null default false,
  storage_released boolean not null default false,
  ownership_transferred boolean not null default false,
  expires_at bigint not null,
  cleanup_not_before bigint,
  created_at bigint not null
);

create index if not exists idx_leases_active
  on public.upload_staging_leases (expires_at)
  where status = 'reserved';

create index if not exists idx_leases_cleanup
  on public.upload_staging_leases (cleanup_not_before)
  where status in ('expiring_cleanup', 'deleting');

create index if not exists idx_leases_gc
  on public.upload_staging_leases (created_at)
  where status in ('committed', 'aborted');

create unique index if not exists idx_leases_inflight_idempotency
  on public.upload_staging_leases (campaign_id, client_idempotency_key)
  where status = 'reserved' and client_idempotency_key is not null;

-- Rank 6: Monotonic fenced Outbox delete queue (UNIQUE bucket+path + queue_version + exclusive claim_token)
create table if not exists public.storage_delete_queue (
  id bigserial primary key,
  storage_bucket text not null check (storage_bucket in ('findeck-submissions', 'findeck-materials')),
  storage_path text not null,
  queue_version bigint not null default 1,
  claim_token text,
  claim_expires_at bigint not null default 0,
  upload_id text,
  submission_id text,
  size_bytes integer not null default 0 check (size_bytes >= 0),
  not_before bigint not null default 0,
  retries integer not null default 0,
  next_retry_at bigint not null default 0,
  last_error text,
  created_at bigint not null,
  unique (storage_bucket, storage_path)
);

create index if not exists idx_del_queue_ready
  on public.storage_delete_queue (not_before, next_retry_at, claim_expires_at);

-- -----------------------------------------------------------------------------
-- 5. Wave 1A-Core Controlled RPCs (Rank 0 write fence + Leases + Outbox + Dual-Pepper)
-- -----------------------------------------------------------------------------

create or replace function public.findeck_get_write_mode()
returns text
language sql
security definer
set search_path = public
as $$
  select text_val from public.system_flags where key = 'write_mode';
$$;

create or replace function public.findeck_set_write_mode(
  p_mode text,
  p_now bigint
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prev text;
begin
  if p_mode not in ('open', 'draining', 'frozen') then
    raise exception 'INVALID_WRITE_MODE';
  end if;
  -- Rank 0 exclusive lock: blocks until all in-flight FOR SHARE domain writes commit/rollback
  select text_val into v_prev
  from public.system_flags
  where key = 'write_mode'
  for update;

  update public.system_flags
  set text_val = p_mode,
      updated_at = p_now
  where key = 'write_mode';

  return p_mode;
end;
$$;

create or replace function public.findeck_acquire_body_slot(
  p_holder_token text,
  p_kind text,
  p_now bigint,
  p_ttl_ms bigint,
  p_max_slots integer default 3
) returns table(slot_id integer, write_mode text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_cap integer := greatest(1, least(5, coalesce(p_max_slots, 3)));
  v_slot integer;
begin
  -- Rank 0 FOR SHARE guarantees mutual exclusion with mode switch to draining/frozen
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode <> 'open' then
    return query select null::integer, v_mode;
    return;
  end if;

  update public.upload_body_slots
  set holder_token = p_holder_token,
      kind = p_kind,
      expires_at = p_now + p_ttl_ms,
      acquired_at = p_now
  where public.upload_body_slots.slot_id = (
    select s.slot_id
    from public.upload_body_slots s
    where s.slot_id <= v_cap
      and s.expires_at <= p_now
    order by s.slot_id asc
    limit 1
    for update skip locked
  )
  returning public.upload_body_slots.slot_id into v_slot;

  return query select v_slot, v_mode;
end;
$$;

create or replace function public.findeck_release_body_slot(
  p_slot_id integer,
  p_holder_token text
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count integer;
begin
  update public.upload_body_slots
  set holder_token = null,
      kind = null,
      expires_at = 0,
      acquired_at = 0
  where slot_id = p_slot_id
    and holder_token = p_holder_token;
  get diagnostics v_count = row_count;
  return v_count > 0;
end;
$$;

-- Canonical monotonic Outbox UPSERT helper (Rank 6): bumps queue_version and never shortens not_before
-- Guarded by Rank 0 write_mode fence (allowed in open | draining; raises WRITES_FROZEN in frozen)
create or replace function public.findeck_enqueue_storage_delete(
  p_bucket text,
  p_storage_path text,
  p_upload_id text,
  p_submission_id text,
  p_size_bytes integer,
  p_not_before bigint,
  p_now bigint
) returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_qid bigint;
begin
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode not in ('open', 'draining') then
    raise exception 'WRITES_FROZEN';
  end if;

  insert into public.storage_delete_queue (
    storage_bucket,
    storage_path,
    queue_version,
    upload_id,
    submission_id,
    size_bytes,
    not_before,
    next_retry_at,
    created_at
  )
  values (
    p_bucket,
    p_storage_path,
    1,
    p_upload_id,
    p_submission_id,
    greatest(0, coalesce(p_size_bytes, 0)),
    greatest(0, coalesce(p_not_before, 0)),
    0,
    p_now
  )
  on conflict (storage_bucket, storage_path) do update set
    queue_version = public.storage_delete_queue.queue_version + 1,
    not_before = greatest(public.storage_delete_queue.not_before, excluded.not_before),
    upload_id = coalesce(excluded.upload_id, public.storage_delete_queue.upload_id),
    submission_id = coalesce(excluded.submission_id, public.storage_delete_queue.submission_id),
    size_bytes = greatest(public.storage_delete_queue.size_bytes, excluded.size_bytes)
  returning id into v_qid;

  return v_qid;
end;
$$;

-- Reserve formal-bucket lease for POST /materials (Rank 0 -> Rank 3; never touches submissions_* counters)
create or replace function public.findeck_reserve_material_lease(
  p_upload_id text,
  p_storage_path text,
  p_content_sha256 text,
  p_size_bytes integer,
  p_now bigint,
  p_ttl_ms bigint default 300000
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
begin
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  insert into public.upload_staging_leases (
    upload_id, bucket, storage_path, content_sha256, size_bytes,
    status, logical_released, storage_released, ownership_transferred,
    expires_at, cleanup_not_before, created_at
  )
  values (
    p_upload_id, 'findeck-materials', p_storage_path, p_content_sha256, p_size_bytes,
    'reserved', false, false, false,
    p_now + p_ttl_ms, null, p_now
  );

  return jsonb_build_object('ok', true, 'uploadId', p_upload_id);
end;
$$;

-- Conditional atomic commit for POST /materials (Rank 0 -> Rank 3 -> Rank 5 -> Rank 6)
create or replace function public.findeck_commit_material_upload(
  p_upload_id text,
  p_material_id text,
  p_title text,
  p_file_name text,
  p_format text,
  p_parse_status text,
  p_indexing_policy text,
  p_mime_type text,
  p_size_bytes integer,
  p_doc_type text,
  p_module_tag text,
  p_visibility text,
  p_passcode_hash text,
  p_pepper_version smallint,
  p_content_sha256 text,
  p_storage_path text,
  p_analysis_json jsonb,
  p_raw_text text,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_lease public.upload_staging_leases%rowtype;
  v_existing public.findeck_materials%rowtype;
  v_inserted public.findeck_materials%rowtype;
begin
  -- Rank 0
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  -- Strict frozen write fence: zero DB writes permitted in frozen
  if v_mode = 'frozen' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  -- Rank 3
  select * into v_lease
  from public.upload_staging_leases
  where upload_id = p_upload_id
  for update;

  if not found
     or v_lease.bucket <> 'findeck-materials'
     or v_lease.storage_path <> p_storage_path
     or v_lease.size_bytes <> p_size_bytes
     or v_lease.content_sha256 is distinct from p_content_sha256 then
    return jsonb_build_object('ok', false, 'code', 'LEASE_NOT_FOUND');
  end if;

  -- Idempotent replay on lost-response commit: NEVER enqueue committed ownership as cleanup
  if v_lease.status = 'committed' and v_lease.ownership_transferred then
    select * into v_existing
    from public.findeck_materials
    where storage_path = p_storage_path
    limit 1;
    if found then
      return jsonb_build_object('ok', true, 'idempotentReplay', true, 'material', to_jsonb(v_existing));
    end if;
  end if;

  if v_mode <> 'open' or v_lease.status <> 'reserved' or v_lease.expires_at <= p_now then
    -- Never downgrade 'deleting' tombstone; extend monotonic grace and bump queue_version
    if v_lease.status = 'reserved' then
      update public.upload_staging_leases
      set status = 'expiring_cleanup',
          logical_released = true,
          cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
      where upload_id = p_upload_id;
    elsif v_lease.status in ('expiring_cleanup', 'deleting') then
      update public.upload_staging_leases
      set cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
      where upload_id = p_upload_id;
    end if;
    if v_lease.status <> 'committed' then
      perform public.findeck_enqueue_storage_delete(
        'findeck-materials', p_storage_path, p_upload_id, null, v_lease.size_bytes, p_now + 900000, p_now
      );
    end if;
    return jsonb_build_object(
      'ok', false,
      'code', case when v_mode <> 'open' then 'WRITES_FROZEN' else 'LEASE_EXPIRED' end,
      'writeMode', v_mode
    );
  end if;

  update public.upload_staging_leases
  set status = 'committed',
      ownership_transferred = true,
      cleanup_not_before = null
  where upload_id = p_upload_id;

  -- Rank 5
  insert into public.findeck_materials (
    id, title, file_name, format, parse_status, indexing_policy, mime_type, size_bytes,
    doc_type, module_tag, visibility, passcode_hash, pepper_version, content_sha256,
    storage_path, analysis_json, raw_text, created_at, updated_at
  )
  values (
    p_material_id, p_title, p_file_name, p_format, p_parse_status, p_indexing_policy, p_mime_type, p_size_bytes,
    p_doc_type, p_module_tag, p_visibility, p_passcode_hash, p_pepper_version, p_content_sha256,
    p_storage_path, p_analysis_json, p_raw_text, p_now, p_now
  )
  returning * into v_inserted;

  return jsonb_build_object('ok', true, 'idempotentReplay', false, 'material', to_jsonb(v_inserted));
end;
$$;

-- Abort / grace-enqueue formal-bucket lease on Storage failure (Rank 0 -> Rank 3 -> Rank 6)
create or replace function public.findeck_abort_material_lease(
  p_upload_id text,
  p_is_definite_4xx boolean,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_lease public.upload_staging_leases%rowtype;
  v_not_before bigint;
begin
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode not in ('open', 'draining') then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  select * into v_lease
  from public.upload_staging_leases
  where upload_id = p_upload_id
  for update;

  if not found or v_lease.bucket <> 'findeck-materials' then
    return jsonb_build_object('ok', false, 'code', 'LEASE_NOT_FOUND');
  end if;

  if v_lease.status = 'committed' then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_COMMITTED');
  end if;

  if p_is_definite_4xx and v_lease.status = 'reserved' then
    update public.upload_staging_leases
    set status = 'aborted',
        logical_released = true,
        storage_released = true,
        cleanup_not_before = null
    where upload_id = p_upload_id;
    return jsonb_build_object('ok', true, 'status', 'aborted');
  end if;

  v_not_before := p_now + 900000;
  if v_lease.status = 'reserved' then
    update public.upload_staging_leases
    set status = 'expiring_cleanup',
        logical_released = true,
        cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), v_not_before)
    where upload_id = p_upload_id;
  elsif v_lease.status in ('expiring_cleanup', 'deleting') then
    update public.upload_staging_leases
    set cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), v_not_before)
    where upload_id = p_upload_id;
  end if;

  perform public.findeck_enqueue_storage_delete(
    'findeck-materials', v_lease.storage_path, p_upload_id, null, v_lease.size_bytes, v_not_before, p_now
  );

  return jsonb_build_object('ok', true, 'status', 'expiring_cleanup');
end;
$$;

-- Guarded PATCH /materials/:id under Rank 0 write fence
create or replace function public.findeck_patch_material_guarded(
  p_material_id text,
  p_title text,
  p_doc_type text,
  p_module_tag text,
  p_visibility text,
  p_passcode_hash text,
  p_clear_passcode boolean,
  p_pepper_version smallint,
  p_analysis_json jsonb,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_row public.findeck_materials%rowtype;
begin
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  select * into v_row
  from public.findeck_materials
  where id = p_material_id
  for update;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;

  update public.findeck_materials
  set title = coalesce(p_title, title),
      doc_type = coalesce(p_doc_type, doc_type),
      module_tag = coalesce(p_module_tag, module_tag),
      visibility = coalesce(p_visibility, visibility),
      passcode_hash = case
        when p_clear_passcode then null
        when p_passcode_hash is not null then p_passcode_hash
        else passcode_hash
      end,
      pepper_version = case
        when p_clear_passcode then 2
        when p_pepper_version is not null then p_pepper_version
        else pepper_version
      end,
      analysis_json = coalesce(p_analysis_json, analysis_json),
      updated_at = p_now
  where id = p_material_id
  returning * into v_row;

  return jsonb_build_object('ok', true, 'material', to_jsonb(v_row));
end;
$$;

-- Outbox DELETE /materials/:id (strict lock order 0 -> 3 -> 5 -> 6; flips committed lease to 'deleting')
create or replace function public.findeck_delete_material_outbox(
  p_material_id text,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_peek_path text;
  v_lease_id text;
  v_deleted_path text;
  v_deleted_size integer;
  v_qid bigint;
begin
  -- Snapshot peek (no row lock) to locate any formal lease before acquiring Rank 3 -> Rank 5
  select storage_path into v_peek_path
  from public.findeck_materials
  where id = p_material_id;

  -- Rank 0
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  -- Rank 3 (if lease exists)
  if v_peek_path is not null then
    select upload_id into v_lease_id
    from public.upload_staging_leases
    where storage_path = v_peek_path
    order by upload_id asc
    for update;
  end if;

  -- Rank 5
  delete from public.findeck_materials
  where id = p_material_id
  returning storage_path, size_bytes into v_deleted_path, v_deleted_size;

  if v_deleted_path is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;

  if v_lease_id is not null then
    update public.upload_staging_leases
    set status = 'deleting',
        cleanup_not_before = null
    where upload_id = v_lease_id;
  end if;

  -- Rank 6: monotonic Outbox UPSERT
  v_qid := public.findeck_enqueue_storage_delete(
    'findeck-materials', v_deleted_path, v_lease_id, null, coalesce(v_deleted_size, 0), p_now, p_now
  );

  return jsonb_build_object(
    'ok', true,
    'storagePath', v_deleted_path,
    'queueId', v_qid
  );
end;
$$;

-- Linearized legacy-pepper unlock & v1->v2 upgrade (write-fence compliant: zero DB writes in draining/frozen)
create or replace function public.findeck_upgrade_legacy_passcode_linearized(
  p_material_id text,
  p_old_hash text,
  p_new_hash text,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_row public.findeck_materials%rowtype;
begin
  -- Rank 0
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode = 'open' then
    update public.findeck_materials
    set passcode_hash = p_new_hash,
        pepper_version = 2,
        updated_at = p_now
    where id = p_material_id
      and visibility = 'private'
      and passcode_hash = p_old_hash
      and pepper_version = 1
    returning * into v_row;

    if not found then
      return jsonb_build_object('ok', false, 'code', 'PASSCODE_ROTATED_RETRY');
    end if;

    return jsonb_build_object('ok', true, 'upgraded', true, 'material', to_jsonb(v_row));
  else
    -- Degrade to pure read-only snapshot in draining / frozen (0 DB writes)
    select * into v_row
    from public.findeck_materials
    where id = p_material_id
      and visibility = 'private'
      and passcode_hash = p_old_hash
      and pepper_version = 1
    for share;

    if not found then
      return jsonb_build_object('ok', false, 'code', 'PASSCODE_ROTATED_RETRY');
    end if;

    return jsonb_build_object('ok', true, 'upgraded', false, 'material', to_jsonb(v_row));
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- 6. Unified Zero-Bypass 3-Step Deletion Pipeline Nack RPC
--    (Canonical Claim & Confirm RPCs are defined once in Section 11 after all tables exist)
-- -----------------------------------------------------------------------------

create or replace function public.findeck_nack_delete_queue(
  p_qid bigint,
  p_claimed_version bigint,
  p_claim_token text,
  p_error text,
  p_now bigint
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_retries integer;
  v_backoff_ms bigint;
  v_updated integer;
begin
  -- Rank 0: strict frozen write fence (allowed only in open | draining)
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode not in ('open', 'draining') then
    return false;
  end if;

  select retries into v_retries
  from public.storage_delete_queue
  where id = p_qid
    and queue_version = p_claimed_version
    and claim_token = p_claim_token
  for update;

  if not found then
    return false;
  end if;

  v_retries := coalesce(v_retries, 0) + 1;
  -- Exponential backoff capped at 60 minutes
  v_backoff_ms := least(3600000::bigint, (30000::bigint * (1::bigint << least(8, v_retries - 1))));

  update public.storage_delete_queue
  set retries = v_retries,
      next_retry_at = p_now + v_backoff_ms,
      claim_token = null,
      claim_expires_at = 0,
      last_error = left(coalesce(p_error, 'storage_remove_failed'), 300)
  where id = p_qid
    and queue_version = p_claimed_version
    and claim_token = p_claim_token;

  get diagnostics v_updated = row_count;
  return v_updated > 0;
end;
$$;

-- -----------------------------------------------------------------------------
-- 7. Strict Row-Level Security & Explicit Function Grant Lockdown (Deny-All)
-- -----------------------------------------------------------------------------
alter table public.findeck_materials enable row level security;
alter table public.findeck_auth_attempts enable row level security;
alter table public.system_flags enable row level security;
alter table public.upload_body_slots enable row level security;
alter table public.system_counters enable row level security;
alter table public.upload_staging_leases enable row level security;
alter table public.storage_delete_queue enable row level security;

alter table public.findeck_materials force row level security;
alter table public.findeck_auth_attempts force row level security;
alter table public.system_flags force row level security;
alter table public.upload_body_slots force row level security;
alter table public.system_counters force row level security;
alter table public.upload_staging_leases force row level security;
alter table public.storage_delete_queue force row level security;

do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in (
        'findeck_materials',
        'findeck_auth_attempts',
        'system_flags',
        'upload_body_slots',
        'system_counters',
        'upload_staging_leases',
        'storage_delete_queue'
      )
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

revoke all on table public.findeck_materials from public, anon, authenticated;
revoke all on table public.findeck_auth_attempts from public, anon, authenticated;
revoke all on table public.system_flags from public, anon, authenticated;
revoke all on table public.upload_body_slots from public, anon, authenticated;
revoke all on table public.system_counters from public, anon, authenticated;
revoke all on table public.upload_staging_leases from public, anon, authenticated;
revoke all on table public.storage_delete_queue from public, anon, authenticated;
revoke all on sequence public.storage_delete_queue_id_seq from public, anon, authenticated;

grant select, insert, update, delete on table public.findeck_materials to service_role;
grant select, insert, update, delete on table public.findeck_auth_attempts to service_role;
grant select, insert, update, delete on table public.system_flags to service_role;
grant select, insert, update, delete on table public.upload_body_slots to service_role;
grant select, insert, update, delete on table public.system_counters to service_role;
grant select, insert, update, delete on table public.upload_staging_leases to service_role;
grant select, insert, update, delete on table public.storage_delete_queue to service_role;
grant usage, select on sequence public.storage_delete_queue_id_seq to service_role;

revoke execute on function public.findeck_record_auth_failure(text, bigint, bigint, integer, bigint, text) from public, anon, authenticated;
revoke execute on function public.findeck_consume_rate_limit(text, bigint, bigint, integer, bigint, text) from public, anon, authenticated;
revoke execute on function public.findeck_get_write_mode() from public, anon, authenticated;
revoke execute on function public.findeck_set_write_mode(text, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_acquire_body_slot(text, text, bigint, bigint, integer) from public, anon, authenticated;
revoke execute on function public.findeck_release_body_slot(integer, text) from public, anon, authenticated;
revoke execute on function public.findeck_enqueue_storage_delete(text, text, text, text, integer, bigint, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_reserve_material_lease(text, text, text, integer, bigint, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_commit_material_upload(text, text, text, text, text, text, text, text, integer, text, text, text, text, smallint, text, text, jsonb, text, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_abort_material_lease(text, boolean, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_patch_material_guarded(text, text, text, text, text, text, boolean, smallint, jsonb, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_delete_material_outbox(text, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_upgrade_legacy_passcode_linearized(text, text, text, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_nack_delete_queue(bigint, bigint, text, text, bigint) from public, anon, authenticated;

grant execute on function public.findeck_record_auth_failure(text, bigint, bigint, integer, bigint, text) to service_role;
grant execute on function public.findeck_consume_rate_limit(text, bigint, bigint, integer, bigint, text) to service_role;
grant execute on function public.findeck_get_write_mode() to service_role;
grant execute on function public.findeck_set_write_mode(text, bigint) to service_role;
grant execute on function public.findeck_acquire_body_slot(text, text, bigint, bigint, integer) to service_role;
grant execute on function public.findeck_release_body_slot(integer, text) to service_role;
grant execute on function public.findeck_enqueue_storage_delete(text, text, text, text, integer, bigint, bigint) to service_role;
grant execute on function public.findeck_reserve_material_lease(text, text, text, integer, bigint, bigint) to service_role;
grant execute on function public.findeck_commit_material_upload(text, text, text, text, text, text, text, text, integer, text, text, text, text, smallint, text, text, jsonb, text, bigint) to service_role;
grant execute on function public.findeck_abort_material_lease(text, boolean, bigint) to service_role;
grant execute on function public.findeck_patch_material_guarded(text, text, text, text, text, text, boolean, smallint, jsonb, bigint) to service_role;
grant execute on function public.findeck_delete_material_outbox(text, bigint) to service_role;
grant execute on function public.findeck_upgrade_legacy_passcode_linearized(text, text, text, bigint) to service_role;
grant execute on function public.findeck_nack_delete_queue(bigint, bigint, text, text, bigint) to service_role;

-- =============================================================================
-- Wave 1A-Inbox: Quarantine Submission Inbox & Review Queue (Idempotent Extension)
-- Strictly enforces Seven-Table Total Lock Order:
--   0. system_flags -> 1. system_counters -> 2. findeck_intake_campaigns
--   -> 3. upload_staging_leases -> 4. findeck_submissions -> 5. findeck_materials
--   -> 6. storage_delete_queue
-- =============================================================================

-- 8. Private Quarantine Storage bucket `findeck-submissions` (all 9 canonical formats, <= 15 MB)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'findeck-submissions',
  'findeck-submissions',
  false,
  15728640,
  array[
    'text/markdown',
    'text/plain',
    'text/html',
    'application/pdf',
    'application/json',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/msword',
    'application/vnd.ms-powerpoint'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- 9. Rank 2: Intake Campaigns Table (`public.findeck_intake_campaigns`)
create table if not exists public.findeck_intake_campaigns (
  id text primary key,
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{3,47}$'),
  workspace_id uuid,
  title text not null,
  description text not null default '',
  intake_code_hash text,
  require_intake_code boolean not null default true,
  enabled boolean not null default true,
  dedup_enabled boolean not null default true,
  expires_at bigint,
  max_file_bytes integer not null default 10485760 check (max_file_bytes > 0 and max_file_bytes <= 15728640),
  ip_hourly_limit integer not null default 60 check (ip_hourly_limit between 1 and 1000),
  quota_bytes bigint not null default 104857600 check (quota_bytes > 0),
  used_bytes bigint not null default 0 check (used_bytes >= 0),
  max_items integer not null default 30 check (max_items > 0),
  used_items integer not null default 0 check (used_items >= 0),
  allowed_formats text[] not null default array['md','pdf','docx','pptx','doc','ppt','html','txt','json'],
  default_doc_type text not null default 'general' check (default_doc_type in ('course', 'policy', 'general')),
  created_at bigint not null,
  updated_at bigint not null,
  constraint chk_campaigns_intake_code_consistency check (
    not require_intake_code or (intake_code_hash is not null and length(trim(intake_code_hash)) > 0)
  )
);

-- Idempotent upgrade path for existing deployments adopting passwordless open campaigns
alter table public.findeck_intake_campaigns
  add column if not exists require_intake_code boolean not null default true;
alter table public.findeck_intake_campaigns
  alter column intake_code_hash drop not null;
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.findeck_intake_campaigns'::regclass
      and conname = 'chk_campaigns_intake_code_consistency'
  ) then
    alter table public.findeck_intake_campaigns
      add constraint chk_campaigns_intake_code_consistency check (
        not require_intake_code or (intake_code_hash is not null and length(trim(intake_code_hash)) > 0)
      );
  end if;
end $$;
create index if not exists idx_campaigns_open_public
  on public.findeck_intake_campaigns (created_at desc)
  where enabled = true and require_intake_code = false;

-- Link upload_staging_leases.campaign_id -> findeck_intake_campaigns(id) with ON DELETE RESTRICT
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'fk_leases_campaign_restrict'
  ) then
    alter table public.upload_staging_leases
      add constraint fk_leases_campaign_restrict
      foreign key (campaign_id) references public.findeck_intake_campaigns(id) on delete restrict;
  end if;
end $$;

-- 10. Rank 4: Quarantine Submissions Table (`public.findeck_submissions`)
create table if not exists public.findeck_submissions (
  id text primary key,
  campaign_id text not null references public.findeck_intake_campaigns(id) on delete restrict,
  client_idempotency_key text,
  dedup_key text,
  title text not null,
  file_name text not null,
  format text not null check (format in ('md', 'pdf', 'docx', 'pptx', 'doc', 'ppt', 'html', 'txt', 'json')),
  parse_status text not null check (parse_status in ('parsed', 'legacy_binary', 'parse_failed')),
  indexing_policy text not null check (indexing_policy in ('indexable', 'skip')),
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 15728640),
  doc_type text not null default 'general' check (doc_type in ('course', 'policy', 'general')),
  module_tag text not null default 'general' check (module_tag in ('general', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6')),
  submitter_alias text,
  submitter_note text,
  content_sha256 text,
  storage_bucket text not null default 'findeck-submissions' check (storage_bucket = 'findeck-submissions'),
  storage_path text not null unique,
  receipt_token_hash text,
  draft_analysis_json jsonb,
  preview_excerpt text,
  status text not null check (status in (
    'pending', 'approving', 'approved', 'rejected', 'withdrawn', 'expired', 'archived_offline', 'erased'
  )),
  approval_op_id text,
  approval_fencing_token bigint not null default 0,
  target_material_id text,
  target_storage_path text,
  approving_started_at bigint,
  quota_released boolean not null default false,
  storage_released boolean not null default false,
  review_note text,
  published_material_id text,
  created_at bigint not null,
  reviewed_at bigint,
  expires_at bigint not null
);

create unique index if not exists idx_submissions_dedup_pending
  on public.findeck_submissions (campaign_id, dedup_key)
  where dedup_key is not null and status in ('pending', 'approving');

create unique index if not exists idx_submissions_idempotency
  on public.findeck_submissions (campaign_id, client_idempotency_key)
  where client_idempotency_key is not null;

create index if not exists idx_submissions_admin_cursor
  on public.findeck_submissions (created_at desc, id desc);

create index if not exists idx_submissions_expires
  on public.findeck_submissions (expires_at)
  where status = 'pending';

create index if not exists idx_submissions_unreleased_storage
  on public.findeck_submissions (created_at)
  where storage_released = false
    and status in ('approved', 'rejected', 'withdrawn', 'expired', 'archived_offline', 'erased');

create index if not exists idx_submissions_erased_gc
  on public.findeck_submissions (reviewed_at)
  where status = 'erased' and storage_released = true;

-- 11. Upgrade Unified Zero-Bypass 3-Step Deletion RPCs with Full Dual-Bucket & Physical Counter Isolation
create or replace function public.findeck_claim_delete_queue(
  p_now bigint,
  p_limit integer,
  p_claim_token text,
  p_target_bucket text default null,
  p_target_path text default null
) returns table(
  qid bigint,
  storage_bucket text,
  storage_path text,
  queue_version bigint,
  claim_token text,
  upload_id text,
  submission_id text,
  size_bytes integer
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_cand_ids bigint[] := array[]::bigint[];
  v_cand_paths text[] := array[]::text[];
  v_q public.storage_delete_queue%rowtype;
  v_lease public.upload_staging_leases%rowtype;
  v_sub public.findeck_submissions%rowtype;
  v_has_live_material boolean;
  v_has_active_sub boolean;
  v_claimed integer := 0;
  v_cap integer := greatest(1, least(50, coalesce(p_limit, 10)));
begin
  -- Rank 0: allow claims in open or draining (strictly blocked in frozen)
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode not in ('open', 'draining') then
    return;
  end if;

  -- Snapshot ALL candidate ids & paths upfront (zero row locks)
  select
    coalesce(array_agg(c.id order by c.id asc), array[]::bigint[]),
    coalesce(array_agg(distinct c.storage_path), array[]::text[])
  into v_cand_ids, v_cand_paths
  from (
    select dq.id, dq.storage_path
    from public.storage_delete_queue dq
    where dq.not_before <= p_now
      and dq.next_retry_at <= p_now
      and dq.claim_expires_at <= p_now
      and (p_target_bucket is null or dq.storage_bucket = p_target_bucket)
      and (p_target_path is null or dq.storage_path = p_target_path)
    order by dq.id asc
    limit v_cap * 3
  ) c;

  if array_length(v_cand_ids, 1) is null then
    return;
  end if;

  -- Rank 3 FIRST: lock the ENTIRE matching lease set in ONE single ascending upload_id pass
  -- strictly BEFORE locking ANY Rank 6 storage_delete_queue row (eliminates multi-row 40P01 deadlocks)
  perform 1
  from public.upload_staging_leases l
  where l.storage_path = any(v_cand_paths)
  order by l.upload_id asc
  for update;

  -- Rank 6 LAST: lock eligible queue rows in ascending id order (all matching Rank 3 leases are already locked!)
  for v_q in
    select *
    from public.storage_delete_queue dq
    where dq.id = any(v_cand_ids)
      and dq.not_before <= p_now
      and dq.next_retry_at <= p_now
      and dq.claim_expires_at <= p_now
    order by dq.id asc
    for update skip locked
  loop
    exit when v_claimed >= v_cap;

    v_lease := null;
    select * into v_lease
    from public.upload_staging_leases l
    where l.storage_path = v_q.storage_path
    order by l.upload_id asc
    limit 1;

    if v_lease.upload_id is not null then
      if greatest(v_q.not_before, coalesce(v_lease.cleanup_not_before, 0)) > p_now then
        continue;
      end if;
    end if;

    if v_q.storage_bucket = 'findeck-materials' then
      select exists(
        select 1 from public.findeck_materials m where m.storage_path = v_q.storage_path
      ) into v_has_live_material;

      if v_has_live_material then
        -- Defensive purge of stale erroneous queue entry targeting live published object
        delete from public.storage_delete_queue where id = v_q.id;
        continue;
      end if;

      if v_lease.upload_id is not null then
        if v_lease.status not in ('expiring_cleanup', 'deleting', 'aborted') then
          continue;
        end if;
        if v_lease.status <> 'deleting' then
          update public.upload_staging_leases l
          set status = 'deleting'
          where l.upload_id = v_lease.upload_id;
        end if;
      end if;
    else
      -- Isolation bucket `findeck-submissions` full reference check
      select exists(
        select 1 from public.findeck_submissions s
        where s.storage_path = v_q.storage_path
          and s.status in ('pending', 'approving')
      ) into v_has_active_sub;

      if v_has_active_sub then
        continue;
      end if;

      if v_lease.upload_id is not null then
        if v_lease.status = 'reserved' then
          continue;
        elsif v_lease.status = 'committed' then
          select * into v_sub
          from public.findeck_submissions s
          where s.storage_path = v_q.storage_path;
          if not found or v_sub.status not in ('approved', 'rejected', 'withdrawn', 'expired', 'archived_offline', 'erased') then
            continue;
          end if;
        elsif v_lease.status = 'expiring_cleanup' then
          update public.upload_staging_leases l
          set status = 'deleting'
          where l.upload_id = v_lease.upload_id;
        end if;
      end if;
    end if;

    update public.storage_delete_queue
    set claim_token = p_claim_token,
        claim_expires_at = p_now + 30000
    where id = v_q.id;

    qid := v_q.id;
    storage_bucket := v_q.storage_bucket;
    storage_path := v_q.storage_path;
    queue_version := v_q.queue_version;
    claim_token := p_claim_token;
    upload_id := v_q.upload_id;
    submission_id := v_q.submission_id;
    size_bytes := v_q.size_bytes;
    v_claimed := v_claimed + 1;
    return next;
  end loop;
end;
$$;

create or replace function public.findeck_confirm_delete_queue(
  p_qid bigint,
  p_claimed_version bigint,
  p_claim_token text,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_peek public.storage_delete_queue%rowtype;
  v_deleted public.storage_delete_queue%rowtype;
  v_lease public.upload_staging_leases%rowtype;
  v_sub public.findeck_submissions%rowtype;
  v_release_bytes bigint := 0;
begin
  -- Non-locking peek to acquire locks strictly in total order 0 -> 1 -> 3 -> 4 -> 6
  select * into v_peek
  from public.storage_delete_queue
  where id = p_qid;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'FENCING_MISMATCH_NOOP');
  end if;

  -- Rank 0
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode not in ('open', 'draining') then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN');
  end if;

  -- Rank 1 (ONLY lock submissions_physical_bytes when deleting from isolation bucket)
  if v_peek.storage_bucket = 'findeck-submissions' then
    perform 1
    from public.system_counters
    where key = 'submissions_physical_bytes'
    order by key asc
    for update;
  end if;

  -- Rank 3
  select * into v_lease
  from public.upload_staging_leases
  where storage_path = v_peek.storage_path
  order by upload_id asc
  for update;

  -- Rank 4
  if v_peek.storage_bucket = 'findeck-submissions' then
    select * into v_sub
    from public.findeck_submissions
    where (v_peek.submission_id is not null and id = v_peek.submission_id)
       or storage_path = v_peek.storage_path
    order by id asc
    limit 1
    for update;
  end if;

  -- Rank 6: Fenced atomic delete checking queue_version + claim_token + not_before
  delete from public.storage_delete_queue
  where id = p_qid
    and queue_version = p_claimed_version
    and claim_token = p_claim_token
    and not_before <= p_now
  returning * into v_deleted;

  if not found then
    return jsonb_build_object('ok', false, 'code', 'FENCING_MISMATCH_NOOP');
  end if;

  -- Release physical ledger STRICTLY ONCE and ONLY for `findeck-submissions`
  if v_deleted.storage_bucket = 'findeck-submissions' then
    if v_sub.id is not null then
      if v_sub.storage_released = false then
        v_release_bytes := greatest(0, v_sub.size_bytes);
        update public.findeck_submissions
        set storage_released = true,
            content_sha256 = case when status = 'erased' then null else content_sha256 end,
            storage_path = case when status = 'erased' then 'erased/' || id else storage_path end
        where id = v_sub.id;
      elsif v_sub.status = 'erased' and (v_sub.content_sha256 is not null or v_sub.storage_path <> 'erased/' || v_sub.id) then
        update public.findeck_submissions
        set content_sha256 = null,
            storage_path = 'erased/' || id
        where id = v_sub.id;
      end if;
    elsif v_lease.upload_id is not null and v_lease.ownership_transferred = false and v_lease.storage_released = false then
      v_release_bytes := greatest(0, v_lease.size_bytes);
    end if;

    if v_lease.upload_id is not null and v_lease.status in ('expiring_cleanup', 'deleting') then
      update public.upload_staging_leases
      set status = 'aborted',
          storage_released = true,
          client_idempotency_key = case when v_sub.status = 'erased' then null else client_idempotency_key end,
          receipt_token_hash = case when v_sub.status = 'erased' then null else receipt_token_hash end,
          content_sha256 = case when v_sub.status = 'erased' then null else content_sha256 end,
          storage_path = case when v_sub.status = 'erased' then 'erased/lease/' || upload_id else storage_path end
      where upload_id = v_lease.upload_id;
    elsif v_lease.upload_id is not null and (v_lease.storage_released = false or v_sub.status = 'erased') then
      update public.upload_staging_leases
      set storage_released = true,
          client_idempotency_key = case when v_sub.status = 'erased' then null else client_idempotency_key end,
          receipt_token_hash = case when v_sub.status = 'erased' then null else receipt_token_hash end,
          content_sha256 = case when v_sub.status = 'erased' then null else content_sha256 end,
          storage_path = case when v_sub.status = 'erased' then 'erased/lease/' || upload_id else storage_path end
      where upload_id = v_lease.upload_id;
    end if;

    if v_release_bytes > 0 then
      update public.system_counters
      set val = greatest(0, val - v_release_bytes),
          updated_at = p_now
      where key = 'submissions_physical_bytes';
    end if;
  else
    -- Formal bucket `findeck-materials`: NEVER touch submissions_* counters
    if v_lease.upload_id is not null and v_lease.status in ('expiring_cleanup', 'deleting') then
      update public.upload_staging_leases
      set status = 'aborted',
          storage_released = true
      where upload_id = v_lease.upload_id;
    end if;
  end if;

  return jsonb_build_object(
    'ok', true,
    'bucket', v_deleted.storage_bucket,
    'storagePath', v_deleted.storage_path,
    'releasedPhysicalBytes', v_release_bytes
  );
end;
$$;

-- 12. Wave 1A-Inbox Controlled Domain RPCs (Seven-Table Total Lock Order 0->1->2->3->4->5->6)

-- Step 3 in-place atomic reclamation of expired `reserved` submission lease (eliminates no-Cron 409 deadlocks)
create or replace function public.findeck_reclaim_expired_submission_lease(
  p_campaign_id text,
  p_idempotency_key text,
  p_now bigint
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_lease public.upload_staging_leases%rowtype;
begin
  -- Rank 0
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode not in ('open', 'draining') then
    return false;
  end if;

  -- Rank 1
  perform 1
  from public.system_counters
  where key in ('submissions_logical_count', 'submissions_logical_bytes')
  order by key asc
  for update;

  -- Rank 2
  perform 1
  from public.findeck_intake_campaigns
  where id = p_campaign_id
  for update;

  -- Rank 3
  select * into v_lease
  from public.upload_staging_leases
  where campaign_id = p_campaign_id
    and client_idempotency_key = p_idempotency_key
    and status = 'reserved'
    and expires_at <= p_now
  order by upload_id asc
  for update;

  if not found then
    return false;
  end if;

  update public.upload_staging_leases
  set status = 'expiring_cleanup',
      logical_released = true,
      cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
  where upload_id = v_lease.upload_id;

  if v_lease.logical_released = false then
    update public.system_counters
    set val = greatest(0, val - 1), updated_at = p_now
    where key = 'submissions_logical_count';

    update public.system_counters
    set val = greatest(0, val - v_lease.size_bytes), updated_at = p_now
    where key = 'submissions_logical_bytes';

    update public.findeck_intake_campaigns
    set used_items = greatest(0, used_items - 1),
        used_bytes = greatest(0, used_bytes - v_lease.size_bytes),
        updated_at = p_now
    where id = p_campaign_id;
  end if;

  -- Rank 6
  perform public.findeck_enqueue_storage_delete(
    'findeck-submissions', v_lease.storage_path, v_lease.upload_id, null, v_lease.size_bytes, p_now + 900000, p_now
  );

  return true;
end;
$$;

-- Drop legacy 11-argument and 13-argument overloads cleanly before defining 14-argument policy-bound version
drop function if exists public.findeck_reserve_submission_lease(text, text, text, text, text, text, integer, integer, bigint, bigint, bigint);
drop function if exists public.findeck_reserve_submission_lease(text, text, text, text, text, text, integer, integer, bigint, bigint, bigint, text, text);

-- Reserve dual-ledger + early idempotency lease for POST /campaigns/:slug/submissions (0 -> 1 -> 2 -> 3 -> 6)
create or replace function public.findeck_reserve_submission_lease(
  p_upload_id text,
  p_campaign_id text,
  p_idempotency_key text,
  p_receipt_token_hash text,
  p_content_sha256 text,
  p_storage_path text,
  p_size_bytes integer,
  p_global_max_items integer,
  p_physical_cap_bytes bigint,
  p_now bigint,
  p_ttl_ms bigint default 300000,
  p_format text default null,
  p_expected_intake_code_hash text default null,
  p_expected_require_intake_code boolean default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_logical_count bigint;
  v_physical_bytes bigint;
  v_camp public.findeck_intake_campaigns%rowtype;
  v_exp_ids text[] := array[]::text[];
  v_idem_ids text[] := array[]::text[];
  v_lock_lease_ids text[] := array[]::text[];
  v_reclaimed_enqueues jsonb[] := array[]::jsonb[];
  v_eq record;
  v_exp public.upload_staging_leases%rowtype;
  v_existing public.upload_staging_leases%rowtype;
begin
  -- Rank 0
  select text_val into v_mode
  from public.system_flags
  where key = 'write_mode'
  for share;

  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  -- Non-locking upfront snapshot of Rank 3 candidates (expired leases + same-idempotency active lease)
  -- so ALL Rank 3 rows are locked in ONE single ascending upload_id pass strictly BEFORE Rank 6!
  select coalesce(array_agg(x.upload_id order by x.upload_id asc), array[]::text[]) into v_exp_ids
  from (
    select upload_id from public.upload_staging_leases
    where bucket = 'findeck-submissions'
      and campaign_id = p_campaign_id
      and status = 'reserved'
      and expires_at <= p_now
    order by expires_at asc, upload_id asc
    limit 2
  ) x;

  select coalesce(array_agg(upload_id order by upload_id asc), array[]::text[]) into v_idem_ids
  from public.upload_staging_leases
  where campaign_id = p_campaign_id
    and client_idempotency_key = p_idempotency_key
    and status = 'reserved';

  select coalesce(array_agg(distinct u order by u asc), array[]::text[]) into v_lock_lease_ids
  from unnest(v_exp_ids || v_idem_ids) as u;

  -- Rank 1
  perform 1
  from public.system_counters
  where key in ('submissions_logical_count', 'submissions_logical_bytes', 'submissions_physical_bytes')
  order by key asc
  for update;

  -- Rank 2
  select * into v_camp
  from public.findeck_intake_campaigns
  where id = p_campaign_id
  for update;

  if not found or not v_camp.enabled or (v_camp.expires_at is not null and v_camp.expires_at <= p_now) then
    return jsonb_build_object('ok', false, 'code', 'CAMPAIGN_CLOSED');
  end if;

  -- Atomically revalidate campaign policy & intake-code mode/version under Rank 2 lock
  if p_expected_require_intake_code is not null
     and v_camp.require_intake_code is distinct from p_expected_require_intake_code then
    return jsonb_build_object('ok', false, 'code', 'INTAKE_CODE_ROTATED');
  end if;
  if v_camp.require_intake_code
     and (
       (p_expected_require_intake_code is not null and p_expected_intake_code_hash is null)
       or (p_expected_intake_code_hash is not null and v_camp.intake_code_hash is distinct from p_expected_intake_code_hash)
     ) then
    return jsonb_build_object('ok', false, 'code', 'INTAKE_CODE_ROTATED');
  end if;
  if p_size_bytes > v_camp.max_file_bytes then
    return jsonb_build_object('ok', false, 'code', 'FILE_TOO_LARGE_FOR_CAMPAIGN');
  end if;
  if p_format is not null and not (p_format = any(v_camp.allowed_formats)) then
    return jsonb_build_object('ok', false, 'code', 'FORMAT_NOT_ALLOWED');
  end if;

  -- Rank 3: SINGLE ascending lock pass over ALL candidate leases (strictly BEFORE any Rank 6 call)
  if array_length(v_lock_lease_ids, 1) is not null then
    perform 1 from public.upload_staging_leases
    where upload_id = any(v_lock_lease_ids)
    order by upload_id asc
    for update;
  end if;

  select val into v_logical_count from public.system_counters where key = 'submissions_logical_count';
  select val into v_physical_bytes from public.system_counters where key = 'submissions_physical_bytes';

  -- Lazily reclaim up to 2 oldest expired reserved leases for this campaign if quota is tight
  if (v_logical_count >= p_global_max_items
     or v_camp.used_items >= v_camp.max_items
     or (v_camp.used_bytes + p_size_bytes) > v_camp.quota_bytes)
     and array_length(v_exp_ids, 1) is not null then
    for v_exp in
      select * from public.upload_staging_leases
      where upload_id = any(v_exp_ids)
        and bucket = 'findeck-submissions'
        and campaign_id = p_campaign_id
        and status = 'reserved'
        and expires_at <= p_now
      order by upload_id asc
    loop
      update public.upload_staging_leases
      set status = 'expiring_cleanup',
          logical_released = true,
          cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
      where upload_id = v_exp.upload_id;

      if v_exp.logical_released = false then
        update public.system_counters
        set val = greatest(0, val - 1), updated_at = p_now
        where key = 'submissions_logical_count';
        update public.system_counters
        set val = greatest(0, val - v_exp.size_bytes), updated_at = p_now
        where key = 'submissions_logical_bytes';
        update public.findeck_intake_campaigns
        set used_items = greatest(0, used_items - 1),
            used_bytes = greatest(0, used_bytes - v_exp.size_bytes),
            updated_at = p_now
        where id = p_campaign_id;
      end if;

      v_reclaimed_enqueues := array_append(v_reclaimed_enqueues, jsonb_build_object(
        'path', v_exp.storage_path, 'uploadId', v_exp.upload_id, 'size', v_exp.size_bytes
      ));
    end loop;

    select val into v_logical_count from public.system_counters where key = 'submissions_logical_count';
    select * into v_camp from public.findeck_intake_campaigns where id = p_campaign_id;
  end if;

  -- Check in-flight idempotency lease BEFORE quota rejection (already locked in single Rank 3 pass)
  select * into v_existing
  from public.upload_staging_leases
  where campaign_id = p_campaign_id
    and client_idempotency_key = p_idempotency_key
    and status = 'reserved'
  order by upload_id asc
  limit 1;

  if found then
    -- Flush any reclaimed enqueues at Rank 6 before returning
    if array_length(v_reclaimed_enqueues, 1) is not null then
      for v_eq in
        select e->>'path' as storage_path, e->>'uploadId' as upload_id, (e->>'size')::integer as size_bytes
        from unnest(v_reclaimed_enqueues) as e
        order by e->>'path' asc
      loop
        perform public.findeck_enqueue_storage_delete(
          'findeck-submissions', v_eq.storage_path, v_eq.upload_id, null, v_eq.size_bytes, p_now + 900000, p_now
        );
      end loop;
    end if;
    return jsonb_build_object(
      'ok', false,
      'code', 'REQUEST_IN_FLIGHT',
      'existingReceiptHash', v_existing.receipt_token_hash,
      'existingContentSha256', v_existing.content_sha256
    );
  end if;

  if v_physical_bytes + p_size_bytes > p_physical_cap_bytes
     or v_logical_count + 1 > p_global_max_items
     or v_camp.used_items + 1 > v_camp.max_items
     or v_camp.used_bytes + p_size_bytes > v_camp.quota_bytes then
    if array_length(v_reclaimed_enqueues, 1) is not null then
      for v_eq in
        select e->>'path' as storage_path, e->>'uploadId' as upload_id, (e->>'size')::integer as size_bytes
        from unnest(v_reclaimed_enqueues) as e
        order by e->>'path' asc
      loop
        perform public.findeck_enqueue_storage_delete(
          'findeck-submissions', v_eq.storage_path, v_eq.upload_id, null, v_eq.size_bytes, p_now + 900000, p_now
        );
      end loop;
    end if;
    if v_physical_bytes + p_size_bytes > p_physical_cap_bytes then
      return jsonb_build_object('ok', false, 'code', 'INBOX_STORAGE_FULL');
    elsif v_logical_count + 1 > p_global_max_items then
      return jsonb_build_object('ok', false, 'code', 'INBOX_QUEUE_FULL');
    else
      return jsonb_build_object('ok', false, 'code', 'CAMPAIGN_QUOTA_EXCEEDED');
    end if;
  end if;

  -- Reserve dual ledger (logical + physical)
  update public.system_counters
  set val = val + 1, updated_at = p_now
  where key = 'submissions_logical_count';

  update public.system_counters
  set val = val + p_size_bytes, updated_at = p_now
  where key in ('submissions_logical_bytes', 'submissions_physical_bytes');

  update public.findeck_intake_campaigns
  set used_items = used_items + 1,
      used_bytes = used_bytes + p_size_bytes,
      updated_at = p_now
  where id = p_campaign_id;

  -- Rank 3 insert
  insert into public.upload_staging_leases (
    upload_id, bucket, campaign_id, client_idempotency_key, receipt_token_hash,
    content_sha256, storage_path, size_bytes, status,
    logical_released, storage_released, ownership_transferred,
    expires_at, cleanup_not_before, created_at
  )
  values (
    p_upload_id, 'findeck-submissions', p_campaign_id, p_idempotency_key, p_receipt_token_hash,
    p_content_sha256, p_storage_path, p_size_bytes, 'reserved',
    false, false, false,
    p_now + p_ttl_ms, null, p_now
  );

  -- Rank 6 LAST: flush any lazily reclaimed enqueues sorted deterministically by storage_path
  if array_length(v_reclaimed_enqueues, 1) is not null then
    for v_eq in
      select e->>'path' as storage_path, e->>'uploadId' as upload_id, (e->>'size')::integer as size_bytes
      from unnest(v_reclaimed_enqueues) as e
      order by e->>'path' asc
    loop
      perform public.findeck_enqueue_storage_delete(
        'findeck-submissions', v_eq.storage_path, v_eq.upload_id, null, v_eq.size_bytes, p_now + 900000, p_now
      );
    end loop;
  end if;

  return jsonb_build_object('ok', true, 'uploadId', p_upload_id);
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'REQUEST_IN_FLIGHT');
end;
$$;

-- Abort submission lease on Storage failure (0 -> 1 -> 2 -> 3 -> 6)
create or replace function public.findeck_abort_submission_lease(
  p_upload_id text,
  p_is_definite_4xx boolean,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_peek_cid text;
  v_lease public.upload_staging_leases%rowtype;
  v_not_before bigint;
begin
  select campaign_id into v_peek_cid
  from public.upload_staging_leases
  where upload_id = p_upload_id;

  -- Rank 0: strict frozen fence (cleanup permitted in open | draining only)
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode not in ('open', 'draining') then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;
  -- Rank 1
  perform 1 from public.system_counters
  where key in ('submissions_logical_count', 'submissions_logical_bytes', 'submissions_physical_bytes')
  order by key asc for update;
  -- Rank 2
  if v_peek_cid is not null then
    perform 1 from public.findeck_intake_campaigns where id = v_peek_cid for update;
  end if;
  -- Rank 3
  select * into v_lease
  from public.upload_staging_leases
  where upload_id = p_upload_id
  for update;

  if not found or v_lease.bucket <> 'findeck-submissions' or v_lease.ownership_transferred then
    return jsonb_build_object('ok', false, 'code', 'LEASE_NOT_ABORTABLE');
  end if;

  if p_is_definite_4xx and v_lease.status = 'reserved' then
    update public.upload_staging_leases
    set status = 'aborted',
        logical_released = true,
        storage_released = true,
        cleanup_not_before = null
    where upload_id = p_upload_id;

    if v_lease.logical_released = false then
      update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
      update public.system_counters set val = greatest(0, val - v_lease.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
      if v_lease.campaign_id is not null then
        update public.findeck_intake_campaigns
        set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_lease.size_bytes), updated_at = p_now
        where id = v_lease.campaign_id;
      end if;
    end if;
    if v_lease.storage_released = false then
      update public.system_counters set val = greatest(0, val - v_lease.size_bytes), updated_at = p_now where key = 'submissions_physical_bytes';
    end if;
    return jsonb_build_object('ok', true, 'status', 'aborted');
  end if;

  -- Unknown / timeout / 5xx -> 15m conservative grace; release logical once, keep physical occupied
  v_not_before := p_now + 900000;
  if v_lease.status = 'reserved' then
    update public.upload_staging_leases
    set status = 'expiring_cleanup',
        logical_released = true,
        cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), v_not_before)
    where upload_id = p_upload_id;

    if v_lease.logical_released = false then
      update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
      update public.system_counters set val = greatest(0, val - v_lease.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
      if v_lease.campaign_id is not null then
        update public.findeck_intake_campaigns
        set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_lease.size_bytes), updated_at = p_now
        where id = v_lease.campaign_id;
      end if;
    end if;
  elsif v_lease.status in ('expiring_cleanup', 'deleting') then
    update public.upload_staging_leases
    set cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), v_not_before)
    where upload_id = p_upload_id;
  end if;

  perform public.findeck_enqueue_storage_delete(
    'findeck-submissions', v_lease.storage_path, p_upload_id, null, v_lease.size_bytes, v_not_before, p_now
  );

  return jsonb_build_object('ok', true, 'status', 'expiring_cleanup');
end;
$$;

-- Conditional atomic submission commit (0 -> 1 -> 2 -> 3 -> 4 -> 6 upfront; disambiguates 23505 by PG_CONSTRAINT!)
create or replace function public.findeck_commit_submission(
  p_upload_id text,
  p_submission_id text,
  p_campaign_id text,
  p_idempotency_key text,
  p_title text,
  p_file_name text,
  p_format text,
  p_parse_status text,
  p_indexing_policy text,
  p_mime_type text,
  p_size_bytes integer,
  p_doc_type text,
  p_module_tag text,
  p_submitter_alias text,
  p_submitter_note text,
  p_content_sha256 text,
  p_storage_path text,
  p_receipt_token_hash text,
  p_draft_analysis_json jsonb,
  p_preview_excerpt text,
  p_now bigint,
  p_expires_at bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_camp public.findeck_intake_campaigns%rowtype;
  v_lease public.upload_staging_leases%rowtype;
  v_dedup_key text;
  v_inserted public.findeck_submissions%rowtype;
  v_winner public.findeck_submissions%rowtype;
  v_constraint text;
begin
  -- Acquire upfront in strict total order 0 -> 1 -> 2 -> 3 -> 4 -> 6 (never out-of-order inside EXCEPTION)
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode = 'frozen' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  perform 1 from public.system_counters
  where key in ('submissions_logical_count', 'submissions_logical_bytes', 'submissions_physical_bytes')
  order by key asc for update;
  select * into v_camp from public.findeck_intake_campaigns where id = p_campaign_id for update;
  select * into v_lease from public.upload_staging_leases where upload_id = p_upload_id for update;

  if not found
     or v_lease.bucket is distinct from 'findeck-submissions'
     or v_lease.storage_path is distinct from p_storage_path
     or v_lease.campaign_id is distinct from p_campaign_id
     or v_lease.client_idempotency_key is distinct from p_idempotency_key
     or v_lease.receipt_token_hash is distinct from p_receipt_token_hash
     or v_lease.content_sha256 is distinct from p_content_sha256
     or v_lease.size_bytes is distinct from p_size_bytes then
    return jsonb_build_object('ok', false, 'code', 'LEASE_BINDING_MISMATCH');
  end if;

  -- Idempotent replay on lost-response commit: NEVER enqueue committed lease as failed cleanup
  if v_lease.status = 'committed' and v_lease.ownership_transferred then
    select * into v_winner
    from public.findeck_submissions
    where storage_path = p_storage_path
    limit 1;
    if found then
      return jsonb_build_object('ok', true, 'idempotentReplay', true, 'submission', to_jsonb(v_winner));
    end if;
  end if;

  if v_mode <> 'open' or v_lease.status <> 'reserved' or v_lease.expires_at <= p_now then
    -- Never downgrade 'deleting'; extend monotonic 15m grace & bump queue_version
    if v_lease.status = 'reserved' then
      update public.upload_staging_leases
      set status = 'expiring_cleanup',
          logical_released = true,
          cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
      where upload_id = p_upload_id;

      if v_lease.logical_released = false then
        update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
        update public.system_counters set val = greatest(0, val - v_lease.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
        update public.findeck_intake_campaigns
        set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_lease.size_bytes), updated_at = p_now
        where id = p_campaign_id;
      end if;
    elsif v_lease.status in ('expiring_cleanup', 'deleting') then
      update public.upload_staging_leases
      set cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
      where upload_id = p_upload_id;
    end if;

    if v_lease.status <> 'committed' then
      perform public.findeck_enqueue_storage_delete(
        'findeck-submissions', p_storage_path, p_upload_id, null, v_lease.size_bytes, p_now + 900000, p_now
      );
    end if;

    return jsonb_build_object(
      'ok', false,
      'code', case when v_mode <> 'open' then 'WRITES_FROZEN' else 'LEASE_EXPIRED' end
    );
  end if;

  v_dedup_key := case when v_camp.dedup_enabled then p_content_sha256 else null end;

  begin
    insert into public.findeck_submissions (
      id, campaign_id, client_idempotency_key, dedup_key,
      title, file_name, format, parse_status, indexing_policy, mime_type, size_bytes,
      doc_type, module_tag, submitter_alias, submitter_note,
      content_sha256, storage_bucket, storage_path, receipt_token_hash,
      draft_analysis_json, preview_excerpt, status,
      quota_released, storage_released, created_at, expires_at
    )
    values (
      p_submission_id, p_campaign_id, p_idempotency_key, v_dedup_key,
      p_title, p_file_name, p_format, p_parse_status, p_indexing_policy, p_mime_type, p_size_bytes,
      p_doc_type, p_module_tag, p_submitter_alias, p_submitter_note,
      p_content_sha256, 'findeck-submissions', p_storage_path, p_receipt_token_hash,
      p_draft_analysis_json, p_preview_excerpt, 'pending',
      false, false, p_now, p_expires_at
    )
    returning * into v_inserted;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;

      -- Clean up ONLY THIS losing upload's new lease & object (all parent locks 0->1->2->3 already held!)
      update public.upload_staging_leases
      set status = 'expiring_cleanup',
          logical_released = true,
          cleanup_not_before = null
      where upload_id = p_upload_id;

      if v_lease.logical_released = false then
        update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
        update public.system_counters set val = greatest(0, val - v_lease.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
        update public.findeck_intake_campaigns
        set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_lease.size_bytes), updated_at = p_now
        where id = p_campaign_id;
      end if;

      perform public.findeck_enqueue_storage_delete(
        'findeck-submissions', p_storage_path, p_upload_id, null, v_lease.size_bytes, p_now, p_now
      );

      if v_constraint = 'idx_submissions_idempotency' then
        select * into v_winner
        from public.findeck_submissions
        where campaign_id = p_campaign_id
          and client_idempotency_key = p_idempotency_key;
        return jsonb_build_object(
          'ok', false,
          'code', 'IDEMPOTENCY_CONFLICT_CHECK',
          'loserStoragePath', p_storage_path,
          'winner', to_jsonb(v_winner)
        );
      elsif v_constraint = 'idx_submissions_dedup_pending' then
        return jsonb_build_object(
          'ok', false,
          'code', 'DUPLICATE_PENDING',
          'loserStoragePath', p_storage_path
        );
      else
        return jsonb_build_object(
          'ok', false,
          'code', 'UNIQUE_CONFLICT',
          'loserStoragePath', p_storage_path
        );
      end if;
  end;

  -- Ownership transferred atomically from lease -> submission row
  update public.upload_staging_leases
  set status = 'committed',
      ownership_transferred = true,
      cleanup_not_before = null
  where upload_id = p_upload_id;

  return jsonb_build_object('ok', true, 'submission', to_jsonb(v_inserted));
end;
$$;

-- Submitter Outbox withdraw (strictly pending; 0 -> 1 -> 2 -> 4 -> 6)
create or replace function public.findeck_withdraw_submission_outbox(
  p_submission_id text,
  p_receipt_token_hash text,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_peek_cid text;
  v_sub public.findeck_submissions%rowtype;
begin
  select campaign_id into v_peek_cid from public.findeck_submissions where id = p_submission_id;

  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  perform 1 from public.system_counters
  where key in ('submissions_logical_count', 'submissions_logical_bytes')
  order by key asc for update;

  if v_peek_cid is not null then
    perform 1 from public.findeck_intake_campaigns where id = v_peek_cid for update;
  end if;

  select * into v_sub
  from public.findeck_submissions
  where id = p_submission_id
  for update;

  if not found or v_sub.status = 'erased' or v_sub.receipt_token_hash is null or v_sub.receipt_token_hash <> p_receipt_token_hash then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;

  if v_sub.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'NOT_WITHDRAWABLE', 'status', v_sub.status);
  end if;

  update public.findeck_submissions
  set status = 'withdrawn',
      quota_released = true,
      reviewed_at = p_now
  where id = p_submission_id;

  if v_sub.quota_released = false then
    update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
    update public.system_counters set val = greatest(0, val - v_sub.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
    update public.findeck_intake_campaigns
    set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_sub.size_bytes), updated_at = p_now
    where id = v_sub.campaign_id;
  end if;

  perform public.findeck_enqueue_storage_delete(
    'findeck-submissions', v_sub.storage_path, null, v_sub.id, v_sub.size_bytes, p_now, p_now
  );

  return jsonb_build_object('ok', true, 'storagePath', v_sub.storage_path, 'status', 'withdrawn');
end;
$$;

-- Approve Step 1: Begin cross-bucket approve with fresh op_id + fencing token + formal lease
-- Strict lock order 0 -> 3 -> 4 (inserts Rank 3 lease FIRST, then locks & revalidates Rank 4 submission!)
create or replace function public.findeck_begin_submission_approve(
  p_submission_id text,
  p_op_id text,
  p_default_material_id text,
  p_now bigint,
  p_lease_ttl_ms bigint default 300000
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_peek public.findeck_submissions%rowtype;
  v_sub public.findeck_submissions%rowtype;
  v_mat_id text;
  v_target_path text;
  v_next_token bigint;
begin
  -- Rank 0
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  -- Non-locking snapshot peek to compute Rank 3 lease tuple BEFORE acquiring Rank 4 lock
  select * into v_peek
  from public.findeck_submissions
  where id = p_submission_id;

  if not found or v_peek.status = 'erased' then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  if v_peek.status = 'approved' then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_APPROVED', 'publishedMaterialId', v_peek.published_material_id);
  end if;
  if v_peek.status = 'approving' then
    return jsonb_build_object('ok', false, 'code', 'APPROVAL_IN_PROGRESS');
  end if;
  if v_peek.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'status', v_peek.status);
  end if;

  v_mat_id := coalesce(v_peek.target_material_id, p_default_material_id);
  v_target_path := 'materials/' || v_mat_id || '/' || p_op_id || '-' || coalesce(v_peek.content_sha256, 'nosha');

  -- Rank 3 FIRST (before locking Rank 4 submission)
  insert into public.upload_staging_leases (
    upload_id, bucket, storage_path, content_sha256, size_bytes,
    status, logical_released, storage_released, ownership_transferred,
    expires_at, cleanup_not_before, created_at
  )
  values (
    p_op_id, 'findeck-materials', v_target_path, v_peek.content_sha256, v_peek.size_bytes,
    'reserved', false, false, false,
    p_now + p_lease_ttl_ms, null, p_now
  );

  -- Rank 4 SECOND: lock and revalidate submission state atomically
  select * into v_sub
  from public.findeck_submissions
  where id = p_submission_id
  for update;

  if not found
     or v_sub.status <> 'pending'
     or v_sub.content_sha256 is distinct from v_peek.content_sha256
     or v_sub.size_bytes <> v_peek.size_bytes then
    -- Clean up our freshly inserted unused Rank 3 lease row (already locked by INSERT)
    delete from public.upload_staging_leases where upload_id = p_op_id;
    if not found or v_sub.status = 'erased' then
      return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
    elsif v_sub.status = 'approved' then
      return jsonb_build_object('ok', false, 'code', 'ALREADY_APPROVED', 'publishedMaterialId', v_sub.published_material_id);
    elsif v_sub.status = 'approving' then
      return jsonb_build_object('ok', false, 'code', 'APPROVAL_IN_PROGRESS');
    else
      return jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'status', v_sub.status);
    end if;
  end if;

  v_next_token := v_sub.approval_fencing_token + 1;

  update public.findeck_submissions
  set status = 'approving',
      approval_op_id = p_op_id,
      approval_fencing_token = v_next_token,
      target_material_id = v_mat_id,
      target_storage_path = v_target_path,
      approving_started_at = p_now
  where id = p_submission_id
  returning * into v_sub;

  return jsonb_build_object(
    'ok', true,
    'fencingToken', v_next_token,
    'targetMaterialId', v_mat_id,
    'targetStoragePath', v_target_path,
    'submission', to_jsonb(v_sub)
  );
end;
$$;

-- Approve Step 2 rollback on copy failure (0 -> 3 -> 4 -> 6)
create or replace function public.findeck_rollback_submission_approve(
  p_submission_id text,
  p_fencing_token bigint,
  p_is_definite_4xx boolean,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_peek_op text;
  v_lease public.upload_staging_leases%rowtype;
  v_sub public.findeck_submissions%rowtype;
  v_not_before bigint;
begin
  select approval_op_id into v_peek_op from public.findeck_submissions where id = p_submission_id;

  -- Rank 0: strict frozen fence (cleanup permitted in open | draining only)
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode not in ('open', 'draining') then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;
  if v_peek_op is not null then
    select * into v_lease from public.upload_staging_leases where upload_id = v_peek_op for update;
  end if;
  select * into v_sub from public.findeck_submissions where id = p_submission_id for update;

  if not found or v_sub.status <> 'approving' or v_sub.approval_fencing_token <> p_fencing_token then
    return jsonb_build_object('ok', false, 'code', 'FENCING_MISMATCH');
  end if;

  v_not_before := case when p_is_definite_4xx then p_now else p_now + 900000 end;

  if v_lease.upload_id is not null then
    if v_lease.status = 'reserved' then
      update public.upload_staging_leases
      set status = 'expiring_cleanup',
          logical_released = true,
          cleanup_not_before = case when p_is_definite_4xx then null else greatest(coalesce(cleanup_not_before, 0), v_not_before) end
      where upload_id = v_lease.upload_id;
    elsif v_lease.status in ('expiring_cleanup', 'deleting') and not p_is_definite_4xx then
      update public.upload_staging_leases
      set cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), v_not_before)
      where upload_id = v_lease.upload_id;
    end if;

    perform public.findeck_enqueue_storage_delete(
      'findeck-materials', v_lease.storage_path, v_lease.upload_id, null, v_lease.size_bytes, v_not_before, p_now
    );
  end if;

  update public.findeck_submissions
  set status = 'pending',
      approval_fencing_token = approval_fencing_token + 1,
      approval_op_id = null,
      target_storage_path = null,
      approving_started_at = null
  where id = p_submission_id;

  return jsonb_build_object('ok', true);
end;
$$;

-- Approve Step 3 atomic commit (0 -> 1 -> 2 -> 3 -> 4 -> 5 -> 6 upfront; tombstone mutex + live-ref idempotent check)
create or replace function public.findeck_commit_submission_approve(
  p_submission_id text,
  p_op_id text,
  p_fencing_token bigint,
  p_target_material_id text,
  p_target_storage_path text,
  p_title text,
  p_doc_type text,
  p_module_tag text,
  p_visibility text,
  p_passcode_hash text,
  p_analysis_json jsonb,
  p_raw_text text,
  p_review_note text,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_peek_cid text;
  v_lease public.upload_staging_leases%rowtype;
  v_sub public.findeck_submissions%rowtype;
  v_existing_mat public.findeck_materials%rowtype;
  v_inserted_mat public.findeck_materials%rowtype;
  v_was_quota_released boolean := false;
begin
  select campaign_id into v_peek_cid from public.findeck_submissions where id = p_submission_id;

  -- Acquire strictly in seven-table total order: 0 -> 1 -> 2 -> 3 -> 4 -> 5 -> 6
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode = 'frozen' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  perform 1 from public.system_counters
  where key in ('submissions_logical_count', 'submissions_logical_bytes')
  order by key asc for update;
  if v_peek_cid is not null then
    perform 1 from public.findeck_intake_campaigns where id = v_peek_cid for update;
  end if;
  select * into v_lease from public.upload_staging_leases where upload_id = p_op_id for update;
  select * into v_sub from public.findeck_submissions where id = p_submission_id for update;

  -- Check live reference FIRST for same-op_id idempotent replay (NEVER enqueue a live published file!)
  select * into v_existing_mat
  from public.findeck_materials
  where storage_path = p_target_storage_path
     or source_submission_id = p_submission_id
  limit 1;

  if found
     and v_existing_mat.storage_path = p_target_storage_path
     and v_existing_mat.source_submission_id = p_submission_id
     and v_lease.status = 'committed' then
    return jsonb_build_object(
      'ok', true,
      'idempotentReplay', true,
      'material', to_jsonb(v_existing_mat),
      'submission', to_jsonb(v_sub),
      'oldIsolationPath', v_sub.storage_path
    );
  end if;

  if v_mode <> 'open'
     or v_sub.id is null
     or v_sub.status <> 'approving'
     or v_sub.approval_fencing_token <> p_fencing_token
     or v_sub.approval_op_id is distinct from p_op_id
     or v_sub.target_material_id is distinct from p_target_material_id
     or v_sub.target_storage_path is distinct from p_target_storage_path
     or v_lease.upload_id is null
     or v_lease.bucket <> 'findeck-materials'
     or v_lease.storage_path <> p_target_storage_path
     or v_lease.size_bytes <> v_sub.size_bytes
     or v_lease.status <> 'reserved'
     or v_lease.expires_at <= p_now
     or v_existing_mat.id is not null then
    -- Only enqueue target_storage_path if NOT referenced by any live material & lease <> committed & matches lease path
    if v_lease.upload_id is not null
       and v_lease.bucket = 'findeck-materials'
       and v_lease.storage_path = p_target_storage_path
       and v_lease.status <> 'committed'
       and not exists (select 1 from public.findeck_materials where storage_path = p_target_storage_path) then
      if v_lease.status = 'reserved' then
        update public.upload_staging_leases
        set status = 'expiring_cleanup',
            logical_released = true,
            cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
        where upload_id = v_lease.upload_id;
      elsif v_lease.status in ('expiring_cleanup', 'deleting') then
        update public.upload_staging_leases
        set cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
        where upload_id = v_lease.upload_id;
      end if;
      perform public.findeck_enqueue_storage_delete(
        'findeck-materials', p_target_storage_path, v_lease.upload_id, null, v_lease.size_bytes, p_now + 900000, p_now
      );
    end if;

    return jsonb_build_object(
      'ok', false,
      'code', case
        when v_mode <> 'open' then 'WRITES_FROZEN'
        when v_existing_mat.id is not null then 'ALREADY_PUBLISHED'
        else 'APPROVE_FENCING_OR_LEASE_MISMATCH'
      end
    );
  end if;

  -- Commit formal lease (mutually exclusive with 'deleting' tombstone!)
  update public.upload_staging_leases
  set status = 'committed',
      ownership_transferred = true,
      cleanup_not_before = null
  where upload_id = p_op_id;

  -- Rank 5: Insert published material with UNIQUE(source_submission_id) & pepper_version = 2
  insert into public.findeck_materials (
    id, title, file_name, format, parse_status, indexing_policy, mime_type, size_bytes,
    doc_type, module_tag, visibility, passcode_hash, pepper_version, content_sha256,
    source_submission_id, storage_path, analysis_json, raw_text, created_at, updated_at
  )
  values (
    p_target_material_id, p_title, v_sub.file_name, v_sub.format, v_sub.parse_status, v_sub.indexing_policy,
    v_sub.mime_type, v_sub.size_bytes, p_doc_type, p_module_tag, p_visibility, p_passcode_hash, 2,
    v_sub.content_sha256, p_submission_id, p_target_storage_path, p_analysis_json, p_raw_text, p_now, p_now
  )
  returning * into v_inserted_mat;

  v_was_quota_released := coalesce(v_sub.quota_released, false);

  -- Mark submission approved & release logical counters strictly once
  update public.findeck_submissions
  set status = 'approved',
      published_material_id = p_target_material_id,
      review_note = p_review_note,
      reviewed_at = p_now,
      quota_released = true
  where id = p_submission_id
  returning * into v_sub;

  if not v_was_quota_released then
    update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
    update public.system_counters set val = greatest(0, val - v_sub.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
    update public.findeck_intake_campaigns
    set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_sub.size_bytes), updated_at = p_now
    where id = v_sub.campaign_id;
  end if;

  -- Rank 6: Atomically enqueue old quarantine isolation path for deletion
  perform public.findeck_enqueue_storage_delete(
    'findeck-submissions', v_sub.storage_path, null, v_sub.id, v_sub.size_bytes, p_now, p_now
  );

  return jsonb_build_object(
    'ok', true,
    'idempotentReplay', false,
    'material', to_jsonb(v_inserted_mat),
    'submission', to_jsonb(v_sub),
    'oldIsolationPath', v_sub.storage_path
  );
end;
$$;

-- Admin resolve (`archived_offline`) / reject (strictly `pending`; 0 -> 1 -> 2 -> 4 -> 6)
create or replace function public.findeck_resolve_or_reject_submission(
  p_submission_id text,
  p_target_status text,
  p_review_note text,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_peek_cid text;
  v_sub public.findeck_submissions%rowtype;
begin
  if p_target_status not in ('archived_offline', 'rejected') then
    return jsonb_build_object('ok', false, 'code', 'INVALID_TARGET_STATUS');
  end if;

  select campaign_id into v_peek_cid from public.findeck_submissions where id = p_submission_id;

  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  perform 1 from public.system_counters
  where key in ('submissions_logical_count', 'submissions_logical_bytes')
  order by key asc for update;
  if v_peek_cid is not null then
    perform 1 from public.findeck_intake_campaigns where id = v_peek_cid for update;
  end if;

  select * into v_sub from public.findeck_submissions where id = p_submission_id for update;
  if not found or v_sub.status = 'erased' then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  if v_sub.status = 'approving' then
    return jsonb_build_object('ok', false, 'code', 'APPROVAL_IN_PROGRESS');
  end if;
  if v_sub.status <> 'pending' then
    return jsonb_build_object('ok', false, 'code', 'INVALID_STATE', 'status', v_sub.status);
  end if;

  update public.findeck_submissions
  set status = p_target_status,
      review_note = p_review_note,
      reviewed_at = p_now,
      quota_released = true
  where id = p_submission_id
  returning * into v_sub;

  update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
  update public.system_counters set val = greatest(0, val - v_sub.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
  update public.findeck_intake_campaigns
  set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_sub.size_bytes), updated_at = p_now
  where id = v_sub.campaign_id;

  perform public.findeck_enqueue_storage_delete(
    'findeck-submissions', v_sub.storage_path, null, v_sub.id, v_sub.size_bytes, p_now, p_now
  );

  return jsonb_build_object('ok', true, 'storagePath', v_sub.storage_path, 'submission', to_jsonb(v_sub));
end;
$$;

-- Full-state recoverable privacy hard erasure (`DELETE /admin/submissions/:id[?alsoDeletePublished=true]`)
-- Strict lock order 0 -> 1 -> 2 -> 3 -> 4 -> 5 -> 6 (scrubs BOTH findeck_submissions AND related upload_staging_leases!)
create or replace function public.findeck_erase_submission_privacy(
  p_submission_id text,
  p_also_delete_published boolean,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_peek_cid text;
  v_peek_sub_path text;
  v_peek_pub_id text;
  v_peek_pub_path text;
  v_peek_app_op_id text;
  v_peek_target_path text;
  v_pub_lease_id text;
  v_sub_lease_id text;
  v_sub public.findeck_submissions%rowtype;
  v_live_pub_path text := null;
  v_pub_exists boolean := false;
  v_deleted_pub_path text := null;
  v_deleted_pub_size integer := 0;
  v_isolation_path text := null;
begin
  select campaign_id, storage_path, published_material_id, approval_op_id, target_storage_path
  into v_peek_cid, v_peek_sub_path, v_peek_pub_id, v_peek_app_op_id, v_peek_target_path
  from public.findeck_submissions where id = p_submission_id;

  if v_peek_pub_id is not null then
    select storage_path into v_peek_pub_path from public.findeck_materials where id = v_peek_pub_id;
  end if;

  -- Rank 0
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  -- Rank 1
  perform 1 from public.system_counters
  where key in ('submissions_logical_count', 'submissions_logical_bytes')
  order by key asc for update;

  -- Rank 2
  if v_peek_cid is not null then
    perform 1 from public.findeck_intake_campaigns where id = v_peek_cid for update;
  end if;

  -- Rank 3: lock BOTH isolation & formal leases (including via approval_op_id/target_storage_path even if material was already deleted)
  perform 1
  from public.upload_staging_leases
  where (v_peek_app_op_id is not null and upload_id = v_peek_app_op_id)
     or storage_path in (v_peek_sub_path, v_peek_pub_path, v_peek_target_path)
  order by upload_id asc
  for update;

  if v_peek_sub_path is not null then
    select upload_id into v_sub_lease_id
    from public.upload_staging_leases
    where storage_path = v_peek_sub_path
    limit 1;
  end if;

  if v_peek_app_op_id is not null or v_peek_pub_path is not null or v_peek_target_path is not null then
    select upload_id into v_pub_lease_id
    from public.upload_staging_leases
    where bucket = 'findeck-materials'
      and ((v_peek_app_op_id is not null and upload_id = v_peek_app_op_id)
           or storage_path in (v_peek_pub_path, v_peek_target_path))
    order by upload_id asc
    limit 1;
  end if;

  -- Rank 4
  select * into v_sub from public.findeck_submissions where id = p_submission_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;

  if v_sub.status = 'approving' then
    return jsonb_build_object('ok', false, 'code', 'APPROVAL_IN_PROGRESS');
  end if;

  -- Revalidate non-locking snapshot peeks under Rank 4 lock (prevents stale peek race with concurrent approve!)
  if v_sub.status <> 'erased' and (
       v_sub.campaign_id is distinct from v_peek_cid
       or v_sub.storage_path is distinct from v_peek_sub_path
       or v_sub.published_material_id is distinct from v_peek_pub_id
     ) then
    return jsonb_build_object('ok', false, 'code', 'CONCURRENT_STATE_CHANGE_RETRY');
  end if;

  if v_sub.status = 'erased' then
    if v_sub.storage_released and (v_sub.content_sha256 is not null or v_sub.storage_path <> 'erased/' || v_sub.id) then
      update public.findeck_submissions
      set content_sha256 = null,
          storage_path = 'erased/' || id
      where id = v_sub.id;
    end if;
    if v_sub_lease_id is not null then
      update public.upload_staging_leases
      set client_idempotency_key = null,
          receipt_token_hash = null,
          content_sha256 = null,
          storage_path = case when v_sub.storage_released then 'erased/lease/' || upload_id else storage_path end
      where upload_id = v_sub_lease_id;
    end if;
    return jsonb_build_object(
      'ok', true,
      'idempotent', true,
      'status', 'erased',
      'isolationPath', case when v_sub.storage_released then null else v_sub.storage_path end
    );
  end if;

  -- Rank 5: Check published material when approved
  if v_sub.status = 'approved' and v_sub.published_material_id is not null then
    select storage_path into v_live_pub_path
    from public.findeck_materials
    where id = v_sub.published_material_id;
    v_pub_exists := found;

    if v_pub_exists and not p_also_delete_published then
      return jsonb_build_object('ok', false, 'code', 'PUBLISHED_MATERIAL_STILL_EXISTS');
    end if;

    if v_pub_exists and p_also_delete_published then
      if v_live_pub_path is distinct from v_peek_pub_path then
        return jsonb_build_object('ok', false, 'code', 'CONCURRENT_STATE_CHANGE_RETRY');
      end if;

      delete from public.findeck_materials
      where id = v_sub.published_material_id
      returning storage_path, size_bytes into v_deleted_pub_path, v_deleted_pub_size;

      if v_pub_lease_id is not null then
        update public.upload_staging_leases
        set status = 'deleting',
            content_sha256 = null,
            cleanup_not_before = null
        where upload_id = v_pub_lease_id;
      end if;

      if v_deleted_pub_path is not null then
        perform public.findeck_enqueue_storage_delete(
          'findeck-materials', v_deleted_pub_path, v_pub_lease_id, null, coalesce(v_deleted_pub_size, 0), p_now, p_now
        );
      end if;
    end if;
  end if;

  -- Scrub isolation AND formal staging lease PII / auth hashes / SHA-256 (both already locked at Rank 3!)
  if v_sub_lease_id is not null then
    update public.upload_staging_leases
    set client_idempotency_key = null,
        receipt_token_hash = null,
        content_sha256 = null,
        storage_path = case when v_sub.storage_released then 'erased/lease/' || upload_id else storage_path end
    where upload_id = v_sub_lease_id;
  end if;

  -- Even if the published material was deleted earlier via findeck_delete_material_outbox, scrub formal lease hash/path!
  if v_pub_lease_id is not null and not v_pub_exists then
    update public.upload_staging_leases
    set content_sha256 = null,
        storage_path = case when storage_released then 'erased/lease/' || upload_id else storage_path end
    where upload_id = v_pub_lease_id;
  end if;

  -- Release logical counters once if not already released
  if v_sub.quota_released = false then
    update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
    update public.system_counters set val = greatest(0, val - v_sub.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
    update public.findeck_intake_campaigns
    set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_sub.size_bytes), updated_at = p_now
    where id = v_sub.campaign_id;
  end if;

  -- In-place PII scrub (immediately clear content_sha256 & storage_path if storage already released!)
  if v_sub.storage_released = false then
    v_isolation_path := v_sub.storage_path;
    perform public.findeck_enqueue_storage_delete(
      'findeck-submissions', v_sub.storage_path, null, v_sub.id, v_sub.size_bytes, p_now, p_now
    );
  end if;

  update public.findeck_submissions
  set title = '[ERASED]',
      file_name = 'erased',
      submitter_alias = null,
      submitter_note = null,
      draft_analysis_json = null,
      preview_excerpt = null,
      review_note = null,
      receipt_token_hash = null,
      client_idempotency_key = null,
      dedup_key = null,
      published_material_id = null,
      approval_op_id = null,
      target_material_id = null,
      target_storage_path = null,
      approving_started_at = null,
      status = 'erased',
      quota_released = true,
      reviewed_at = p_now,
      content_sha256 = null,
      storage_path = case when v_sub.storage_released then 'erased/' || id else storage_path end
  where id = v_sub.id;

  return jsonb_build_object(
    'ok', true,
    'idempotent', false,
    'status', 'erased',
    'isolationPath', v_isolation_path,
    'publishedPath', v_deleted_pub_path
  );
end;
$$;

-- Unified Sweep Maintenance RPC (runs in open or draining; STRICT SINGLE-PASS monotonic 0 -> 1 -> 2 -> 3 -> 4 -> 5 -> 6)
-- Zero Rank 3 after Rank 6, zero multi-phase unsorted Rank 3 locks!
create or replace function public.findeck_sweep_maintenance(
  p_now bigint,
  p_max_batch integer default 25
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_cap integer := greatest(1, least(100, coalesce(p_max_batch, 25)));
  v_reclaimed_leases integer := 0;
  v_recovered_approved integer := 0;
  v_recovered_reset integer := 0;
  v_expired_pending integer := 0;
  v_anti_entropy_enqueued integer := 0;
  v_purged_leases integer := 0;
  v_purged_erased integer := 0;
  v_zombie_ids text[] := array[]::text[];
  v_zombie_ops text[] := array[]::text[];
  v_expired_lease_ids text[] := array[]::text[];
  v_antientropy_lease_ids text[] := array[]::text[];
  v_purge_lease_ids text[] := array[]::text[];
  v_all_lease_ids text[] := array[]::text[];
  v_expired_sub_ids text[] := array[]::text[];
  v_antientropy_sub_ids text[] := array[]::text[];
  v_purge_erased_ids text[] := array[]::text[];
  v_all_sub_ids text[] := array[]::text[];
  v_pending_enqueues jsonb[] := array[]::jsonb[];
  v_eq record;
  v_l public.upload_staging_leases%rowtype;
  v_s public.findeck_submissions%rowtype;
  v_mat_id text;
begin
  -- Rank 0 (strictly blocked in frozen)
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode not in ('open', 'draining') then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  -- Non-locking upfront snapshot of ALL Rank 3 & Rank 4 candidate IDs so each table is locked ONCE in ascending PK order!
  select
    coalesce(array_agg(z.id order by z.id asc), array[]::text[]),
    coalesce(array_agg(z.approval_op_id order by z.approval_op_id asc) filter (where z.approval_op_id is not null), array[]::text[])
  into v_zombie_ids, v_zombie_ops
  from (
    select id, approval_op_id from public.findeck_submissions
    where status = 'approving' and approving_started_at is not null and (p_now - approving_started_at) > 300000
    order by id asc limit v_cap
  ) z;

  select coalesce(array_agg(x.upload_id order by x.upload_id asc), array[]::text[]) into v_expired_lease_ids
  from (
    select upload_id from public.upload_staging_leases
    where status = 'reserved' and expires_at <= p_now
    order by upload_id asc limit v_cap
  ) x;

  select coalesce(array_agg(x.upload_id order by x.upload_id asc), array[]::text[]) into v_antientropy_lease_ids
  from (
    select l.upload_id from public.upload_staging_leases l
    where l.status in ('expiring_cleanup', 'deleting') and l.storage_released = false
      and not exists (
        select 1 from public.storage_delete_queue dq
        where dq.storage_bucket = l.bucket and dq.storage_path = l.storage_path
      )
    order by l.upload_id asc limit v_cap
  ) x;

  select coalesce(array_agg(x.upload_id order by x.upload_id asc), array[]::text[]) into v_purge_lease_ids
  from (
    select upload_id from public.upload_staging_leases
    where status in ('committed', 'aborted') and created_at < (p_now - 604800000)
    order by upload_id asc limit v_cap
  ) x;

  select coalesce(array_agg(distinct u order by u asc), array[]::text[]) into v_all_lease_ids
  from unnest(v_zombie_ops || v_expired_lease_ids || v_antientropy_lease_ids || v_purge_lease_ids) as u;

  select coalesce(array_agg(x.id order by x.id asc), array[]::text[]) into v_expired_sub_ids
  from (
    select id from public.findeck_submissions
    where status = 'pending' and expires_at <= p_now
    order by id asc limit v_cap
  ) x;

  select coalesce(array_agg(x.id order by x.id asc), array[]::text[]) into v_antientropy_sub_ids
  from (
    select s.id from public.findeck_submissions s
    where s.storage_released = false
      and s.status in ('approved', 'rejected', 'withdrawn', 'expired', 'archived_offline', 'erased')
      and not exists (
        select 1 from public.storage_delete_queue dq
        where dq.storage_bucket = 'findeck-submissions' and dq.storage_path = s.storage_path
      )
    order by s.id asc limit v_cap
  ) x;

  select coalesce(array_agg(x.id order by x.id asc), array[]::text[]) into v_purge_erased_ids
  from (
    select id from public.findeck_submissions
    where status = 'erased' and storage_released = true and reviewed_at is not null and reviewed_at < (p_now - 2592000000)
    order by id asc limit v_cap
  ) x;

  select coalesce(array_agg(distinct sid order by sid asc), array[]::text[]) into v_all_sub_ids
  from unnest(v_zombie_ids || v_expired_sub_ids || v_antientropy_sub_ids || v_purge_erased_ids) as sid;

  -- Rank 1
  perform 1 from public.system_counters
  where key in ('submissions_logical_count', 'submissions_logical_bytes')
  order by key asc for update;

  -- Rank 2
  perform 1 from public.findeck_intake_campaigns
  order by id asc for update;

  -- Rank 3: SINGLE ascending lock pass over ALL candidate leases (ZERO Rank 6 calls yet!)
  if array_length(v_all_lease_ids, 1) is not null then
    perform 1 from public.upload_staging_leases
    where upload_id = any(v_all_lease_ids)
    order by upload_id asc
    for update;
  end if;

  -- 3B. Reclaim expired reserved leases (both buckets)
  if array_length(v_expired_lease_ids, 1) is not null then
    for v_l in
      select * from public.upload_staging_leases
      where upload_id = any(v_expired_lease_ids)
        and status = 'reserved' and expires_at <= p_now
      order by upload_id asc
    loop
      update public.upload_staging_leases
      set status = 'expiring_cleanup',
          logical_released = true,
          cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
      where upload_id = v_l.upload_id;

      if v_l.bucket = 'findeck-submissions' and v_l.logical_released = false then
        update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
        update public.system_counters set val = greatest(0, val - v_l.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
        if v_l.campaign_id is not null then
          update public.findeck_intake_campaigns
          set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_l.size_bytes), updated_at = p_now
          where id = v_l.campaign_id;
        end if;
      end if;

      v_pending_enqueues := array_append(v_pending_enqueues, jsonb_build_object(
        'bucket', v_l.bucket, 'path', v_l.storage_path, 'uploadId', v_l.upload_id,
        'subId', null, 'size', v_l.size_bytes, 'notBefore', p_now + 900000
      ));
      v_reclaimed_leases := v_reclaimed_leases + 1;
    end loop;
  end if;

  -- 3C. Anti-entropy: re-enqueue unreleased `expiring_cleanup` / `deleting` leases missing from delete queue
  if array_length(v_antientropy_lease_ids, 1) is not null then
    for v_l in
      select * from public.upload_staging_leases l
      where l.upload_id = any(v_antientropy_lease_ids)
        and l.status in ('expiring_cleanup', 'deleting')
        and l.storage_released = false
        and not exists (
          select 1 from public.storage_delete_queue dq
          where dq.storage_bucket = l.bucket and dq.storage_path = l.storage_path
        )
      order by l.upload_id asc
    loop
      v_pending_enqueues := array_append(v_pending_enqueues, jsonb_build_object(
        'bucket', v_l.bucket, 'path', v_l.storage_path, 'uploadId', v_l.upload_id,
        'subId', null, 'size', v_l.size_bytes, 'notBefore', coalesce(v_l.cleanup_not_before, p_now)
      ));
      v_anti_entropy_enqueued := v_anti_entropy_enqueued + 1;
    end loop;
  end if;

  -- 3D. Purge > 7d historical committed/aborted leases
  if array_length(v_purge_lease_ids, 1) is not null then
    delete from public.upload_staging_leases
    where upload_id = any(v_purge_lease_ids)
      and status in ('committed', 'aborted')
      and created_at < (p_now - 604800000);
    get diagnostics v_purged_leases = row_count;
  end if;

  -- Rank 4: SINGLE ascending lock pass over ALL candidate submissions (strictly AFTER Rank 3!)
  if array_length(v_all_sub_ids, 1) is not null then
    perform 1 from public.findeck_submissions
    where id = any(v_all_sub_ids)
    order by id asc
    for update;
  end if;

  -- 4A. Recover zombie `approving` (> 5m) via both branches
  if array_length(v_zombie_ids, 1) is not null then
    for v_s in
      select * from public.findeck_submissions
      where id = any(v_zombie_ids)
        and status = 'approving'
        and approving_started_at is not null
        and (p_now - approving_started_at) > 300000
      order by id asc
    loop
      select id into v_mat_id from public.findeck_materials where source_submission_id = v_s.id limit 1;
      if v_mat_id is not null then
        update public.findeck_submissions
        set status = 'approved',
            published_material_id = v_mat_id,
            reviewed_at = coalesce(reviewed_at, p_now),
            quota_released = true
        where id = v_s.id;
        if v_s.quota_released = false then
          update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
          update public.system_counters set val = greatest(0, val - v_s.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
          update public.findeck_intake_campaigns
          set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_s.size_bytes), updated_at = p_now
          where id = v_s.campaign_id;
        end if;
        v_pending_enqueues := array_append(v_pending_enqueues, jsonb_build_object(
          'bucket', 'findeck-submissions', 'path', v_s.storage_path, 'uploadId', null,
          'subId', v_s.id, 'size', v_s.size_bytes, 'notBefore', p_now
        ));
        v_recovered_approved := v_recovered_approved + 1;
      else
        if v_s.approval_op_id is not null and v_s.approval_op_id = any(v_all_lease_ids) then
          update public.upload_staging_leases
          set status = case when status = 'reserved' then 'expiring_cleanup' else status end,
              logical_released = true,
              cleanup_not_before = greatest(coalesce(cleanup_not_before, 0), p_now + 900000)
          where upload_id = v_s.approval_op_id;
        end if;
        if v_s.target_storage_path is not null then
          v_pending_enqueues := array_append(v_pending_enqueues, jsonb_build_object(
            'bucket', 'findeck-materials', 'path', v_s.target_storage_path, 'uploadId', v_s.approval_op_id,
            'subId', null, 'size', v_s.size_bytes, 'notBefore', p_now + 900000
          ));
        end if;
        update public.findeck_submissions
        set status = 'pending',
            approval_fencing_token = approval_fencing_token + 1,
            approval_op_id = null,
            target_storage_path = null,
            approving_started_at = null
        where id = v_s.id;
        v_recovered_reset := v_recovered_reset + 1;
      end if;
    end loop;
  end if;

  -- 4B. Expire stale pending submissions (> 30 days)
  if array_length(v_expired_sub_ids, 1) is not null then
    for v_s in
      select * from public.findeck_submissions
      where id = any(v_expired_sub_ids) and status = 'pending' and expires_at <= p_now
      order by id asc
    loop
      update public.findeck_submissions
      set status = 'expired',
          quota_released = true,
          reviewed_at = p_now
      where id = v_s.id;
      if v_s.quota_released = false then
        update public.system_counters set val = greatest(0, val - 1), updated_at = p_now where key = 'submissions_logical_count';
        update public.system_counters set val = greatest(0, val - v_s.size_bytes), updated_at = p_now where key = 'submissions_logical_bytes';
        update public.findeck_intake_campaigns
        set used_items = greatest(0, used_items - 1), used_bytes = greatest(0, used_bytes - v_s.size_bytes), updated_at = p_now
        where id = v_s.campaign_id;
      end if;
      v_pending_enqueues := array_append(v_pending_enqueues, jsonb_build_object(
        'bucket', 'findeck-submissions', 'path', v_s.storage_path, 'uploadId', null,
        'subId', v_s.id, 'size', v_s.size_bytes, 'notBefore', p_now
      ));
      v_expired_pending := v_expired_pending + 1;
    end loop;
  end if;

  -- 4C. Anti-entropy: re-enqueue terminal submissions with storage_released = false not yet in delete queue
  if array_length(v_antientropy_sub_ids, 1) is not null then
    for v_s in
      select * from public.findeck_submissions s
      where s.id = any(v_antientropy_sub_ids)
        and s.storage_released = false
        and s.status in ('approved', 'rejected', 'withdrawn', 'expired', 'archived_offline', 'erased')
        and not exists (
          select 1 from public.storage_delete_queue dq
          where dq.storage_bucket = 'findeck-submissions' and dq.storage_path = s.storage_path
        )
      order by s.id asc
    loop
      v_pending_enqueues := array_append(v_pending_enqueues, jsonb_build_object(
        'bucket', 'findeck-submissions', 'path', v_s.storage_path, 'uploadId', null,
        'subId', v_s.id, 'size', v_s.size_bytes, 'notBefore', p_now
      ));
      v_anti_entropy_enqueued := v_anti_entropy_enqueued + 1;
    end loop;
  end if;

  -- 4D. Purge > 30d zero-PII erased stubs STRICTLY requiring storage_released = true
  if array_length(v_purge_erased_ids, 1) is not null then
    delete from public.findeck_submissions
    where id = any(v_purge_erased_ids)
      and status = 'erased'
      and storage_released = true
      and reviewed_at is not null
      and reviewed_at < (p_now - 2592000000);
    get diagnostics v_purged_erased = row_count;
  end if;

  -- Rank 6 Phase (strictly LAST, sorted deterministically by bucket, storage_path ascending)
  if array_length(v_pending_enqueues, 1) is not null then
    for v_eq in
      select
        e->>'bucket' as bucket,
        e->>'path' as storage_path,
        e->>'uploadId' as upload_id,
        e->>'subId' as sub_id,
        (e->>'size')::integer as size_bytes,
        (e->>'notBefore')::bigint as not_before
      from unnest(v_pending_enqueues) as e
      order by e->>'bucket' asc, e->>'path' asc
    loop
      perform public.findeck_enqueue_storage_delete(
        v_eq.bucket, v_eq.storage_path, v_eq.upload_id, v_eq.sub_id, v_eq.size_bytes, v_eq.not_before, p_now
      );
    end loop;
  end if;

  return jsonb_build_object(
    'ok', true,
    'reclaimedLeases', v_reclaimed_leases,
    'recoveredApproved', v_recovered_approved,
    'recoveredReset', v_recovered_reset,
    'expiredPending', v_expired_pending,
    'antiEntropyEnqueued', v_anti_entropy_enqueued,
    'purgedLeases', v_purged_leases,
    'purgedErased', v_purged_erased
  );
end;
$$;

-- Transactional write-fenced campaign CRUD RPCs (Rank 0 -> Rank 2; zero TOCTOU bypass of write_mode)
drop function if exists public.findeck_create_campaign_guarded(text, text, text, text, text, boolean, bigint, integer, integer, bigint, integer, text[], text, bigint);

create or replace function public.findeck_create_campaign_guarded(
  p_id text,
  p_slug text,
  p_title text,
  p_description text,
  p_intake_code_hash text,
  p_dedup_enabled boolean,
  p_expires_at bigint,
  p_max_file_bytes integer,
  p_ip_hourly_limit integer,
  p_quota_bytes bigint,
  p_max_items integer,
  p_allowed_formats text[],
  p_default_doc_type text,
  p_now bigint,
  p_require_intake_code boolean default true
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_require_code boolean;
  v_code_hash text;
  v_row public.findeck_intake_campaigns%rowtype;
begin
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  v_require_code := coalesce(p_require_intake_code, true);
  v_code_hash := case when v_require_code then nullif(trim(coalesce(p_intake_code_hash, '')), '') else null end;
  if v_require_code and v_code_hash is null then
    return jsonb_build_object('ok', false, 'code', 'INTAKE_CODE_REQUIRED');
  end if;

  insert into public.findeck_intake_campaigns (
    id, slug, title, description, intake_code_hash, require_intake_code, enabled, dedup_enabled,
    expires_at, max_file_bytes, ip_hourly_limit, quota_bytes, used_bytes,
    max_items, used_items, allowed_formats, default_doc_type, created_at, updated_at
  )
  values (
    p_id, p_slug, p_title, p_description, v_code_hash, v_require_code, true, p_dedup_enabled,
    p_expires_at, p_max_file_bytes,
    case
      when v_require_code then greatest(1, least(coalesce(p_ip_hourly_limit, 60), 1000))
      else greatest(1, least(coalesce(p_ip_hourly_limit, 10), 60))
    end,
    p_quota_bytes, 0,
    p_max_items, 0, p_allowed_formats, p_default_doc_type, p_now, p_now
  )
  returning * into v_row;

  return jsonb_build_object('ok', true, 'campaign', to_jsonb(v_row));
exception
  when unique_violation then
    return jsonb_build_object('ok', false, 'code', 'SLUG_CONFLICT');
end;
$$;

drop function if exists public.findeck_patch_campaign_guarded(text, text, text, boolean, boolean, text, boolean, bigint, integer, integer, bigint, integer, text[], text, bigint);

create or replace function public.findeck_patch_campaign_guarded(
  p_campaign_id text,
  p_title text,
  p_description text,
  p_enabled boolean,
  p_dedup_enabled boolean,
  p_intake_code_hash text,
  p_set_expires_at boolean,
  p_expires_at bigint,
  p_max_file_bytes integer,
  p_ip_hourly_limit integer,
  p_quota_bytes bigint,
  p_max_items integer,
  p_allowed_formats text[],
  p_default_doc_type text,
  p_now bigint,
  p_require_intake_code boolean default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_next_require boolean;
  v_next_code_hash text;
  v_row public.findeck_intake_campaigns%rowtype;
begin
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  select * into v_row from public.findeck_intake_campaigns where id = p_campaign_id for update;
  if not found then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;

  v_next_require := coalesce(p_require_intake_code, v_row.require_intake_code);
  if v_next_require then
    v_next_code_hash := coalesce(nullif(trim(coalesce(p_intake_code_hash, '')), ''), v_row.intake_code_hash);
    if v_next_code_hash is null then
      return jsonb_build_object('ok', false, 'code', 'INTAKE_CODE_REQUIRED');
    end if;
  else
    v_next_code_hash := null;
  end if;

  update public.findeck_intake_campaigns
  set title = coalesce(p_title, title),
      description = coalesce(p_description, description),
      enabled = coalesce(p_enabled, enabled),
      dedup_enabled = coalesce(p_dedup_enabled, dedup_enabled),
      require_intake_code = v_next_require,
      intake_code_hash = v_next_code_hash,
      expires_at = case when p_set_expires_at then p_expires_at else expires_at end,
      max_file_bytes = coalesce(p_max_file_bytes, max_file_bytes),
      ip_hourly_limit = case
        when not v_next_require and p_ip_hourly_limit is not null then least(p_ip_hourly_limit, 60)
        when p_ip_hourly_limit is not null then p_ip_hourly_limit
        when v_row.require_intake_code and not v_next_require then least(ip_hourly_limit, 10)
        when not v_next_require then least(ip_hourly_limit, 60)
        else ip_hourly_limit
      end,
      quota_bytes = coalesce(p_quota_bytes, quota_bytes),
      max_items = coalesce(p_max_items, max_items),
      allowed_formats = coalesce(p_allowed_formats, allowed_formats),
      default_doc_type = coalesce(p_default_doc_type, default_doc_type),
      updated_at = p_now
  where id = p_campaign_id
  returning * into v_row;

  return jsonb_build_object('ok', true, 'campaign', to_jsonb(v_row));
end;
$$;

create or replace function public.findeck_delete_campaign_guarded(
  p_campaign_id text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_deleted integer;
begin
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode <> 'open' then
    return jsonb_build_object('ok', false, 'code', 'WRITES_FROZEN', 'writeMode', v_mode);
  end if;

  delete from public.findeck_intake_campaigns where id = p_campaign_id;
  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then
    return jsonb_build_object('ok', false, 'code', 'NOT_FOUND');
  end if;
  return jsonb_build_object('ok', true);
exception
  when foreign_key_violation then
    return jsonb_build_object('ok', false, 'code', 'CAMPAIGN_IN_USE');
end;
$$;

-- Frozen-window-only physical counter recalibration (DB-quiesced point-in-time snapshot)
create or replace function public.findeck_recalibrate_physical_counter(
  p_bucket_observed_bytes bigint,
  p_now bigint
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text;
  v_reserved_cnt bigint;
  v_approving_cnt bigint;
  v_pending_q bigint;
begin
  select text_val into v_mode from public.system_flags where key = 'write_mode' for share;
  if v_mode <> 'frozen' then
    return jsonb_build_object('ok', false, 'code', 'REQUIRES_FROZEN_WRITE_MODE', 'writeMode', v_mode);
  end if;

  select count(*) into v_reserved_cnt from public.upload_staging_leases where status = 'reserved';
  select count(*) into v_approving_cnt from public.findeck_submissions where status = 'approving';
  select count(*) into v_pending_q from public.storage_delete_queue;

  if v_reserved_cnt > 0 or v_approving_cnt > 0 or v_pending_q > 0 then
    return jsonb_build_object(
      'ok', false,
      'code', 'NOT_DRAINED',
      'reservedLeases', v_reserved_cnt,
      'approvingSubmissions', v_approving_cnt,
      'pendingDeleteQueue', v_pending_q
    );
  end if;

  update public.system_counters
  set val = greatest(0, coalesce(p_bucket_observed_bytes, 0)),
      updated_at = p_now
  where key = 'submissions_physical_bytes';

  return jsonb_build_object('ok', true, 'recalibratedPhysicalBytes', greatest(0, coalesce(p_bucket_observed_bytes, 0)));
end;
$$;

-- 13. Wave 1A-Inbox Strict RLS & Explicit Function Grant Lockdown
alter table public.findeck_intake_campaigns enable row level security;
alter table public.findeck_submissions enable row level security;
alter table public.findeck_intake_campaigns force row level security;
alter table public.findeck_submissions force row level security;

do $$
declare
  pol record;
begin
  for pol in
    select schemaname, tablename, policyname
    from pg_policies
    where schemaname = 'public'
      and tablename in ('findeck_intake_campaigns', 'findeck_submissions')
  loop
    execute format('drop policy if exists %I on %I.%I', pol.policyname, pol.schemaname, pol.tablename);
  end loop;
end $$;

revoke all on table public.findeck_intake_campaigns from public, anon, authenticated;
revoke all on table public.findeck_submissions from public, anon, authenticated;

grant select, insert, update, delete on table public.findeck_intake_campaigns to service_role;
grant select, insert, update, delete on table public.findeck_submissions to service_role;

revoke execute on function public.findeck_claim_delete_queue(bigint, integer, text, text, text) from public, anon, authenticated;
revoke execute on function public.findeck_confirm_delete_queue(bigint, bigint, text, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_reclaim_expired_submission_lease(text, text, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_reserve_submission_lease(text, text, text, text, text, text, integer, integer, bigint, bigint, bigint, text, text, boolean) from public, anon, authenticated;
revoke execute on function public.findeck_abort_submission_lease(text, boolean, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_commit_submission(text, text, text, text, text, text, text, text, text, text, integer, text, text, text, text, text, text, text, jsonb, text, bigint, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_withdraw_submission_outbox(text, text, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_begin_submission_approve(text, text, text, bigint, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_rollback_submission_approve(text, bigint, boolean, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_commit_submission_approve(text, text, bigint, text, text, text, text, text, text, text, jsonb, text, text, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_resolve_or_reject_submission(text, text, text, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_erase_submission_privacy(text, boolean, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_sweep_maintenance(bigint, integer) from public, anon, authenticated;
revoke execute on function public.findeck_recalibrate_physical_counter(bigint, bigint) from public, anon, authenticated;
revoke execute on function public.findeck_create_campaign_guarded(text, text, text, text, text, boolean, bigint, integer, integer, bigint, integer, text[], text, bigint, boolean) from public, anon, authenticated;
revoke execute on function public.findeck_patch_campaign_guarded(text, text, text, boolean, boolean, text, boolean, bigint, integer, integer, bigint, integer, text[], text, bigint, boolean) from public, anon, authenticated;
revoke execute on function public.findeck_delete_campaign_guarded(text) from public, anon, authenticated;

grant execute on function public.findeck_claim_delete_queue(bigint, integer, text, text, text) to service_role;
grant execute on function public.findeck_confirm_delete_queue(bigint, bigint, text, bigint) to service_role;
grant execute on function public.findeck_reclaim_expired_submission_lease(text, text, bigint) to service_role;
grant execute on function public.findeck_reserve_submission_lease(text, text, text, text, text, text, integer, integer, bigint, bigint, bigint, text, text, boolean) to service_role;
grant execute on function public.findeck_abort_submission_lease(text, boolean, bigint) to service_role;
grant execute on function public.findeck_commit_submission(text, text, text, text, text, text, text, text, text, text, integer, text, text, text, text, text, text, text, jsonb, text, bigint, bigint) to service_role;
grant execute on function public.findeck_withdraw_submission_outbox(text, text, bigint) to service_role;
grant execute on function public.findeck_begin_submission_approve(text, text, text, bigint, bigint) to service_role;
grant execute on function public.findeck_rollback_submission_approve(text, bigint, boolean, bigint) to service_role;
grant execute on function public.findeck_commit_submission_approve(text, text, bigint, text, text, text, text, text, text, text, jsonb, text, text, bigint) to service_role;
grant execute on function public.findeck_resolve_or_reject_submission(text, text, text, bigint) to service_role;
grant execute on function public.findeck_erase_submission_privacy(text, boolean, bigint) to service_role;
grant execute on function public.findeck_sweep_maintenance(bigint, integer) to service_role;
grant execute on function public.findeck_recalibrate_physical_counter(bigint, bigint) to service_role;
grant execute on function public.findeck_create_campaign_guarded(text, text, text, text, text, boolean, bigint, integer, integer, bigint, integer, text[], text, bigint, boolean) to service_role;
grant execute on function public.findeck_patch_campaign_guarded(text, text, text, boolean, boolean, text, boolean, bigint, integer, integer, bigint, integer, text[], text, bigint, boolean) to service_role;
grant execute on function public.findeck_delete_campaign_guarded(text) to service_role;
