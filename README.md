# MediChronicle

**One Patient. One Medical History. Every Doctor Connected.**

A Next.js App Router application for maintaining family health records and granting temporary, read-only access to selected information. Use synthetic data for demonstrations. See [project status](PROJECT_STATUS.md) before deployment.

## Phase 9 · Administration, privacy and security

**Release order** — Take a managed database snapshot and protect an independent copy of document storage. From the Phase 9 checkout run `npm ci` and `npx prisma migrate deploy` against the intended database **before** promoting the application. Migration `005_security` adds Security, Operations, usage provider metadata and time indexes. Plan index creation during low traffic. Keep the existing KEY_SECRET. Verify admin login, permissions, link revocation and the scheduled endpoint in staging.

- **Admin → Security** keeps email MFA mandatory. Add a six-digit TOTP authenticator using your current password and a private QR code. The enrollment expires after five minutes. Wait for a fresh code after confirmation. Enabling or disabling the authenticator revokes other sessions. Keep a secure authenticator backup. Password reset preserves MFA and there is no self-service lost-factor bypass.
- **Sessions** in patient Settings and admin Security show the current and other active sign-ins. Revoke a specific session or all others. Revocation takes effect on subsequent requests.
- **Patient Settings** can block patient chat, extraction or shared AI across all profiles. Existing per-request consent checks still apply. Shared AI permission changes invalidate the shared snapshot. Restoring permission allows AI again for links with the relevant scope. Disabling processing cannot recall requests already transmitted. Use Share history to shorten a link or revoke every active link on that profile.
- **Admin → Operations** shows live counts, scheduler health, pending cleanup, recent delivery failures and provider performance over a selected window. Use Refresh to check again. Readiness reflects configuration and cooldown, without paid model probes. Historical provider labels before migration are Unknown. Attempt counts include retries.
- **Retention** runs on the authenticated reminder schedule. Expired sessions, pending registration tokens and rate limits are removed automatically. Usage and expired links with their access logs are kept indefinitely by default. The administrator can select 30, 90, 180 or 365 days. Link age is measured from expiry. This policy leaves clinical records, chats, general audits, external logs and operator backups untouched.
- **Audit logs** filter by actor ID or action and page through events. These database records are operational history and require independent protection for compliance use.

### Encrypted operator recovery

Use a trusted Node 24 host with database and document access. Set BACKUP_KEY only in the recovery environment to an independent 64-character random hex secret. Secure this and the original KEY_SECRET separately from the backup. Keep the archive outside the repository on restricted storage. Pause writes and scheduled jobs for a consistent snapshot. Use a new path under an existing private directory.

```sh
node scripts/recovery.mjs backup /private/backups/snapshot-01
node scripts/recovery.mjs verify /private/backups/snapshot-01
```

Run verification before any restore. Point DATABASE_URL and DB_SCHEMA at a separate, empty destination with the same migrations. Set LOCAL_UPLOAD_DIR to a fresh private directory or configure a new private R2 bucket. Keep the target offline. Restore with the same BACKUP_KEY and KEY_SECRET.

```sh
RESTORE_EMPTY=yes node scripts/recovery.mjs restore /private/backups/snapshot-01
```

The tool processes one table at a time in memory. It requires empty application tables and writes attachments without overwriting existing objects. Database inserts are transactional. Storage writes are independent, so use a fresh target after a failed restore. Restored links are revoked. Sessions, registration challenges, throttle counters and pending deletions are excluded. Check files, account permissions, previously deleted records and reminder schedules before enabling access or email. Keep separate infrastructure backups, test recovery periodically and expire old snapshots according to your policy.

## Phase 6 · Structured medical records

Back up the intended PostgreSQL database, pull the release, install dependencies with `npm ci` and run `npx prisma migrate deploy` before serving the new application. The additive migration `004_clinical_records` creates prescription items, lab observations, visit links and revision snapshots. It leaves old free text intact. No new environment variables are required. During a rolling upgrade, existing history remains readable if the new tables are missing. Apply the migration before editing or exporting records.

- **Prescriptions** · Review each extracted row against the original. Record individual use, dates, effects and reactions. Medicine usage is patient reported. AI extraction cannot confirm consumption. The dashboard counts active entries, which may include the same medicine on multiple orders.
- **Lab reports** · Check test names, decimal precision, units, specimen, ranges, printed flags and dates. The trend selector groups matching names, units and specimen text. Charts use numeric measurements on distinct dates and spacing by elapsed time. Qualitative results remain visible. No unit conversion or clinical interpretation is performed.
- **Older documents** · Edit the record and choose **Organize text into rows**. Each line becomes an editable name. Separate the values manually and review all fields. Unsaved changes can be discarded. The original attachment and extraction are retained.
- **Visits** · Choose an optional related visit when adding or editing a document. A visit can have multiple linked records. Deleting a visit removes the links and leaves its documents intact. The directory is built from the current profile's recorded clinicians and facilities. Sharing a visit never selects its documents automatically. Doctors see a link only when both records are shared.
- **Timeline** · Add allergy details or symptom episodes. Use **Revision history** to review earlier versions of an edited medical record. Snapshots begin with the first change after the upgrade, remain private to the account owner and are included in the JSON export. Deleting the record removes its snapshots. The complete ZIP export includes original files.

## Phase 5 rollout

1. Verify a restorable database backup, SMTP delivery to the administrator mailbox and private storage settings. Rotate any previously disclosed credentials. Use your normal release environment with the intended DATABASE_URL.
2. Run `npx prisma migrate deploy` before serving the new version. Migration `003_file_cleanup` adds an independent queue for deleting originals. If the table is missing, deleting records with attachments will fail safely. Keep the queue and the original storage location available until all pending files are removed.
3. Configure CRON_SECRET with at least 16 random characters. The existing daily Vercel reminder job retries queued deletions even when reminder email is disabled. For other hosts, schedule authenticated GET requests to `/api/reminders` with a Bearer token using CRON_SECRET. Monitor the FileCleanup row count. A growing backlog requires checking storage permissions, connectivity and scheduling. Deletion removes record access immediately after commit. Permanent file cleanup can finish later.
4. Sign in to the administrator account again. Existing administrator sessions expire on upgrade. Enter the eight-digit email code within five minutes. A new login replaces the previous code. This step requires a working mailbox and SMTP. Secure that mailbox with MFA since password recovery uses it too.
5. Reload browser tabs before testing. Try a synthetic document, review its date in a doctor share and test revocation. New records preserve the entered local date alongside the stored timestamp. Check older documents against their originals and edit dates as needed. Earlier records have no reliable timezone metadata.

Patient AI requests require explicit processing permission. The app records the consent category and version. Closing the assistant ends that UI permission. Local emergency messages can still appear without external processing. Profile contact fields and the structured patient name are omitted from history prompts. Uploaded originals and free text may still identify people. Review provider agreements and clinical safety before using real health information.

## Local setup

Use Node.js 24, npm and PostgreSQL. Create an empty database and a separate local database with a name ending in `_test` for integration tests. From the repository root run

```sh
cp .env.example .env
openssl rand -hex 32
openssl rand -hex 32
```

In Windows Command Prompt, use the following commands instead. Skip the copy if you already have a .env file.

```cmd
if not exist .env copy .env.example .env
node -e "const crypto=require('node:crypto'); for(let i=0;i<2;i++) console.log(crypto.randomBytes(32).toString('hex'))"
```

Put the two separate outputs in SESSION_SECRET and KEY_SECRET in the ignored .env file. Keep them stable and backed up. Changing SESSION_SECRET invalidates sessions and links. Losing KEY_SECRET makes saved Gemini keys unreadable. Set DATABASE_URL and TEST_DATABASE_URL to the respective connection strings. Set APP_URL to the exact browser origin without a trailing slash. Use http://localhost:3000 locally and HTTPS in deployment.

```sh
npm ci
npx prisma migrate deploy
npm run dev
```

Open the app at the configured origin. Configure SMTP before registration. Completing the email link creates the account and primary profile. No database seed or default user is required. Manual records and QR links work without AI or object storage credentials after verification. For cross-device QR testing use a reachable HTTPS deployment.

## Local uploads

New copies of .env.example select local storage. For an existing .env, add these two lines and restart Next.js.

```dotenv
STORAGE_PROVIDER=local
LOCAL_UPLOAD_DIR=./uploads
```

Attach a JPEG, PNG, WebP or PDF to a record. In Extract with AI mode, choosing a prescription or lab file sends it to Gemini. For offline storage testing, attach a file to a visit or document instead. The server creates uploads/prescriptions, uploads/lab-reports and uploads/documents as needed. Files use random record IDs. PostgreSQL still holds metadata, ownership and sharing permissions. Download originals from the timeline. Deleting a record removes its file.

The uploads folder is ignored by Git. Keep it private and use synthetic data. Local files are ordinary files on disk, so use OS access controls and disk encryption. You can choose a private directory outside the checkout instead. Back up the database and files together.

For Vercel set STORAGE_PROVIDER=r2 and configure R2. An unset provider retains the existing R2 behavior. Switching providers or directories does not migrate files. Use separate databases for local and deployed environments.

## Prescription and lab review

Choose **Add without extraction** before selecting a file, then **Save file**. This stores the private attachment with its upload date and requires no AI consent or manual details. Use **Reprocess document** later if needed. During or after an extraction attempt you can also choose **Add without extraction** to discard draft details and save just the attachment. Requests already sent may still finish.

In **Extract with AI** mode, selecting a file sends it to the authenticated server and Gemini for extraction. Closing the editor discards the preview. The app sends the original file again on Add, checks the extraction against the file and profile, and saves the private original, extracted text and reviewed details. Only saved records appear in the timeline and history assistant or can be selected for sharing. If the date is unreadable, check the highlighted upload-time fallback. If extraction fails, choose **Retry extraction** or **Enter manually and keep file**. Manual records keep the attachment and carry no AI verification or transcription.

Gemini transcribes images and PDFs. A separate text request structures the transcription. Under **AI provider keys**, Lab and Prescription control the image readers. **Document structuring and repair** can use a different enabled Gemini model. The patient can explicitly allow Groq text fallback for the current upload batch or reprocessing request. Files never go to Groq. AI usage distinguishes the document task, formatting and repair. This workflow can incur additional provider charges.

The app checks printed values, missing or repeated rows, patient names and page numbers. It can recover numeric rows from recognizable test/value/unit/reference tables. It requests one targeted repair when needed and time permits. Check the original before saving. These checks cannot detect every OCR error or reliably associate values across lines. Ambiguous dates require review. A missing transcription or failed formatting stage can leave a partial draft.

On a saved document, **Reprocess document** lets you reformat saved text or read the original again. The saved text option avoids the image request. Both options open a draft. Closing discards it. Confirming replaces the previous rows and invalidates the previous shared version. Check earlier corrections and medication use before saving. The app keeps the prior reviewed details in revision history.

## Provision services

- **First administrator** — Set ADMIN_EMAIL to an unused address and ADMIN_PASSWORD to a long, unique password (six characters minimum) in a trusted local shell or ignored .env file. Run `npm run admin` against the target database. Remove both bootstrap variables afterward. The script only creates new accounts. Sign in through the regular form to reach /admin.
- **Gemini** — Open AI provider keys. Enter a label and key or use Edit / test on a stored key. Saving, enabling and routing models make no Google requests, even if a model is unavailable or out of quota. Load models optionally queries Google's catalog. To check a single model, run Test connection with Image + JSON for prescriptions or Chat + JSON for chat. A small synthetic generation request consumes quota. On existing keys, use Use only selected model to replace outdated permissions or Allow selected model to keep others. Save and enable, then use the routing table to assign tasks individually or Use for all. The enabled switch on a model is global. The key switch only affects that key. Expand an account label to see its last error. A successful synthetic test does not guarantee PDF support or remaining quota for larger requests. Test the demo files before relying on extraction. Keys are AES-256-GCM encrypted in PostgreSQL. The global router prefers a successful key per model and task, randomly chooses alternatives and limits requests to six attempts. Quota cooldown is one minute. Monitor usage and failures in AI usage.
- **Cloudflare R2** — Create a private bucket with public access and custom domains disabled. Generate a bucket-scoped object read/write token with delete capability. Set R2_ACCOUNT_ID, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY from the S3 credentials. Only the server accesses objects. The app checks MIME and leading bytes, accepts PDF, PNG, JPEG and WebP by default and caps uploads at 4 decimal MB.
- **Email** — Set SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASS and EMAIL_FROM. Use a provider-approved sender address without a display name. Port 587 requires STARTTLS with SMTP_SECURE=false. Port 465 uses implicit TLS with SMTP_SECURE=true. For Gmail use smtp.gmail.com, your full email address and a Google app password if your account supports it. Quote passwords with special characters in .env. Restart Next.js after edits. Keep credentials server-side.
- **Local email testing** — An unauthenticated loopback mail catcher such as Mailpit can use SMTP_HOST=127.0.0.1, SMTP_PORT=1025, SMTP_SECURE=false, EMAIL_FROM=sender@example.com and blank credentials. Without SMTP, registration and recovery are unavailable. Verified users can still sign in.
- **Account verification** — Enter the email first. Follow the latest verification link within 30 minutes, then enter a name and password (6–128 characters). Only this final step creates an account and primary profile. Retry registration to replace a lost link. For an existing unverified account, choose **Password recovery or email verification** and set a new password through the reset email. This preserves existing records and ends previous sessions. Reset links also expire after 30 minutes.
- **Database** — Use TLS, encrypted storage and backups on the managed service. Use a pooled runtime URL where appropriate and a direct migration URL for the migration command. No separate queue is used. Extraction runs in an explicit request with saved status.

## Validation

```sh
npm run build
npm run typecheck
npm test
npm run demo
```

Tests start the built server on loopback port 3137, create a unique schema in TEST_DATABASE_URL, run the migration SQL, exercise actual HTTP routes and remove that schema. Tests use temporary local files and intercept Google requests. Set TEST_STORAGE=r2 to run the same suite with simulated S3 storage. Use an isolated local test database with schema creation permissions. The demo command writes two synthetic PDFs under demo/.

## Upgrading registration

Run `npx prisma migrate deploy` with DATABASE_URL pointing at the intended database before using the new registration flow. Migration 002_pending_registration adds a table for pending email addresses, hashed tokens and expiry times. Existing accounts and records are preserved. Previous unverified users need the recovery flow above. Previously issued signup links should be replaced.

## Vercel deployment

Use one canonical production project and hostname. APP_URL must match the HTTPS origin patients actually use. If multiple projects point to the same database, choose the active one before disconnecting redundant deployments or scheduled jobs. Preserve KEY_SECRET to keep provider keys and authenticator seeds readable.

Production Vercel builds run `npm run prebuild` automatically through `npm run build`. Keep Vercel system environment variables enabled. The build warns about missing configuration. Production requires a remote PostgreSQL URL, HTTPS origin, distinct 64-character hexadecimal server secrets, SMTP and R2 configuration. Builds do not connect to the live database. The admin deployment check verifies application columns and migration checksums at runtime with a read-only connection. It never applies migrations. For a strict release check on a trusted host with production variables loaded, run `npm run check:production`. A missing or inconsistent migration ledger needs investigation before redeploying. See [the release checklist](READINESS.md).

After deployment open **Admin → Operations → Run checks**. The test uses a temporary synthetic file, verifies SMTP without sending email and checks configured AI routes without making paid calls. Allow the first scheduled job to run before expecting a healthy scheduler result. Also verify actual delivery, private bucket settings, provider generation and link revocation with synthetic records. Do not use real patient data until the independent reviews are complete.

Import the GitHub repository as a Next.js project with Node.js 24. Configure the runtime variables above separately per environment, using the final HTTPS origin for APP_URL. Keep bootstrap and test variables out of Vercel. Run `npx prisma migrate deploy` from a trusted machine or release job against the destination database before serving traffic. Use the default npm install and build scripts. Postinstall generates Prisma Client. Use a plan supporting the configured 120-second function duration. Check the deployed registration, email, private upload, extraction, sharing and revocation flows before demonstrating. Ensure provider logs do not capture request bodies or credentials.

## Hackathon walkthrough

1. Register Alex Example and add a child in My profiles. Switch back to Alex.
2. Run `npm run demo`. Select demo/prescription.pdf. Extraction starts automatically. Compare the editable draft with the original, correct errors and click **Add**. Add a separate prescribed medication in Medications if you want to track its active status.
3. Log a synthetic medicine actually taken with Self as its source. Compare the two record types.
4. Select demo/lab.pdf, check the extracted CBC values, units and ranges and click **Add**.
5. Search and filter Medical timeline. In AI assistant ask “Summarize my recent medical history and list the medicines I was prescribed versus the medicines I actually took.” Follow the source links.
6. In Share history choose only specific entries and permissions. Keep the one-hour default. Scan on another device without signing in. Try an authorized summary and inspect the access log on the patient device.
7. Revoke access and refresh the second device. Already downloaded material cannot be recalled.
8. Sign in separately as administrator to show counts, suspension controls, key permissions, routing, prompt versions and usage without patient content.

## Code map

The patient experience lives in app/, administration in app/admin and temporary access in app/shared. POST actions under app/api/[action] check origin, session, rate limits and role before dispatch. lib/history.ts handles profile ownership and share scopes. lib/ai.ts routes Gemini traffic. lib/storage.ts handles private files. prisma/ contains the schema and migration. Structured fields in JSON are grouped by typed clinical event, with separate prescribed and taken entries. This is not a FHIR implementation.

### Troubleshooting a 403 on login or registration

Check the Production deployment's APP_URL against the origin in the browser address bar. Set the value to the full HTTPS origin only. Redeploy after changing environment settings. A trailing slash, surrounding whitespace and a matching pair of quotes are normalized. When APP_URL is empty in Vercel Production, the app uses the platform-provided VERCEL_PROJECT_PRODUCTION_URL if available. For a custom domain, set APP_URL explicitly.

Use the site's canonical domain for sign-in. A preview URL or alternate domain will fail the origin check when it differs from the configured site. Requests still require the X-MC header. A signed-out POST to /api/me with the correct headers returns 401 and "Sign in to continue" after the request passes origin and database rate-limit checks.

### Checking Gemini chat

Under **AI provider keys → Model routing**, select an enabled model in the Chat column. Patient questions and shared questions use this route (recorded as Question in AI usage). Summaries and document extraction have separate assignments. **Test chat route** sends a synthetic question through the current global key pool with the same structured response format used by chat. It uses quota and can trigger normal retries and cooldowns. Check AI usage for the actual model, key and outcome. Saving settings still makes no provider requests.

### Summary routing and Groq fallback

Personal and full-history summaries use Summary. Specialty summaries try Specialty first. If an assignment lacks an enabled model with a ready key, specialty summaries can inherit Summary and both can inherit Chat. Usage retains the original task.

Under **AI provider keys**, select **Groq • text fallback**, enter a label and a Groq key, then save. Repeat for each account. Saving makes no provider calls. Use **Test connection** to verify access to `qwen/qwen3.8-27b` and JSON generation. The test consumes quota.

Enabling a Groq key allows chat and summaries to send the same scoped health context to Groq if Gemini fails. Confirm that your privacy terms and provider agreement allow this before enabling it. Original uploads stay on the Gemini extraction route. Each task prefers its last successful key for that model, skips disabled and cooling keys, and tries up to six keys per provider. Disable all Groq keys to turn fallback off.

### Diagnosing Groq fallback

In **AI provider keys → Model routing → Groq text fallback**, check the ready key count. The default model is `qwen/qwen3.8-27b`. If your account lacks access, enter an available chat model ID supporting JSON object responses and save. This changes the target across the Groq pool without re-entering keys or calling the provider. **Test Groq route** uses synthetic data and consumes quota. It bypasses Gemini and records each attempt in AI usage. **Test chat route** checks the normal Gemini-first path.

For text requests, an invalid or disabled Gemini assignment or a lack of eligible Gemini keys routes directly to ready Groq keys. Gemini timeouts, network failures, server errors and unavailable models switch providers without waiting for every Gemini key to retry. Key-specific errors such as quota exhaustion still allow Gemini key rotation. An answer saying information is unavailable in the medical history is a valid response and does not trigger fallback.

### AI time limits

Document reading, formatting, repair and retries share 270 seconds within the 300-second API route. Each document attempt can take up to 120 seconds. Chat and summary attempts retain their 30 and 60 second limits respectively and share a 95-second budget across history batches. Each generation call allows at most six attempts across keys and providers and prefers an unused eligible key during fallback. A timeout can still incur provider charges even if token usage is unavailable.

Run `SLOW_DOCUMENT_TEST=1 npm test` with the isolated test database to exercise a simulated timeout followed by a 19-second successful lab response.

### Health companion pilot

Patient chat can suggest a memory in the normal AI reply, with no extra generation request. This does not retrain the model. Suggestions are stored with the private chat, outside the clinical timeline. Local rules also identify some symptom and medication reports. Medication, effect and reaction suggestions must occur in a direct quotation of the patient’s own message. A text match does not verify the clinical meaning.

Open **Review suggestions** to dismiss a draft, save a new note or combine it with a related memory. Review all fields before saving. Combining retains the earlier structured fields and adds the new message to the notes for review. Change fields as needed. Combining replaces the existing version and invalidates its old sharing links for that note. View original messages from **Health memory → Source** until the source chat is deleted. These links are private. Dismissed and already reviewed messages are excluded from optional cross-chat retrieval, but remain in the original conversation.

Search matches literal text and a small vocabulary of related terms in English, Roman Urdu and Urdu. For example, searching for acetaminophen can find Panadol. This is local concept matching, with no external embedding service or vector database. It can miss unfamiliar phrasing or suggest unrelated notes. Never combine separate episodes based on a suggested match alone.

In AI assistant, choose **Review & remember** under a message. Review the copied text, suggested category, duration and severity before saving. Only explicit patient notes become Memory entries. Add an optional follow-up date to show a dashboard reminder and update the outcome when checking in. Marking it Recovered clears the reminder. **Previous doctors** links to the most recent record per doctor name. Names alone do not establish identity or quality of care.

Saved notes are patient reports used in subsequent AI requests for that profile. Chat history and notes have separate lifetimes. **Forget** deletes a note and removes it from future record retrieval but does not delete past conversations or copies already viewed. Delete the original chat separately if needed. Optional cross-chat context sends up to eight ranked prior patient messages from this profile, ranked by matching concepts and words with duplicate messages removed. Unmatched messages are excluded. It is off by default. The app does not train model weights.

The doctor view receives only selected record versions. **Select all** excludes Memory entries. Select individual notes under **Optional personal memories**. Updating a note invalidates its previously shared version. Chat transcripts and private cross-chat context are excluded from doctor AI requests.

**Document gallery** appears when the patient shares Originals and at least one selected record has a file. The gallery groups files by record month, newest first. Select an image and swipe or use the arrow keys to browse. Compare pins one scan while you browse another. PDFs open in a new tab. Thumbnails load on demand, with PDF first pages rendered locally in the browser. Opening the gallery makes no AI calls. Revocation blocks future access but cannot recall a PDF already opened or a file already downloaded.

The symptom conversation is experimental. A small local phrase list can display an emergency warning even without a provider. It can miss emergencies or flag historical or negated statements. A missing warning does not indicate safety. Model-generated questions, self-care information and previous clinician matches require clinical review. There is no clinical monitoring or emergency dispatch. Test with synthetic data pending clinical and privacy review.

### Care plan

Open **Care plan** from the patient menu or dashboard. The selected profile controls all results. New symptom memories without a follow-up date prompt a next-day check-in on the dashboard for up to 30 days. Setting an explicit date overrides that default. Check-ins record dated patient reports and optional 0–10 severity. Choosing Recovered clears the check-in date. Each response changes the memory version, so a previously shared copy is no longer accessible. A new share of that note includes its check-in history.

Repeated topics count distinct UTC dates across saved records. They may reflect duplicate documentation, negative findings or separate events. Follow the source buttons to review the underlying reports. Doctor matching uses local text, aliases, specialty, number of matching records and recency. It does not verify credentials, evaluate care quality or identify the best clinician. Both features run without AI requests.

**Reminders** are private entries, separate from clinical records, AI context and doctor shares. They can be added for appointments, lab work, personal tasks, symptom check-ins and confirmed medication schedules. Marking Done advances a repeating checklist or removes a completed reminder. It never records a dose. Manage personal reminders separately from the source record, including after recovery or changes to a prescription.

**Optional email delivery on Vercel**

1. Configure SMTP, EMAIL_FROM and APP_URL as above. Set CRON_SECRET in production to a new independent random secret of at least 16 characters. Generate it locally with the command below. Never commit it.
2. Redeploy. The schedule in vercel.json calls GET /api/reminders daily at approximately 08:00 UTC in production. Vercel supplies the secret in the Authorization header. Without configuration the endpoint returns 401 and in-app reminders remain available.
3. Enable email on individual reminders. The verified account owner receives a generic sign-in link for due items across their profiles. Messages omit patient names, symptoms and reminder titles. Repeating email reminders can recur through the end date. Requests arriving after the daily run wait for the next run. Delivery is best effort, subject to SMTP and scheduler availability. Do not use this as a precise medication alarm or emergency system.

```sh
openssl rand -hex 32
```

## Clinical review and handover

Open **Clinical review** on a shared link with records to search the shared history and compare two entries without calling an AI provider. With permission for questions, clinicians can prepare a comparison in chat or focus a conversation on medicines, lab trends, symptoms or care gaps. Check citations against the shared entries. A valid source number alone cannot establish clinical accuracy.

To enable **Handover**, create a new link and explicitly select clinical handover and printing. **Select all** leaves this permission and personal memories unchanged. Private patient conversations stay private. Patients can share individual saved memories.

The report works without AI. Allow summaries as well to enable **Draft AI handover**. Review the draft before printing or saving a PDF. The app checks access again when printing. Revoking a link cannot withdraw saved copies.

### Phase 7 · Context and evidence

- Patient and shared record search recognize a curated set of English, Roman Urdu and Urdu terms. Matching runs locally and can miss synonyms. A related search result does not establish a diagnosis.
- Explicit requests such as “Show my latest lab report” select all reports tied on the latest visible record day. The same rule applies to prescriptions and visits. Other questions and summaries retain the full authorized record set, including older records across batches. The count shows context coverage, not how many records support a claim.
- Questions include up to eight recent exchanges and a rolling selection of up to five older user questions (3,200 characters) from that thread. Doctor chat context comes from the open shared session. Patient chats stay private. Reviewed memory entries remain subject to sharing permissions.
- Citation checks validate source numbers against supplied evidence. They cannot verify the clinical accuracy of a claim. Up to five review notices identify differing structured lab values with matching collection day, analyte, specimen and unit. Repeat measurements can legitimately differ.
- A cited patient summary can be reused for 15 minutes from generation, within the same UTC day, profile, clinical record versions and settings. A reused summary offers a fresh generation button. Deleting the original conversation removes its cache entry. Summary reuse still requires AI consent and counts toward request throttling.
- When Groq is unavailable and a Gemini summary route fails with a service error, another configured ready Gemini route may be tried within the request deadline. Standard provider charges apply to retries.

### Record activity and lab comparisons

Patient dashboards and shared overviews show monthly record counts. Select a type, switch between six and twelve months, or page back from the latest matching record. Select a bar to open the records behind it. An empty month means there are no matching records in this view. Record counts do not measure illness or medication use.

In Lab reports, select a test and a window ending on the latest matching result. Dates use the sample date when available, then the report or record date. The flag checkbox filters the list only. It preserves flags as entered, including normal flags. Select a row to check the source. Charts and counts use the records already visible in the portal and make no additional AI requests.

### Phase 8 · Patient experience and notifications

- Use the dashboard shortcuts or mobile navigation to add records. The bell lists reminders, symptom check-ins and outstanding follow-ups for the selected profile. In Medications, filter individual entries by reported use and select one to review its source.
- In Care plan choose a start date, local time and optional last day. The saved time zone stays fixed during travel. Legacy date-only reminders retain UTC semantics. The open page checks the clock every 15 seconds and on focus. There are no device push alerts.
- For time-specific email, configure the SMTP and CRON_SECRET settings above. Keep the daily Vercel schedule on Hobby. On a host supporting frequent cron, schedule the authenticated GET every minute. Alternatively run `node scripts/reminder-worker.mjs` under a process supervisor on an always-on host with APP_URL and CRON_SECRET. The worker checks the server without needing patient credentials. With only daily cron, a timed repeat can miss its delivery window entirely. Use a separate reliable alarm for critical reminders.
- Select up to eight documents of one type after consenting to extraction. The browser processes them sequentially. Choose **Continue in background** to browse the same profile. Keep the tab open until review is complete. Skipping discards the draft, and closing the page clears unsaved work. A request already sent can still incur provider charges. Retry failed items individually.
- Supported devices offer a rear-camera file picker. Rotation only changes the preview. Optional JPEG resizing changes the stored file and may remove fine detail. Keep it off to retain the original.
- Settings offers a complete ZIP containing all family profiles, records, reminders, conversations, revision history and linked attachments. The archive is assembled in browser memory and is unencrypted. Use a trusted device with enough free memory for large histories.
- Use the browser install menu over HTTPS to install MediChronicle. The service worker caches only a generic offline page. Private data and APIs require network access.

## Phase 10 · Production readiness

See [the release review](READINESS.md) for CI, browser checks, migration verification, recovery drills and outstanding launch requirements.
