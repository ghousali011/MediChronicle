# MediChronicle project status

## Implemented

- Next.js, TypeScript, Tailwind, responsive patient dashboard, family switching and admin workspace.
- PostgreSQL and Prisma, Argon2id passwords, hashed sessions and email tokens, session expiry, suspension and account deletion.
- Visits, prescriptions, laboratory reports, prescribed medications, actual usage, additional events, timeline search, follow-ups, JSON export and deletion.
- Local filesystem and R2 uploads with authenticated delivery, automatic file-only extraction, editable browser previews, storage on Add, original transcription, patient confirmation and provenance.
- Record-grounded questions, citations, summaries, scoped QR links, access history, server-side expiration and revocation. Edits remove the previous entry from existing shares. Profile edits revoke shares.
- Administrative account metadata, aggregate counts, encrypted global key pool, per-key model checks, global preference and fallback, prompt history, upload controls and usage charts.

Registration now requires SMTP and migration 002_pending_registration. Existing unverified accounts must verify through password recovery.

## Validation and deployment

Production build and TypeScript passed. Node reported 16 passing tests including the parent integration test and 15 subtests. PostgreSQL and application routes were real. Verification and password reset used a local SMTP server. Live provider delivery remains unverified. The suite passed with real local files and again with simulated R2. Gemini was simulated in both runs. Chromium smoke testing covered email-first registration, sign-in with a six-character password, visit creation, timeline, mobile QR creation and revocation. Admin provisioning and generation of both PDF fixtures succeeded.

Local PostgreSQL was exercised using the checked-in SQL directly. The Prisma engine host returned HTTP 403 in this workspace. Prisma Client generation used the JavaScript client and PostgreSQL adapter. Native prisma migrate deploy remains unverified. No Vercel deployment has been performed.

## External validation and remaining work

- Supply managed PostgreSQL, distinct session and encryption secrets, APP_URL, private R2 credentials, admin-managed Gemini keys and SMTP credentials. See README for exact instructions. Test real model capabilities, provider responses, email links and a phone scan against HTTPS.
- The MVP groups prescription items and lab values as editable text within records. Individual medication status is entered separately. Normalized observations, automatic links between visits and prescriptions, granular clinician attribution and lab trend charts remain future work.
- Extraction is request-bound. Interrupted jobs may require manual retry. Add durable processing, lifecycle cleanup for orphaned objects and expired sessions, and reconciliation for concurrent edits or deletion before production.
- Chat ranks the full authorized history by keyword matches, groups identical entries with their original dates and sources, and processes large histories in batches. AI output and citations require human review. Shared questions use the same base question rules as patient questions. Prompt checks are limited. Provider cost estimates are omitted without verified pricing. Usage charts cover the latest 500 attempts. The key table counts all logged runtime attempts. Synthetic connection tests are separate and can consume provider quota.
- Shared screens recheck every five seconds. Revocation blocks subsequent requests but cannot erase downloaded copies. Scope applies to entire selected entries including free text and attachments. No automatic redaction is provided.
- Before real patient use, complete privacy, regulatory and threat reviews, independent access-control testing, file scanning, monitoring and retention policies. Review provider data processing agreements and enforce consent. No compliance certification is claimed.
