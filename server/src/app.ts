import express, { type NextFunction, type Request, type Response } from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import QRCode from 'qrcode';
import type { Db } from './db.js';
import { hashPassword, signToken, verifyPassword, verifyToken, type TokenPayload } from './auth.js';
import {
  AGE_GROUPS, ALLERGY_DISCLAIMER, ATTENDANCE_AR, MILESTONES, MILESTONE_DISCLAIMER,
  MILESTONE_STATUS_AR, ageGroupDef, allergyConflicts, attendanceStats, buildCsv, childCode,
  installmentSchedule, installmentStatus, isDate, isValidPhone, isValidPickupCode, isValidSlug,
  maskNationalId, milestoneProgress, moneyAr, nationalIdLast4, normalizeArabic, normalizePhone,
  pickupDecision, placementCheck, priceTuition, ratioCompliance, revenueSummary, searchKey,
  todayISO, type AgeGroupKey, type AttendanceStatus,
} from './domain.js';

type Row = Record<string, unknown>;
const num = (v: unknown, d = 0): number => (Number.isFinite(Number(v)) ? Number(v) : d);
const int = (v: unknown, d = 0): number => Math.trunc(num(v, d));
const str = (v: unknown, d = ''): string => (typeof v === 'string' ? v.trim() : d);

declare global { namespace Express { interface Request { auth?: TokenPayload } } }

export function createApp(db: Db) {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  const one = (sql: string, ...p: unknown[]): Row | undefined =>
    db.prepare(sql).get(...(p as never[])) as Row | undefined;
  const all = (sql: string, ...p: unknown[]): Row[] =>
    db.prepare(sql).all(...(p as never[])) as Row[];
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));

  // Notification channel abstraction: log-only by default. Hadana never
  // claims a message was sent to parents when it was only logged.
  const notify = (kgId: number, template: string, recipient: string, body: string) =>
    run('INSERT INTO notifications (kindergarten_id, channel, recipient, template, body, status) VALUES (?,?,?,?,?,?)',
      kgId, 'log', recipient, template, body, 'logged');
  const audit = (kgId: number, userId: number | null, action: string, entity = '', entityId: number | null = null, detail = '') =>
    run('INSERT INTO audit_log (kindergarten_id, user_id, action, entity, entity_id, detail) VALUES (?,?,?,?,?,?)',
      kgId, userId, action, entity, entityId, detail);

  const kgOf = (kgId: number): Row => one('SELECT * FROM kindergartens WHERE id=?', kgId) ?? {};
  const pubKg = (g: Row) => ({
    id: g.id, name: g.name, slug: g.slug, city: g.city, currency: g.currency,
    siblingDiscountPct: g.sibling_discount_pct, openTime: g.open_time, closeTime: g.close_time,
    monthlyTuitionMinor: g.monthly_tuition_minor, registrationFeeMinor: g.registration_fee_minor,
  });

  const pubGuardian = (g: Row): Row => ({
    id: g.id, child_id: g.child_id, name: g.name, relation: g.relation, phone: g.phone,
    authorized_pickup: g.authorized_pickup, has_pickup_code: Boolean(g.pickup_code_hash),
  });
  const guardiansOf = (kgId: number, childId: number): Row[] =>
    all('SELECT * FROM guardians WHERE kindergarten_id=? AND child_id=? ORDER BY authorized_pickup DESC, name', kgId, childId);

  function decorateClass(c: Row): Row {
    const childCount = num(one(
      "SELECT COUNT(*) AS c FROM children WHERE kindergarten_id=? AND class_id=? AND status='active'",
      c.kindergarten_id, c.id)?.c);
    const teacher = c.teacher_id
      ? one('SELECT id, name FROM teachers WHERE kindergarten_id=? AND id=?', c.kindergarten_id, c.teacher_id)
      : undefined;
    return {
      ...c, childCount, teacherName: teacher?.name ?? null,
      ageGroupLabel: ageGroupDef(String(c.age_group))?.labelAr ?? c.age_group,
      ratio: ratioCompliance(String(c.age_group), childCount, num(c.staff_count)),
      overCapacity: childCount > num(c.capacity),
    };
  }
  function decorateFee(f: Row, today = todayISO()): Row {
    const inst = all('SELECT * FROM installments WHERE kindergarten_id=? AND fee_id=? ORDER BY seq', f.kindergarten_id, f.id)
      .map((i): Row => ({ ...i, status: installmentStatus(num(i.amount_minor), num(i.paid_minor), String(i.due_date), today) }));
    const paidMinor = inst.reduce((s, i) => s + num(i.paid_minor), 0);
    const overdueMinor = inst.filter((i) => i.status === 'overdue')
      .reduce((s, i) => s + Math.max(0, num(i.amount_minor) - num(i.paid_minor)), 0);
    const child = one('SELECT id, name, code FROM children WHERE kindergarten_id=? AND id=?', f.kindergarten_id, f.child_id);
    return {
      ...f, installments: inst, paidMinor, overdueMinor,
      balanceMinor: Math.max(0, num(f.total_minor) - paidMinor),
      childName: child?.name ?? '', childCode: child?.code ?? '',
    };
  }
  function decorateChild(c: Row, today = todayISO()): Row {
    const cls = c.class_id
      ? one('SELECT id, name, age_group FROM classes WHERE kindergarten_id=? AND id=?', c.kindergarten_id, c.class_id)
      : undefined;
    const placement = placementCheck(String(c.birth_date), today, cls ? String(cls.age_group) : null);
    const attendance = all('SELECT date, status FROM attendance WHERE kindergarten_id=? AND child_id=? ORDER BY date',
      c.kindergarten_id, c.id).map((r) => ({ date: String(r.date), status: String(r.status) }));
    const todayAtt = one('SELECT * FROM attendance WHERE kindergarten_id=? AND child_id=? AND date=?',
      c.kindergarten_id, c.id, today);
    const fees = all('SELECT * FROM fees WHERE kindergarten_id=? AND child_id=? ORDER BY start_date DESC', c.kindergarten_id, c.id)
      .map((f) => decorateFee(f, today));
    const { search_key: _sk, ...rest } = c;
    return {
      ...rest, national_id_masked: maskNationalId(String(c.national_id_last4 ?? '')),
      className: cls?.name ?? null, classAgeGroup: cls?.age_group ?? null, placement,
      attendanceStats: attendanceStats(attendance, today),
      todayStatus: todayAtt?.status ?? null,
      guardians: guardiansOf(num(c.kindergarten_id), num(c.id)).map(pubGuardian),
      balanceMinor: fees.reduce((s, f) => s + num(f.balanceMinor), 0),
      overdueMinor: fees.reduce((s, f) => s + num(f.overdueMinor), 0),
    };
  }

  const requireAuth = (req: Request, res: Response, next: NextFunction) => {
    const token = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
    const payload = token ? verifyToken(token) : null;
    if (!payload) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
    req.auth = payload; next();
  };
  const kid = (req: Request): number => req.auth!.kindergartenId;

  app.get('/api/health', (_req, res) => res.json({ ok: true, app: 'hadana', version: '0.1.0' }));

  // ---------- Auth ----------
  app.post('/api/auth/register', (req, res) => {
    const kgName = str(req.body?.kindergartenName); const slug = str(req.body?.slug).toLowerCase();
    const name = str(req.body?.name); const email = str(req.body?.email).toLowerCase();
    const password = str(req.body?.password);
    if (!kgName || !name || !email.includes('@')) return res.status(400).json({ error: 'أدخل اسم الحضانة والاسم والبريد الإلكتروني' });
    if (!isValidSlug(slug)) return res.status(400).json({ error: 'رابط الحضانة: أحرف إنجليزية صغيرة وأرقام وشرطات' });
    if (password.length < 8) return res.status(400).json({ error: 'كلمة المرور 8 أحرف على الأقل' });
    if (one('SELECT id FROM kindergartens WHERE slug=?', slug)) return res.status(409).json({ error: 'رابط الحضانة مستخدم من قبل' });
    if (one('SELECT id FROM users WHERE email=?', email)) return res.status(409).json({ error: 'البريد الإلكتروني مسجل من قبل' });
    const g = run('INSERT INTO kindergartens (name, slug, city, currency) VALUES (?,?,?,?)',
      kgName, slug, str(req.body?.city), str(req.body?.currency, 'ILS') || 'ILS');
    const kgId = num(g.lastInsertRowid);
    const u = run('INSERT INTO users (kindergarten_id, name, email, password_hash) VALUES (?,?,?,?)',
      kgId, name, email, hashPassword(password));
    const userId = num(u.lastInsertRowid);
    audit(kgId, userId, 'kindergarten.register', 'kindergarten', kgId, kgName);
    res.status(201).json({
      token: signToken({ sub: userId, kindergartenId: kgId, email, role: 'owner' }),
      user: { id: userId, name, email, role: 'owner' }, kindergarten: pubKg(kgOf(kgId)),
    });
  });
  app.post('/api/auth/login', (req, res) => {
    const email = str(req.body?.email).toLowerCase(); const password = str(req.body?.password);
    const user = one('SELECT * FROM users WHERE email=?', email);
    if (!user || !verifyPassword(password, String(user.password_hash)))
      return res.status(401).json({ error: 'بيانات الدخول غير صحيحة' });
    res.json({
      token: signToken({ sub: num(user.id), kindergartenId: num(user.kindergarten_id), email, role: String(user.role) }),
      user: { id: user.id, name: user.name, email, role: user.role },
      kindergarten: pubKg(kgOf(num(user.kindergarten_id))),
    });
  });
  app.post('/api/auth/logout', requireAuth, (_req, res) => res.json({ ok: true }));
  app.get('/api/me', requireAuth, (req, res) => {
    const user = one('SELECT id, name, email, role FROM users WHERE id=? AND kindergarten_id=?', req.auth!.sub, kid(req));
    if (!user) return res.status(401).json({ error: 'يلزم تسجيل الدخول' });
    res.json({ user, kindergarten: pubKg(kgOf(kid(req))), ageGroups: AGE_GROUPS });
  });

  app.use('/api', (req, res, next) => {
    if (req.path.startsWith('/portal/') || req.path === '/health') return next();
    return requireAuth(req, res, next);
  });

  // ---------- Kindergarten settings ----------
  app.get('/api/kindergarten', (req, res) => res.json({ kindergarten: pubKg(kgOf(kid(req))), ageGroups: AGE_GROUPS }));
  app.patch('/api/kindergarten', (req, res) => {
    const b = req.body ?? {}; const g = kgOf(kid(req));
    const slug = str(b.slug, String(g.slug)).toLowerCase();
    if (!isValidSlug(slug)) return res.status(400).json({ error: 'رابط الحضانة غير صالح' });
    if (one('SELECT id FROM kindergartens WHERE slug=? AND id<>?', slug, kid(req)))
      return res.status(409).json({ error: 'رابط الحضانة مستخدم من قبل' });
    run(`UPDATE kindergartens SET name=?, slug=?, city=?, currency=?, sibling_discount_pct=?,
      open_time=?, close_time=?, monthly_tuition_minor=?, registration_fee_minor=? WHERE id=?`,
      str(b.name, String(g.name)), slug, str(b.city, String(g.city)), str(b.currency, String(g.currency)),
      Math.min(90, Math.max(0, int(b.siblingDiscountPct, num(g.sibling_discount_pct)))),
      str(b.openTime, String(g.open_time)), str(b.closeTime, String(g.close_time)),
      Math.max(0, int(b.monthlyTuitionMinor, num(g.monthly_tuition_minor))),
      Math.max(0, int(b.registrationFeeMinor, num(g.registration_fee_minor))), kid(req));
    audit(kid(req), req.auth!.sub, 'kindergarten.update', 'kindergarten', kid(req));
    res.json({ kindergarten: pubKg(kgOf(kid(req))) });
  });

  // ---------- Teachers ----------
  app.get('/api/teachers', (req, res) => {
    const q = normalizeArabic(str(req.query.q));
    let rows = all('SELECT * FROM teachers WHERE kindergarten_id=? ORDER BY active DESC, name', kid(req))
      .map((t): Row => ({
        ...t, classCount: num(one('SELECT COUNT(*) AS c FROM classes WHERE kindergarten_id=? AND teacher_id=? AND active=1', kid(req), t.id)?.c),
      }));
    if (q) rows = rows.filter((t) => String(t.search_key).includes(q));
    res.json({ teachers: rows });
  });
  app.post('/api/teachers', (req, res) => {
    const b = req.body ?? {}; const name = str(b.name);
    if (!name) return res.status(400).json({ error: 'اسم المعلمة مطلوب' });
    const phone = str(b.phone) ? normalizePhone(str(b.phone)) : '';
    if (phone && !isValidPhone(phone)) return res.status(400).json({ error: 'رقم الهاتف غير صالح' });
    const r = run(`INSERT INTO teachers (kindergarten_id, name, phone, role_title, qualification, search_key)
      VALUES (?,?,?,?,?,?)`, kid(req), name, phone, str(b.roleTitle, 'معلمة') || 'معلمة',
      str(b.qualification), searchKey(name, phone, str(b.roleTitle)));
    audit(kid(req), req.auth!.sub, 'teacher.create', 'teacher', num(r.lastInsertRowid), name);
    res.status(201).json({ teacher: one('SELECT * FROM teachers WHERE kindergarten_id=? AND id=?', kid(req), r.lastInsertRowid) });
  });
  app.patch('/api/teachers/:id', (req, res) => {
    const t = one('SELECT * FROM teachers WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!t) return res.status(404).json({ error: 'المعلمة غير موجودة' });
    const b = req.body ?? {}; const name = str(b.name, String(t.name));
    const phone = b.phone !== undefined ? (str(b.phone) ? normalizePhone(str(b.phone)) : '') : String(t.phone);
    run(`UPDATE teachers SET name=?, phone=?, role_title=?, qualification=?, active=?, search_key=?
      WHERE kindergarten_id=? AND id=?`, name, phone,
      str(b.roleTitle, String(t.role_title)), str(b.qualification, String(t.qualification)),
      b.active === undefined ? t.active : b.active ? 1 : 0, searchKey(name, phone), kid(req), t.id);
    res.json({ teacher: one('SELECT * FROM teachers WHERE kindergarten_id=? AND id=?', kid(req), t.id) });
  });
  app.delete('/api/teachers/:id', (req, res) => {
    const r = run('UPDATE teachers SET active=0 WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'المعلمة غير موجودة' });
    res.json({ ok: true });
  });

  // ---------- Classes ----------
  app.get('/api/classes', (req, res) =>
    res.json({ classes: all('SELECT * FROM classes WHERE kindergarten_id=? ORDER BY active DESC, age_group, name', kid(req)).map(decorateClass), ageGroups: AGE_GROUPS }));
  const validClassInput = (req: Request, b: Row): string | null => {
    if (!ageGroupDef(str(b.ageGroup))) return 'الفئة العمرية غير صالحة';
    if (b.teacherId && !one('SELECT id FROM teachers WHERE kindergarten_id=? AND id=?', kid(req), int(b.teacherId)))
      return 'المعلمة غير موجودة';
    return null;
  };
  app.post('/api/classes', (req, res) => {
    const b = req.body ?? {};
    if (!str(b.name)) return res.status(400).json({ error: 'اسم الفصل مطلوب' });
    const err = validClassInput(req, b); if (err) return res.status(400).json({ error: err });
    const r = run(`INSERT INTO classes (kindergarten_id, name, age_group, teacher_id, staff_count, capacity, room)
      VALUES (?,?,?,?,?,?,?)`, kid(req), str(b.name), str(b.ageGroup),
      b.teacherId ? int(b.teacherId) : null, Math.max(0, int(b.staffCount, 1)),
      Math.max(1, int(b.capacity, 20)), str(b.room));
    audit(kid(req), req.auth!.sub, 'class.create', 'class', num(r.lastInsertRowid), str(b.name));
    res.status(201).json({ class: decorateClass(one('SELECT * FROM classes WHERE kindergarten_id=? AND id=?', kid(req), r.lastInsertRowid)!) });
  });
  app.patch('/api/classes/:id', (req, res) => {
    const c = one('SELECT * FROM classes WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!c) return res.status(404).json({ error: 'الفصل غير موجود' });
    const b = req.body ?? {};
    const merged: Row = { ageGroup: str(b.ageGroup, String(c.age_group)), teacherId: b.teacherId !== undefined ? b.teacherId : c.teacher_id };
    const err = validClassInput(req, merged); if (err) return res.status(400).json({ error: err });
    run(`UPDATE classes SET name=?, age_group=?, teacher_id=?, staff_count=?, capacity=?, room=?, active=?
      WHERE kindergarten_id=? AND id=?`, str(b.name, String(c.name)), merged.ageGroup,
      merged.teacherId ? int(merged.teacherId) : null,
      Math.max(0, int(b.staffCount, num(c.staff_count))), Math.max(1, int(b.capacity, num(c.capacity))),
      str(b.room, String(c.room)), b.active === undefined ? c.active : b.active ? 1 : 0, kid(req), c.id);
    res.json({ class: decorateClass(one('SELECT * FROM classes WHERE kindergarten_id=? AND id=?', kid(req), c.id)!) });
  });
  app.delete('/api/classes/:id', (req, res) => {
    const r = run('UPDATE classes SET active=0 WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'الفصل غير موجود' });
    res.json({ ok: true });
  });

  // ---------- Children ----------
  app.get('/api/children', (req, res) => {
    const q = normalizeArabic(str(req.query.q));
    const classId = int(req.query.classId); const status = str(req.query.status);
    let rows = all('SELECT * FROM children WHERE kindergarten_id=? ORDER BY status, name', kid(req))
      .map((c) => decorateChild(c));
    if (q) rows = rows.filter((c) => searchKey(String(c.name), String(c.code)).includes(q));
    if (classId) rows = rows.filter((c) => num(c.class_id) === classId);
    if (status) rows = rows.filter((c) => c.status === status);
    res.json({ children: rows });
  });
  app.post('/api/children', (req, res) => {
    const b = req.body ?? {}; const name = str(b.name);
    if (!name) return res.status(400).json({ error: 'اسم الطفل مطلوب' });
    if (!isDate(b.birthDate)) return res.status(400).json({ error: 'تاريخ ميلاد الطفل مطلوب (YYYY-MM-DD)' });
    if (String(b.birthDate) > todayISO()) return res.status(400).json({ error: 'تاريخ الميلاد في المستقبل' });
    let cls: Row | undefined;
    if (b.classId) {
      cls = one('SELECT * FROM classes WHERE kindergarten_id=? AND id=?', kid(req), int(b.classId));
      if (!cls) return res.status(404).json({ error: 'الفصل غير موجود' });
    }
    let code = childCode(Date.now() % 100000000 + Math.floor(Math.random() * 997));
    while (one('SELECT id FROM children WHERE kindergarten_id=? AND code=?', kid(req), code))
      code = childCode(Math.floor(Math.random() * 100000000));
    const r = run(`INSERT INTO children (kindergarten_id, class_id, name, code, birth_date, gender, family_id,
      national_id_last4, allergies, medical_notes, notes, enrolled_on, search_key)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`, kid(req), cls ? cls.id : null, name, code, b.birthDate,
      str(b.gender), str(b.familyId), nationalIdLast4(str(b.nationalId)), str(b.allergies),
      str(b.medicalNotes), str(b.notes), isDate(b.enrolledOn) ? b.enrolledOn : todayISO(),
      searchKey(name, code));
    const child = decorateChild(one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), r.lastInsertRowid)!);
    audit(kid(req), req.auth!.sub, 'child.create', 'child', num(r.lastInsertRowid), name);
    res.status(201).json({ child, placementWarning: (child.placement as Row).fits === false ? (child.placement as Row).message : null });
  });
  app.get('/api/children/:id', (req, res) => {
    const c = one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!c) return res.status(404).json({ error: 'الطفل غير موجود' });
    const fees = all('SELECT * FROM fees WHERE kindergarten_id=? AND child_id=? ORDER BY start_date DESC', kid(req), c.id).map((f) => decorateFee(f));
    const attendance = all('SELECT * FROM attendance WHERE kindergarten_id=? AND child_id=? ORDER BY date DESC LIMIT 60', kid(req), c.id);
    const reports = all('SELECT * FROM daily_reports WHERE kindergarten_id=? AND child_id=? ORDER BY date DESC LIMIT 30', kid(req), c.id);
    const pickups = all('SELECT * FROM pickups WHERE kindergarten_id=? AND child_id=? ORDER BY id DESC LIMIT 30', kid(req), c.id);
    const observations = all('SELECT * FROM milestone_observations WHERE kindergarten_id=? AND child_id=?', kid(req), c.id);
    const placement = placementCheck(String(c.birth_date), todayISO());
    const group = (placement.suggestedGroup ?? 'preschool') as AgeGroupKey;
    res.json({
      child: decorateChild(c), fees, attendance, reports, pickups,
      milestones: {
        group, disclaimer: MILESTONE_DISCLAIMER, statusLabels: MILESTONE_STATUS_AR,
        defs: MILESTONES.filter((m) => m.group === group), observations,
        progress: milestoneProgress(group, observations.map((o) => ({ milestoneKey: String(o.milestone_key), status: String(o.status) }))),
      },
    });
  });
  app.patch('/api/children/:id', (req, res) => {
    const c = one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!c) return res.status(404).json({ error: 'الطفل غير موجود' });
    const b = req.body ?? {}; const name = str(b.name, String(c.name));
    const birthDate = isDate(b.birthDate) ? b.birthDate : String(c.birth_date);
    if (birthDate > todayISO()) return res.status(400).json({ error: 'تاريخ الميلاد في المستقبل' });
    let classId: unknown = c.class_id;
    if (b.classId !== undefined) {
      if (b.classId && !one('SELECT id FROM classes WHERE kindergarten_id=? AND id=?', kid(req), int(b.classId)))
        return res.status(404).json({ error: 'الفصل غير موجود' });
      classId = b.classId ? int(b.classId) : null;
    }
    run(`UPDATE children SET class_id=?, name=?, birth_date=?, gender=?, family_id=?, national_id_last4=?,
      allergies=?, medical_notes=?, notes=?, status=?, search_key=? WHERE kindergarten_id=? AND id=?`,
      classId, name, birthDate, str(b.gender, String(c.gender)), str(b.familyId, String(c.family_id)),
      b.nationalId !== undefined ? nationalIdLast4(str(b.nationalId)) : c.national_id_last4,
      str(b.allergies, String(c.allergies)), str(b.medicalNotes, String(c.medical_notes)),
      str(b.notes, String(c.notes)),
      ['active', 'inactive'].includes(str(b.status)) ? str(b.status) : c.status,
      searchKey(name, String(c.code)), kid(req), c.id);
    const child = decorateChild(one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), c.id)!);
    res.json({ child, placementWarning: (child.placement as Row).fits === false ? (child.placement as Row).message : null });
  });
  app.delete('/api/children/:id', (req, res) => {
    const r = run("UPDATE children SET status='inactive' WHERE kindergarten_id=? AND id=?", kid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'الطفل غير موجود' });
    audit(kid(req), req.auth!.sub, 'child.deactivate', 'child', int(req.params.id));
    res.json({ ok: true });
  });
  app.get('/api/children/:id/card', async (req, res) => {
    const c = one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!c) return res.status(404).json({ error: 'الطفل غير موجود' });
    const qr = await QRCode.toDataURL(String(c.code), { width: 320, margin: 1 });
    res.json({ child: decorateChild(c), kindergarten: pubKg(kgOf(kid(req))), qr });
  });

  // ---------- Guardians ----------
  app.get('/api/guardians', (req, res) => {
    const childId = int(req.query.childId);
    const rows = childId
      ? guardiansOf(kid(req), childId)
      : all('SELECT * FROM guardians WHERE kindergarten_id=? ORDER BY name', kid(req));
    res.json({ guardians: rows.map(pubGuardian) });
  });
  app.post('/api/guardians', (req, res) => {
    const b = req.body ?? {};
    const child = one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(b.childId));
    if (!child) return res.status(404).json({ error: 'الطفل غير موجود' });
    if (!str(b.name)) return res.status(400).json({ error: 'اسم ولي الأمر مطلوب' });
    if (!isValidPhone(str(b.phone))) return res.status(400).json({ error: 'رقم هاتف ولي الأمر غير صالح' });
    const code = str(b.pickupCode);
    if (code && !isValidPickupCode(code)) return res.status(400).json({ error: 'كود الاستلام ٤–٦ أرقام' });
    const phone = normalizePhone(str(b.phone));
    const r = run(`INSERT INTO guardians (kindergarten_id, child_id, name, relation, phone, authorized_pickup, pickup_code_hash, search_key)
      VALUES (?,?,?,?,?,?,?,?)`, kid(req), child.id, str(b.name), str(b.relation), phone,
      b.authorizedPickup === false ? 0 : 1, code ? hashPassword(normalizeArabic(code)) : '',
      searchKey(str(b.name), phone));
    audit(kid(req), req.auth!.sub, 'guardian.create', 'guardian', num(r.lastInsertRowid), str(b.name));
    res.status(201).json({ guardian: pubGuardian(one('SELECT * FROM guardians WHERE kindergarten_id=? AND id=?', kid(req), r.lastInsertRowid)!) });
  });
  app.patch('/api/guardians/:id', (req, res) => {
    const g = one('SELECT * FROM guardians WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!g) return res.status(404).json({ error: 'ولي الأمر غير موجود' });
    const b = req.body ?? {};
    const phone = b.phone !== undefined ? normalizePhone(str(b.phone)) : String(g.phone);
    if (!isValidPhone(phone)) return res.status(400).json({ error: 'رقم الهاتف غير صالح' });
    const code = str(b.pickupCode);
    if (code && !isValidPickupCode(code)) return res.status(400).json({ error: 'كود الاستلام ٤–٦ أرقام' });
    run(`UPDATE guardians SET name=?, relation=?, phone=?, authorized_pickup=?, pickup_code_hash=?, search_key=?
      WHERE kindergarten_id=? AND id=?`, str(b.name, String(g.name)), str(b.relation, String(g.relation)),
      phone, b.authorizedPickup === undefined ? g.authorized_pickup : b.authorizedPickup ? 1 : 0,
      code ? hashPassword(normalizeArabic(code)) : g.pickup_code_hash,
      searchKey(str(b.name, String(g.name)), phone), kid(req), g.id);
    res.json({ guardian: pubGuardian(one('SELECT * FROM guardians WHERE kindergarten_id=? AND id=?', kid(req), g.id)!) });
  });
  app.delete('/api/guardians/:id', (req, res) => {
    const r = run('DELETE FROM guardians WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'ولي الأمر غير موجود' });
    audit(kid(req), req.auth!.sub, 'guardian.delete', 'guardian', int(req.params.id));
    res.json({ ok: true });
  });

  // ---------- Attendance ----------
  app.get('/api/attendance', (req, res) => {
    const date = isDate(req.query.date) ? String(req.query.date) : todayISO();
    const classId = int(req.query.classId);
    let children = all("SELECT * FROM children WHERE kindergarten_id=? AND status='active' ORDER BY name", kid(req));
    if (classId) children = children.filter((c) => num(c.class_id) === classId);
    const records = children.map((c) => {
      const rec = one('SELECT * FROM attendance WHERE kindergarten_id=? AND child_id=? AND date=?', kid(req), c.id, date);
      const cls = c.class_id ? one('SELECT name FROM classes WHERE kindergarten_id=? AND id=?', kid(req), c.class_id) : undefined;
      return {
        childId: c.id, childName: c.name, childCode: c.code, classId: c.class_id, className: cls?.name ?? null,
        allergies: c.allergies, status: rec?.status ?? null, statusAr: rec ? ATTENDANCE_AR[rec.status as AttendanceStatus] : null,
        checkInTime: rec?.check_in_time ?? '', checkOutTime: rec?.check_out_time ?? '', note: rec?.note ?? '',
      };
    });
    res.json({
      date, records,
      summary: {
        total: records.length,
        present: records.filter((r) => r.status === 'present').length,
        late: records.filter((r) => r.status === 'late').length,
        absent: records.filter((r) => r.status === 'absent').length,
        sick: records.filter((r) => r.status === 'sick').length,
        unmarked: records.filter((r) => !r.status).length,
      },
    });
  });
  const markAttendance = (kgId: number, childId: number, date: string, status: string, checkIn: string, note: string) => {
    run(`INSERT INTO attendance (kindergarten_id, child_id, date, status, check_in_time, note) VALUES (?,?,?,?,?,?)
      ON CONFLICT(kindergarten_id, child_id, date) DO UPDATE SET status=excluded.status,
      check_in_time=CASE WHEN excluded.check_in_time<>'' THEN excluded.check_in_time ELSE attendance.check_in_time END,
      note=excluded.note`, kgId, childId, date, status, checkIn, note);
    return one('SELECT * FROM attendance WHERE kindergarten_id=? AND child_id=? AND date=?', kgId, childId, date)!;
  };
  app.post('/api/attendance', (req, res) => {
    const b = req.body ?? {};
    const child = one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(b.childId));
    if (!child) return res.status(404).json({ error: 'الطفل غير موجود' });
    const date = isDate(b.date) ? b.date : todayISO();
    const status = str(b.status, 'present');
    if (!['present', 'absent', 'late', 'sick'].includes(status)) return res.status(400).json({ error: 'حالة الحضور غير صالحة' });
    const rec = markAttendance(kid(req), num(child.id), date, status, str(b.checkInTime), str(b.note));
    audit(kid(req), req.auth!.sub, 'attendance.mark', 'child', num(child.id), `${date} ${status}`);
    res.status(201).json({ attendance: rec });
  });
  app.post('/api/attendance/bulk', (req, res) => {
    const date = isDate(req.body?.date) ? req.body.date : todayISO();
    const records = Array.isArray(req.body?.records) ? req.body.records : [];
    let saved = 0;
    for (const r of records as Row[]) {
      const child = one('SELECT id FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(r.childId));
      const status = str(r.status);
      if (!child || !['present', 'absent', 'late', 'sick'].includes(status)) continue;
      markAttendance(kid(req), num(child.id), date, status, str(r.checkInTime), str(r.note));
      saved++;
    }
    audit(kid(req), req.auth!.sub, 'attendance.bulk', 'attendance', null, `${date}: ${saved}`);
    res.json({ ok: true, saved, date });
  });

  // ---------- Authorized pickup ----------
  app.post('/api/pickup', (req, res) => {
    const b = req.body ?? {};
    const child = one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(b.childId));
    if (!child) return res.status(404).json({ error: 'الطفل غير موجود', allowed: false });
    const guardians = guardiansOf(kid(req), num(child.id));
    const guardianId = b.guardianId ? int(b.guardianId) : null;
    const guardian = guardians.find((g) => num(g.id) === guardianId);
    const code = normalizeArabic(str(b.pickupCode));
    const codeMatches = Boolean(guardian?.pickup_code_hash) && code.length > 0
      && verifyPassword(code, String(guardian!.pickup_code_hash));
    const decision = pickupDecision(
      guardians.map((g) => ({ id: num(g.id), name: String(g.name), authorizedPickup: Boolean(g.authorized_pickup) })),
      guardianId, codeMatches);
    const r = run(`INSERT INTO pickups (kindergarten_id, child_id, guardian_id, guardian_name, verified, reason, note)
      VALUES (?,?,?,?,?,?,?)`, kid(req), child.id, guardian ? guardian.id : null,
      guardian ? guardian.name : str(b.guardianName), decision.allowed ? 1 : 0, decision.reason, str(b.note));
    audit(kid(req), req.auth!.sub, decision.allowed ? 'pickup.verified' : 'pickup.rejected',
      'child', num(child.id), decision.message);
    if (!decision.allowed)
      return res.status(403).json({ error: decision.message, allowed: false, reason: decision.reason, pickupId: r.lastInsertRowid });
    const nowTime = new Date().toISOString().slice(11, 16);
    run(`UPDATE attendance SET check_out_time=? WHERE kindergarten_id=? AND child_id=? AND date=?`,
      nowTime, kid(req), child.id, todayISO());
    const phone = String(guardian!.phone);
    notify(kid(req), 'child_picked_up', phone, `تم تسليم ${child.name} إلى ${guardian!.name} بعد التحقق من كود الاستلام.`);
    res.status(201).json({
      allowed: true, message: decision.message, pickupId: r.lastInsertRowid,
      child: { id: child.id, name: child.name, code: child.code },
      guardian: pubGuardian(guardian!),
    });
  });
  app.get('/api/pickups', (req, res) => {
    const date = isDate(req.query.date) ? String(req.query.date) : null;
    const rows = all(`SELECT p.*, c.name AS child_name, c.code AS child_code FROM pickups p
      JOIN children c ON c.id=p.child_id AND c.kindergarten_id=p.kindergarten_id
      WHERE p.kindergarten_id=? ${date ? 'AND date(p.picked_at)=?' : ''} ORDER BY p.id DESC LIMIT 100`,
      ...(date ? [kid(req), date] : [kid(req)]));
    res.json({ pickups: rows });
  });

  // ---------- Fees / tuition ----------
  app.get('/api/fees', (req, res) => {
    const rows = all('SELECT * FROM fees WHERE kindergarten_id=? ORDER BY start_date DESC, id DESC', kid(req))
      .map((f) => decorateFee(f));
    res.json({ fees: rows });
  });
  app.post('/api/fees', (req, res) => {
    const b = req.body ?? {}; const kg = kgOf(kid(req));
    const child = one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(b.childId));
    if (!child) return res.status(404).json({ error: 'الطفل غير موجود' });
    const months = Math.min(12, Math.max(1, int(b.months, 1)));
    const monthlyMinor = b.monthlyMinor !== undefined ? Math.max(0, int(b.monthlyMinor)) : num(kg.monthly_tuition_minor);
    const registrationMinor = b.registrationMinor !== undefined ? Math.max(0, int(b.registrationMinor)) : num(kg.registration_fee_minor);
    const startDate = isDate(b.startDate) ? b.startDate : todayISO();
    let siblingIndex = 0;
    if (String(child.family_id || '')) {
      const row = one(`SELECT COUNT(DISTINCT f.child_id) AS c FROM fees f
        JOIN children c ON c.id=f.child_id AND c.kindergarten_id=f.kindergarten_id
        WHERE f.kindergarten_id=? AND c.family_id=? AND c.id<>? AND f.status='active'`,
        kid(req), child.family_id, child.id);
      siblingIndex = num(row?.c);
    }
    const price = priceTuition(monthlyMinor, months, registrationMinor, siblingIndex, num(kg.sibling_discount_pct));
    const r = run(`INSERT INTO fees (kindergarten_id, child_id, term_label, months, monthly_minor, registration_minor,
      sibling_index, discount_pct, discount_minor, total_minor, start_date) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
      kid(req), child.id, str(b.termLabel), months, monthlyMinor, registrationMinor, siblingIndex,
      price.discountPct, price.discountMinor, price.totalMinor, startDate);
    const feeId = num(r.lastInsertRowid);
    for (const inst of installmentSchedule(price.totalMinor, Math.min(12, Math.max(1, int(b.installments, months))), startDate))
      run('INSERT INTO installments (kindergarten_id, fee_id, seq, due_date, amount_minor) VALUES (?,?,?,?,?)',
        kid(req), feeId, inst.seq, inst.dueDate, inst.amountMinor);
    audit(kid(req), req.auth!.sub, 'fee.create', 'fee', feeId, String(child.name));
    const guardian = guardiansOf(kid(req), num(child.id))[0];
    if (guardian) notify(kid(req), 'fee_created', String(guardian.phone),
      `أقساط ${child.name} في ${kg.name}: المجموع ${moneyAr(price.totalMinor, String(kg.currency))}${price.discountPct ? ` بعد خصم أخوة ${price.discountPct}٪` : ''}.`);
    res.status(201).json({ fee: decorateFee(one('SELECT * FROM fees WHERE kindergarten_id=? AND id=?', kid(req), feeId)!) });
  });
  app.post('/api/fees/:id/payments', async (req, res) => {
    const kg = kgOf(kid(req));
    const fee = one('SELECT * FROM fees WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!fee) return res.status(404).json({ error: 'القسط/الرسوم غير موجودة' });
    const amount = int(req.body?.amountMinor);
    if (amount <= 0) return res.status(400).json({ error: 'المبلغ يجب أن يكون أكبر من صفر' });
    const dec = decorateFee(fee);
    if (amount > num(dec.balanceMinor))
      return res.status(400).json({ error: `المبلغ أكبر من الرصيد المستحق (${moneyAr(num(dec.balanceMinor), String(kg.currency))})` });
    const receipt = `RC-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
    const r = run(`INSERT INTO payments (kindergarten_id, fee_id, child_id, amount_minor, method, receipt_code, note)
      VALUES (?,?,?,?,?,?,?)`, kid(req), fee.id, fee.child_id, amount,
      str(req.body?.method, 'cash') || 'cash', receipt, str(req.body?.note));
    let remaining = amount;
    for (const inst of all('SELECT * FROM installments WHERE kindergarten_id=? AND fee_id=? ORDER BY due_date, seq', kid(req), fee.id)) {
      if (remaining <= 0) break;
      const owed = num(inst.amount_minor) - num(inst.paid_minor);
      if (owed <= 0) continue;
      const pay = Math.min(owed, remaining);
      run('UPDATE installments SET paid_minor=paid_minor+? WHERE kindergarten_id=? AND id=?', pay, kid(req), inst.id);
      remaining -= pay;
    }
    audit(kid(req), req.auth!.sub, 'payment.create', 'payment', num(r.lastInsertRowid), receipt);
    const child = one('SELECT name FROM children WHERE kindergarten_id=? AND id=?', kid(req), fee.child_id);
    const guardian = guardiansOf(kid(req), num(fee.child_id))[0];
    if (guardian) notify(kid(req), 'payment_received', String(guardian.phone),
      `تم استلام دفعة ${moneyAr(amount, String(kg.currency))} عن ${child?.name ?? ''} — إيصال ${receipt}. شكرًا لكم.`);
    const qr = await QRCode.toDataURL(receipt, { width: 240, margin: 1 });
    res.status(201).json({
      payment: one('SELECT * FROM payments WHERE kindergarten_id=? AND id=?', kid(req), r.lastInsertRowid),
      fee: decorateFee(one('SELECT * FROM fees WHERE kindergarten_id=? AND id=?', kid(req), fee.id)!), qr,
    });
  });
  app.get('/api/payments', (req, res) => {
    const payments = all(`SELECT p.*, c.name AS child_name FROM payments p
      JOIN children c ON c.id=p.child_id AND c.kindergarten_id=p.kindergarten_id
      WHERE p.kindergarten_id=? ORDER BY p.paid_at DESC LIMIT 200`, kid(req));
    const overdue = all(`SELECT i.*, c.name AS child_name, f.child_id FROM installments i
      JOIN fees f ON f.id=i.fee_id AND f.kindergarten_id=i.kindergarten_id
      JOIN children c ON c.id=f.child_id AND c.kindergarten_id=i.kindergarten_id
      WHERE i.kindergarten_id=? AND i.paid_minor < i.amount_minor AND i.due_date < ? ORDER BY i.due_date`,
      kid(req), todayISO());
    res.json({ payments, overdue });
  });
  app.get('/api/payments/:id/receipt', async (req, res) => {
    const p = one(`SELECT p.*, c.name AS child_name, c.code AS child_code FROM payments p
      JOIN children c ON c.id=p.child_id AND c.kindergarten_id=p.kindergarten_id
      WHERE p.kindergarten_id=? AND p.id=?`, kid(req), int(req.params.id));
    if (!p) return res.status(404).json({ error: 'الإيصال غير موجود' });
    const qr = await QRCode.toDataURL(String(p.receipt_code), { width: 240, margin: 1 });
    res.json({ payment: p, kindergarten: pubKg(kgOf(kid(req))), qr });
  });

  // ---------- Daily reports ----------
  app.get('/api/daily-reports', (req, res) => {
    const date = isDate(req.query.date) ? String(req.query.date) : todayISO();
    const childId = int(req.query.childId);
    const rows = childId
      ? all('SELECT * FROM daily_reports WHERE kindergarten_id=? AND child_id=? ORDER BY date DESC LIMIT 30', kid(req), childId)
      : all(`SELECT r.*, c.name AS child_name, c.code AS child_code FROM daily_reports r
          JOIN children c ON c.id=r.child_id AND c.kindergarten_id=r.kindergarten_id
          WHERE r.kindergarten_id=? AND r.date=? ORDER BY c.name`, kid(req), date);
    res.json({ date, reports: rows });
  });
  app.post('/api/daily-reports', (req, res) => {
    const b = req.body ?? {};
    const child = one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(b.childId));
    if (!child) return res.status(404).json({ error: 'الطفل غير موجود' });
    const date = isDate(b.date) ? b.date : todayISO();
    run(`INSERT INTO daily_reports (kindergarten_id, child_id, date, meals, nap_minutes, mood, activities, note)
      VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(kindergarten_id, child_id, date) DO UPDATE SET
      meals=excluded.meals, nap_minutes=excluded.nap_minutes, mood=excluded.mood,
      activities=excluded.activities, note=excluded.note`,
      kid(req), child.id, date, str(b.meals), Math.max(0, int(b.napMinutes)), str(b.mood),
      str(b.activities), str(b.note));
    audit(kid(req), req.auth!.sub, 'daily_report.upsert', 'child', num(child.id), date);
    const guardian = guardiansOf(kid(req), num(child.id))[0];
    if (guardian && date === todayISO())
      notify(kid(req), 'daily_report_ready', String(guardian.phone),
        `تقرير ${child.name} اليومي جاهز في بوابة الأهل: وجبات وقيلولة ومزاج وأنشطة.`);
    res.status(201).json({
      report: one('SELECT * FROM daily_reports WHERE kindergarten_id=? AND child_id=? AND date=?', kid(req), child.id, date),
    });
  });

  // ---------- Meal plans & allergy flags ----------
  const mealWithConflicts = (kgId: number, meal: Row): Row => {
    const mealText = `${meal.title}, ${meal.ingredients}, ${meal.allergens}`;
    const conflicts = all("SELECT id, name, code, allergies FROM children WHERE kindergarten_id=? AND status='active' AND allergies<>''", kgId)
      .map((c) => ({ childId: c.id, childName: c.name, childCode: c.code, allergies: c.allergies, conflicts: allergyConflicts(String(c.allergies), mealText) }))
      .filter((c) => c.conflicts.length > 0);
    return { ...meal, conflicts, disclaimer: ALLERGY_DISCLAIMER };
  };
  app.get('/api/meals', (req, res) => {
    const date = isDate(req.query.date) ? String(req.query.date) : todayISO();
    const meals = all('SELECT * FROM meal_plans WHERE kindergarten_id=? AND date=? ORDER BY id', kid(req), date)
      .map((m) => mealWithConflicts(kid(req), m));
    res.json({ date, meals, disclaimer: ALLERGY_DISCLAIMER });
  });
  app.post('/api/meals', (req, res) => {
    const b = req.body ?? {};
    if (!str(b.title)) return res.status(400).json({ error: 'اسم الوجبة مطلوب' });
    const date = isDate(b.date) ? b.date : todayISO();
    const r = run('INSERT INTO meal_plans (kindergarten_id, date, title, ingredients, allergens) VALUES (?,?,?,?,?)',
      kid(req), date, str(b.title), str(b.ingredients), str(b.allergens));
    audit(kid(req), req.auth!.sub, 'meal.create', 'meal', num(r.lastInsertRowid), str(b.title));
    res.status(201).json({ meal: mealWithConflicts(kid(req), one('SELECT * FROM meal_plans WHERE kindergarten_id=? AND id=?', kid(req), r.lastInsertRowid)!) });
  });
  app.delete('/api/meals/:id', (req, res) => {
    const r = run('DELETE FROM meal_plans WHERE kindergarten_id=? AND id=?', kid(req), int(req.params.id));
    if (!num(r.changes)) return res.status(404).json({ error: 'الوجبة غير موجودة' });
    res.json({ ok: true });
  });

  // ---------- Milestone observations ----------
  app.get('/api/milestones', (req, res) => {
    const childId = int(req.query.childId);
    const child = childId ? one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), childId) : undefined;
    if (childId && !child) return res.status(404).json({ error: 'الطفل غير موجود' });
    const group = child
      ? ((placementCheck(String(child.birth_date), todayISO()).suggestedGroup ?? 'preschool') as AgeGroupKey)
      : null;
    const observations = child
      ? all('SELECT * FROM milestone_observations WHERE kindergarten_id=? AND child_id=?', kid(req), child.id) : [];
    res.json({
      disclaimer: MILESTONE_DISCLAIMER, statusLabels: MILESTONE_STATUS_AR, ageGroups: AGE_GROUPS,
      group, defs: group ? MILESTONES.filter((m) => m.group === group) : MILESTONES, observations,
      progress: group ? milestoneProgress(group, observations.map((o) => ({ milestoneKey: String(o.milestone_key), status: String(o.status) }))) : null,
    });
  });
  app.post('/api/milestones', (req, res) => {
    const b = req.body ?? {};
    const child = one('SELECT * FROM children WHERE kindergarten_id=? AND id=?', kid(req), int(b.childId));
    if (!child) return res.status(404).json({ error: 'الطفل غير موجود' });
    const def = MILESTONES.find((m) => m.key === str(b.milestoneKey));
    if (!def) return res.status(400).json({ error: 'بند الملاحظة غير معروف' });
    const status = str(b.status, 'observed');
    if (!['observed', 'emerging', 'not_yet'].includes(status)) return res.status(400).json({ error: 'حالة الملاحظة غير صالحة' });
    const observedOn = isDate(b.observedOn) ? b.observedOn : todayISO();
    run(`INSERT INTO milestone_observations (kindergarten_id, child_id, milestone_key, status, observed_on, note)
      VALUES (?,?,?,?,?,?) ON CONFLICT(kindergarten_id, child_id, milestone_key) DO UPDATE SET
      status=excluded.status, observed_on=excluded.observed_on, note=excluded.note`,
      kid(req), child.id, def.key, status, observedOn, str(b.note));
    audit(kid(req), req.auth!.sub, 'milestone.observe', 'child', num(child.id), def.key);
    res.status(201).json({
      observation: one('SELECT * FROM milestone_observations WHERE kindergarten_id=? AND child_id=? AND milestone_key=?', kid(req), child.id, def.key),
      disclaimer: MILESTONE_DISCLAIMER,
    });
  });

  // ---------- Dashboard / reports / logs ----------
  app.get('/api/dashboard', (req, res) => {
    const kg = kgOf(kid(req)); const today = todayISO();
    const children = all('SELECT * FROM children WHERE kindergarten_id=?', kid(req)).map((c) => decorateChild(c, today));
    const active = children.filter((c) => c.status === 'active');
    const classes = all('SELECT * FROM classes WHERE kindergarten_id=? AND active=1 ORDER BY age_group, name', kid(req)).map(decorateClass);
    const fees = all('SELECT * FROM fees WHERE kindergarten_id=?', kid(req));
    const installments = all('SELECT * FROM installments WHERE kindergarten_id=?', kid(req))
      .map((i) => ({ amountMinor: num(i.amount_minor), paidMinor: num(i.paid_minor), dueDate: String(i.due_date) }));
    const revenue = revenueSummary(
      fees.map((f) => ({ monthlyMinor: num(f.monthly_minor), discountPct: num(f.discount_pct), status: String(f.status) })),
      installments, today);
    const todayAtt = all('SELECT status, COUNT(*) AS c FROM attendance WHERE kindergarten_id=? AND date=? GROUP BY status', kid(req), today);
    const attCount = (s: string) => num(todayAtt.find((r) => r.status === s)?.c);
    const mealsToday = all('SELECT * FROM meal_plans WHERE kindergarten_id=? AND date=?', kid(req), today)
      .map((m) => mealWithConflicts(kid(req), m));
    const allergyAlerts = mealsToday.flatMap((m) =>
      (m.conflicts as Row[]).map((c) => ({ meal: m.title, ...c })));
    const collectedThisMonth = num(one(`SELECT COALESCE(SUM(amount_minor),0) AS s FROM payments
      WHERE kindergarten_id=? AND substr(paid_at,1,7)=?`, kid(req), today.slice(0, 7))?.s);
    res.json({
      kindergarten: pubKg(kg), totalChildren: active.length,
      totalTeachers: num(one('SELECT COUNT(*) AS c FROM teachers WHERE kindergarten_id=? AND active=1', kid(req))?.c),
      classes, ratioWarnings: classes.filter((c) => !(c.ratio as Row).ok),
      placementWarnings: active.filter((c) => (c.placement as Row).fits === false)
        .map((c) => ({ id: c.id, name: c.name, className: c.className, message: (c.placement as Row).message })),
      todayAttendance: {
        present: attCount('present'), late: attCount('late'), absent: attCount('absent'),
        sick: attCount('sick'),
        unmarked: Math.max(0, active.length - todayAtt.reduce((s, r) => s + num(r.c), 0)),
      },
      revenue, collectedThisMonth, allergyAlerts, allergyDisclaimer: ALLERGY_DISCLAIMER,
      reportsToday: num(one('SELECT COUNT(*) AS c FROM daily_reports WHERE kindergarten_id=? AND date=?', kid(req), today)?.c),
      pickupsToday: num(one("SELECT COUNT(*) AS c FROM pickups WHERE kindergarten_id=? AND date(picked_at)=date('now') AND verified=1", kid(req))?.c),
      rejectedPickupsToday: num(one("SELECT COUNT(*) AS c FROM pickups WHERE kindergarten_id=? AND date(picked_at)=date('now') AND verified=0", kid(req))?.c),
      overdueChildren: active.filter((c) => num(c.overdueMinor) > 0)
        .sort((a, b) => num(b.overdueMinor) - num(a.overdueMinor)).slice(0, 10),
    });
  });
  const sendCsv = (res: Response, filename: string, csv: string) => {
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(csv);
  };
  app.get('/api/reports/children.csv', (req, res) => {
    const rows = all('SELECT * FROM children WHERE kindergarten_id=? ORDER BY name', kid(req)).map((c) => {
      const d = decorateChild(c);
      const guardian = guardiansOf(kid(req), num(c.id))[0];
      return [c.name, c.code, c.birth_date, (d.placement as Row).ageLabel, d.className ?? '',
        c.status === 'active' ? 'فعّال' : 'غير فعّال', c.allergies, maskNationalId(String(c.national_id_last4 ?? '')),
        guardian?.name ?? '', guardian?.phone ?? '', num(d.balanceMinor) / 100,
        (d.attendanceStats as Row).attendanceRatePct];
    });
    sendCsv(res, 'hadana-children.csv', buildCsv(
      ['اسم الطفل', 'الكود', 'تاريخ الميلاد', 'العمر', 'الفصل', 'الحالة', 'الحساسية', 'الهوية (آخر ٤)', 'ولي الأمر', 'هاتف ولي الأمر', 'الرصيد المستحق', 'نسبة الحضور ٪'],
      rows as (string | number | null | undefined)[][]));
  });
  app.get('/api/reports/payments.csv', (req, res) => {
    const rows = all(`SELECT p.*, c.name AS child_name FROM payments p
      JOIN children c ON c.id=p.child_id AND c.kindergarten_id=p.kindergarten_id
      WHERE p.kindergarten_id=? ORDER BY p.paid_at`, kid(req))
      .map((p) => [p.paid_at, p.child_name, num(p.amount_minor) / 100, p.method, p.receipt_code, p.note]);
    sendCsv(res, 'hadana-payments.csv', buildCsv(['التاريخ', 'الطفل', 'المبلغ', 'الطريقة', 'الإيصال', 'ملاحظة'],
      rows as (string | number | null | undefined)[][]));
  });
  app.get('/api/reports/attendance.csv', (req, res) => {
    const rows = all(`SELECT a.*, c.name AS child_name, c.code FROM attendance a
      JOIN children c ON c.id=a.child_id AND c.kindergarten_id=a.kindergarten_id
      WHERE a.kindergarten_id=? ORDER BY a.date, c.name`, kid(req))
      .map((a) => [a.date, a.child_name, a.code, ATTENDANCE_AR[a.status as AttendanceStatus] ?? a.status,
        a.check_in_time, a.check_out_time, a.note]);
    sendCsv(res, 'hadana-attendance.csv', buildCsv(['التاريخ', 'الطفل', 'الكود', 'الحالة', 'الدخول', 'الخروج', 'ملاحظة'],
      rows as (string | number | null | undefined)[][]));
  });
  app.get('/api/notifications', (req, res) =>
    res.json({ notifications: all('SELECT * FROM notifications WHERE kindergarten_id=? ORDER BY id DESC LIMIT 100', kid(req)) }));
  app.get('/api/audit', (req, res) =>
    res.json({ audit: all('SELECT * FROM audit_log WHERE kindergarten_id=? ORDER BY id DESC LIMIT 100', kid(req)) }));

  // ---------- Parent portal (public, guardian phone + child code) ----------
  const portalHits = new Map<string, { count: number; reset: number }>();
  const portalRateLimited = (key: string): boolean => {
    const now = Date.now(); const hit = portalHits.get(key);
    if (!hit || hit.reset < now) { portalHits.set(key, { count: 1, reset: now + 10 * 60000 }); return false; }
    hit.count++; return hit.count > 30;
  };
  const GENERIC = 'بيانات الدخول غير صحيحة — تحقق من رقم الهاتف وكود الطفل';
  function portalChild(req: Request, res: Response): { kg: Row; child: Row; guardian: Row } | null {
    const key = `${req.ip}:${req.params.slug}`;
    if (portalRateLimited(key)) { res.status(429).json({ error: 'محاولات كثيرة — حاول بعد قليل' }); return null; }
    const kg = one('SELECT * FROM kindergartens WHERE slug=?', str(req.params.slug).toLowerCase());
    const phone = normalizePhone(str(req.body?.phone));
    const code = str(req.body?.code).toUpperCase();
    const child = kg && code
      ? one('SELECT * FROM children WHERE kindergarten_id=? AND UPPER(code)=?', kg.id, code)
      : undefined;
    const guardian = child && phone
      ? one('SELECT * FROM guardians WHERE kindergarten_id=? AND child_id=? AND phone=?', kg!.id, child.id, phone)
      : undefined;
    if (!kg || !child || !guardian) { res.status(401).json({ error: GENERIC }); return null; }
    return { kg, child, guardian };
  }
  function portalPayload(kg: Row, child: Row, guardian: Row) {
    const dec = decorateChild(child);
    const today = todayISO();
    const reports = all('SELECT * FROM daily_reports WHERE kindergarten_id=? AND child_id=? ORDER BY date DESC LIMIT 14', kg.id, child.id);
    const fees = all('SELECT * FROM fees WHERE kindergarten_id=? AND child_id=? ORDER BY start_date DESC', kg.id, child.id)
      .map((f) => decorateFee(f));
    const attendance = all('SELECT date, status, check_in_time, check_out_time FROM attendance WHERE kindergarten_id=? AND child_id=? ORDER BY date DESC LIMIT 30', kg.id, child.id);
    const observations = all('SELECT * FROM milestone_observations WHERE kindergarten_id=? AND child_id=?', kg.id, child.id);
    const group = ((dec.placement as Row).suggestedGroup ?? 'preschool') as AgeGroupKey;
    const mealsToday = all('SELECT * FROM meal_plans WHERE kindergarten_id=? AND date=?', kg.id, today)
      .map((m) => ({ title: m.title, conflicts: allergyConflicts(String(child.allergies ?? ''), `${m.title}, ${m.ingredients}, ${m.allergens}`) }));
    return {
      kindergarten: { name: kg.name, slug: kg.slug, currency: kg.currency, openTime: kg.open_time, closeTime: kg.close_time },
      guardian: { name: guardian.name, relation: guardian.relation },
      child: {
        id: child.id, name: child.name, code: child.code, birthDate: child.birth_date,
        className: dec.className, placement: dec.placement, allergies: child.allergies,
        todayStatus: dec.todayStatus,
      },
      authorizedGuardians: guardiansOf(num(kg.id), num(child.id))
        .filter((g) => g.authorized_pickup).map((g) => ({ name: g.name, relation: g.relation })),
      todayReport: reports.find((r) => r.date === today) ?? null,
      reports, fees, balanceMinor: dec.balanceMinor, overdueMinor: dec.overdueMinor,
      attendance, attendanceStats: dec.attendanceStats, mealsToday,
      allergyDisclaimer: ALLERGY_DISCLAIMER,
      milestones: {
        disclaimer: MILESTONE_DISCLAIMER, statusLabels: MILESTONE_STATUS_AR,
        defs: MILESTONES.filter((m) => m.group === group), observations,
        progress: milestoneProgress(group, observations.map((o) => ({ milestoneKey: String(o.milestone_key), status: String(o.status) }))),
      },
    };
  }
  app.post('/api/portal/:slug/login', (req, res) => {
    const ctx = portalChild(req, res); if (!ctx) return;
    res.json(portalPayload(ctx.kg, ctx.child, ctx.guardian));
  });
  app.get('/api/portal/:slug/qr', async (req, res) => {
    const kg = one('SELECT id, slug FROM kindergartens WHERE slug=?', str(req.params.slug).toLowerCase());
    if (!kg) return res.status(404).json({ error: 'الحضانة غير موجودة' });
    const url = `${req.protocol}://${req.get('host')}/parent/${kg.slug}`;
    res.json({ url, qr: await QRCode.toDataURL(url, { width: 280, margin: 1 }) });
  });

  // ---------- Static client ----------
  const distClient = join(process.cwd(), 'dist-client');
  if (existsSync(distClient)) {
    app.use(express.static(distClient));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
      res.sendFile(join(distClient, 'index.html'));
    });
  }
  app.use('/api', (_req, res) => res.status(404).json({ error: 'المسار غير موجود' }));
  return app;
}
