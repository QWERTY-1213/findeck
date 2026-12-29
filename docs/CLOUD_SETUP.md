# FinDeck Cloud Sync Setup Guide (Supabase Free Tier)

> **Goal**: Upload `.md` / `.pdf` / `.docx` / `.html` / `.txt` study materials once from your computer or phone, and make both the **original file preview** and **structured analysis** immediately visible on every learner's phone — with zero server cost, optional private passcode zones, and full compatibility with future WeChat Mini Program migration.

---

## Architecture & Security Model

```text
Author / Learner Phone (GitHub Pages Static App)
   │  HTTPS (VITE_SUPABASE_URL + Public Anon Key)
   │  Optional headers: x-passcode (learner) / x-admin-token (author)
   ▼
Supabase Edge Function: `findeck-materials`
   ├─ Constant-time `FINDECK_ADMIN_SECRET` verification (writes)
   ├─ Per-material salted SHA-256 `passcode_hash` verification (private reads)
   ├─ Private Storage Bucket `findeck-materials` (original files, <= 15 MB)
   └─ RLS-locked Table `public.findeck_materials` (metadata + structured analysis JSON)
```

- **Zero secrets in GitHub**: Only the Supabase Project URL and Public Anon Key are exposed to the browser; all database tables and file buckets deny direct `anon` access via RLS.
- **Zero-cost offline fallback**: Before Supabase is configured, FinDeck automatically runs in **Local IndexedDB Mode** so you can test uploading, parsing, original previews, and structured analysis immediately.

---

## 3-Minute Setup Steps

### Step 1 — Create a Free Supabase Project
1. Sign in to Supabase with your GitHub account (Free Tier includes 500 MB Postgres + 1 GB Storage; no credit card required).
2. Create a new project (choose a nearby region such as **Singapore** or **Tokyo** for lower latency).
3. Copy two public values from **Project Settings -> API**:
   - **Project URL** (e.g., `https://xxxxxxxx.supabase.co`)
   - **Publishable / Anon Public Key**

### Step 2 — Run the Database & Private Bucket SQL
1. Open **SQL Editor** in your Supabase Dashboard.
2. Paste and execute [`cloud/supabase/schema.sql`](../cloud/supabase/schema.sql).
3. Confirm that:
   - Storage bucket `findeck-materials` exists and is marked **Private** (`public = false`).
   - Table `public.findeck_materials` has **Row-Level Security enabled**.

### Step 3 — Deploy the Edge Function & Set Author Secret
Using Supabase CLI (or Dashboard Edge Functions editor):

```bash
# Login & link your project
npx supabase login
npx supabase link --project-ref <YOUR_PROJECT_REF>

# Set your private author upload secret (at least 12 characters; NEVER commit to GitHub)
npx supabase secrets set FINDECK_ADMIN_SECRET="<YOUR_STRONG_ADMIN_SECRET>"
# Optional dedicated passcode pepper (defaults to FINDECK_ADMIN_SECRET if omitted)
npx supabase secrets set FINDECK_PASSCODE_PEPPER="<YOUR_PASSCODE_PEPPER>"

# Deploy the Edge Function (use --no-verify-jwt if calling with publishable anon keys)
npx supabase functions deploy findeck-materials --workdir cloud/supabase --no-verify-jwt
```

### Step 3b — Optional Author-Only Cloud AI Deep Decomposition (`POST /materials/analyze-ai`)

FinDeck works at **$0 cost** out of the box using deterministic client parsers and Agent `.findeck.json` packs. If you also want an optional one-click Cloud AI enhancement button when uploading raw `.pdf`/`.docx`/`.md` files as the author:

```bash
# Server-only secrets (NEVER add these as VITE_* frontend variables)
npx supabase secrets set FINDECK_AI_API_URL="https://api.openai.com/v1/chat/completions"
npx supabase secrets set FINDECK_AI_API_KEY="<YOUR_SERVER_ONLY_LLM_KEY>"
npx supabase secrets set FINDECK_AI_MODEL="gpt-4o-mini"
```

- **Strict Access Control**: `POST /materials/analyze-ai` rejects every request without a valid constant-time `x-admin-token` (`401`) and enforces persistent per-IP rate limiting (`15` calls / window).
- **Graceful Fallback**: If these secrets are omitted, the endpoint responds cleanly with `{ ok: false, aiAvailable: false, fallback: true }` and FinDeck keeps your zero-cost deterministic draft without blocking publishing.

> **Security Highlights**:
> - Private material passcodes require at least **8 characters** and are verified with per-record salted + peppered SHA-256 plus persistent per-IP lockout (`public.findeck_auth_attempts`, 10 failures -> 15 min cooldown).
> - Original `.html` downloads are always served with `Content-Type: text/plain`, `Content-Disposition: attachment`, and `Content-Security-Policy: default-src 'none'; sandbox` so uploaded HTML never executes on the Supabase origin.
> - **WeChat Mini Program / Mainland China Note**: When porting to a WeChat Mini Program, add your `*.supabase.co` endpoint to the Mini Program request/download domain allowlist (or proxy behind your own domain for lower latency).

### Step 4 — Connect FinDeck to Your Live Cloud
Choose either option:

- **Option A (Recommended — All phones connect automatically via GitHub Pages)**:
  1. In your GitHub repository, go to **Settings -> Secrets and variables -> Actions -> Variables**.
  2. Add two **Repository Variables** (public values, safe for frontend builds):
     - `VITE_SUPABASE_URL` = your Supabase Project URL
     - `VITE_SUPABASE_ANON_KEY` = your Supabase Public Anon Key
  3. Re-run the **Deploy FinDeck to GitHub Pages** workflow (or push a commit to `main`).
- **Option B (Instant Browser Config — Zero Rebuild)**:
  1. Open FinDeck -> **资料分析 (Materials)** -> **☁ 云端配置 (Cloud Setup)**.
  2. Paste your Supabase Project URL, Public Anon Key, and your Author Admin Token (`FINDECK_ADMIN_SECRET`, kept in session memory only).
  3. Click **保存并连接云端**.

---

## Usage Workflow (Phone & Desktop)

1. **Author uploads a material**: Open **资料分析 -> ⬆ 上传原材料**, choose a `.md` / `.pdf` / `.docx` / `.html` / `.txt` file, review or edit the auto-generated summary/key points/pitfalls, choose **公开可见** or **口令私密** (with an access passcode), and click **确认发布到云端**.
2. **Other learners open on their phone**: Visit your GitHub Pages URL -> tap **资料 (Docs)** -> public materials appear immediately with both **结构分析** and **原文件预览/下载**; private materials appear immediately after tapping **🔒 口令解锁** and entering the passcode you shared privately.
