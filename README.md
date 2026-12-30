# HealthHome Cares — Backend Production Specification

> **Status:** Core API Phases 0–6 implemented. Live provider work is phased in **[`PRODUCTION_PHASES.md`](./PRODUCTION_PHASES.md)** (Agora calls, live location, PhonePe/Razorpay, notifications, harden).  
> **Product name:** HealthHome Cares  
> **Architecture:** Modular monolith · Node.js · Express · TypeScript · MongoDB (Mongoose) · Zod  
> **Clients that share this API:**
>
> | Client | Folder | Role |
> |--------|--------|------|
> | Patient mobile | `app_Frontend/` | Flutter |
> | Patient + professional website | `wesbite_frontend/` | React |
> | Operations console | `SuperAdmin/` | React admin |

This README is the **single source of truth** for a production HealthHome Cares API. Implement against these contracts. Do not invent parallel shapes on any client. Until the API ships, clients keep mock / browser stores; field names and statuses below must still match what those UIs already use.

**Implementation labels used below**

| Label | Meaning |
|-------|---------|
| **Contract** | Must match existing frontend / docs naming |
| **Planned** | Required for production v1; not in client mocks yet |
| **Future** | Documented for readiness; not required to launch v1 |
| **OPEN PRODUCT DECISION** | Business policy not signed off — do not invent values |

---

## 1. Product context

### 1.1 Patient experience (`wesbite_frontend` + `app_Frontend`) — Contract

- Guest may browse home, services, doctors (list + **doctor profile**), nursing, physio, diagnostics, caregiver / elder care, equipment, search, About, Help, Careers, Refund Policy.
- Login is required for payment, bookings list / cancel / track, messages, notifications, profile, health records, and video-call join.
- Care verticals: nursing, doctor home visit, **Doctor on Call** (request only — never a live phone bridge), video consult, clinic visit, physiotherapy, diagnostics / lab collection, caregiver, medical equipment rent / buy.
- Doctor modes: `on_call` · `video` · `home_visit` · `clinic_visit`. Visit length starter: **15 minutes**.
- Home-visit areas (Delhi NCR): East Delhi, West Delhi, North Delhi, South Delhi, Noida, Greater Noida, Ghaziabad.
- Equipment: catalog → detail → cart → checkout → payment → order detail (device orders ≠ care bookings).
- Demo checkout does not capture money. Production starts with mock payments, then a real provider.
- Cancelling a booking is **not** the same as refunding a payment.

### 1.2 Professional join + portal (`/join`, `/professional/*`) — Contract

- Join roles: **doctor**, **nurse**, **physiotherapist** (caregiver is a patient service, not a join role).
- Wizard: personal → qualifications → registration → practice & services → documents → declarations.
- Website uses React Hook Form + Zod; clients may compress photos/PDFs before upload. The API still validates MIME, size, and malware policy.
- `ApplicationStatus` and `OperationalState` are different enums (§7).
- Professionals use the same website/app after approval. Do not build a separate professional product.
- Assignment model (`acceptance` vs `platform`) is configurable — see §10 and open decisions.

### 1.3 SuperAdmin (`SuperAdmin/`) — Contract

- Applications review, professionals / operational controls, patients, users, bookings, equipment, care editors, demo vs confirmed pricing (`priceStatus`).
- Relationships by **stable ids**, never by guessing name / email / specialty.
- Restrict / suspend prefer changing `OperationalState` while keeping application `approved`.
- Admin auth is a real server gate in production. Admin routes are not linked from patient chrome.

### 1.4 Brand & honesty — Contract

- Brand: **HealthHome Cares**, primary `#2457C5`, slate neutrals.
- Placeholder emails (e.g. `active@healthhome.care`) are **not provided** contacts.
- Catalog professionals without `professionalId` stay unlinked until an approved account is attached.
- Do not invent commission rates, payout schedules, salaries, written review seed text, or open jobs.

### 1.5 Architecture constraints (launch)

1. Keep Node + Express + TypeScript + MongoDB + Mongoose + Zod.
2. Remain a **modular monolith**.
3. **Do not** introduce Redis, BullMQ, Kafka, RabbitMQ, or microservices for v1.
4. Prefer simple MongoDB-backed jobs and cron processes (§16).
5. Prefer maintainable solutions for a small team over unnecessary infrastructure.
6. If an improvement conflicts with a frontend contract, **document the conflict** (§30) — do not silently change the contract.

---

## 2. Goals

1. One REST API for patient, professional, and SuperAdmin clients.
2. Same guest vs auth rules as the aligned UIs.
3. Production defaults: validated env, structured errors, request IDs, logging, health/ready probes, rate limits, CORS allowlists, hashed refresh tokens.
4. Reliable booking holds, assignment, payments, and refunds with clear status separation.
5. Healthcare privacy: family permissions, medical-record ACL, audit of sensitive access.
6. Ship in phased roadmap (§27) without forking DTOs per client.

### Non-goals (v1)

- Real-time video SFU (book + join-token stub only)
- Live Doctor on Call telephony
- Automated KYC / government ID verification (human review + status fields first)
- GraphQL
- Inventing commission, tax, payout, refund fee, or clinical protocols without product / legal sign-off
- Exactly-once job processing claims without a dedicated queue (document limits instead)

---

## 3. Stack

| Layer | Choice | Notes |
|-------|--------|--------|
| Runtime | Node.js 20 LTS+ | Pin in `.nvmrc` / `engines` |
| Framework | Express | REST, JSON |
| Language | TypeScript (strict) | Thin controllers; services hold rules |
| DB | MongoDB 7+ / Mongoose 8 | Atlas; **replica set required** staging/prod for transactions |
| Auth | JWT access + hashed refresh | Bearer; optional httpOnly cookie for website |
| Validation | Zod | Env + every request body / query / params |
| Uploads | Multer + private object storage | Re-validate after client compression |
| Security | helmet, cors, rate-limit, hpp, mongo-sanitize | |
| Logging | pino | JSON in staging/prod; never log secrets or clinical payloads |
| Errors (Future/Planned) | Sentry | Correlate with `requestId` |
| Docs | OpenAPI 3 + Swagger UI | **Authoritative** contract at `/api/docs` |
| Tests | Vitest/Jest + Supertest | Concurrent booking + privacy tests required |
| Jobs | MongoDB job collection + process cron | No Redis/BullMQ in v1 |
| Process | Docker + container/PM2 | Graceful shutdown |

---

## 4. Target repository layout

```text
backend/
├── README.md
├── package.json
├── tsconfig.json
├── .env.example
├── Dockerfile
├── docker-compose.yml
├── src/
│   ├── server.ts
│   ├── app.ts
│   ├── config/                 env, db, logger
│   ├── modules/
│   │   ├── auth/
│   │   ├── users/              account, addresses, family profiles
│   │   ├── catalog/
│   │   ├── bookings/
│   │   ├── assignment/         professional matching & history
│   │   ├── payments/           payments + refunds
│   │   ├── equipment/
│   │   ├── cart/
│   │   ├── medical-records/
│   │   ├── prescriptions/
│   │   ├── diagnostics/
│   │   ├── reviews/
│   │   ├── applications/       professional join
│   │   ├── professionals/      portal + ops
│   │   ├── messages/
│   │   ├── notifications/
│   │   ├── jobs/               Mongo-backed scheduled work
│   │   ├── admin/
│   │   └── health/
│   ├── middlewares/
│   ├── utils/
│   └── docs/                   OpenAPI assembly
└── tests/
```

**Rule:** Controllers thin. Business logic in services. Persistence in models/repositories. No raw Mongo in route handlers. Avoid duplicate modules for the same concern.

---

## 5. Environments & configuration

### 5.1 Variable themes

| Theme | Purpose |
|-------|---------|
| `NODE_ENV`, `PORT`, `API_PREFIX` | Boot (`/api/v1`) |
| `MONGODB_URI` | Database (replica set URI in staging/prod) |
| `JWT_ACCESS_*`, `JWT_REFRESH_*`, `BCRYPT_ROUNDS` | Auth |
| `CORS_ORIGINS` / website / admin origins | Browser clients |
| `BOOKING_RESERVATION_TTL_MINUTES` | Unpaid hold (default 15) |
| `ASSIGNMENT_TIMEOUT_MINUTES` | OPEN until product signs off; config placeholder only |
| `RATE_LIMIT_*`, `AUTH_RATE_LIMIT_*` | Abuse control |
| Object storage + upload limits | Documents, reports, equipment images |
| SMTP / SMS / push provider secrets | Notifications (phased) |
| Payment provider + webhook secret | Mock first; Razorpay/Stripe later |
| `SENTRY_DSN` | Error tracking (Planned) |
| `LOG_LEVEL` | Observability |
| `JOB_LOCK_TTL_MS` | Multi-instance job locking |

Validate required env with Zod at boot. Fail fast in production if secrets are missing or too short.

### 5.2 Environment behaviour

| Env | Mongo | Logs | CORS | Secure cookies |
|-----|-------|------|------|----------------|
| development | local or Atlas | pretty | localhost allowlist | false |
| staging | Atlas replica set | JSON | staging only | true |
| production | Atlas replica set | JSON | production only | true |

Local API: `http://localhost:4000/api/v1`. Website `5173` and SuperAdmin Vite origin must both be on the CORS allowlist.

---

## 6. Access rules — Contract

| Capability | Guest | Patient | Professional | SuperAdmin |
|------------|-------|---------|--------------|------------|
| Browse catalog / doctor profiles / marketing | Yes | Yes | Yes* | Yes* |
| Create care booking hold | Prefer after login | Yes | — | Ops create only if product allows |
| Pay / confirm booking or equipment order | No | Yes | — | No live charge from admin UI |
| Bookings list / cancel / track | No | Own account’s bookings | Assigned / accepted only | All (ops) |
| Family profiles CRUD | No | Account owner | — | Ops |
| Medical records / prescriptions / reports | No | Per family permission + ownership | Active care relationship only | Restricted + audited |
| Messages / notifications / profile | No | Own | Own | Support tools |
| Join application | OTP later | Linked | Own | Review |
| Professional portal | No | No | `approved` + `active` | No impersonation in v1 |
| Assign / reassign / refund / moderate | No | No | Accept/reject only if model allows | Yes |

\* Browsing public pages as a browser ≠ elevated API rights.

Middleware: `optionalAuth` · `authenticate` · `authorize(role)` · resource ownership · professional operational checks · family/medical ACL helpers.

---

## 7. Status domains (never collapse)

| Domain | Values | Belongs to |
|--------|--------|------------|
| `ApplicationStatus` | `draft` · `submitted` · `under_review` · `more_info_required` · `approved` · `rejected` | Join application — **Contract** |
| `OperationalState` | `active` · `reverification_required` · `credentials_expired` · `temporarily_restricted` · `suspended` · `approval_revoked` | Professional account after approval — **Contract** |
| `BookingStatus` | `Draft` · `PendingPayment` · `Upcoming` · `Active` · `Completed` · `Cancelled` · `Expired` | Care booking — **Contract** |
| `AssignmentStatus` | `unassigned` · `requested` · `accepted` · `assigned` · `rejected_by_pro` · `expired` · `reassigned` · `cancelled` | Assignment engine — **Contract/Planned** (aligned with professional registration docs) |
| `Payment.status` | `created` · `paid` · `failed` · `refunded` | Patient → platform — **Contract** |
| `Refund.status` | `requested` · `authorized` · `processing` · `succeeded` · `failed` · `cancelled` | Refund entity — **Planned** |
| Earnings line | `accrued` · `pending_settlement` · `available` · `paid_out` · `reversed` | Professional ledger — **Proposed** |
| Payout status | `pending` · `processing` · `paid` · `failed` · `reversed` | Bank transfer — **Proposed** |
| Equipment order status | Align with website order screens | Device commerce — **Contract** |
| `priceStatus` | `demo` · `confirmed` | Catalog — **Contract** |
| Review moderation | `pending` · `published` · `hidden` · `rejected` | Reviews — **Planned** |
| Notification delivery | `queued` · `sent` · `failed` · `skipped` | Notifications — **Planned** |
| Diagnostic sample | `scheduled` · `collected` · `in_lab` · `reported` · `cancelled` | Diagnostics — **Planned** |

**Hard rules**

1. Bookings for professionals only when `ApplicationStatus=approved` **and** `OperationalState=active`.
2. Restrict/suspend change `OperationalState`; do not rewrite application to `rejected`.
3. `more_info_required` is registration-only — never an operational state.
4. `paid` payment ≠ completed payout ≠ successful refund.
5. Booking cancel ≠ automatic refund.
6. Confirmed bookings keep price / professional / patient snapshots.
7. `AssignmentStatus` is orthogonal to `BookingStatus`.

---

## 8. Domain model (MongoDB)

Use `ObjectId` refs. Soft-delete with `deletedAt` where needed. Money in integer **paise**; display ₹ on clients. Timestamps on all collections. Prefer `createdAt` / `updatedAt` via Mongoose.

### 8.1 Identity & family

**User** — email (unique, lowercase), phone, passwordHash, role (`patient` | `professional` | `admin`), city, verification flags. Prefer separate **RefreshToken** collection: tokenHash, expiresAt, userAgent, ip, revokedAt.

**PatientProfile** (family member / care recipient) — **Contract** path remains `/users/me/patients`.

| Field | Notes |
|-------|--------|
| `accountUserId` | Owning patient login account |
| `name`, `relation`, `age?`, `gender?`, `notes?` | Existing client fields |
| `isDefault` | Default booking subject |
| `isAccountHolder` | True for the primary profile representing the logged-in user |
| `dateOfBirth?` | Planned |
| `deletedAt` | Soft delete |

**FamilyAccessGrant** — **Planned** (does not replace PatientProfile)

| Field | Notes |
|-------|--------|
| `accountUserId` | Grantor account |
| `subjectProfileId` | PatientProfile whose data is governed |
| `granteeUserId?` | Another HealthHome user if cross-account access is ever allowed |
| `permissions[]` | `book` · `view_bookings` · `view_records` · `view_prescriptions` · `view_reports` · `manage_profile` |
| `consentVersion`, `consentedAt`, `revokedAt?` | Consent trail |
| `grantedByUserId` | Who granted |

**Rule:** Sharing an account or listing someone as a family member does **not** automatically grant unrestricted medical-record access. Booking-on-behalf may be allowed for profiles under the account while clinical record read requires explicit permission (or the account-holder self profile). See §9.

**Address** — label Home/Work/Other; line1; city/state/pincode; optional geo; Delhi NCR area tag; `isDefault`.

**Indexes:** `{ accountUserId: 1, deletedAt: 1 }` on PatientProfile; `{ subjectProfileId: 1, revokedAt: 1 }` and `{ accountUserId: 1 }` on FamilyAccessGrant.

### 8.2 Catalog

- **CatalogItem** — kinds: nursing | doctor_home | video_consult | clinic_visit | on_call | physiotherapy | diagnostics | caregiver | equipment; slug; price; `priceUnit`; `priceStatus`; image; active; sort.
- **Professional** (public card) — role; specialty; qualifications; fees by mode; `rating` + `reviewCount` only (no invented review text); experience; availability windows; home-visit areas; clinic address; `isAvailable`; optional `accountUserId` / `applicationId`.
- **EquipmentProduct** — rent ladders hour / 12h / 24h; buy; deposit; add-ons; stock; publish; images. Client cart line id: `` `${productId}:${duration}` `` — preserve.

Seed parity: website `src/data/*`, Flutter mocks, SuperAdmin starters. Older seeds may say Bangalore; current website home coverage is Delhi NCR — document coexistence, do not silently merge.

For a development database, `npm run seed:demo` adds one clearly named sample patient, two care bookings, an equipment rental, mock paid payments, and three `SAMPLE-` invoices. It is repeatable and leaves other records untouched. These sample payments do not collect money. Sign in to the patient website using `sample.patient@healthhome.example` and `SamplePatient!2026` to view the sample bookings. SuperAdmin shows the invoices under Finance → Invoices, where they can be viewed and printed. The sample amounts appear in finance totals until removed from the development database.

### Private live call test

An operator can run `node dist/scripts/createCallDemo.js --create` after building the API. Each invocation creates a new private pair of accounts and two zero-price bookings in the configured MongoDB database. The transaction requires a replica set. Use the generated private file in the operator's home folder for the login URLs and credentials. Keep it out of source control and delete it after testing.

Open the two links in separate browsers, sign in and choose the same call on both. Only these test bookings allow repeated sessions for seven days. Each hangup closes its room. After expiry the accounts cannot sign in or refresh, and call access stops. The demo doctor stays outside the public catalog. The script does not process payments or create invoices. Calls use the configured Agora project.

### 8.3 Availability, bookings, assignment

**AvailabilitySlot** / deterministic `slotKey`:  
`kind:professionalId|none:YYYY-MM-DD:HH:mm-HH:mm`

**Booking** — accountUserId; patientProfileId; kind; status; addressId; snapshots (title, professionalName, pricePaise, currency); schedule; slotKey; mode (`home` | `video` | `clinic` | `on_call` | `lab` | `delivery`); paymentId?; reservationExpiresAt?; cancelReason?; timeline[]; currentAssignmentId?.

**Indexes:** `{ accountUserId: 1, status: 1, scheduledDate: -1 }`; unique partial on `{ slotKey: 1 }` where status ∈ { PendingPayment, Upcoming, Active }; `{ status: 1, reservationExpiresAt: 1 }`; `{ patientProfileId: 1, scheduledDate: -1 }`.

**Assignment** (§10) — separate collection; never overload BookingStatus.

### 8.4 Payments, refunds, equipment

**Payment** — accountUserId; targetType (`booking` | `equipment_order`); targetId; amountPaise; currency `INR`; provider (`mock` | `razorpay` | `stripe`); status; providerOrderId?; providerPaymentId?; idempotencyKey; statusHistory[]; raw? (provider payload, access-restricted).

**Refund** — paymentId; targetType/targetId; amountPaise; reason; requestedBy; authorizedBy?; providerRefundId?; status; statusHistory[]; failureReason?.

**EquipmentOrder** — line snapshots; deposit; totals; address; status history; paymentId?. Distinct from care Booking.

### 8.5 Medical records, prescriptions, diagnostics — Planned

See §§12–13. Core collections: `MedicalRecord`, `MedicalRecordAccessLog`, `Prescription`, `DiagnosticOrder` / report metadata. Ownership always via `accountUserId` + `patientProfileId`.

### 8.6 Reviews — Planned

**Review** — bookingId (unique); accountUserId; professionalId; rating 1–5; comment? (optional; never seed fake text); moderationStatus; reportedAt?. Aggregate `rating` / `reviewCount` on Professional only from `published` reviews.

### 8.7 Professional applications & portal — Contract

**ProfessionalApplication** — role; ApplicationStatus; step payload; moreInfoRequests[]; timestamps.  
**ProfessionalDocument** — key; storage; MIME; originalBytes; storedBytes; verification status.  
Sensitive IDs/PAN/bank: encrypted or tightly ACL’d; lists show last four; full reveal audited.

Portal: User ↔ approved application ↔ public Professional; OperationalState; services; availability; fee proposals (approval policy OPEN); earnings/payouts proposed until commission signed off.

### 8.8 Notifications, jobs, audit

**Notification** — userId; channel; templateKey; title; body; data; readAt?; deliveryStatus; attempts; lastError?.  
**NotificationPreference** — per user/channel/event.  
**JobRun** / **JobLock** — jobName; payload hash; status; lockedUntil; attempts; lastError (§16).  
**AuditLog** — actorUserId; actorRole; action; entityType/id; before/after summary; requestId; ip?; createdAt. Required for approve/reject/ask-more/restrict/publish/refund/medical access.

---

## 9. Family member management & permissions — Planned (preserve PatientProfile APIs)

### 9.1 Concepts

| Concept | Meaning |
|---------|---------|
| Primary account | `User` with role patient |
| Primary profile | `PatientProfile` with `isAccountHolder=true` |
| Family profiles | Other `PatientProfile` rows under `accountUserId` |
| Booking on behalf | Create booking with `patientProfileId` under the account |
| Clinical access | Controlled by `FamilyAccessGrant.permissions` + self access |

### 9.2 Rules

1. Preserve existing CRUD at `/users/me/patients` for name/relation/default — **Contract**.
2. Account holder may manage profiles under their account (create/update/soft-delete) subject to product rules.
3. Booking on behalf of a listed family profile is allowed for the account holder by default (**OPEN**: whether minors require extra consent flags).
4. Viewing medical records, prescriptions, or diagnostic reports for a family profile requires:
   - the subject is the account-holder self profile, **or**
   - an active `FamilyAccessGrant` including the needed permission, **or**
   - SuperAdmin with audited break-glass (Planned policy).
5. Professionals access clinical data only with an authorized care relationship (active/assigned booking or completed visit window — **OPEN** exact window).
6. Revoking a grant sets `revokedAt`; subsequent reads fail authorization.
7. Never return another profile’s clinical fields inside ordinary user or booking list payloads.

### 9.3 APIs (additive)

| Method | Path | Purpose |
|--------|------|---------|
| Existing CRUD | `/users/me/patients` | Preserve |
| GET/PUT | `/users/me/patients/:id/access` | List/update grants for a profile — Planned |
| POST | `/users/me/patients/:id/access/revoke` | Revoke grant — Planned |

---

## 10. Professional assignment engine — Planned

Dedicated module: `assignment`. Configurable strategy via `assignmentModel: 'acceptance' | 'platform'` (**OPEN PRODUCT DECISION**, same as professional registration docs).

### 10.1 Matching inputs

- Service kind / mode  
- Required specialization  
- `OperationalState=active` and application approved  
- Coverage area (Delhi NCR / home-visit areas)  
- Availability / no conflicting accepted assignments  
- Admin manual override eligibility  

### 10.2 Workflow

1. Booking becomes payable/paid per existing lifecycle (`PendingPayment` → `Upcoming`).
2. Create Assignment `unassigned` (or `requested` under acceptance model).
3. Platform auto-suggest or admin assigns; professional may accept/reject if model = acceptance.
4. Timeout → `expired` → reassignment candidate or admin queue (**timeout minutes OPEN**).
5. Reject / cannot fulfil → `rejected_by_pro` or `reassigned` with history row; never delete history.
6. Professionals see/manage only assignments they are eligible for; unauthorized booking access → 403.

### 10.3 Model sketch

**Assignment** — bookingId; professionalId?; status; model; matchCriteria snapshot; requestedAt; respondsBy?; decidedAt?; decidedBy?; reason?; previousAssignmentId?; history[].

**Indexes:** `{ bookingId: 1, createdAt: -1 }`; `{ professionalId: 1, status: 1 }`; `{ status: 1, respondsBy: 1 }`.

### 10.4 APIs

| Method | Path | Auth | Purpose |
|--------|------|------|---------|
| POST | `/admin/bookings/:id/assign` | Admin | Manual assign |
| POST | `/admin/bookings/:id/reassign` | Admin | Reassign |
| GET | `/professional/assignments` | Pro | Inbox |
| POST | `/professional/assignments/:id/accept` | Pro | Acceptance model |
| POST | `/professional/assignments/:id/reject` | Pro | With reason |
| GET | `/bookings/:id/assignment` | Patient/Admin | Current assignment summary |

Do not assume auto-assignment is final policy. Keep strategy behind config.

---

## 11. Booking concurrency & reservation TTL — Contract

Mandatory before Phase 2 is production-ready.

1. Canonical `slotKey` per window.  
2. Atomic reserve: unique partial index and/or conditional capacity `$inc`. Never check-then-insert.  
3. Unpaid TTL (default 15m) → job sets `Expired`, releases slot.  
4. Pay confirm only if `PendingPayment` and not expired → else `409 RESERVATION_EXPIRED`.  
5. Double-book → `409 SLOT_TAKEN`; blocked → `409 SLOT_BLOCKED`.  
6. `Idempotency-Key` on `POST /bookings` (~24h store).  
7. **Late payment success after expiry:** do not revive the expired booking automatically; leave payment in a reconciliable state (`failed` or pending refund/void) — **OPEN** whether to auto-void at provider or create a new booking offer.  
8. Client tabs: Upcoming / Completed / Cancelled; map `Expired` consistently in OpenAPI.

---

## 12. Payments & refunds — Planned (preserve Payment model)

### 12.1 Payments

Preserve provider abstraction (`mock` → Razorpay/Stripe later).

Flow: create intent → initiate with provider → confirm (client or webhook) → update Payment + target entity in one transaction where needed.

Requirements:

- Provider transaction / order IDs stored  
- Webhook signature verification  
- Duplicate webhook prevention (`providerEventId` unique)  
- Idempotent confirm (`Idempotency-Key` or provider payment id)  
- Failed payments + limited retries (policy OPEN)  
- Status history entries  
- Reconciliation job compares provider vs local status  

**Example confirm success (mock)**

```json
{
  "success": true,
  "message": "Payment confirmed",
  "data": {
    "payment": {
      "id": "pay_123",
      "status": "paid",
      "amountPaise": 79900,
      "currency": "INR",
      "provider": "mock",
      "targetType": "booking",
      "targetId": "bk_123"
    },
    "booking": { "id": "bk_123", "status": "Upcoming" }
  },
  "requestId": "req_..."
}
```

### 12.2 Refunds — separate entity

| Concern | Rule |
|---------|------|
| Full / partial | Supported; amount ≤ refundable captured amount |
| Reason | Required coded + optional note |
| Authorization | Admin (and later automated policy) — **OPEN** patient self-serve |
| Provider ref | Store providerRefundId |
| Failure | Remain `failed` with reason; allow retry under idempotency |
| History | Append-only statusHistory |

Distinguish always:

1. Booking cancellation  
2. Payment refund  
3. Equipment order cancellation  
4. Equipment order refund  

Never assume cancel ⇒ refund. Unpaid `PendingPayment` / `Expired` holds usually need **no** refund.

### 12.3 APIs

| Method | Path | Purpose |
|--------|------|---------|
| POST | `/payments/intent` | Create — **Contract** |
| POST | `/payments/confirm` | Mock/client confirm — **Contract** |
| POST | `/payments/webhook` | Provider webhook — **Contract** |
| GET | `/payments/:id` | Owner/admin |
| POST | `/admin/refunds` | Create refund — Planned |
| GET | `/admin/refunds` | List/reconcile — Planned |
| GET | `/payments/:id/refunds` | Refund history — Planned |

---

## 13. Healthcare records, prescriptions, diagnostics — Planned

> **Frontend conflict:** website/app health records are largely stubs today. Adding these APIs is additive; clients can keep stubs until wired. Do not claim clinical decision support.

### 13.1 Medical records module

**MedicalRecord** — accountUserId; patientProfileId; type (`history` | `allergy` | `condition` | `note` | `document` | `other`); title; body/structured payload; documentIds[]; createdByUserId; createdByRole; revisedFromId?; createdAt; updatedAt.

Rules:

1. Always tied to the correct patientProfileId.  
2. Read/write via family ACL + professional care relationship + admin audited access.  
3. Every professional/admin read of clinical content writes **MedicalRecordAccessLog**.  
4. Ordinary booking/user responses must not embed full clinical payloads.  
5. Updates create history (new revision or append-only events) — do not silently overwrite without trail.  
6. Software must not invent diagnoses or replace clinical judgment.

### 13.2 Prescriptions

**Prescription** — bookingId?; accountUserId; patientProfileId; professionalId; medications[{ name, dosage, frequency, duration, instructions }]; documentId?; createdAt; updatedAt; voidedAt?.

Only prescribing-capable roles (typically doctor) per product rules — **OPEN** exact role matrix.

### 13.3 Diagnostics

Keep using booking kind `diagnostics` / mode `lab` for collection scheduling — **Contract**. Add Planned subdomain fields/collections for sample + report:

- Catalog of diagnostic tests (existing catalog kind)  
- Sample collection status enum (§7)  
- Report upload (private storage) + availability timestamp  
- Patient access via ACL; professional access via care relationship  

### 13.4 APIs (illustrative)

| Method | Path | Purpose |
|--------|------|---------|
| GET/POST | `/medical-records` | List/create for permitted profiles |
| GET | `/medical-records/:id` | Detail + access log write |
| GET/POST | `/prescriptions` | List/create |
| GET | `/diagnostics/orders` | Lab orders for account |
| POST | `/diagnostics/orders/:id/reports` | Upload report (pro/lab/admin) |

---

## 14. Reviews & ratings — Planned

| Rule | Detail |
|------|--------|
| Eligibility | Only `Completed` bookings (and paid) — **OPEN** if Active→Completed delay required |
| Uniqueness | One review per booking (`unique bookingId`) |
| Rating | Integer 1–5 |
| Comment | Optional; **never seed fake comments** |
| Moderation | pending → published/hidden/rejected |
| Reporting | Patient/pro can report; admin resolves |
| Aggregation | Recompute Professional.rating / reviewCount from published only |

**Frontend conflict:** public catalog today shows rating + review count only. Publishing review text on doctor profile is **OPEN**; API may store comments for admin/app later without showing them publicly until product decides.

APIs: `POST /bookings/:id/review`, `GET /professionals/:id/reviews` (published only), admin moderation routes.

**Indexes:** unique `{ bookingId: 1 }`; `{ professionalId: 1, moderationStatus: 1, createdAt: -1 }`.

---

## 15. Background processing without Redis

Use MongoDB-backed scheduled jobs + one or more worker processes / cron triggers. **No Redis, BullMQ, or brokers in v1.**

### 15.1 Job catalog

| Job | Purpose |
|-----|---------|
| `expireReservations` | PendingPayment past TTL → Expired + release slot |
| `expireAssignments` | Requested assignments past timeout |
| `reconcilePayments` | Provider vs local payment/refund drift |
| `sendReminders` | Upcoming visit reminders |
| `flagExpiredCredentials` | Drive OperationalState credentials_expired |
| `drainNotifications` | Send queued notifications |

### 15.2 Requirements

1. Idempotent handlers (status guards / unique job keys).  
2. Survive process restart (persist JobRun).  
3. Multi-instance safety via atomic lock documents (`lockedUntil`, ownerId).  
4. Retry limits + exponential backoff; dead-letter / failed status after max attempts.  
5. Do not run expensive sweeps inside request threads.  
6. Cron alone is **not** exactly-once — document at-least-once + idempotency.  
7. **Future:** dedicated queue when throughput/latency requires it; not before pain is measured.

---

## 16. Notification architecture — Planned

Channels: in-app (v1), email, SMS, push (**Future**).

Events: booking confirm/cancel; assignment request/accept/reject; payment confirm; refund updates; appointment reminders; diagnostic report available; application status changes.

**Notification** model: userId; channel; templateKey; payload; deliveryStatus; attempts; readAt?; bookingId?/paymentId?.

**Rules**

- Provider abstraction (mock/email/SMS).  
- User preferences respected (`skipped` if opted out).  
- Retries via jobs, not via blocking HTTP.  
- **Never** block critical booking/payment responses on non-critical sends — enqueue only.  
- Templates versioned; no PHI in email subject lines where avoidable.

Existing in-app list/read endpoints remain; extend with delivery metadata carefully for backward compatibility.

---

## 17. API surface (v1) — preserve + extend

Base: `/api/v1`.  
Success: `{ success, message, data, meta? }`.  
Error: `{ success: false, message, code, errors?, requestId }`.

### 17.1 Health / auth / catalog / bookings / payments / cart — Contract

Retain existing paths from the prior blueprint:

- `GET /health`, `GET /ready`  
- Auth register/login/refresh/logout/logout-all/forgot/reset/`me`  
- Catalog services, professionals (+ `/:id` profile), slots, equipment  
- Bookings create/list/detail/cancel/track + Idempotency-Key  
- Payments intent/confirm/webhook  
- Cart get/put/checkout; equipment orders  
- Account me / patients / addresses / payment-methods  
- Conversations, notifications, video sessions  

### 17.2 Applications & professional portal — Contract

Retain `/applications/*` and `/professional/*` paths; gate portal on approved + active.

### 17.3 SuperAdmin — Contract/Planned

Admin applications, professionals, users/patients, bookings assign, equipment CRUD, catalog editors, settings, audit. All `authorize('admin')` + AuditLog.

### 17.4 Additive modules — Planned

Family access, assignment, refunds, medical-records, prescriptions, diagnostics reports, reviews, job admin health — as specified in §§9–14.

### 17.5 Important workflow example — create booking hold

**Request**

```http
POST /api/v1/bookings
Authorization: Bearer <access>
Idempotency-Key: 8f3c2a1e-...
Content-Type: application/json
```

```json
{
  "kind": "doctor_home",
  "professionalId": "rajesh",
  "patientProfileId": "prof_mom",
  "addressId": "addr_home",
  "scheduledDate": "2026-11-12",
  "scheduledSlotStart": "09:00",
  "scheduledSlotEnd": "09:15",
  "mode": "home",
  "serviceTitle": "Home visit · Dr. Rajesh Sharma"
}
```

**Response `201`**

```json
{
  "success": true,
  "message": "Reservation created",
  "data": {
    "id": "bk_123",
    "status": "PendingPayment",
    "slotKey": "doctor_home:rajesh:2026-11-12:09:00-09:15",
    "reservationExpiresAt": "2026-11-12T04:00:00.000Z",
    "pricePaise": 79900,
    "currency": "INR"
  },
  "requestId": "req_..."
}
```

OpenAPI is authoritative for all three frontends once published.

---

## 18. API design conventions

| Topic | Rule |
|-------|------|
| Versioning | `/api/v1`; breaking changes require `/v2` |
| Pagination | `page`, `limit` (default 20, max 100); `meta.total` |
| Filtering / sort / search | `status`, `kind`, `q`, `sort=-createdAt` |
| Dates | Store UTC; accept `YYYY-MM-DD` + `HH:mm` for slots; document timezone display as IST for India clients |
| Money | Integer paise; `currency: "INR"` |
| Validation errors | 400 + `code: VALIDATION_ERROR` + field errors |
| Auth errors | 401 missing/invalid; 403 forbidden |
| Conflicts | 409 with stable codes (`SLOT_TAKEN`, `RESERVATION_EXPIRED`, …) |
| Idempotency | Required on booking create, payment confirm, refund create |
| Request ID | Generate/propagate `x-request-id` |
| Rate limits | Global + stricter auth/OTP |
| Ownership | Every resource read/write checks account/role/relationship |

HTTP status usage remains 200/201/204/400/401/403/404/409/422/429/500 as previously defined.

---

## 19. MongoDB transactions & consistency

Use multi-document transactions when several writes must commit together. Requires replica set in staging/production.

| Workflow | Transactional expectation |
|----------|---------------------------|
| Booking create + slot reserve | Atomic unique insert and/or counter + booking insert |
| Payment confirm + booking Upcoming | Conditional booking update + payment paid |
| Refund succeed + payment status | Refund row + payment statusHistory |
| Assignment accept | Assignment status + booking.currentAssignmentId |
| Equipment checkout + stock | Order insert + stock decrement with stock≥qty guard |
| Application approve | Application approved + user role/professional profile link **once** (idempotent) |

Also use: unique indexes, conditional `findOneAndUpdate`, optimistic `version` where useful, retry transient transaction errors. **Do not** wrap ordinary single-document updates in transactions.

---

## 20. Documents & uploads — Contract/Planned

- Join document keys remain as doctor/nurse/physio checklists.  
- Medical/diagnostic uploads use private buckets + short-lived signed URLs.  
- MIME allowlist, max size, auth required.  
- Malware scanning before production review.  
- Persist originalBytes / storedBytes / MIME / storage key.  
- Clients may compress; server never trusts client-claimed MIME alone.

---

## 21. Security & healthcare data privacy

### 21.1 Authentication

- Short-lived access JWT; hashed refresh; rotation on refresh  
- Session revoke on logout / password change / logout-all  
- Password reset tokens expire quickly; single use  
- Brute-force protection via auth rate limits + lockout/backoff (**OPEN** lockout duration)  
- bcrypt cost ≥ 12  

### 21.2 Authorization

- RBAC by role  
- Resource ownership (accountUserId)  
- Professional–patient relationship checks  
- Family permission grants  
- Admin permission separation (Future: finer admin roles)  
- Audit sensitive operations  

### 21.3 Data security

- TLS in transit  
- Encrypt highly sensitive fields at rest (PAN, full government ID, bank account)  
- Private object storage; signed URLs with short expiry  
- Secure uploads; MIME + size; malware scan  
- Mask PAN/ID/bank in lists; audit full reveals  
- Never put clinical bodies, passwords, or tokens in logs  

### 21.4 Privacy & India-oriented compliance notes

Track consent versions for family access and professional declarations. Support access history, correction, and deletion/retention workflows as product defines them.

**India considerations (guidance — not a legal attestation):**

- Align data handling with applicable **DPDP Act** obligations (notice, purpose limitation, security safeguards, retention, rights requests).  
- Professional registration verification remains human-assisted; store council credentials securely.  
- Healthcare privacy and record confidentiality obligations may apply beyond DPDP — **legal/healthcare compliance review required**.  
- **ABDM** integration readiness: keep patient identifiers and record metadata extensible; do not claim ABDM certification in v1.  

**Implementing these technical controls does not by itself guarantee legal compliance.** Mark retention periods, lawful bases, and grievance processes as requiring legal review.

---

## 22. Observability & error tracking

| Concern | Approach |
|---------|----------|
| Logs | pino JSON: level, requestId, userId, role, route, durationMs |
| Errors | Sentry (Planned) with requestId correlation |
| Latency | Log slow requests; alert thresholds OPEN |
| Jobs | Monitor failed JobRun; alert on repeated failures |
| Payments | Alert on webhook verify fail / reconcile drift |
| Health | `/health`, `/ready` |
| Shutdown | Stop intake → drain → disconnect Mongo → exit |

**Logging ban-list:** passwords, tokens, raw PAN/bank/government IDs, full medical record bodies, prescription medication lists in free-form logs.

---

## 23. Backup & disaster recovery

| Topic | Spec |
|-------|------|
| Backups | MongoDB Atlas continuous backup + snapshots |
| Encryption | Provider-managed backup encryption enabled |
| Retention | **OPEN OPERATIONAL DECISION** |
| Restore procedure | Documented runbook; restore to staging first |
| RPO / RTO | **OPEN OPERATIONAL DECISION** — do not invent numbers |
| Drills | Periodic restore drills; record date/result |
| Accidental deletion | Soft-delete + backup restore path |
| Bad deploy | Rollback container image; DB migrate/rollback policy |

---

## 24. Testing requirements

| Area | Must cover |
|------|------------|
| Auth | register/login/refresh/revoke/reset |
| Authorization | role + ownership + pro operational gates |
| Family | booking on behalf; denied medical read without grant; revoke |
| Medical privacy | pro without relationship denied; access log written |
| Bookings | concurrent slot lock; TTL expiry; late payment after expiry |
| Payments | duplicate webhook; idempotent confirm |
| Refunds | partial refund; cancel without refund |
| Assignment | accept/reject/timeout/reassign; suspended pro excluded |
| Reviews | ineligible booking rejected; duplicate blocked |
| Notifications | enqueue non-blocking; retry on failure |
| Jobs | restart safety; lock prevents double process |
| Equipment | stock concurrency |
| Admin | audit log on approve/restrict/refund |
| Contract | OpenAPI examples match handlers |

A module is not done when CRUD “works” — critical workflows and negative auth tests must pass. CI: lint + typecheck + tests + production audit.

---

## 25. Local development & deploy outline

**Local:** Node 20+, Mongo (replica set recommended even locally for transaction tests), `.env.example`, seed, API `:4000`, `/api/docs`. Docker Compose preferred.

**Production outline:** Atlas least-privilege + network controls; HTTPS LB; injected secrets; job workers; point website/SuperAdmin `VITE_API_BASE_URL` and Flutter `API_BASE_URL` at staging first; idempotent seeds that never wipe bookings/applications.

---

## 26. Client integration notes — Contract

| Client | Config | Auth storage |
|--------|--------|--------------|
| Website | `VITE_API_BASE_URL` | Memory + refresh cookie or secure storage |
| Flutter | `API_BASE_URL` | Secure storage |
| SuperAdmin | `VITE_API_BASE_URL` | Short admin session |

1. Replace mocks with catalog APIs including professional profile.  
2. Keep guest browse; auth only where UI already gates.  
3. Map statuses 1:1 — no per-client forks.  
4. Upload compressed join docs; server records sizes.  
5. SuperAdmin must leave localStorage demo mode once APIs exist.  
6. Content pages (Careers, Refund Policy) ≠ payment refund APIs.  
7. Additive family/medical/review APIs must not break existing patient CRUD shapes.

---

## 27. Implementation phases

Adjusted to the requested order. **Reason:** booking reliability and money safety before deep clinical modules; professional applications before full SuperAdmin dependence on live pro accounts; notifications/jobs hardening last so core transactions are stable.

### Phase 0 — Foundation

Package, Express, env Zod, logger, error handler, health/ready, Docker, OpenAPI stub, CI, JobLock primitives.

### Phase 1 — Auth, authorization, public catalog

Register/login/refresh/logout/me; RBAC middleware; seed catalog/professionals/equipment; public catalog including `GET /catalog/professionals/:id`; feature-flag client login.

### Phase 2 — Booking engine, assignment, mock payments, equipment

Slot lock + TTL + idempotency; bookings list/cancel/track; assignment module + admin assign; payments intent/confirm/webhook (mock); equipment cart/orders/stock; late-payment reconciliation rules.

### Phase 3 — Profiles, family permissions, medical records, prescriptions, diagnostics

PatientProfile (preserve APIs); FamilyAccessGrant; medical-records + access logs; prescriptions; diagnostics sample/report extensions; video token stub; password reset email.

### Phase 4 — Professional applications, verification, portal

Application draft/submit/documents/OTP; approve/reject/ask-more; portal gated by approved+active; earnings/payouts labelled simulated until policy exists.

### Phase 5 — SuperAdmin ops, reviews, refunds, audit

Live admin APIs replace browser stores; reviews moderation; refund entity + admin authorize; catalog editors/priceStatus; id-stable relationships; AuditLog everywhere sensitive.

### Phase 6 — Notifications, jobs at scale, monitoring, hardening

Full notification drain; reminder/credential jobs; Sentry; backup drills; real payment webhooks; SMS OTP if required; load/index review; security review.

**Gates:** Do not start Phase 2 until Phase 1 OpenAPI is frozen. Do not treat professional work APIs as live until Phase 4 tests pass. Do not point SuperAdmin at production data until Phase 5 auth + audit exist.

### Production Phases A–F — Live providers (next)

Core 0–6 are code-complete. For Agora in-app calling (video + Doctor on Call without personal numbers), Google Maps live location APIs, real PhonePe/Razorpay, email/SMS/push, and final harden — follow **[`PRODUCTION_PHASES.md`](./PRODUCTION_PHASES.md)** (complete one phase, test fully, then next).

---

## 28. Seed & content parity — Contract

| Area | Expectation |
|------|-------------|
| Professionals | Same ids/names/specialties/mode fees; review **counts** only |
| Modes | on_call, video, home_visit, clinic_visit |
| Areas | Delhi NCR list |
| Visit length | 15 minutes starter |
| Equipment | Same product ids, duration keys, deposits |
| Applications | Deterministic ids for admin links |
| Placeholders | Demo emails not verified |

Update seed + all frontends together when catalog content changes.

---

## 29. Open product decisions

| # | Topic |
|---|--------|
| 1 | Assignment model: `acceptance` vs `platform` (and per-service mix) |
| 2 | Assignment timeout duration / reassignment vs cancel |
| 3 | Whether professionals see bookings before payment (`Upcoming` only recommended, not approved) |
| 4 | Ops force-cancel/reassign when pro suspended |
| 5 | Fee-change approval and effective dating |
| 6 | Commission %, taxes, payout minimums/schedules |
| 7 | Patient self-serve refunds vs admin-only |
| 8 | Auto-void vs manual handling when payment succeeds after reservation expiry |
| 9 | Family clinical access defaults for minors |
| 10 | Professional access window to records after visit completes |
| 11 | Whether review comments are public on doctor profiles |
| 12 | Review eligibility timing after Completed |
| 13 | Auth lockout duration / MFA for admin |
| 14 | Data retention periods; RPO/RTO targets |
| 15 | Resubmission after application rejection |
| 16 | Finer-grained admin roles |
| 17 | ABDM identifier strategy |

Recommendations in other docs are **not** policy until product signs off.

---

## 30. Conflicts & gaps discovered

| Item | Conflict / gap | Handling |
|------|----------------|----------|
| Health records | Clients mostly stub; this spec adds a full module | Additive APIs; keep stub UI until wired |
| Family ACL | Clients treat family as simple profile list | Preserve `/users/me/patients`; add grant APIs |
| Reviews | Catalog shows count/rating only; no review text UI | Store optional comments; don’t seed text; public comment display OPEN |
| Root README | Still describes “two clients” | Backend correctly includes SuperAdmin as third consumer |
| Bangalore vs Delhi NCR | Mixed seed geography | Document both; don’t merge silently |
| Diagnostics detail | App/website lab detail parity incomplete historically | Keep booking contract; reports module additive |
| Exactly-once jobs | No Redis/queue | At-least-once + idempotency; document limits |
| Earnings/payouts | Portal screens exist; ledger policy unsigned | Keep simulated labels |

---

## 31. Definition of done (production-ready v1)

1. Auth, catalog (with profiles), bookings, assignment, mock payment, equipment orders work from website and app.  
2. Family permissions enforce medical-record isolation.  
3. Professional join → admin review → portal works with correct enums.  
4. Refunds are separate from cancellations; late payment after expiry is handled safely.  
5. SuperAdmin uses authenticated APIs + audit logs.  
6. OpenAPI matches the running service and is the client contract.  
7. Env-validated boot; health/ready green; replica set for transactions.  
8. Mongo-backed jobs idempotent under multi-instance.  
9. Rate limits, helmet, CORS locked; Sentry wired in staging.  
10. Tests cover authz, slot races, TTL, webhooks, refunds, assignment, family privacy.  
11. Backup restore drill recorded; RPO/RTO decided or explicitly deferred in writing.  
12. No secrets in repo; logging ban-list enforced.  

---

## 32. Related documents

| Doc | Role |
|-----|------|
| `/README.md` | App ↔ website alignment |
| `wesbite_frontend/README.md` | Website runbook |
| `app_Frontend/README.md` | Flutter runbook |
| `docs/professional_registration/README.md` | Join + portal field contracts / assignment notes |
| `SuperAdmin/SUPERADMIN_README.md` | Ops console rules |
| Registration PDFs (Doctor/Nurse/Physio) | Application field checklists |
| `backend/README.md` | **This file — production API specification** |

---

## 33. Next step

Implement **Phase 0 foundation**, then freeze **Phase 1** auth + catalog OpenAPI — including `GET /catalog/professionals/:id`.

Do not implement payment capture, refunds, medical records, or admin mutations against unstable ids. Do not invent commission, payout, retention, or clinical protocols. Prefer a small-team modular monolith with MongoDB transactions and Mongo-backed jobs until measured need justifies a queue.
