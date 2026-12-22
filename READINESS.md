# Phase 10 release review

**Decision — hold a public healthcare launch.** This is an internal engineering review. The limited beta was deferred. Registration policy is unchanged. A successful deployment alone does not establish fitness for patient care.

## Repeatable engineering checks

The Production readiness workflow runs on pull requests, main pushes and manual dispatch. It uses a disposable PostgreSQL service, synthetic records, a local SMTP listener and simulated AI and object storage. Require the checks job in branch protection and configure the deployment provider to wait for CI before promoting builds. A workflow file alone cannot enforce either setting.

For a local run use Node 24 and a dedicated loopback TEST_DATABASE_URL ending in _test. Use a disposable local DATABASE_URL with the same suffix for the migration rehearsal. Keep production secrets out of the test environment.

```sh
npm ci
npm audit --audit-level=high
npx prisma validate
npx prisma migrate deploy
npm run verify:migrations
npm run typecheck
npm run build
npx playwright install chromium
BROWSER_E2E=1 npm test
TEST_STORAGE=r2 npm test
npm run test:browser
```

Set CHROMIUM_PATH when using a system Chromium. The integration walkthrough uses the real local server, mailbox and PostgreSQL for registration, visit creation, two local chat responses, QR sharing, revocation in a separate browser context, family profile isolation and logout. Other Playwright scenarios use browser API fixtures for reproducible failure states and layouts. The tests exercise narrow and wide Chromium viewports. Real iOS, Android, Safari, assistive technology and physical camera behavior still need device testing.

| Area | Evidence and limits |
| --- | --- |
| Patient and doctor | Upload consent, queue, structured values, source navigation, reminders, export, offline fallback, clinical review, handover, expiry and revocation. Manually check a private staging bucket before release. |
| Administration | Authenticator enrollment, single-use codes, session revocation, consent, permission boundaries, audit filtering, provider routing, scheduled cleanup and retention. Confirm actual scheduler, SMTP and alert delivery separately. |
| Performance | Four concurrent reads of one 1,001-record share must produce one consistent snapshot within 15 seconds locally. Tests also exercise 200-record AI batches, simultaneous chat requests and overlapping reminder jobs. These are regression budgets, not production capacity measurements. Profile reads and archive creation still materialize substantial data in memory. |
| Reliability | Simulated Gemini and Groq success, quota errors, unavailable models, malformed answers, failed keys and fallback. Confirm real credentials, model availability, billing and latency with synthetic data only. A fallback can transmit data to a second provider. |
| Recovery | The local drill encrypts a snapshot, checks integrity, rejects a wrong key and a populated destination, restores to isolated storage and compares a PDF. It checks that sessions and active shares do not return. Rehearse separately against a new private R2 bucket and a fully migrated database, time recovery and record the acceptable data loss and downtime. |
| Medical safety | Fixed urgent phrases are checked in English, Urdu and Roman Urdu. The local rules can miss paraphrases and misread negation. The citation checks establish valid source numbers only. Neither check guarantees clinical accuracy. |

## Required release evidence

1. **Credentials and privacy.** Rotate any exposed database or administrator passwords and invalidate old sessions. Check encrypted backups and least-privilege access. Keep KEY_SECRET stable until a tested re-encryption plan is ready. Registration returns the same success response for existing and new addresses. Mail delivery timing and errors can still differ. Sensitive actions inherit a six-character password minimum. Review stronger requirements and account enumeration before public access.
2. **Production verification.** From a trusted operator environment run `npm run verify:migrations` against the intended database with a read-only connection and DB_SCHEMA. It verifies expected columns and completed migration checksums through 005_security. It performs no writes. Investigate missing ledger entries, schema differences or checksum mismatches before promotion. Never manufacture migration history. Record the commit, deployment status and successful synthetic smoke test. Confirm that revoked shares and deleted sessions cannot be reused.
3. **Clinical sign-off.** An independent clinician should review actual model responses in each supported language, including symptom escalation, ambiguous follow-ups, allergies, contraindications, conflicting dates, medication use versus prescription, missing units and absent evidence. Any missed emergency, invented dose, false reassurance or unsupported diagnosis blocks release. Record model version, prompt revision, scenario, observed response, reviewer and disposition using synthetic cases.
4. **Independent privacy and security review.** Have an external reviewer assess authorization, session revocation, administrator recovery, cross-profile access, file handling, third-party data flows, deletion, logging and backups. Review exported archives and access after withdrawal. Resolve critical findings and retest. This repository contains no independent attestation.
5. **Regulatory review.** Define operating countries, intended use, age limits and responsible organization. Obtain qualified review of health-data obligations, device classification, family and minor consent, retention rights, cross-border transfers, vendor agreements, breach response and patient notices. Applicability depends on jurisdiction and product use. No compliance certification is claimed.
6. **Release and rollback.** Name an incident owner, verify alerts, retain the previous working deployment, and confirm schema compatibility before rollback. Pause rollout on privacy, safety or data-loss incidents. Preserve audit evidence and use isolated recovery before restoring service. Do not roll back database contents automatically. Obtain explicit go-live approval after the outstanding checks pass.
