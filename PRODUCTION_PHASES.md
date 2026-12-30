# HealthHome Cares — Backend Production Phases

> **Purpose:** Turn the implemented API into production-ready integrations for website, Flutter app, and SuperAdmin.  
> **Baseline:** Core Phases 0–6 are implemented and tested (auth, catalog, bookings, mock pay, clinical, applications, reviews, notifications).  
> **Domain contract:** See `README.md` for full API/domain rules. This file is the **execution roadmap** for live providers.  
> **Workflow:** Finish one phase → test it completely → only then start the next phase.

---

## Locked product decisions

| Decision | Rule |
|----------|------|
| Doctor on Call | In-app call only (Agora). **Never** expose or dial the doctor’s personal mobile. |
| Video consult | In-app Agora video (+ audio). |
| Live tracking map | Clients use **Google Maps SDK**; backend stores/serves lat/lng only. |
| Payments | Real Indian PG after mock. Prefer **PhonePe** if product commits; keep provider abstraction (`mock` → `phonepe` / `razorpay`). |
| Doctor on Call ≠ PSTN | No SIM/telecom bridge in v1. No `tel:` to professional numbers in patient APIs. |
| Cancel ≠ refund | Unchanged. |
| Clients | `wesbite_frontend`, `app_Frontend`, `SuperAdmin` share this API. |

After backend phases below, remaining work outside this repo plan is mainly: **real `.env` secrets**, **frontend SDK wiring** (Agora / Maps / PhonePe), and **sandbox→prod cutover**.

---

## Status of foundation (already done)

| Phase | Scope | Status |
|-------|--------|--------|
| 0 | Foundation, health/ready, JobLock, Docker, OpenAPI stub | Done |
| 1 | Auth, RBAC, public catalog + professional profile | Done |
| 2 | Bookings, slot lock, TTL, mock payments, cart/orders, assignment | Done |
| 3 | Family ACL, medical records, prescriptions, diagnostics, **video stub** | Done |
| 4 | Professional applications + portal (approved + active) | Done |
| 5 | Reviews, refunds, admin catalog, audit | Done |
| 6 | Notification queue, jobs, Sentry hook | Done |
| **A** | Call contract + no professional phone on public APIs | **Done** |
| **B** | Agora RTC token builder (`agora-token`); live when env set | **Done** |
| **C** | Live location POST/GET/history on bookings | **Done** |
| **D** | Payment provider hooks (mock / PhonePe / Razorpay) | **Done** |
| **E** | Email/SMS/push delivery hooks on notification drain | **Done** |
| **F** | Storage upload URLs + Sentry capture hook | **Done** |

**Known stubs to replace in production phases**

- `POST /api/v1/video/sessions` → random stub token; **video mode only**
- Payments → `provider: mock` only
- `GET /api/v1/bookings/:id/track` → status timeline only (no GPS)
- Notifications drain → mock “sent” (no SMS/email/FCM yet)
- Professional phone must stay off patient-facing payloads (enforce in production privacy phase)

---

## Production Phase A — Privacy & call contracts (no vendor keys required)

**Goal:** Freeze API shapes so Doctor on Call / video never leak personal numbers.

### Deliverables

1. Document and enforce: patient/professional list/detail DTOs **omit** professional personal phone (or mask).  
2. Extend call session contract:
   - `POST /api/v1/calls/sessions` (or evolve `/video/sessions`)
   - Send `{ bookingId }`. The API resolves `video` to a video session and `on_call` to an audio session. The optional `callType` remains available for older clients.
   - Auth: booking account holder **or** assigned professional only  
3. Response (no phone fields):

```json
{
  "success": true,
  "data": {
    "bookingId": "...",
    "callType": "audio",
    "provider": "agora",
    "appId": "...",
    "sessionId": "...",
    "channel": "hh-call-<bookingId>-<roomId>",
    "token": "...",
    "uid": 12345,
    "expiresInSeconds": 120
  }
}
```

4. OpenAPI updated; Vitest for: on_call allowed, video allowed, wrong user 403, phone absent from professional public DTO.  
5. Use the returned channel as supplied. Reassignment and rescheduling retire the previous channel. An explicit hangup ends the consultation. Completion and cancellation close the room for both participants.
6. `GET /calls/sessions/:id?watch=1` waits up to four seconds for the local API instance to signal closure. Repeat the request to recheck the booking across instances. Without `watch` the endpoint returns immediately.

### Gate

Tests green + OpenAPI frozen for calls. **Do not** start Phase B until this contract is agreed.

---

## Production Phase B — Agora RTC tokens (real provider)

**Goal:** Replace stub with production Agora token generation.

### Deliverables

1. Env (Zod-validated):

| Variable | Required in prod |
|----------|------------------|
| `AGORA_APP_ID` | Yes |
| `AGORA_APP_CERTIFICATE` | Yes |
| `AGORA_TOKEN_TTL_SECONDS` | Optional. The call service caps issued tokens at 120 seconds. |
| `AGORA_ENABLED` | No (default true when secrets present) |

2. Service: build channel name, numeric uid, RTC token (official Agora algorithm / maintained package).  
3. Fail fast in production if Agora enabled but secrets missing.  
4. Dev/test: if secrets absent, return clear `AGORA_NOT_CONFIGURED` (or deterministic test double only when `NODE_ENV=test`).  
5. Integration tests with mocked token signer.  
6. README env section updated with Agora vars + where to get App ID/certificate.

### Gate

Token endpoint works with sandbox Agora credentials (manual smoke) + automated tests for authz and modes.

### Frontend (after this phase)

Website + Flutter: Agora SDK join using backend `appId` / `channel` / `token` / `uid`. No doctor phone UI.

---

## Production Phase C — Live location for Maps tracking

**Goal:** Backend supports live tracking; Google Maps stays on clients.

### Deliverables

1. Model `BookingLocation` (or embedded last location on booking):

| Field | Notes |
|-------|--------|
| bookingId | ref |
| accountUserId | patient account (denormalized) |
| professionalId | catalog/public id |
| assignmentId | Current assignment. Direct bookings can have no assignment record. |
| lat, lng | numbers |
| accuracyMeters? | optional |
| recordedAt | server or client timestamp |
| source | `professional_app` |

2. APIs:

| Method | Path | Who | Purpose |
|--------|------|-----|---------|
| POST | `/api/v1/bookings/:id/location` | Assigned professional | Append a point. Send the assignment ID with the coordinates. |
| GET | `/api/v1/bookings/:id/location` | Patient owner, assigned pro, admin | Latest point |
| GET | `/api/v1/bookings/:id/location/history` | Same | Optional last N points |
| GET | `/api/v1/bookings/:id/location/live` | Same | Booking status, assignment ID, professional ID, sharing eligibility, history limit and newest points first |

   On the first live request, omit `after`. On subsequent requests pass the latest
   `recordedAt` as `after` and the current `assignmentId`. Use `checkOnly=true`
   for an eligibility check without location data. Clear the local route when the
   assignment changes or sharing is no longer allowed. Stop polling when the booking
   leaves Upcoming or Active. The legacy latest and history endpoints return 409
   when tracking has ended.

   Authenticated tracking requests share a limit of 60 per minute per account on
   each API instance. `LOCATION_HISTORY_LIMIT` defaults to 50 and responses are
   capped at 200 points. Existing points without an assignment ID are excluded
   from assigned visits. A fresh GPS update starts the new route.

3. Rules:
   - Only when booking status ∈ `Upcoming` | `Active` (product may tighten).  
   - Only assigned professional may POST.  
   - Patient never receives professional phone; only coords + ETA label if you add it later.  
4. Keep existing `GET /bookings/:id/track` as **status timeline** (orthogonal to GPS).  
5. Env (optional backend): none required for Maps. Document that **Maps API keys are client-only**.  
6. Tests: unauthorized POST 403; patient GET ok; history capped.

### Gate

Location APIs green. Clients can render Google Maps from `lat`/`lng`.

---

## Production Phase D — Real payments (PhonePe / Razorpay)

**Goal:** Replace mock money movement with verified provider webhooks.

### Deliverables

1. Extend `Payment.provider`: `mock` | `phonepe` | `razorpay` | `stripe`.  
2. Env for chosen PG (example PhonePe):

| Variable | Purpose |
|----------|---------|
| `PAYMENT_PROVIDER` | `mock` \| `phonepe` \| `razorpay` |
| `PHONEPE_MERCHANT_ID` | Merchant |
| `PHONEPE_SALT_KEY` / `PHONEPE_SALT_INDEX` | Sign/verify |
| `PHONEPE_CLIENT_ID` / `PHONEPE_CLIENT_SECRET` | If OAuth-style APIs |
| `PHONEPE_BASE_URL` | Sandbox vs prod |
| `PAYMENT_WEBHOOK_SECRET` | If separate |
| `PAYMENT_CALLBACK_URL` | Public HTTPS webhook |

(If Razorpay chosen instead: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.)

3. `POST /payments/intent` → create real provider order; return client payload for SDK.  
4. `POST /payments/webhook` → verify signature; idempotent by `providerEventId`; transition booking/order like mock confirm.  
5. Keep mock path when `PAYMENT_PROVIDER=mock` for local/CI.  
6. Refunds call provider API when not mock; keep admin authorize flow.  
7. Tests: signature fail 401; duplicate webhook safe; late pay after expiry still does not revive booking.

### Gate

Sandbox payment success + webhook → booking `Upcoming` in staging.

### Frontend (after this phase)

Checkout SDK for PhonePe/Razorpay; stop using demo_paid-only path in production builds.

---

## Production Phase E — Notifications that actually deliver

**Goal:** OTP / booking / call alerts leave the mock drain.

### Deliverables

1. Email provider (SES/SendGrid) for reset + booking confirm.  
2. SMS provider (MSG91/Twilio) for OTP when enabled.  
3. Push (FCM) for app — booking assigned, call ringing (optional).  
4. Env templates for each provider; preference + mute rules already exist — keep them.  
5. Never put PHI in SMS/email subjects where avoidable.

### Gate

Staging: password reset email received; optional SMS OTP; notification `deliveryStatus=sent` from real provider.

---

## Production Phase F — Uploads, secrets, observability, harden

**Goal:** Production ops bar.

### Deliverables

1. Private object storage (S3/R2) + signed URLs for application docs & lab reports.  
2. Sentry SDK wired (`SENTRY_DSN`) with `requestId`.  
3. Rate limits / CORS / cookie flags verified for staging+prod.  
4. Professional PII audit: grep/tests that patient catalog & call APIs never return raw professional phone.  
5. Backup/restore runbook pointer (Atlas).  
6. Load/index review on booking slotKey, location writes, payment webhooks.  
7. Final OpenAPI version bump; freeze for client integration.

### Gate

Security checklist signed; staging soak; then prod keys.

---

## Phase order & gates (summary)

```text
A  Privacy + call API contract
B  Agora real tokens
C  Live location APIs (Maps on clients)
D  Real payments (PhonePe/Razorpay)
E  Real email/SMS/push
F  Storage + Sentry + harden
```

| Rule | |
|------|--|
| Do not start B until A tests pass | Call modes + no phone leak |
| Do not start D until mock booking/pay regression still green | Money safety |
| Do not point production frontends at API until B+D sandbox OK | Avoid half-live money/calls |
| C can parallelize after A | Independent of Agora |
| E can parallelize after A | Independent of Maps |

---

## Env checklist (fill when vendors are ready)

Copy into `.env` / secrets manager; document in `.env.example` as phases land.

```bash
# --- Agora (Phase B) ---
AGORA_APP_ID=
AGORA_APP_CERTIFICATE=
AGORA_TOKEN_TTL_SECONDS=3600

# --- Payments (Phase D) — pick one real provider ---
PAYMENT_PROVIDER=mock
# PHONEPE_MERCHANT_ID=
# PHONEPE_SALT_KEY=
# PHONEPE_SALT_INDEX=
# PHONEPE_BASE_URL=
# RAZORPAY_KEY_ID=
# RAZORPAY_KEY_SECRET=
# RAZORPAY_WEBHOOK_SECRET=

# --- Email / SMS / Push (Phase E) ---
# SMTP_URL= or SENDGRID_API_KEY=
# SMS_PROVIDER= MSG91_AUTH_KEY=
# FCM_SERVER_KEY= or GOOGLE_APPLICATION_CREDENTIALS=

# --- Storage + Sentry (Phase F) ---
# S3_BUCKET= S3_ACCESS_KEY= S3_SECRET_KEY= S3_REGION= S3_ENDPOINT=
# SENTRY_DSN=

# Google Maps keys are CLIENT-SIDE only (website/app). Not required in API .env.
```

---

## What is left after these backend phases

1. Put real secrets in env (this checklist).  
2. Integrate **frontend APIs + SDKs**:
   - Agora join (web + Flutter)  
   - Google Maps marker from `GET .../location`  
   - PhonePe/Razorpay checkout  
3. Point `VITE_API_BASE_URL` / Flutter `API_BASE_URL` at staging, then production.  
4. SuperAdmin uses live admin routes (already designed in Phases 4–5).

---

## Testing expectations per phase

| Phase | Must cover |
|-------|------------|
| A | on_call + video session authz; phone omitted |
| B | Token shape; missing secrets behavior; expiry |
| C | POST/GET location ACL; rate limit smoke |
| D | Webhook verify; idempotency; expiry rules |
| E | Preference skip; provider failure → failed/retry |
| F | Signed URL auth; Sentry smoke; PII tests |

Run: `npm run typecheck` && `npm test` after every phase before merging onward.

---

## Related docs

- Full domain & API contract: `README.md`  
- Local run: `npm run dev`, `npm run seed:force`, docs at `/api/v1/docs`
