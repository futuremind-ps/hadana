# Security Policy

## Reporting a vulnerability

Please report security issues privately to the FutureMind Technologies maintainers (open a minimal issue asking for a private channel — do not post exploit details, credentials, or real child/parent data publicly). We will acknowledge, investigate, and credit reporters who wish to be named.

## Deployment hardening

- Set a long random `JWT_SECRET` in production; the built-in default is for local development only.
- Disable the fictional demo seed (`SEED_DEMO=0`) or change the demo password before exposing an instance.
- Serve behind HTTPS (reverse proxy) — tokens, guardian phone numbers, child codes and pickup codes must never travel over plain HTTP on the public internet.
- Back up the SQLite database file (`DB_PATH`) regularly; it contains children's names, birth dates, allergies, guardian contacts, attendance and payments. Treat backups as highly sensitive personal data about minors.
- Keep Node.js updated (≥22.5 required).

## Scope notes

Hadana stores child, guardian, attendance, pickup, fee and daily-report data. Child national IDs are stored only as last-4 digits. Guardian pickup codes are stored as scrypt hashes and every pickup attempt (accepted or rejected) is audit-logged. The public parent portal requires both a guardian phone number and the child code, returns generic errors, is rate-limited, and never includes other children's data. The child-card QR encodes the child code — an identifier, not a secret — so physical card handling still matters. Notifications are log-only; no messages are sent by the software.
