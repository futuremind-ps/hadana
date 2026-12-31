import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  addMonthsClamped, ageGroupForMonths, ageInMonths, ageLabelAr, allergyConflicts,
  attendanceStats, buildCsv, childCode, installmentSchedule, installmentStatus,
  isValidPhone, isValidPickupCode, isValidSlug, maskNationalId, milestoneProgress,
  nationalIdLast4, normalizeArabic, normalizePhone, pickupDecision, placementCheck,
  priceTuition, ratioCompliance, revenueSummary, siblingDiscountPct,
} from '../src/domain.js';

test('ageInMonths counts completed calendar months', () => {
  assert.equal(ageInMonths('2024-01-15', '2025-01-14'), 11);
  assert.equal(ageInMonths('2024-01-15', '2025-01-15'), 12);
  assert.equal(ageInMonths('2024-06-01', '2026-12-31'), 30);
  assert.equal(ageInMonths('2030-01-01', '2026-01-01') < 0, true);
});
test('ageLabelAr in Arabic', () => {
  assert.equal(ageLabelAr('2026-06-01', '2026-12-01'), '6 شهرًا');
  assert.equal(ageLabelAr('2023-12-01', '2026-12-01'), '3 سنة');
  assert.match(ageLabelAr('2023-06-01', '2026-12-01'), /3 سنة و6/);
});
test('age groups boundaries', () => {
  assert.equal(ageGroupForMonths(0)?.key, 'infant');
  assert.equal(ageGroupForMonths(11)?.key, 'infant');
  assert.equal(ageGroupForMonths(12)?.key, 'toddler');
  assert.equal(ageGroupForMonths(35)?.key, 'young');
  assert.equal(ageGroupForMonths(36)?.key, 'preschool');
  assert.equal(ageGroupForMonths(71)?.key, 'kg');
  assert.equal(ageGroupForMonths(72), null);
});
test('placement suggests group and flags mismatch', () => {
  const ok = placementCheck('2024-12-01', '2026-12-01', 'young');
  assert.equal(ok.ageMonths, 24); assert.equal(ok.fits, true);
  const bad = placementCheck('2024-12-01', '2026-12-01', 'kg');
  assert.equal(bad.fits, false); assert.match(bad.message, /تنبيه/);
  assert.equal(placementCheck('2024-12-01', '2026-12-01').fits, null);
  assert.equal(placementCheck('2019-01-01', '2026-12-01').suggestedGroup, null);
});
test('ratio compliance per age group', () => {
  assert.equal(ratioCompliance('infant', 4, 1).ok, true);
  const over = ratioCompliance('toddler', 7, 1);
  assert.equal(over.ok, false); assert.equal(over.excess, 1); assert.equal(over.requiredStaff, 2);
  assert.equal(ratioCompliance('kg', 30, 2).ok, true);
  assert.equal(ratioCompliance('preschool', 5, 0).ok, false);
  assert.equal(ratioCompliance('preschool', 0, 0).ok, true);
});
test('sibling discount ladder', () => {
  assert.equal(siblingDiscountPct(0, 10), 0);
  assert.equal(siblingDiscountPct(1, 10), 10);
  assert.equal(siblingDiscountPct(2, 10), 15);
  assert.equal(siblingDiscountPct(5, 48), 50);
});
test('tuition pricing with sibling discount + registration', () => {
  const first = priceTuition(60000, 4, 20000, 0, 10);
  assert.equal(first.totalMinor, 260000); assert.equal(first.discountMinor, 0);
  const second = priceTuition(60000, 4, 20000, 1, 10);
  assert.equal(second.discountMinor, 24000); assert.equal(second.totalMinor, 236000);
});
test('installment schedule splits remainder and clamps month end', () => {
  const s = installmentSchedule(100001, 3, '2026-01-31');
  assert.deepEqual(s.map((i) => i.amountMinor), [33334, 33334, 33333]);
  assert.equal(s[1].dueDate, '2026-02-28');
  assert.equal(addMonthsClamped('2026-01-31', 1), '2026-02-28');
});
test('installment status', () => {
  assert.equal(installmentStatus(100, 100, '2026-01-01', '2026-02-01'), 'paid');
  assert.equal(installmentStatus(100, 0, '2026-01-01', '2026-02-01'), 'overdue');
  assert.equal(installmentStatus(100, 50, '2026-03-01', '2026-02-01'), 'partial');
  assert.equal(installmentStatus(100, 0, '2026-03-01', '2026-02-01'), 'due');
});
test('attendance stats', () => {
  const stats = attendanceStats([
    { date: '2026-12-01', status: 'present' }, { date: '2026-12-02', status: 'late' },
    { date: '2026-12-03', status: 'sick' }, { date: '2026-12-04', status: 'present' },
    { date: '2026-12-05', status: 'present' },
  ], '2026-12-31');
  assert.equal(stats.attended, 4); assert.equal(stats.attendanceRatePct, 80);
  assert.equal(stats.currentStreak, 2); assert.equal(stats.lastPresent, '2026-12-05');
  assert.equal(stats.presentThisMonth, 4);
});
test('pickup only for listed authorized guardian with matching code', () => {
  const guardians = [
    { id: 1, name: 'الأم', authorizedPickup: true },
    { id: 2, name: 'العم', authorizedPickup: false },
  ];
  assert.equal(pickupDecision(guardians, 1, true).allowed, true);
  assert.equal(pickupDecision(guardians, 1, false).reason, 'bad_code');
  assert.equal(pickupDecision(guardians, 2, true).reason, 'not_authorized');
  assert.equal(pickupDecision(guardians, 99, true).reason, 'not_listed');
  assert.equal(pickupDecision([], 1, true).reason, 'no_guardians');
  assert.equal(pickupDecision(guardians, null, true).allowed, false);
});
test('pickup code format incl Arabic-Indic digits', () => {
  assert.equal(isValidPickupCode('1234'), true);
  assert.equal(isValidPickupCode('١٢٣٤'), true);
  assert.equal(isValidPickupCode('123'), false);
  assert.equal(isValidPickupCode('abcd'), false);
});
test('allergy conflicts direct + synonyms', () => {
  assert.deepEqual(allergyConflicts('حليب', 'معكرونة بالجبنة, حليب، قمح'), ['حليب']);
  assert.deepEqual(allergyConflicts('لبن', 'زبادي بالفواكه'), ['حليب']);
  assert.deepEqual(allergyConflicts('فول سوداني، بيض', 'أرز وخضار'), []);
  assert.deepEqual(allergyConflicts('', 'حليب وبيض'), []);
  assert.ok(allergyConflicts('سمسم', 'حمص بالطحينة').includes('سمسم'));
});
test('milestone progress counts observational statuses', () => {
  const p = milestoneProgress('toddler', [
    { milestoneKey: 'toddler-walk', status: 'observed' },
    { milestoneKey: 'toddler-words', status: 'emerging' },
  ]);
  assert.equal(p.total, 3); assert.equal(p.observed, 1); assert.equal(p.emerging, 1);
  assert.equal(p.unrecorded, 1); assert.equal(p.observedPct, 33);
});
test('national id stored masked last-4 only', () => {
  assert.equal(nationalIdLast4('123456789'), '6789');
  assert.equal(nationalIdLast4('١٢٣٤٥٦'), '3456');
  assert.equal(nationalIdLast4('12'), '');
  assert.equal(maskNationalId('6789'), '••••6789');
  assert.equal(maskNationalId(''), '');
});
test('arabic normalization + phone + slug + code', () => {
  assert.equal(normalizeArabic('أحمد الخطيب'), 'احمد الخطيب');
  assert.equal(normalizeArabic('٠٥٩٩'), '0599');
  assert.equal(normalizePhone('0599111001'), '970599111001');
  assert.equal(normalizePhone('+970 599 111 001'), '970599111001');
  assert.equal(isValidPhone('0599111001'), true);
  assert.equal(isValidPhone('123'), false);
  assert.equal(isValidSlug('baraem'), true);
  assert.equal(isValidSlug('-bad'), false);
  assert.match(childCode(42), /^HD-[A-Z0-9]{6}$/);
});
test('revenue summary', () => {
  const r = revenueSummary(
    [{ monthlyMinor: 60000, discountPct: 0, status: 'active' },
     { monthlyMinor: 60000, discountPct: 10, status: 'active' },
     { monthlyMinor: 60000, discountPct: 0, status: 'inactive' }],
    [{ amountMinor: 10000, paidMinor: 10000, dueDate: '2026-01-01' },
     { amountMinor: 10000, paidMinor: 2000, dueDate: '2026-01-01' },
     { amountMinor: 5000, paidMinor: 0, dueDate: '2027-01-01' }],
    '2026-06-01');
  assert.equal(r.collectedMinor, 12000);
  assert.equal(r.outstandingMinor, 13000);
  assert.equal(r.overdueMinor, 8000);
  assert.equal(r.expectedMonthlyMinor, 114000);
});
test('csv has UTF-8 BOM and quoting', () => {
  const csv = buildCsv(['الاسم', 'ملاحظة'], [['ليان', 'أ, ب']]);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.match(csv, /"أ, ب"/);
});

test('placement at exact group birthday transitions', () => {
  // Turns 12 months today -> toddler, not infant
  assert.equal(placementCheck('2025-12-31', '2026-12-31').suggestedGroup, 'toddler');
  assert.equal(placementCheck('2026-01-01', '2026-12-31').suggestedGroup, 'infant');
  assert.equal(ratioCompliance('young', 16, 2).childrenPerStaff, 8);
});
