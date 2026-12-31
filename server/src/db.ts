import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Db = DatabaseSync;

// Every tenant-owned table carries kindergarten_id and every query in app.ts
// is scoped by it. Child national IDs are stored ONLY as last-4 digits.
const MIGRATIONS: string[] = [`
CREATE TABLE kindergartens (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE,
  city TEXT NOT NULL DEFAULT '', currency TEXT NOT NULL DEFAULT 'ILS',
  sibling_discount_pct INTEGER NOT NULL DEFAULT 10,
  open_time TEXT NOT NULL DEFAULT '07:30', close_time TEXT NOT NULL DEFAULT '15:30',
  monthly_tuition_minor INTEGER NOT NULL DEFAULT 60000,
  registration_fee_minor INTEGER NOT NULL DEFAULT 20000,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'owner', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE teachers (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  name TEXT NOT NULL, phone TEXT NOT NULL DEFAULT '', role_title TEXT NOT NULL DEFAULT 'معلمة',
  qualification TEXT NOT NULL DEFAULT '', active INTEGER NOT NULL DEFAULT 1,
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE classes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  name TEXT NOT NULL, age_group TEXT NOT NULL DEFAULT 'preschool',
  teacher_id INTEGER REFERENCES teachers(id), staff_count INTEGER NOT NULL DEFAULT 1,
  capacity INTEGER NOT NULL DEFAULT 20, room TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE children (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  class_id INTEGER REFERENCES classes(id), name TEXT NOT NULL, code TEXT NOT NULL,
  birth_date TEXT NOT NULL, gender TEXT NOT NULL DEFAULT '', family_id TEXT NOT NULL DEFAULT '',
  national_id_last4 TEXT NOT NULL DEFAULT '', allergies TEXT NOT NULL DEFAULT '',
  medical_notes TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active', enrolled_on TEXT,
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kindergarten_id, code)
);
CREATE TABLE guardians (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  child_id INTEGER NOT NULL REFERENCES children(id), name TEXT NOT NULL,
  relation TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL,
  authorized_pickup INTEGER NOT NULL DEFAULT 1, pickup_code_hash TEXT NOT NULL DEFAULT '',
  search_key TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE attendance (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  child_id INTEGER NOT NULL REFERENCES children(id), date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'present', check_in_time TEXT NOT NULL DEFAULT '',
  check_out_time TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kindergarten_id, child_id, date)
);
CREATE TABLE pickups (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  child_id INTEGER NOT NULL REFERENCES children(id), guardian_id INTEGER REFERENCES guardians(id),
  guardian_name TEXT NOT NULL DEFAULT '', verified INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '', note TEXT NOT NULL DEFAULT '',
  picked_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE fees (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  child_id INTEGER NOT NULL REFERENCES children(id), term_label TEXT NOT NULL DEFAULT '',
  months INTEGER NOT NULL DEFAULT 1, monthly_minor INTEGER NOT NULL DEFAULT 0,
  registration_minor INTEGER NOT NULL DEFAULT 0, sibling_index INTEGER NOT NULL DEFAULT 0,
  discount_pct INTEGER NOT NULL DEFAULT 0, discount_minor INTEGER NOT NULL DEFAULT 0,
  total_minor INTEGER NOT NULL DEFAULT 0, start_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE installments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  fee_id INTEGER NOT NULL REFERENCES fees(id), seq INTEGER NOT NULL,
  due_date TEXT NOT NULL, amount_minor INTEGER NOT NULL, paid_minor INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  fee_id INTEGER NOT NULL REFERENCES fees(id), child_id INTEGER NOT NULL REFERENCES children(id),
  amount_minor INTEGER NOT NULL, method TEXT NOT NULL DEFAULT 'cash',
  receipt_code TEXT NOT NULL, note TEXT NOT NULL DEFAULT '',
  paid_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (kindergarten_id, receipt_code)
);
CREATE TABLE daily_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  child_id INTEGER NOT NULL REFERENCES children(id), date TEXT NOT NULL,
  meals TEXT NOT NULL DEFAULT '', nap_minutes INTEGER NOT NULL DEFAULT 0,
  mood TEXT NOT NULL DEFAULT '', activities TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kindergarten_id, child_id, date)
);
CREATE TABLE meal_plans (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  date TEXT NOT NULL, title TEXT NOT NULL, ingredients TEXT NOT NULL DEFAULT '',
  allergens TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE milestone_observations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  child_id INTEGER NOT NULL REFERENCES children(id), milestone_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'observed', observed_on TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (kindergarten_id, child_id, milestone_key)
);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL REFERENCES kindergartens(id),
  channel TEXT NOT NULL DEFAULT 'log', recipient TEXT NOT NULL DEFAULT '',
  template TEXT NOT NULL DEFAULT '', body TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'logged', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kindergarten_id INTEGER NOT NULL, user_id INTEGER,
  action TEXT NOT NULL, entity TEXT NOT NULL DEFAULT '', entity_id INTEGER,
  detail TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_children_kg ON children(kindergarten_id, class_id, status);
CREATE INDEX idx_guardians_kg ON guardians(kindergarten_id, child_id, phone);
CREATE INDEX idx_attendance_kg ON attendance(kindergarten_id, date, child_id);
CREATE INDEX idx_fees_kg ON fees(kindergarten_id, child_id);
CREATE INDEX idx_installments_kg ON installments(kindergarten_id, fee_id, due_date);
CREATE INDEX idx_reports_kg ON daily_reports(kindergarten_id, date, child_id);
CREATE INDEX idx_pickups_kg ON pickups(kindergarten_id, picked_at);
`];

export function openDb(path: string): Db {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL DEFAULT (datetime('now')))");
  const row = db.prepare('SELECT COALESCE(MAX(version),0) AS v FROM schema_migrations').get() as { v: number };
  MIGRATIONS.forEach((sql, i) => {
    const version = i + 1;
    if (version > row.v) {
      db.exec('BEGIN');
      try { db.exec(sql); db.prepare('INSERT INTO schema_migrations(version) VALUES (?)').run(version); db.exec('COMMIT'); }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    }
  });
  return db;
}
