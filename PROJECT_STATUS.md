# MediChronicle project status

## Phase 6

Apply [migration 004 and review the clinical record workflows](README.md#phase-6--structured-medical-records). The patient portal supports individual medicines, test observations, linked visits, a clinician and facility directory, detailed allergies and symptoms, and owner-only revision history. Lab comparisons also appear in the shared clinical review.

## Phase 5

Read the [rollout steps](README.md#phase-5-rollout) before deploying. Changes include administrator email codes, AI consent checks, preserved local event dates, follow-up completion, stale citation indicators, upload policy display, bounded provider retries, shared portal reconnection and transactional cleanup of deleted originals.

## Implemented

- Next.js, TypeScript, Tailwind, responsive patient dashboard, family switching and admin workspace.
- PostgreSQL and Prisma, Argon2id passwords, hashed sessions and email tokens, session expiry, suspension and account deletion.
- Visits, prescriptions, laboratory reports, prescribed medications, actual usage, additional events, timeline search, follow-ups, JSON export and deletion.
- Local filesystem and R2 uploads with authenticated delivery, automatic file-only extraction, editable browser previews, storage on Add, original transcription, patient confirmation and provenance.
- Record-grounded questions, citations, summaries, scoped QR links, access history, server-side expiration and revocation. Edits remove the previous entry from existing shares. Profile edits revoke shares.
- Administrative account metadata, aggregate counts, encrypted global key pool, per-key model checks, global preference and fallback, prompt history, upload controls and usage charts.

Registration now requires SMTP and migration 002_pending_registration. Existing unverified accounts must verify through password recovery.

## Validation and deployment

The integration suite runs against a local PostgreSQL test schema with migrations applied directly, a local SMTP server and simulated AI providers. Run `npm run build`, `npm test` and `TEST_STORAGE=r2 npm test` for the production build and both storage modes. The R2 test uses a simulator. Live delivery, native migration deployment, backup restoration and production configuration need separate verification.

## External validation and remaining work

- Supply managed PostgreSQL, distinct session and encryption secrets, APP_URL, private R2 credentials, admin-managed Gemini keys and SMTP credentials. See README for exact instructions. Test real model capabilities, provider responses, email links and a phone scan against HTTPS.
- Existing free-text records need patient review before structured comparisons. Visit links are manual. Clinician identity verification, standardized terminology and validated unit conversion remain future work.
- Extraction is request-bound. Interrupted jobs may require manual retry. Add durable processing, cleanup of abandoned uploads and expired sessions, and reconciliation for unexpected storage failures. The deletion queue covers committed record deletions.
- Chat ranks the full authorized history by keyword matches, groups identical entries with their original dates and sources, and processes large histories in batches. AI output and citations require human review. Shared questions use the same base question rules as patient questions. Prompt checks are limited. Provider cost estimates are omitted without verified pricing. Usage charts cover the latest 500 attempts. The key table counts all logged runtime attempts. Synthetic connection tests are separate and can consume provider quota.
- Shared screens recheck every five seconds. Revocation blocks subsequent requests but cannot erase downloaded copies. Scope applies to entire selected entries including free text and attachments. No automatic redaction is provided.
- Before real patient use, complete privacy, regulatory and threat reviews, independent access-control testing, file scanning, monitoring and retention policies. Review provider data processing agreements and enforce consent. No compliance certification is claimed.
