# CivicLadder finale build: status (12 Dec 2026)

Run: `npm install && npm run dev` (port 3000). `npm run test:all` runs every suite. Officer console: `/officer` (demo PIN 2026). Insights: `/insights`.

## Built and tested (automated)
- Per-complaint demo time, shared-Wi-Fi rate limit (600/min, trust proxy, health uncounted), labelled sample data seed.
- Resolution loop: officer resolves with note -> resident asked "Was it fixed?" (tap or voice) -> confirmed, or reopened with deadline reset and logged.
- Officer console (simulated): filters, overdue-first + priority sort, acknowledge, resolve, history, per-complaint demo time.
- Duplicate detection ("3 people already reported this"), add-my-voice without a new ID, priority score.
- Hotspots, escalation rate, real time-to-file (voice vs typed, with n, sample data excluded).
- Hands-free voice loop (English): read-back, confirm/cancel/repeat, change location/category/severity, missing location asked, add my voice, spoken ID, list, status, was-it-fixed, stop, 3-silence fallback to taps.
- Extractor: first-mentioned of two problems + flag, non-Chennai cities, Tanglish and Hindi-English words, missing location flagged.

## Measured accuracy (typed transcripts only; speech recognition NOT measured)
- Tuning set, 61 phrases: 100%. The extractor was tuned on these, so do NOT quote this number.
- Held-out set, 30 phrases written after tuning: 96.7% fully correct (29/30). Known miss: "pothole on Mount Road near Thousand Lights" files under "Thousand Lights".
- One held-out phrase (OMR / Sholinganallur) accepts either place, decided after seeing it fail.

## NOT verified
- The new screens have not been opened in a real browser. Needs a manual pass in Chrome.
- Hands-free was tested with a scripted microphone and speaker, not real speech recognition. Needs real voices on real phones, on the venue network.
- Tamil: nothing new. Hands-free is English only. New screens are English only.
- Escalation and officers are simulated. No GCC integration.
- Time-to-file has no real sample yet. Do not quote it until n is meaningful.

## Batch 1: Reliability and offline resilience (verified 12 Dec 2026)
- Offline queue (`src/offline/queue.js`): in-order flush, cap of 20, transient errors (network/timeout/5xx/429) stop and keep the queue, permanent errors (400/404/409) drop the item and report it. Nothing is dropped silently. 22/22 queue tests pass.
- Retry-safe filing: `request_id` replay returns the same complaint id and is flagged `replay:true`; a retry never creates a duplicate.
- Rate limiting: shared-Wi-Fi filing limit and support limit per device, 429 with a named code and window; `/api/health` is never counted.
- Connection manager (`src/api/connection.js`): online / waking / offline states, health polling with 5s→30s backoff, re-online handlers.
- Service worker (`public/sw.js`): never caches `/api`; network-first navigations with cached app-shell fallback; cache-first hashed assets; versioned cache cleanup and "New version, tap to refresh" banner.
- Database migrations and recovery: idempotent migrations on boot, legacy DB upgrade in place, corrupt DB quarantined and booted fresh instead of crashing.
- Verified by running everything on 12 Dec 2026: 22 queue tests, 29 P3 tests, smoke 19, P0 11, P2 40, NLP suites (extractor/offscript/heldout/commands/handsfree) all passed with 0 failures; `npm run typecheck` 0 errors; `npm run lint` 0 errors (2 pre-existing warnings); production build succeeded. Load test against a live server: 11,428 requests in 20s (30 users), 0% errors, p95 = 4 ms.

## Tamil voice commands (12 Dec 2026)
- All hands-free command patterns moved out of the parser into per-language packs (`server/nlp/packs/en.js`, `ta.js`): yes/confirm, no, cancel, repeat, add-my-voice, fixed / not fixed, list, status-last, severity words, "change location/category/severity" phrases, and the exit word. `parseCommand(candidates, context, lang)` uses the active pack and falls back to English when a pack has none.
- Tamil commands in Tamil script AND Tanglish: சரி / ஆமாம் / உறுதி (confirm), வேண்டாம் / இல்லை / ரத்து (cancel/no), மீண்டும் சொல் (repeat), சரியாகிவிட்டது / சரியாகவில்லை (fixed / not fixed), என் புகார்கள் (list), கடைசி புகார் நிலை (status-last), plus Tanglish seri / aama / vendam / rathu / meendum sol / sari pannitanga / sari aagala. Tamil-script matching needed the transcript cleaner to keep combining marks (a bare virama is not a `\p{L}`); fixed in the parser.
- The hands-free loop (`src/voice/handsFree.js`) now takes EVERY spoken prompt from i18n strings (`hf.*` in en.json / ta.json) instead of hard-coded English, speaks and recognises in the active language, and category/severity spoken names are localised too.
- Hands-free in Tamil is enabled only when the device has BOTH a Tamil TTS voice (`voiceAdapter.hasVoice('ta')`) AND speech recognition support; otherwise the button is disabled and an honest message is shown (`hf.taUnavailable`).
- Tests: command parser tests extended with Tamil-script and Tanglish phrases (62 pass, was 39); hands-free simulator runs full Tamil and Tanglish conversations against a real server (18 pass, was 13). All suites pass: `npm run test:all` ALL SUITES PASSED; typecheck 0 errors; lint 0 errors (2 pre-existing warnings); production build succeeded.
- NOT verified / do not claim: Tamil SPEECH recognition quality is untested — the Tamil coverage is scripted text through the real loop and parser. Real Tamil speech (microphone, accent, ASR accuracy) needs a human on a real device. The new Tamil prompt strings need native-speaker review.

## Batch 3 — Multi-issue, clarifying questions, telemetry (verified 12 Dec 2026)

**Files changed:** `server/db.js` (migration v3: `usage_events` table + `insertUsageEvent`/`getUsageEvents`), `server/routes/extra.js` (POST /api/events with event whitelist, mode whitelist, flat-meta validation, rate limiting; `computeFieldAccuracy` aggregation; `/api/analytics` now returns `fieldAccuracy`), `server/routes/api.js` (clarify intent for missing/low-confidence category; bare-category answers via `clarify_category` state), `server/messages.js` (`clarifyCategoryReply`), `src/api/client.js` (`logEvent`), `src/App.tsx` (logs draft_shown/confirmed/cancelled/voice_error/draft_corrected; follow-up draft offer after registration), `src/components/ConfirmCard.jsx` (reports corrected fields via `onFiled`), `src/components/Insights.jsx` ("Field accuracy (real users)" panel), `src/voice/handsFree.js` (clarify + follow-up states), `src/i18n/en.json` / `ta.json` (followUpAsk/Yes/No, hf.clarifyCategory, hf.clarifyFail, hf.followUpAsk).

**Fixed this session:** `draft_corrected` was never sent — ConfirmCard reported corrections but App.tsx did not pass `onFiled`; now wired to `api.logEvent('draft_corrected', ...)`. The hands-free follow-up prompt read `t('hf.followUpAsk')` but that key only existed at the JSON top level, so the literal key name was spoken; added `hf.followUpAsk` to en.json and ta.json.

**New automated tests:** `scripts/batch3-test.mjs` (29 checks, in `npm run test:all`) — /api/events: valid events 201, unknown event name BAD_EVENT, bad mode BAD_MODE, nested/array/oversized/11-key/bad-key meta BAD_META, anon events accepted; analytics: `fieldAccuracy` n, correction rate 33.3%, funnel confirmed/cancelled, drop-off 33.3%, small-sample warning at n<20. Clarify flow: low-confidence ("there is a road problem") asks the clarifying question, bare-category answer ("garbage") completes the draft and asks for the place, full phrase in clarify state files with location, confident phrase never asks; same for Tamil. Note: clarify only triggers when NO location was heard — a located phrase reaches confidence 0.85 and files directly; a category-bearing answer in clarify state completes the draft as that category.

`scripts/handsfree-sim.mjs` extended (18 -> 26 checks): K — low-confidence report asks "pothole, garbage or streetlight?", bare-category answer completes the draft, files GARBAGE at the spoken place; L — "pothole and garbage on Anna Nagar 5th Street" reads back the first problem and mentions the second, offers to file the second at the same location, and each complaint is confirmed and registered separately (2 filings, same location); M — declining the offer ("no") files only the first.

**Test runs (12 Dec 2026):** test:all — ALL SUITES PASSED, 270 checks, 0 failures (extractor, offscript, heldout, commands 62, handsfree-sim 26, smoke 19, P0 11, P2 40, P3 29, batch3 29, queue 22). `npm run typecheck` 0 errors. `npm run lint` 0 errors, 3 warnings (2 pre-existing react-refresh/fast-refresh, 1 unused eslint-disable). Production build succeeded (index-DL3qB0JS.js, 249 kB).

**Remaining limitations (do not overstate):**
- Ambiguous-gazetteer clarification (two similar area names) is NOT implemented — only low-confidence CATEGORY clarification exists. The extractor resolves gazetteer lookalikes by picking the closest fuzzy match; "Mount Road near Thousand Lights" files under Thousand Lights (known held-out miss, unchanged).
- All verification is scripted text + real servers. The new hands-free conversations have not run with a real microphone; the confirm screen's draft_corrected logging has not been exercised in a real browser (needs a manual Chrome pass).
- Tamil strings added in Batch 3 (followUpAsk/Yes/No, hf.followUpAsk, hf.clarifyCategory, hf.clarifyFail, clarifyCategoryReply) still need native-speaker review; real Tamil speech remains unverified.
- Field-accuracy numbers come from scripted test events only; no real-user data yet — the panel correctly shows the small-sample warning.

## Batch 4 — Officer accounts, role scoping, lockout, audit (verified 12 Dec 2026)

**Files:** `server/auth.js` (scrypt password hashing + per-officer salt, HMAC-signed bearer tokens with 8h expiry, login lockout 5 failures / 15 min per username+IP), `server/db.js` (migration v4: `officers` + `audit_log` tables, `insertOfficer`/`getOfficerByUsername`/`countOfficers`/`insertAudit`/`getAudit`), `server/seed.js` (demo accounts officer1–officer4 at levels 1–4 + admin, password from `DEMO_PASSWORD`, default `civicdemo2026`; idempotent), `server/routes/extra.js` (`POST /api/officer/login`, `officerAuth` bearer middleware, level-scoped `canSee`, admin-only `GET /api/officer/audit`, audit writes for LOGIN / LOGIN_FAIL / ACK / RESOLVE / REOPEN_VIEW).

**LEGACY_PIN wiring (test servers):** `scripts/run-all.mjs` boots every suite's server with `LEGACY_PIN=1` (plus per-suite env; the auth suite gets `SESSION_SECRET=batch4-test-secret` and `DEMO_PASSWORD=civicdemo2026`), and `scripts/handsfree-sim.mjs` boots its own server with `LEGACY_PIN=1`. The auth suite additionally boots a second server in production mode WITHOUT the flag and proves the PIN is rejected there (401) while bearer tokens still work. In production the PIN is off by default; tokens are the only path.

**Tests:** `scripts/officer-auth-test.mjs` (37 checks, registered in `npm run test:all`) — login happy path, wrong password / unknown user / missing password; forged, wrong-secret-signed, tampered (level escalation) and correctly-signed expired tokens all rejected 401 BAD_TOKEN; level scoping (officer1 sees only level-1 complaints, admin sees all, out-of-scope detail/resolve/ack -> 403 FORBIDDEN_LEVEL); lockout (5th failure locks, correct password then 429 LOCKED_OUT, other usernames unaffected); audit log contains LOGIN, LOGIN_FAIL, ACK, RESOLVE, REOPEN_VIEW naming the complaint; audit endpoint admin-only (403 for officer1); legacy PIN on/off gating.

**Migration verification:** a live boot reports applied versions `[1,2,3,4]`; `usage_events`, `officers` (username/name/level/password_hash/salt/active/created_at) and `audit_log` (actor/action/complaint_id/detail/at) exist with the expected columns. v3 and v4 are idempotent (checked existence before creating) and never touched existing complaint tables.

**Test runs (12 Dec 2026):** test:all — ALL SUITES PASSED, 306 checks, 0 failures (extractor 32, commands 62, handsfree-sim 26, smoke 19, P0 11, P2 40, P3 29, batch3 29, officer-auth 37, queue 22; offscript 61/61 phrases, held-out 29/30 — the known Mount Road/Thousand Lights miss, unchanged). `npm run typecheck` 0 errors. `npm run lint` 0 errors, 3 warnings (2 pre-existing react-refresh/fast-refresh, 1 react-hooks/exhaustive-deps in App.tsx). Production build succeeded (index-JYBsaVNE.js, 254 kB, gzip 78 kB).

**Remaining limitations (do not overstate):**
- Officer console login UI is not wired to the new token flow in the browser yet — the React console still uses the legacy PIN path (which stays enabled outside production). The API is fully token-based and tested; the frontend swap is follow-up work.
- Lockout counters are in-memory: a server restart clears attempts (documented in `server/auth.js`).
- All verification is scripted text + real servers; no new browser pass was done for Batch 4 (the screens are unchanged from Batch 3, which still needs its manual Chrome pass).

## Batch 5 — Risk-based deadlines, notifications outbox, accountability, CSV export (verified 12 Dec 2026)

**All four features were found implemented and are now verified end to end.** Batches 1–4 are untouched; no Batch 6 work was started.

**Files:** `server/config.js` (`MIN_WINDOW_MS`, `RISK_RE`, `riskReason`, `deadlineFor`), `server/notify.js` (outbox writer + optional `NOTIFY_WEBHOOK_URL` POST with 3s timeout, failure never fatal), `server/db.js` (migration v5: `complaints.deadline_reason` column + `notifications` table, `insertNotification`/`getNotifications`/`countNotifications`), `server/escalation.js` (writes an escalation notification on every level jump), `server/routes/api.js` (deadlines at create and reopen now go through `deadlineFor`), `server/routes/extra.js` (`GET /api/officer/notifications` level-scoped, `GET /api/accountability` public, `GET /api/officer/export.csv` bearer-token-only with `csvCell` formula-injection escaping).

**Risk-based deadlines:** sensitive places (school, hospital, college, clinic, junction, main road — matched in the location OR the original text) halve the severity window, floored at 6h; HIGH severity with 3+ supporting neighbours also halves. The stored `deadline_reason` explains why. Applied at create and recomputed on reopen; escalation keeps its own deadline math.

**Notifications outbox:** every ack (sms→resident), resolve (email→resident), reopen (→current level) and escalation (→new level) writes a simulated=1 row; officers read the outbox level-scoped (admin sees all). With `NOTIFY_WEBHOOK_URL` set the same payload is POSTed to the webhook; an unreachable webhook is logged and never breaks the API (verified by filing against a server pointed at a closed port — still 201).

**Accountability analytics:** public `GET /api/accountability` returns per-level and per-area metrics (handled, avgAckHours, avgResolveHours, overdueRate, reopenRate, confirmedFixedRate), each with `n` so the UI can show how much data backs a rate. Also embedded in `/api/analytics` as `accountability`.

**CSV export:** `GET /api/officer/export.csv`, bearer-token auth only (no auth → 401; the legacy PIN is rejected in production, verified against a production-mode server without `LEGACY_PIN`). Contains a BOM, `\r\n` line endings, and columns for deadline, deadline_reason, reopen_count and the original text. Formula-injection safe: a leading `= + - @ CR TAB` is prefixed with `'`; values containing quotes/commas/newlines are quoted with inner quotes doubled.

**Fixed this session:** the export was missing the `original_text` column, so an `@SUM(...)` payload in the report text never reached the CSV — added as the last column. Two test bugs fixed (a quoted-CSV cell is `""`-doubled, so the test's needle was wrong; the PIN-rejection check now boots its own production-mode server, matching how the Batch 4 suite proves it).

**Tests:** `scripts/batch5-test.mjs` (49 checks, in `npm run test:all`) — deadline unit tests (base windows, school/hospital/junction/main-road halving with stored reasons, the 6h floor, 3-neighbour crowd halving and its reason, `riskReason` over the original text, no-risk → null); school-adjacent HIGH gets a 12h deadline with reason at create; plain HIGH keeps 24h; reopen resets to a fresh window and keeps the reason (clinic case: 48h→24h); ack/resolve/reopen/escalation all land in the outbox with the right channel and recipient; outbox scoping for non-admins; unreachable-webhook resilience; accountability shape and sum checks; CSV header/auth/formula-injection/quote-escaping checks.

**Test runs (12 Dec 2026):** `npm run test:all` — ALL SUITES PASSED, 325 checks, 0 failures (extractor 32, offscript 61/61 phrases, held-out 29/30 — the known Mount Road/Thousand Lights miss, unchanged, commands 62, handsfree-sim 26, smoke 19, P0 11, P2 40, P3 29, batch3 29, officer-auth 37, batch5 49, queue 22). `npm run typecheck` 0 errors. `npm run lint` 0 errors, 3 warnings (2 pre-existing react-refresh/fast-refresh, 1 react-hooks/exhaustive-deps in App.tsx). Production build succeeded (index-DdaiInTb.js, 260 kB, gzip 79 kB).

**Remaining limitations (do not overstate):**
- Notifications are simulated rows in an outbox; nothing is actually sent to a resident's phone or inbox. The webhook path fires only when `NOTIFY_WEBHOOK_URL` is set and was tested only against a dead port (never-breaks guarantee), not against a real receiver.
- Accountability numbers come from demo/sample data plus test filings; there is no real-user dataset yet. Small-n rates are directional by design (the response says so itself).
- CSV export is tested at the API level only; no spreadsheet application has actually opened the file (Excel/LibreOffice behaviour with the BOM and apostrophe prefix is per spec, not observed).
- No browser pass was done for Batch 5: the outbox, accountability panel and CSV button are not yet surfaced in the React UI at all — they are API-only. Frontend wiring remains follow-up work, as does the Batch 3/4 manual Chrome pass.
- Risk matching is a small English word list; Tamil location text or risk words are not matched (no Tamil risk vocabulary).
