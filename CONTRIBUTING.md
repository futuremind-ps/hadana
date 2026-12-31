# Contributing to Hadana

Thanks for helping build Arabic-first kindergarten tooling.

## Ground rules

- **Never commit real child data.** No real names, phone numbers, national IDs, allergy/medical notes, photos, attendance records, production databases, or `.env` files. Demo/seed data must be clearly fictional. Child data is the most sensitive data there is — treat every fixture accordingly.
- Keep the domain engine (`server/src/domain.ts`) pure and dependency-free; new business rules belong there with unit tests.
- Money is always integer minor units. Every tenant query must be scoped by `kindergarten_id`.
- Pickup safety is non-negotiable: a child leaves only with a listed, authorized guardian and a matching pickup code. Never weaken `pickupDecision` or log pickup codes.
- Child national IDs are stored **only as last-4 digits** — never add a full-ID column.
- Allergy flags and milestone checklists are operational reminders, **not medical or developmental diagnosis** — keep the disclaimers attached wherever they render.
- Notifications stay log-only unless a real WhatsApp/SMS provider integration is reviewed end-to-end — never claim a message was sent when it was only logged.
- Arabic-first UI: new strings in Arabic, RTL-safe layout, and update `README.ar.md` when features change.

## Development

```bash
npm install
npm run dev
npm run typecheck
npm test
npm run build
```

All three gates (typecheck, tests, build) must pass. Add tests for new domain rules and API behavior, including tenant-isolation and pickup-rejection cases for new endpoints.

## Pull requests

Small, focused PRs with a clear description of the kindergarten problem being solved. By contributing you agree your work is licensed under MIT.
