import type { Db } from './db.js';
import { hashPassword } from './auth.js';
import {
  addDays, addMonthsClamped, installmentSchedule, normalizePhone, priceTuition,
  searchKey, todayISO,
} from './domain.js';

/**
 * Fictional demo data — every child, guardian, phone and amount below is
 * invented for demonstration. Idempotent: only seeds an empty database.
 * Demo: demo@hadana.app / demo1234 · portal /parent/baraem
 * (guardian phone 0599111001, child code HD-DEMO01, pickup code 1234).
 */
export function seedDemo(db: Db): boolean {
  const existing = db.prepare('SELECT COUNT(*) AS c FROM kindergartens').get() as { c: number };
  if (existing.c > 0) return false;
  const today = todayISO();
  const run = (sql: string, ...p: unknown[]) => db.prepare(sql).run(...(p as never[]));
  const birthMonthsAgo = (months: number, extraDays = 10) =>
    addDays(addMonthsClamped(today, -months), -extraDays);

  const kgId = Number(run(`INSERT INTO kindergartens (name, slug, city, currency, sibling_discount_pct,
    open_time, close_time, monthly_tuition_minor, registration_fee_minor)
    VALUES (?,?,?,?,?,?,?,?,?)`, 'حضانة البراعم', 'baraem', 'رام الله', 'ILS', 10,
    '07:30', '15:30', 60000, 20000).lastInsertRowid);
  run('INSERT INTO users (kindergarten_id, name, email, password_hash) VALUES (?,?,?,?)',
    kgId, 'مديرة الحضانة', 'demo@hadana.app', hashPassword('demo1234'));

  const teacherDefs: [string, string, string, string][] = [
    ['سارة حداد', '0599000111', 'معلمة فصل', 'تربية طفولة مبكرة'],
    ['ريم النجار', '0599000222', 'معلمة فصل', 'تربية ابتدائية'],
    ['هبة عودة', '0599000333', 'مساعدة معلمة', 'دبلوم رعاية أطفال'],
    ['دينا الشامي', '0599000444', 'معلمة فصل', 'تربية طفولة مبكرة'],
  ];
  const teacherIds = teacherDefs.map(([name, phone, role, qual]) =>
    Number(run(`INSERT INTO teachers (kindergarten_id, name, phone, role_title, qualification, search_key)
      VALUES (?,?,?,?,?,?)`, kgId, name, normalizePhone(phone), role, qual,
      searchKey(name, normalizePhone(phone), role)).lastInsertRowid));

  // [name, ageGroup, teacherIdx, staffCount, capacity, room]
  const classDefs: [string, string, number, number, number, string][] = [
    ['فصل البراعم الصغار', 'toddler', 0, 1, 12, 'قاعة أ'],
    ['فصل الفراشات', 'young', 1, 2, 16, 'قاعة ب'],
    ['فصل النجوم', 'preschool', 3, 2, 20, 'قاعة ج'],
    ['فصل الأبطال', 'kg', 1, 1, 24, 'قاعة د'],
  ];
  const classIds = classDefs.map(([name, group, ti, staff, cap, room]) =>
    Number(run(`INSERT INTO classes (kindergarten_id, name, age_group, teacher_id, staff_count, capacity, room)
      VALUES (?,?,?,?,?,?,?)`, kgId, name, group, teacherIds[ti], staff, cap, room).lastInsertRowid));

  // [name, ageMonths, classIdx, familyId, allergies, guardianName, relation, guardianPhone, pickupCode]
  // Toddler class deliberately has 7 children with 1 staff (limit 6) to show a ratio warning.
  const childDefs: [string, number, number, string, string, string, string, string, string][] = [
    ['ليان الخطيب', 18, 0, 'khatib', 'حليب', 'أحمد الخطيب', 'الأب', '0599111001', '1234'],
    ['عمر الخطيب', 40, 2, 'khatib', '', 'أحمد الخطيب', 'الأب', '0599111001', '1234'],
    ['نور عودة', 15, 0, '', '', 'مريم عودة', 'الأم', '0599111002', '2345'],
    ['جاد زيدان', 20, 0, '', 'فول سوداني', 'خالد زيدان', 'الأب', '0599111003', '3456'],
    ['تالا منصور', 14, 0, '', '', 'هبة منصور', 'الأم', '0599111004', '4567'],
    ['كرم حسن', 22, 0, '', '', 'سامر حسن', 'الأب', '0599111005', '5678'],
    ['ريم القاضي', 17, 0, '', 'بيض', 'دينا القاضي', 'الأم', '0599111006', '6789'],
    ['يوسف ناصر', 19, 0, '', '', 'طارق ناصر', 'الأب', '0599111007', '7890'],
    ['ماسة أبو عيشة', 30, 1, '', '', 'ريم أبو عيشة', 'الأم', '0599111008', '8901'],
    ['آدم الشريف', 28, 1, '', 'سمسم', 'عمر الشريف', 'الأب', '0599111009', '9012'],
    ['جود حداد', 34, 1, '', '', 'لينا حداد', 'الأم', '0599111010', '0123'],
    ['سلمى النجار', 42, 2, '', '', 'فادي النجار', 'الأب', '0599111011', '1122'],
    ['زين عيسى', 38, 2, '', 'قمح', 'سمر عيسى', 'الأم', '0599111012', '2233'],
    ['حلا سعيد', 55, 3, '', '', 'رامي سعيد', 'الأب', '0599111013', '3344'],
    ['فارس حبيب', 60, 3, '', '', 'منى حبيب', 'الأم', '0599111014', '4455'],
  ];
  const childIds: number[] = [];
  childDefs.forEach(([name, months, ci, familyId, allergies, gName, relation, gPhone, pickup], idx) => {
    const code = `HD-DEMO${String(idx + 1).padStart(2, '0')}`;
    const cid = Number(run(`INSERT INTO children (kindergarten_id, class_id, name, code, birth_date, family_id,
      national_id_last4, allergies, enrolled_on, search_key) VALUES (?,?,?,?,?,?,?,?,?,?)`,
      kgId, classIds[ci], name, code, birthMonthsAgo(months), familyId,
      String(1000 + idx * 37).slice(-4), allergies, addDays(today, -90), searchKey(name, code)).lastInsertRowid);
    childIds.push(cid);
    run(`INSERT INTO guardians (kindergarten_id, child_id, name, relation, phone, authorized_pickup, pickup_code_hash, search_key)
      VALUES (?,?,?,?,?,?,?,?)`, kgId, cid, gName, relation, normalizePhone(gPhone), 1,
      hashPassword(pickup), searchKey(gName, normalizePhone(gPhone)));
  });
  // Extra guardians: an authorized grandmother + a listed-but-NOT-authorized uncle (pickup demo).
  run(`INSERT INTO guardians (kindergarten_id, child_id, name, relation, phone, authorized_pickup, pickup_code_hash, search_key)
    VALUES (?,?,?,?,?,?,?,?)`, kgId, childIds[0], 'فاطمة الخطيب', 'الجدة', normalizePhone('0599111021'), 1,
    hashPassword('4321'), searchKey('فاطمة الخطيب', normalizePhone('0599111021')));
  run(`INSERT INTO guardians (kindergarten_id, child_id, name, relation, phone, authorized_pickup, pickup_code_hash, search_key)
    VALUES (?,?,?,?,?,?,?,?)`, kgId, childIds[0], 'وليد الخطيب', 'العم', normalizePhone('0599111022'), 0,
    hashPassword('9999'), searchKey('وليد الخطيب', normalizePhone('0599111022')));

  // Fees: term of 4 months, 4 installments; sibling pair shows the 10% discount.
  const feeDefs: [number, number][] = [ // [childIdx, paidInstallments]
    [0, 2], [1, 1], [2, 4], [3, 1], [7, 0], [10, 2], [13, 3],
  ];
  const siblingSeen = new Set<string>();
  feeDefs.forEach(([ci, paidCount], fi) => {
    const familyId = childDefs[ci][3];
    const siblingIndex = familyId && siblingSeen.has(familyId) ? 1 : 0;
    if (familyId) siblingSeen.add(familyId);
    const price = priceTuition(60000, 4, 20000, siblingIndex, 10);
    const start = addDays(today, -45);
    const feeId = Number(run(`INSERT INTO fees (kindergarten_id, child_id, term_label, months, monthly_minor,
      registration_minor, sibling_index, discount_pct, discount_minor, total_minor, start_date)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`, kgId, childIds[ci], 'الفصل الأول', 4, 60000, 20000,
      siblingIndex, price.discountPct, price.discountMinor, price.totalMinor, start).lastInsertRowid);
    installmentSchedule(price.totalMinor, 4, start).forEach((inst, i) => {
      const paid = i < paidCount ? inst.amountMinor : 0;
      run('INSERT INTO installments (kindergarten_id, fee_id, seq, due_date, amount_minor, paid_minor) VALUES (?,?,?,?,?,?)',
        kgId, feeId, inst.seq, inst.dueDate, inst.amountMinor, paid);
      if (paid > 0)
        run(`INSERT INTO payments (kindergarten_id, fee_id, child_id, amount_minor, method, receipt_code, paid_at)
          VALUES (?,?,?,?,?,?,?)`, kgId, feeId, childIds[ci], paid, i % 2 ? 'card' : 'cash',
          `RC-DEMO-${fi + 1}${i + 1}`, `${inst.dueDate} 09:00:00`);
    });
  });

  // Attendance: last 10 days pattern + today (mostly present, some late/sick/absent).
  for (let offset = 10; offset >= 0; offset--) {
    const date = addDays(today, -offset);
    childIds.forEach((cid, idx) => {
      let status = 'present';
      if ((idx + offset) % 11 === 0) status = 'sick';
      else if ((idx * 3 + offset) % 13 === 0) status = 'absent';
      else if ((idx + offset) % 7 === 0) status = 'late';
      run(`INSERT OR IGNORE INTO attendance (kindergarten_id, child_id, date, status, check_in_time)
        VALUES (?,?,?,?,?)`, kgId, cid, date, status,
        status === 'present' ? '08:05' : status === 'late' ? '08:50' : '');
    });
  }

  // Daily reports for today + yesterday for a few children.
  const moods = ['سعيد', 'هادئ', 'نشيط', 'سعيد', 'متحمس'];
  [0, 1, 2, 8, 13].forEach((ci, i) => {
    for (const offset of [1, 0]) {
      run(`INSERT OR IGNORE INTO daily_reports (kindergarten_id, child_id, date, meals, nap_minutes, mood, activities, note)
        VALUES (?,?,?,?,?,?,?,?)`, kgId, childIds[ci], addDays(today, -offset),
        offset ? 'أكل جيدًا: أرز وخضار وفاكهة' : 'أكل جيدًا: شوربة عدس وخبز وفاكهة',
        45 + i * 10, moods[i], 'لعب بالمكعبات، رسم، وقصة قبل القيلولة',
        offset ? '' : 'شارك أصدقاءه اللعب بهدوء اليوم.');
    }
  });

  // Today's meal deliberately conflicts with ليان's milk allergy to show the flag.
  run(`INSERT INTO meal_plans (kindergarten_id, date, title, ingredients, allergens) VALUES (?,?,?,?,?)`,
    kgId, today, 'معكرونة بالجبنة وخضار', 'معكرونة، جبنة، جزر، بازيلاء', 'حليب، قمح');
  run(`INSERT INTO meal_plans (kindergarten_id, date, title, ingredients, allergens) VALUES (?,?,?,?,?)`,
    kgId, today, 'فاكهة موسمية', 'تفاح، موز، برتقال', '');

  // Milestone observations (observational only).
  const obsDefs: [number, string, string][] = [
    [0, 'toddler-walk', 'observed'], [0, 'toddler-words', 'emerging'], [0, 'toddler-stack', 'observed'],
    [1, 'preschool-sentence', 'observed'], [1, 'preschool-colors', 'emerging'],
    [13, 'kg-letters', 'emerging'], [13, 'kg-friends', 'observed'], [13, 'kg-scissors', 'observed'],
  ];
  for (const [ci, key, status] of obsDefs)
    run(`INSERT OR IGNORE INTO milestone_observations (kindergarten_id, child_id, milestone_key, status, observed_on)
      VALUES (?,?,?,?,?)`, kgId, childIds[ci], key, status, addDays(today, -3));

  run(`INSERT INTO notifications (kindergarten_id, channel, recipient, template, body, status) VALUES (?,?,?,?,?,?)`,
    kgId, 'log', normalizePhone('0599111001'), 'daily_report_ready',
    'تقرير ليان الخطيب اليومي جاهز في بوابة الأهل. (بيانات تجريبية خيالية)', 'logged');
  run('INSERT INTO audit_log (kindergarten_id, action, entity, detail) VALUES (?,?,?,?)',
    kgId, 'seed.demo', 'kindergarten', 'بيانات تجريبية خيالية بالكامل');
  return true;
}
