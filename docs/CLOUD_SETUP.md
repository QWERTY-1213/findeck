# FinDeck Cloud Sync & Quarantine Submission Inbox Setup Guide (Supabase Free Tier)

> **Goal**: Self-host FinDeck's full Wave 1A backend (**9-format cloud sync + Write-Only Quarantine Submission Inbox**) on a **single Supabase Free Tier project** — zero extra mandatory cloud platforms, zero secrets in GitHub, strict RLS deny-all, and deterministic rollback safety.

---

## 1. Architecture & Security Model

```text
Author / Learner / Submitter Browser (GitHub Pages Static App)
   │  HTTPS (VITE_SUPABASE_URL + Public Anon Key)
   │  Headers: x-passcode | x-admin-token | x-intake-code | x-receipt-token
   │           x-idempotency-key | x-content-sha256 | x-turnstile-token
   ▼
Supabase Edge Function: `findeck-materials` (Multi-File CLI Deploy, `--no-verify-jwt`)
   ├─ Wave 1A-Core: `GET /health`, `GET /admin/verify`, 9-format `fileValidator.ts`
   │   + `upload_body_slots` admission throttle + `upload_staging_leases`
   │   + Zero-Bypass 3-Step `storage_delete_queue` (`Claim -> remove -> Confirm`)
   │   + Decoupled Dual Pepper (`FINDECK_PASSCODE_PEPPER >= 16` + read-only `LEGACY >= 12`)
   ├─ Wave 1A-Inbox: Write-Only Quarantine Airlock (`findeck-submissions` private bucket)
   │   + `findeck_intake_campaigns` + `findeck_submissions` (8 internal / 6 public states)
   │   + Seven-Table Total Lock Order (`0. system_flags -> ... -> 6. storage_delete_queue`)
   │   + Recoverable Fencing-Token Approve & Full-State Privacy Erasure
   └─ Private Storage Buckets: `findeck-materials` & `findeck-submissions` (`public = false`, <= 15 MB)
```

- **Zero secrets in GitHub**: Only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (supports both new `sb_publishable_...` keys and legacy JWT `anon` keys; `sb_publishable_...` is sent strictly via `apikey` without a Bearer `Authorization` header) are exposed to the frontend bundle. All 9 tables enforce `ENABLE + FORCE RLS` + `REVOKE ALL FROM public, anon, authenticated` + explicit `GRANT ... TO service_role`; all 31 `SECURITY DEFINER` RPCs revoke `PUBLIC`/`anon`/`authenticated` and grant `EXECUTE` strictly to `service_role`.
- **Zero-cost offline demo**: Without Supabase configured, FinDeck automatically runs both `LocalIndexedDBMaterialsAdapter` and `LocalIndexedDBSubmissionsAdapter` so every workflow can be demonstrated offline.

---

## 2. Single-Cloud Setup Steps (Supabase CLI or Official Supabase MCP)

> **Important**: Because Wave 1A uses modular TypeScript files (`index.ts`, `handler.ts`, `inbox.ts`, `fileValidator.ts`, `multipart.ts`, `security.ts`, `edgeInflate.ts`, and synced `shared/`), deploy via **Supabase CLI** (`npx supabase functions deploy findeck-materials --workdir cloud --no-verify-jwt`) or **Supabase MCP** (`deploy_edge_function` with `verify_jwt: false`) rather than single-file Dashboard pasting. [`cloud/supabase/config.toml`](../cloud/supabase/config.toml) pins `verify_jwt = false` so re-deployments never silently revert gateway JWT checks.

### Step 1 — Create a Free Supabase Project
1. Sign in to Supabase (Free Tier includes 500 MB Postgres, 1 GB Storage, 5 GB Egress, 500k Edge invocations; note that free projects pause after 7 days of DB inactivity and can be resumed manually).
2. Copy **Project URL** and **Public Anon / Publishable Key** from **Project Settings -> API**.

### Step 2 — Run the Single Idempotent SQL Schema
1. Open **SQL Editor** in your Supabase Dashboard.
2. Paste and execute [`cloud/supabase/schema.sql`](../cloud/supabase/schema.sql) (safe to re-run on both fresh and existing v3.0/v3.1 deployments).
3. Verify:
   - Private buckets `findeck-materials` and `findeck-submissions` both exist with `public = false` and **no** `application/octet-stream` in `allowed_mime_types`.
   - All tables (`findeck_materials`, `findeck_auth_attempts`, `system_flags`, `upload_body_slots`, `system_counters`, `upload_staging_leases`, `storage_delete_queue`, `findeck_intake_campaigns`, `findeck_submissions`) have forced RLS enabled.

### Step 3 — Configure Required Secrets & Dual-Pepper Migration

> **Security Requirement**: `FINDECK_ADMIN_SECRET` (`>= 12` chars) and `FINDECK_PASSCODE_PEPPER` (`>= 16` chars) **must be distinct strong secrets**. Back up `FINDECK_PASSCODE_PEPPER` safely offline — losing it invalidates all existing private material passcodes and submission receipt hashes. If using Supabase MCP, set them via `create_edge_function_secret` (opens a secure Dashboard entry URL so secrets never pass through chat).

```bash
# 1. Login and link your project (pass --workdir cloud when running from findeck/ root)
npx supabase login
npx supabase link --project-ref <YOUR_PROJECT_REF> --workdir cloud

# 2. Required Author Admin Secret (>= 12 chars; NEVER commit to GitHub)
npx supabase secrets set FINDECK_ADMIN_SECRET="<STRONG_ADMIN_SECRET_12PLUS>" --workdir cloud

# 3. Required Dedicated Passcode & Receipt Pepper (>= 16 chars; fail-closed, NO fallback to ADMIN_SECRET)
npx supabase secrets set FINDECK_PASSCODE_PEPPER="<STRONG_DEDICATED_PEPPER_16PLUS>" --workdir cloud
```

#### Upgrading an Existing v3.1 Deployment? (Zero-Downtime Dual-Pepper Migration)
If your existing v3.1 database already has private materials hashed using your old `FINDECK_ADMIN_SECRET` (regardless of whether it was 12 chars or >= 16 chars) or an old pepper:
1. **Before deploying Wave 1A Edge**, set the old value as the read-only legacy pepper (`>= 12` chars):
   ```bash
   npx supabase secrets set FINDECK_LEGACY_PASSCODE_PEPPER="<OLD_V31_PEPPER_OR_ADMIN_SECRET>"
   ```
2. Set a brand-new `FINDECK_PASSCODE_PEPPER` (`>= 16` chars).
3. When learners unlock legacy `pepper_version = 1` items while `write_mode = 'open'`, FinDeck atomically upgrades them to `pepper_version = 2` (and degrades to pure read-only in `draining`/`frozen`).
4. Retire `FINDECK_LEGACY_PASSCODE_PEPPER` **only after** `SELECT COUNT(*) FROM public.findeck_materials WHERE visibility = 'private' AND pepper_version = 1;` returns `0`.

### Step 4 — Optional Operational & Notification Secrets

```bash
# Optional: enable scheduled background sweep via pg_cron or external Cron (>= 24 chars)
npx supabase secrets set FINDECK_CRON_SECRET="<RANDOM_CRON_SECRET_24PLUS>"

# Optional: override quarantine physical pool cap (default 300 MB) and admission body slots (default 3, range 1..5)
npx supabase secrets set FINDECK_INBOX_PHYSICAL_CAP_BYTES="314572800"
npx supabase secrets set FINDECK_INBOX_MAX_CONCURRENT_SLOTS="3"

# Optional: Turnstile human verification on submission endpoint
npx supabase secrets set FINDECK_TURNSTILE_SECRET="<TURNSTILE_SECRET>"

# Optional: arrival notification webhook (restricted to built-in official hosts: Feishu/Lark, WeCom, DingTalk, Slack, Discord)
npx supabase secrets set FINDECK_SUBMISSION_WEBHOOK_URL="https://open.feishu.cn/open-apis/bot/v2/hook/<TOKEN>"

# Optional: author-only Cloud AI decomposition (`POST /materials/analyze-ai`)
npx supabase secrets set FINDECK_AI_API_URL="https://api.openai.com/v1/chat/completions"
npx supabase secrets set FINDECK_AI_API_KEY="<SERVER_ONLY_LLM_KEY>"
npx supabase secrets set FINDECK_AI_MODEL="gpt-4o-mini"
```

### Step 5 — Sync Shared Pure-TS Extractors & Deploy Edge Function

```bash
# Ensure cloud/supabase/functions/findeck-materials/shared/ matches src/ 100%
npm run check:edge-shared

# Deploy with --no-verify-jwt so public/submitter requests with x-intake-code / x-receipt-token reach app auth
# Note: --workdir points to the parent directory containing `supabase/config.toml` (`cloud/`)
npx supabase functions deploy findeck-materials --workdir cloud --no-verify-jwt
```

Verify live deployment (using your real `sb_publishable_...` key in `apikey` without `Authorization: Bearer`):
- `GET /functions/v1/findeck-materials/health` returns `200` with `ok: true`, `schemaVersion: "1a-inbox"`, all 9 `formats`, `inboxEnabled: true`, `pepperConfigured: true`, and `writeMode: "open"`.
- `GET /functions/v1/findeck-materials/admin/verify` returns `401` with wrong token and `200 { ok: true, inboxEnabled: true }` with `FINDECK_ADMIN_SECRET`.
- Direct `anon` REST queries to `findeck_materials` / `findeck_submissions` and direct `anon` RPC calls both fail with Postgres `42501` (`permission denied`).

### Step 6 — Wire GitHub Pages Auto-Connect (Zero Manual Setup for Visitors)
1. In GitHub repo **Settings -> Secrets and variables -> Actions -> Variables**, set:
   - `VITE_SUPABASE_URL` = `https://<YOUR_PROJECT_REF>.supabase.co`
   - `VITE_SUPABASE_ANON_KEY` = your `sb_publishable_...` (or legacy `anon`) key
   - `VITE_SUPABASE_FUNCTION_NAME` = `findeck-materials`
2. Trigger a fresh **Actions -> Deploy FinDeck to GitHub Pages -> Run workflow (`workflow_dispatch`)** on `main` (do not merely re-run an older commit run) so Vite bakes the public variables into `dist/`.

---

## 3. Honest Operational Boundaries & Rollback Gate

1. **Manual vs. Scheduled Sweep**: If you do not configure `pg_cron` or an external scheduler calling `POST /admin/submissions/sweep` with `x-cron-secret`, cleanup operates strictly in **Manual / On-Demand** mode (click **立即扫尾 (Sweep)** in the Admin Inbox; expired in-flight leases still self-reclaim on retry so submissions do not deadlock).
2. **Quarantine Download Safety**: `GET /admin/submissions/:id/file` forces `application/octet-stream`, canonical `.${format}` RFC 5987 `attachment`, `CSP: default-src 'none'; sandbox; frame-ancestors 'none'`, and `nosniff`. **These HTTP headers protect your browser session only — never local Office/PDF applications or macros.** Always open untrusted downloads in Protected View / sandboxed tools.
3. **Database Write Fence (`open | draining | frozen`) & Rollback**:
   - Drain writes before maintenance or physical counter recalibration:
     ```sql
     select public.findeck_set_write_mode('draining', (extract(epoch from now()) * 1000)::bigint);
     -- Run POST /admin/submissions/sweep until reserved=0, approving=0, delete queue=0, wait > 60s
     select public.findeck_set_write_mode('frozen', (extract(epoch from now()) * 1000)::bigint);
     ```
   - **Stage A (zero new-format / `pepper_version=2` / submission writes yet)**: reach `frozen` drained state and stop Wave 1A workers before restoring v3.1 Edge.
   - **Stage B (once new writes exist)**: do **not** blind-downgrade to writable v3.1 Edge; hold `frozen` (read-only) and ship a forward-fix on Wave 1A.
4. **Pre-Release Empirical Verification Checklist (`ARCHITECTURE.md` §11.3)**:
   Before announcing public launch on your Supabase instance, benchmark on the target project: (a) Storage upload timeout & abort behavior, (b) Edge Isolate RAM/CPU peak under `FINDECK_INBOX_MAX_CONCURRENT_SLOTS` concurrent 10–15 MB uploads, and (c) verify `anon` / `authenticated` direct RPC calls fail with Postgres `42501`.
