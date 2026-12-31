import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import type { AddressInfo } from 'node:net';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';
import { seedDemo } from '../src/seed.js';
import { todayISO } from '../src/domain.js';

const db = openDb(':memory:');
seedDemo(db);
const server = createApp(db).listen(0);
let base = '';
before(() => { base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`; });
after(() => server.close());

async function call(path: string, opts: { method?: string; token?: string; body?: unknown } = {}) {
  const res = await fetch(`${base}${path}`, {
    method: opts.method ?? 'GET',
    headers: { 'Content-Type': 'application/json', ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}) },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  let data: Record<string, any> = {};
  try { data = JSON.parse(text); } catch { /* csv etc */ }
  return { status: res.status, data, text, headers: res.headers };
}
let token = '';
let childId = 0; let classId = 0; let guardianId = 0; let feeId = 0;

test('health', async () => {
  const r = await call('/api/health');
  assert.equal(r.status, 200); assert.equal(r.data.app, 'hadana');
});
test('demo login + me (baraem)', async () => {
  const r = await call('/api/auth/login', { method: 'POST', body: { email: 'demo@hadana.app', password: 'demo1234' } });
  assert.equal(r.status, 200); token = r.data.token;
  assert.equal(r.data.kindergarten.slug, 'baraem');
  assert.equal(r.data.kindergarten.name, 'حضانة البراعم');
  const me = await call('/api/me', { token });
  assert.equal(me.data.kindergarten.siblingDiscountPct, 10);
  assert.equal(me.data.ageGroups.length, 5);
});
test('login rejects wrong password; protected routes need auth', async () => {
  assert.equal((await call('/api/auth/login', { method: 'POST', body: { email: 'demo@hadana.app', password: 'wrong-pass' } })).status, 401);
  assert.equal((await call('/api/children')).status, 401);
  assert.equal((await call('/api/children', { token: 'bad.token.here' })).status, 401);
});
test('dashboard reflects seed incl ratio warning + allergy alert', async () => {
  const r = await call('/api/dashboard', { token });
  assert.equal(r.status, 200);
  assert.equal(r.data.totalChildren, 15);
  assert.ok(r.data.ratioWarnings.length >= 1, 'toddler class over ratio');
  assert.ok(r.data.allergyAlerts.some((a: any) => a.childName === 'ليان الخطيب'));
  assert.ok(r.data.revenue.collectedMinor > 0);
  assert.ok(r.data.todayAttendance.present > 0);
});
test('children search arabic-normalized, masked national id', async () => {
  const r = await call(`/api/children?q=${encodeURIComponent('ليان الخطيب')}`, { token });
  assert.equal(r.data.children.length, 1);
  assert.equal(r.data.children[0].code, 'HD-DEMO01');
  assert.match(r.data.children[0].national_id_masked, /^••••\d{4}$/);
  assert.equal(r.data.children[0].national_id_last4.length, 4);
  childId = r.data.children[0].id;
});
test('classes carry ratio compliance', async () => {
  const r = await call('/api/classes', { token });
  assert.equal(r.data.classes.length, 4);
  const toddler = r.data.classes.find((c: any) => c.age_group === 'toddler');
  assert.equal(toddler.childCount, 7);
  assert.equal(toddler.ratio.ok, false);
  classId = toddler.id;
});
test('create teacher + class + child with placement', async () => {
  const t = await call('/api/teachers', { method: 'POST', token, body: { name: 'معلمة اختبار', phone: '0599222001' } });
  assert.equal(t.status, 201);
  const c = await call('/api/classes', {
    method: 'POST', token,
    body: { name: 'فصل اختبار', ageGroup: 'preschool', teacherId: t.data.teacher.id, staffCount: 2, capacity: 20 },
  });
  assert.equal(c.status, 201);
  const birth = new Date(); birth.setFullYear(birth.getFullYear() - 3); birth.setMonth(birth.getMonth() - 2);
  const kid = await call('/api/children', {
    method: 'POST', token,
    body: { name: 'طفل اختبار', birthDate: birth.toISOString().slice(0, 10), classId: c.data.class.id, nationalId: '987654321', allergies: 'بيض' },
  });
  assert.equal(kid.status, 201);
  assert.match(kid.data.child.code, /^HD-/);
  assert.equal(kid.data.child.national_id_last4, '4321');
  assert.equal(kid.data.child.placement.fits, true);
  assert.equal(kid.data.placementWarning, null);
});
test('child in wrong age class returns placement warning', async () => {
  const birth = new Date(); birth.setFullYear(birth.getFullYear() - 5);
  const kid = await call('/api/children', {
    method: 'POST', token,
    body: { name: 'طفل كبير', birthDate: birth.toISOString().slice(0, 10), classId },
  });
  assert.equal(kid.status, 201);
  assert.ok(kid.data.placementWarning);
  assert.equal(kid.data.child.placement.fits, false);
});
test('guardian CRUD + pickup code validation', async () => {
  const bad = await call('/api/guardians', {
    method: 'POST', token, body: { childId, name: 'خالة', phone: '0599222002', pickupCode: '12' },
  });
  assert.equal(bad.status, 400);
  const g = await call('/api/guardians', {
    method: 'POST', token,
    body: { childId, name: 'خالة الاختبار', relation: 'الخالة', phone: '0599222002', pickupCode: '7777', authorizedPickup: true },
  });
  assert.equal(g.status, 201); guardianId = g.data.guardian.id;
  assert.equal(g.data.guardian.has_pickup_code, true);
  assert.equal(g.data.guardian.pickup_code_hash, undefined);
});
test('pickup: wrong code rejected, unauthorized rejected, correct accepted + logged', async () => {
  const list = await call(`/api/guardians?childId=${childId}`, { token });
  const father = list.data.guardians.find((g: any) => g.name === 'أحمد الخطيب');
  const uncle = list.data.guardians.find((g: any) => g.name === 'وليد الخطيب');
  const wrong = await call('/api/pickup', { method: 'POST', token, body: { childId, guardianId: father.id, pickupCode: '0000' } });
  assert.equal(wrong.status, 403); assert.equal(wrong.data.reason, 'bad_code');
  const unauth = await call('/api/pickup', { method: 'POST', token, body: { childId, guardianId: uncle.id, pickupCode: '9999' } });
  assert.equal(unauth.status, 403); assert.equal(unauth.data.reason, 'not_authorized');
  const stranger = await call('/api/pickup', { method: 'POST', token, body: { childId, guardianId: 99999, pickupCode: '1234' } });
  assert.equal(stranger.status, 403); assert.equal(stranger.data.reason, 'not_listed');
  const ok = await call('/api/pickup', { method: 'POST', token, body: { childId, guardianId: father.id, pickupCode: '1234' } });
  assert.equal(ok.status, 201); assert.equal(ok.data.allowed, true);
  const log = await call('/api/pickups', { token });
  assert.ok(log.data.pickups.filter((p: any) => p.child_id === childId).length >= 4);
  assert.ok(log.data.pickups.some((p: any) => p.verified === 0));
});
test('attendance mark + bulk + summary', async () => {
  const today = todayISO();
  const r = await call(`/api/attendance?date=${today}`, { token });
  assert.ok(r.data.summary.total >= 15);
  const mark = await call('/api/attendance', { method: 'POST', token, body: { childId, date: today, status: 'late', checkInTime: '08:45' } });
  assert.equal(mark.status, 201); assert.equal(mark.data.attendance.status, 'late');
  const bulk = await call('/api/attendance/bulk', {
    method: 'POST', token, body: { date: today, records: [{ childId, status: 'present' }, { childId: 99999, status: 'present' }] },
  });
  assert.equal(bulk.data.saved, 1);
});
test('fees with sibling discount, payment allocation, overpay rejected', async () => {
  const kids = await call('/api/children?q=HD-DEMO02', { token });
  const siblingId = kids.data.children[0].id;
  // عمر already has a discounted fee from seed; a new fee still counts as sibling #2
  const f = await call('/api/fees', {
    method: 'POST', token,
    body: { childId: siblingId, termLabel: 'فصل اختبار', months: 2, monthlyMinor: 50000, registrationMinor: 0, installments: 2 },
  });
  assert.equal(f.status, 201); feeId = f.data.fee.id;
  assert.equal(f.data.fee.discount_pct, 10);
  assert.equal(f.data.fee.total_minor, 90000);
  assert.equal(f.data.fee.installments.length, 2);
  const over = await call(`/api/fees/${feeId}/payments`, { method: 'POST', token, body: { amountMinor: 90001 } });
  assert.equal(over.status, 400);
  const pay = await call(`/api/fees/${feeId}/payments`, { method: 'POST', token, body: { amountMinor: 45000, method: 'cash' } });
  assert.equal(pay.status, 201);
  assert.ok(pay.data.qr.startsWith('data:image'));
  assert.equal(pay.data.fee.balanceMinor, 45000);
  assert.equal(pay.data.fee.installments[0].status, 'paid');
});
test('daily report upsert + meals allergy conflicts', async () => {
  const today = todayISO();
  const rep = await call('/api/daily-reports', {
    method: 'POST', token,
    body: { childId, date: today, meals: 'شوربة', napMinutes: 60, mood: 'سعيد', activities: 'رسم' },
  });
  assert.equal(rep.status, 201);
  const rep2 = await call('/api/daily-reports', {
    method: 'POST', token, body: { childId, date: today, meals: 'أرز', napMinutes: 30, mood: 'هادئ', activities: 'لعب' },
  });
  assert.equal(rep2.data.report.meals, 'أرز'); // upsert, not duplicate
  const meal = await call('/api/meals', {
    method: 'POST', token, body: { date: today, title: 'بيض مسلوق', ingredients: 'بيض، خبز', allergens: 'بيض، قمح' },
  });
  assert.equal(meal.status, 201);
  assert.ok(meal.data.meal.conflicts.some((c: any) => c.conflicts.includes('بيض')));
  assert.match(meal.data.meal.disclaimer, /ليست نصيحة طبية/);
});
test('milestone observation with disclaimer', async () => {
  const list = await call(`/api/milestones?childId=${childId}`, { token });
  assert.equal(list.data.group, 'toddler');
  assert.match(list.data.disclaimer, /ليست تشخيصًا/);
  const obs = await call('/api/milestones', {
    method: 'POST', token, body: { childId, milestoneKey: 'toddler-walk', status: 'observed' },
  });
  assert.equal(obs.status, 201);
  const bad = await call('/api/milestones', {
    method: 'POST', token, body: { childId, milestoneKey: 'nope', status: 'observed' },
  });
  assert.equal(bad.status, 400);
});
test('child card QR + detail bundle', async () => {
  const card = await call(`/api/children/${childId}/card`, { token });
  assert.ok(card.data.qr.startsWith('data:image'));
  const detail = await call(`/api/children/${childId}`, { token });
  assert.ok(detail.data.child.guardians.length >= 3);
  assert.ok(detail.data.milestones.progress.total >= 3);
  assert.ok(Array.isArray(detail.data.pickups));
});
test('csv reports have BOM', async () => {
  for (const name of ['children', 'payments', 'attendance']) {
    const res = await fetch(`${base}/api/reports/${name}.csv`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200, name);
    const bytes = new Uint8Array(await res.arrayBuffer());
    assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf], `${name} UTF-8 BOM`);
  }
});
test('notifications + audit logs exist (log-only)', async () => {
  const n = await call('/api/notifications', { token });
  assert.ok(n.data.notifications.length > 0);
  assert.ok(n.data.notifications.every((x: any) => x.channel === 'log' && x.status === 'logged'));
  const a = await call('/api/audit', { token });
  assert.ok(a.data.audit.some((x: any) => x.action === 'pickup.rejected'));
});
test('parent portal: phone + child code, generic errors', async () => {
  const ok = await call('/api/portal/baraem/login', {
    method: 'POST', body: { phone: '0599111001', code: 'HD-DEMO01' },
  });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.child.name, 'ليان الخطيب');
  assert.ok(ok.data.todayReport);
  assert.ok(ok.data.fees.length >= 1);
  assert.ok(ok.data.authorizedGuardians.some((g: any) => g.name === 'أحمد الخطيب'));
  assert.ok(!ok.data.authorizedGuardians.some((g: any) => g.name === 'وليد الخطيب'));
  const wrongPhone = await call('/api/portal/baraem/login', {
    method: 'POST', body: { phone: '0599000000', code: 'HD-DEMO01' },
  });
  assert.equal(wrongPhone.status, 401);
  const wrongSlug = await call('/api/portal/nope/login', {
    method: 'POST', body: { phone: '0599111001', code: 'HD-DEMO01' },
  });
  assert.equal(wrongSlug.status, 401);
  assert.equal(wrongPhone.data.error, wrongSlug.data.error);
});
test('tenant isolation: second kindergarten sees none of baraem data', async () => {
  const reg = await call('/api/auth/register', {
    method: 'POST',
    body: { kindergartenName: 'حضانة أخرى', slug: 'other-kg', name: 'مديرة', email: 'other@hadana.app', password: 'password123' },
  });
  assert.equal(reg.status, 201);
  const t2 = reg.data.token;
  const kids = await call('/api/children', { token: t2 });
  assert.equal(kids.data.children.length, 0);
  assert.equal((await call(`/api/children/${childId}`, { token: t2 })).status, 404);
  assert.equal((await call(`/api/children/${childId}/card`, { token: t2 })).status, 404);
  const pickup = await call('/api/pickup', { method: 'POST', token: t2, body: { childId, guardianId, pickupCode: '7777' } });
  assert.equal(pickup.status, 404);
  const dash = await call('/api/dashboard', { token: t2 });
  assert.equal(dash.data.totalChildren, 0);
});
test('settings update + slug clash', async () => {
  const r = await call('/api/kindergarten', { method: 'PATCH', token, body: { siblingDiscountPct: 12 } });
  assert.equal(r.data.kindergarten.siblingDiscountPct, 12);
  await call('/api/kindergarten', { method: 'PATCH', token, body: { siblingDiscountPct: 10 } });
  const clash = await call('/api/kindergarten', { method: 'PATCH', token, body: { slug: 'other-kg' } });
  assert.equal(clash.status, 409);
});
test('seed is idempotent', async () => {
  assert.equal(seedDemo(db), false);
});

test('register validation + portal QR endpoint', async () => {
  const badSlug = await call('/api/auth/register', {
    method: 'POST',
    body: { kindergartenName: 'x', slug: 'Bad Slug!', name: 'y', email: 'z@hadana.app', password: 'password123' },
  });
  assert.equal(badSlug.status, 400);
  const shortPw = await call('/api/auth/register', {
    method: 'POST',
    body: { kindergartenName: 'x', slug: 'ok-slug', name: 'y', email: 'z@hadana.app', password: 'short' },
  });
  assert.equal(shortPw.status, 400);
  const qr = await call('/api/portal/baraem/qr');
  assert.equal(qr.status, 200);
  assert.ok(qr.data.qr.startsWith('data:image'));
  assert.match(qr.data.url, /\/parent\/baraem$/);
  assert.equal((await call('/api/portal/nope/qr')).status, 404);
});
