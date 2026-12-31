# Hadana · حضانة 🧒

[![CI](https://github.com/futuremind-ps/hadana/actions/workflows/ci.yml/badge.svg)](https://github.com/futuremind-ps/hadana/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-orange.svg)](LICENSE)
[![Node](https://img.shields.io/badge/Node-%3E%3D22.5-green.svg)](https://nodejs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-strict-blue.svg)](https://www.typescriptlang.org)

**The Arabic-first kindergarten manager. Children, classes, pickup safety and daily reports parents actually read.**

Most kindergarten software is built for card payments, English dashboards and parents with app-store accounts. Kindergartens across Palestine and MENA run on cash installments, phone numbers, paper cards and a busy door at pickup time. Hadana is built for that reality: an Arabic RTL dashboard for the owner, a QR card per child, an authorized-pickup check at the door, and a phone-and-code portal (`/parent/your-slug`) where parents read today's report and see their installments — no accounts, no passwords.

A FutureMind flagship · [العربية](README.ar.md)

## Features

- **Age-aware classes** — age computed in completed months, suggested age group (infant / toddler / young / preschool / KG) derived automatically, and a clear warning when a child sits in a class that doesn't match their age.
- **Staff–child ratio compliance** — every class is checked against a per-age-group planning ceiling (infant 4, toddler 6, young 8, preschool 10, KG 15 children per adult) with excess/required-staff numbers and dashboard warnings.
- **Authorized pickup, enforced** — a child leaves only with a *listed, authorized* guardian whose personal pickup code matches (stored as a scrypt hash). Wrong code, unauthorized relative, or stranger: rejected, explained in Arabic, and **every attempt audit-logged**.
- **Daily reports parents read** — meals, nap minutes, mood, activities and a teacher note per child per day, published straight to the parent portal.
- **Meal plans with allergy flags** — today's menu is matched against every child's recorded allergies (with Arabic synonyms: لبن/جبنة/زبادي → حليب) and conflicts are flagged before serving. Operational reminder, **not medical advice**.
- **Milestone observation checklist** — per-age-group classroom observations (observed / emerging / not yet) with progress counts. Explicitly **not a medical or developmental diagnosis**.
- **Tuition that matches reality** — monthly fees + registration, **sibling discounts** (2nd child −10% by default, 3rd+ −15%), installments with due dates and overdue tracking, cash/card payments, printable QR receipts.
- **Attendance** — daily present/late/absent/sick marking (bulk "all present"), check-in/out times, per-child attendance rate and streak.
- **Parent portal** `/parent/:slug` — guardian phone + child code, no password. Today's report, meals with allergy alerts, installments, attendance, authorized-pickup list, milestone observations. Generic errors (no enumeration), rate-limited, never another child's data.
- **Child privacy by design** — national IDs stored **only as last-4 digits** and shown masked; guardian pickup codes hashed; tenant isolation on every query (`kindergarten_id`).
- **Arabic-first** — full RTL UI, warm coral/teal identity, Arabic-normalized search (`احمد` finds `أحمد`), Palestinian/MENA phone normalization, CSV reports with UTF-8 BOM so Excel renders Arabic.
- **Notifications, log-only** — fee/payment/report/pickup events are recorded through a channel abstraction. Hadana **never sends messages** and never claims to; a WhatsApp Business/SMS provider can plug into the same shape later. Audit log included.
- **PWA** — installable, mobile bottom navigation, print styles for child QR cards, receipts and the parent-portal door poster.

## The domain engine

All business rules live in a pure, dependency-free module — [`server/src/domain.ts`](server/src/domain.ts) — unit-tested without a database or HTTP:

- Age in completed months, Arabic age labels, age-group placement checks
- Staff–child ratio compliance (excess, required staff) per age group
- Tuition pricing with sibling-discount ladder; installment schedules (remainder split, month-end clamp) and statuses
- Attendance statistics (rate, streak, last present, this-month count)
- Authorized-pickup decision (listed + authorized + code) with Arabic reasons
- Allergy-conflict detection with Arabic allergen synonyms; milestone progress
- National-ID last-4 masking, Arabic/phone normalization, slug rules, child codes, revenue summary, CSV BOM

## Quickstart

Requires Node ≥ 22.5 (uses the built-in `node:sqlite`).

```bash
npm install
npm run dev        # API on :4000, web on :5173 (proxied)
```

Production:

```bash
npm run build
JWT_SECRET=<long-random-secret> npm start
# or: docker compose up --build
```

## Demo

On an empty database Hadana seeds a **fully fictional** demo kindergarten «حضانة البراعم» (slug `baraem`) — invented children, guardians, teachers, classes (including one deliberately over its staff ratio), fees with a sibling discount, attendance, daily reports, a meal that conflicts with a child's milk allergy, and milestone observations.

- Dashboard: `demo@hadana.app` / `demo1234`
- Parent portal: `/parent/baraem` — guardian phone `0599111001`, child code `HD-DEMO01`
- Pickup demo: ليان الخطيب's father (code `1234`) is authorized; her uncle is listed but **not** authorized — try both at the attendance desk
- Disable with `SEED_DEMO=0`; re-seed an empty DB with `npm run seed` (idempotent).

## API

All `/api` routes except health and the portal require `Authorization: Bearer <token>`.

| Method | Route | Purpose |
|---|---|---|
| POST | `/api/auth/register` · `/login` · `/logout` | Kindergarten owner auth (scrypt + HS256) |
| GET/PATCH | `/api/me` · `/api/kindergarten` | Current user / kindergarten settings |
| GET/POST/PATCH/DELETE | `/api/teachers` | Teachers & staff CRUD |
| GET/POST/PATCH/DELETE | `/api/classes` | Classes with ratio compliance |
| GET/POST/PATCH/DELETE | `/api/children` (+ `/:id`, `/:id/card`) | Children, detail bundle, printable QR card |
| GET/POST/PATCH/DELETE | `/api/guardians` | Guardians & authorized-pickup list |
| GET/POST | `/api/attendance` (+ `/bulk`) | Daily attendance marking |
| POST/GET | `/api/pickup` · `/api/pickups` | Authorized-pickup verification + log |
| GET/POST | `/api/fees` · `/api/fees/:id/payments` · `/api/payments` (+ `/:id/receipt`) | Tuition, installments, payments, QR receipts |
| GET/POST | `/api/daily-reports` | Per-child daily report (meals/nap/mood/activities) |
| GET/POST/DELETE | `/api/meals` | Meal plans with allergy-conflict flags |
| GET/POST | `/api/milestones` | Observational milestone checklist |
| GET | `/api/dashboard` | Attendance, ratio warnings, allergy alerts, revenue, overdue |
| GET | `/api/reports/{children,payments,attendance}.csv` | CSV with UTF-8 BOM |
| GET | `/api/notifications` · `/api/audit` | Log-only notifications + audit trail |
| POST/GET | `/api/portal/:slug/login` · `/qr` | Public parent portal (phone + child code) |
| GET | `/api/health` | Health check |

## Development

```bash
npm run typecheck   # strict TypeScript, server + client
npm test            # node:test — domain unit tests + API integration tests
npm run build       # server (tsc) + client (vite)
```

Runtime dependencies are only `react`, `react-dom`, `express` and `qrcode`. Storage is a single SQLite file (`DB_PATH`, WAL mode, versioned migrations, foreign keys on) — back it up like the sensitive child database it is.

## Roadmap

- Real WhatsApp Business / SMS provider behind the existing notification channel abstraction
- Staff roles (teacher vs owner) and per-class teacher logins
- Configurable ratio ceilings per kindergarten; holiday/closure calendar
- Photo sharing in daily reports with parent consent controls
- Payment-gateway integration where available; Arabic PDF invoices

## Honest limitations

- Notifications are **log-only**: nothing is sent to parents until a real provider is integrated.
- The portal's phone + child-code login is convenient, not strong authentication — treat the child code like a card number, and serve over HTTPS.
- Pickup codes are 4–6 digits: they deter casual misuse and create an audit trail, but staff judgment at the door still matters most.
- Ratio ceilings are planning defaults, not a legal opinion — check your local licensing requirements.
- Allergy flags depend on what parents recorded and staff entered; they are reminders, not medical advice. Milestone checklists are classroom observations, not diagnosis.
- Single SQLite file: great for one kindergarten / small chains, not a multi-region SaaS database.

## License

MIT © FutureMind Technologies. Demo data is fictional — never commit real child data (see [CONTRIBUTING.md](CONTRIBUTING.md)).
