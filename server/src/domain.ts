// Hadana domain engine — pure, dependency-free. All money is integer minor units.
// Dates are ISO calendar dates (YYYY-MM-DD) handled in UTC to avoid TZ drift.
// Safety framing: allergy flags and milestone checklists are operational
// reminders for staff, never medical or developmental diagnosis.

export const todayISO = (d = new Date()): string => d.toISOString().slice(0, 10);
const parse = (iso: string): number => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
export const isDate = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(parse(s));
export function addDays(iso: string, days: number): string {
  return new Date(parse(iso) + days * 86400000).toISOString().slice(0, 10);
}
export const diffDays = (from: string, to: string): number =>
  Math.round((parse(to) - parse(from)) / 86400000);
export function addMonthsClamped(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  const total = (m - 1) + months;
  const ny = y + Math.floor(total / 12);
  const nm = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${ny}-${String(nm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

// ---------- Arabic text & phone ----------
export function normalizeArabic(input: string): string {
  return (input || '')
    .replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)))
    .replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)))
    .replace(/[ً-ٰٟ]/g, '')
    .replace(/ـ/g, '')
    .replace(/[إأآا]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}
export const searchKey = (...parts: (string | null | undefined)[]): string =>
  normalizeArabic(parts.filter(Boolean).join(' '));
export function normalizePhone(input: string): string {
  let p = normalizeArabic(input || '').replace(/[\s\-()]/g, '');
  if (p.startsWith('+')) p = p.slice(1);
  if (p.startsWith('00')) p = p.slice(2);
  if (/^0\d{8,9}$/.test(p)) p = `970${p.slice(1)}`;
  return p;
}
export const isValidPhone = (input: string): boolean => /^\d{9,15}$/.test(normalizePhone(input));
export const isValidSlug = (s: string): boolean => /^[a-z0-9][a-z0-9-]{1,48}[a-z0-9]$/.test(s);
export function childCode(seed: number): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let n = Math.abs(seed) + 7919; let out = '';
  for (let i = 0; i < 6; i++) { out += chars[n % chars.length]; n = Math.floor(n / chars.length) + 31 * (i + 1); }
  return `HD-${out}`;
}
/** Only the last 4 digits of a child national ID are ever stored/shown. */
export function nationalIdLast4(input: string): string {
  const digits = normalizeArabic(input || '').replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : '';
}
export const maskNationalId = (last4: string): string => (last4 ? `••••${last4}` : '');

// ---------- Age & class placement ----------
export type AgeGroupKey = 'infant' | 'toddler' | 'young' | 'preschool' | 'kg';
export interface AgeGroup {
  key: AgeGroupKey; labelAr: string; minMonths: number; maxMonths: number;
  /** Default planning ceiling: children per adult. Configurable policy, not a legal claim. */
  maxPerStaff: number;
}
export const AGE_GROUPS: AgeGroup[] = [
  { key: 'infant', labelAr: 'رضّع (٠–١١ شهرًا)', minMonths: 0, maxMonths: 11, maxPerStaff: 4 },
  { key: 'toddler', labelAr: 'دارجون (١٢–٢٣ شهرًا)', minMonths: 12, maxMonths: 23, maxPerStaff: 6 },
  { key: 'young', labelAr: 'صغار (٢٤–٣٥ شهرًا)', minMonths: 24, maxMonths: 35, maxPerStaff: 8 },
  { key: 'preschool', labelAr: 'ما قبل الروضة (٣٦–٤٧ شهرًا)', minMonths: 36, maxMonths: 47, maxPerStaff: 10 },
  { key: 'kg', labelAr: 'روضة (٤٨–٧١ شهرًا)', minMonths: 48, maxMonths: 71, maxPerStaff: 15 },
];
export const ageGroupDef = (key: string): AgeGroup | undefined => AGE_GROUPS.find((g) => g.key === key);

/** Completed calendar months between birth date and `on` (negative if unborn). */
export function ageInMonths(birthDate: string, on: string): number {
  const [by, bm, bd] = birthDate.split('-').map(Number);
  const [oy, om, od] = on.split('-').map(Number);
  let months = (oy - by) * 12 + (om - bm);
  if (od < bd) months -= 1;
  return months;
}
export function ageLabelAr(birthDate: string, on: string): string {
  const months = ageInMonths(birthDate, on);
  if (months < 0) return 'لم يُولد بعد';
  const years = Math.floor(months / 12); const rest = months % 12;
  if (years === 0) return `${months} شهرًا`;
  return rest ? `${years} سنة و${rest} شهرًا` : `${years} سنة`;
}
export function ageGroupForMonths(months: number): AgeGroup | null {
  return AGE_GROUPS.find((g) => months >= g.minMonths && months <= g.maxMonths) ?? null;
}
export interface Placement {
  ageMonths: number; ageLabel: string; suggestedGroup: AgeGroupKey | null;
  suggestedLabel: string; fits: boolean | null; message: string;
}
export function placementCheck(birthDate: string, on: string, classGroup?: string | null): Placement {
  const months = ageInMonths(birthDate, on);
  const group = ageGroupForMonths(months);
  const base = {
    ageMonths: months, ageLabel: ageLabelAr(birthDate, on),
    suggestedGroup: group?.key ?? null, suggestedLabel: group?.labelAr ?? 'خارج نطاق الحضانة',
  };
  if (months < 0) return { ...base, fits: false, message: 'تاريخ الميلاد في المستقبل' };
  if (!group) return { ...base, fits: false, message: 'العمر خارج نطاق فئات الحضانة (حتى ٥ سنوات و١١ شهرًا)' };
  if (!classGroup) return { ...base, fits: null, message: `الفئة المقترحة: ${group.labelAr}` };
  const fits = classGroup === group.key;
  return {
    ...base, fits,
    message: fits ? 'الفصل مناسب للفئة العمرية'
      : `تنبيه: عمر الطفل يناسب «${group.labelAr}» وليس فصل «${ageGroupDef(classGroup)?.labelAr ?? classGroup}»`,
  };
}

// ---------- Staff-child ratio compliance ----------
export interface RatioResult {
  ok: boolean; childCount: number; staffCount: number; maxPerStaff: number;
  maxChildren: number; excess: number; requiredStaff: number;
  childrenPerStaff: number; message: string;
}
export function ratioCompliance(groupKey: string, childCount: number, staffCount: number): RatioResult {
  const def = ageGroupDef(groupKey);
  const maxPerStaff = def?.maxPerStaff ?? 10;
  const staff = Math.max(0, Math.floor(staffCount));
  const children = Math.max(0, Math.floor(childCount));
  const maxChildren = staff * maxPerStaff;
  const excess = Math.max(0, children - maxChildren);
  const requiredStaff = children === 0 ? 0 : Math.ceil(children / maxPerStaff);
  const ok = staff > 0 ? excess === 0 : children === 0;
  return {
    ok, childCount: children, staffCount: staff, maxPerStaff, maxChildren, excess, requiredStaff,
    childrenPerStaff: staff > 0 ? Math.round((children / staff) * 10) / 10 : children,
    message: ok
      ? `النسبة سليمة: ${children} طفلًا مع ${staff} من الطاقم (الحد ${maxPerStaff} لكل بالغ)`
      : staff === 0
        ? 'لا يوجد طاقم مُسند لهذا الفصل'
        : `تجاوز النسبة: ${children} طفلًا والحد ${maxChildren} مع ${staff} من الطاقم — يلزم ${requiredStaff} على الأقل أو نقل ${excess} طفلًا`,
  };
}

// ---------- Tuition: sibling discounts & installments ----------
export interface TuitionBreakdown {
  monthlyMinor: number; months: number; registrationMinor: number;
  grossMinor: number; discountPct: number; discountMinor: number; totalMinor: number;
}
/** 1st child full price, 2nd gets siblingDiscountPct, 3rd+ gets +5 points (cap 50%). */
export function siblingDiscountPct(siblingIndex: number, basePct: number): number {
  if (siblingIndex <= 0) return 0;
  const pct = siblingIndex === 1 ? basePct : basePct + 5;
  return Math.min(50, Math.max(0, pct));
}
export function priceTuition(
  monthlyMinor: number, months: number, registrationMinor: number,
  siblingIndex: number, baseSiblingPct: number,
): TuitionBreakdown {
  const m = Math.max(1, Math.floor(months));
  const grossMinor = monthlyMinor * m;
  const discountPct = siblingDiscountPct(siblingIndex, baseSiblingPct);
  const discountMinor = Math.round((grossMinor * discountPct) / 100);
  return {
    monthlyMinor, months: m, registrationMinor, grossMinor, discountPct, discountMinor,
    totalMinor: grossMinor - discountMinor + registrationMinor,
  };
}
export interface Installment { seq: number; dueDate: string; amountMinor: number }
export function installmentSchedule(totalMinor: number, count: number, firstDue: string): Installment[] {
  const n = Math.max(1, Math.floor(count));
  const base = Math.floor(totalMinor / n);
  const remainder = totalMinor - base * n;
  return Array.from({ length: n }, (_, i) => ({
    seq: i + 1, dueDate: addMonthsClamped(firstDue, i),
    amountMinor: base + (i < remainder ? 1 : 0),
  }));
}
export type InstallmentStatus = 'paid' | 'partial' | 'due' | 'overdue';
export function installmentStatus(amountMinor: number, paidMinor: number, dueDate: string, today: string): InstallmentStatus {
  if (paidMinor >= amountMinor) return 'paid';
  if (dueDate < today) return 'overdue';
  return paidMinor > 0 ? 'partial' : 'due';
}

// ---------- Attendance ----------
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'sick';
export const ATTENDANCE_AR: Record<AttendanceStatus, string> = {
  present: 'حاضر', absent: 'غائب', late: 'متأخر', sick: 'مريض',
};
export interface AttendanceStats {
  recorded: number; present: number; absent: number; late: number; sick: number;
  attended: number; attendanceRatePct: number; lastPresent: string | null;
  currentStreak: number; presentThisMonth: number;
}
export function attendanceStats(
  records: { date: string; status: string }[], today: string,
): AttendanceStats {
  const sorted = [...records].sort((a, b) => a.date.localeCompare(b.date));
  const count = (s: string) => sorted.filter((r) => r.status === s).length;
  const present = count('present'); const late = count('late');
  const attended = present + late;
  let streak = 0;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].status === 'present' || sorted[i].status === 'late') streak++;
    else break;
  }
  const presentDates = sorted.filter((r) => r.status === 'present' || r.status === 'late');
  return {
    recorded: sorted.length, present, absent: count('absent'), late, sick: count('sick'),
    attended, attendanceRatePct: sorted.length ? Math.round((attended / sorted.length) * 100) : 0,
    lastPresent: presentDates.length ? presentDates[presentDates.length - 1].date : null,
    currentStreak: streak,
    presentThisMonth: presentDates.filter((r) => r.date.slice(0, 7) === today.slice(0, 7)).length,
  };
}

// ---------- Authorized pickup ----------
export interface GuardianLike { id: number; name: string; authorizedPickup: boolean }
export interface PickupDecision { allowed: boolean; reason: string; message: string }
/**
 * A child leaves only with a listed, authorized guardian whose pickup code
 * matches. `codeMatches` is computed by the server against the stored hash;
 * this pure function owns the decision + Arabic wording.
 */
export function pickupDecision(
  guardians: GuardianLike[], guardianId: number | null, codeMatches: boolean,
): PickupDecision {
  if (!guardians.length)
    return { allowed: false, reason: 'no_guardians', message: 'لا يوجد أولياء أمور مسجلون لهذا الطفل — لا يُسلَّم لأحد' };
  const guardian = guardians.find((g) => g.id === guardianId);
  if (!guardian)
    return { allowed: false, reason: 'not_listed', message: 'هذا الشخص غير مسجل كولي أمر لهذا الطفل' };
  if (!guardian.authorizedPickup)
    return { allowed: false, reason: 'not_authorized', message: `${guardian.name} مسجل لكنه غير مصرّح بالاستلام` };
  if (!codeMatches)
    return { allowed: false, reason: 'bad_code', message: 'كود الاستلام غير صحيح' };
  return { allowed: true, reason: 'ok', message: `تم التحقق: يُسلَّم الطفل إلى ${guardian.name}` };
}
export const isValidPickupCode = (code: string): boolean => /^\d{4,6}$/.test(normalizeArabic(code || '').trim());

// ---------- Meals & allergy flags (operational flags, not medical advice) ----------
const ALLERGEN_SYNONYMS: Record<string, string[]> = {
  'حليب': ['حليب', 'لبن', 'اجبان', 'جبنه', 'زبادي', 'قشطه', 'زبده'],
  'بيض': ['بيض'],
  'فول سوداني': ['فول سوداني', 'فستق عبيد', 'زبدة الفول'],
  'مكسرات': ['مكسرات', 'لوز', 'جوز', 'بندق', 'كاجو', 'فستق حلبي'],
  'قمح': ['قمح', 'غلوتين', 'طحين', 'خبز', 'معكرونه'],
  'سمسم': ['سمسم', 'طحينه'],
  'صويا': ['صويا'],
  'سمك': ['سمك', 'تونا', 'سردين'],
};
export function parseList(input: string): string[] {
  return (input || '').split(/[,،;\n]/).map((s) => s.trim()).filter(Boolean);
}
function canonicalAllergen(term: string): string {
  const t = normalizeArabic(term);
  for (const [canon, synonyms] of Object.entries(ALLERGEN_SYNONYMS))
    if (synonyms.some((s) => normalizeArabic(s) === t)) return canon;
  return t;
}
/** Flag overlaps between a child's recorded allergies and a meal's allergens/ingredients. */
export function allergyConflicts(childAllergies: string, mealText: string): string[] {
  const child = parseList(childAllergies).map(canonicalAllergen).filter(Boolean);
  if (!child.length) return [];
  const mealNorm = normalizeArabic(mealText || '');
  const mealTerms = parseList(mealText).map(canonicalAllergen);
  const conflicts = new Set<string>();
  for (const allergen of child) {
    const synonyms = ALLERGEN_SYNONYMS[allergen] ?? [allergen];
    if (mealTerms.includes(allergen) || synonyms.some((s) => mealNorm.includes(normalizeArabic(s))))
      conflicts.add(allergen);
  }
  return [...conflicts];
}
export const ALLERGY_DISCLAIMER =
  'تنبيهات الحساسية تذكير تشغيلي للطاقم بناءً على ما سجّله الأهل — ليست نصيحة طبية، وعند الشك يُمنع تقديم الطعام ويُتواصل مع الأهل.';

// ---------- Developmental milestones (observational checklist only) ----------
export const MILESTONE_DISCLAIMER =
  'قائمة ملاحظة صفّية لمتابعة الأنشطة اليومية — ليست تشخيصًا طبيًا أو نمائيًا، وأي قلق يُناقش مع الأهل والمختصين.';
export interface MilestoneDef { key: string; group: AgeGroupKey; domainAr: string; labelAr: string }
export const MILESTONES: MilestoneDef[] = [
  { key: 'infant-smile', group: 'infant', domainAr: 'اجتماعي', labelAr: 'يبتسم ويتفاعل مع الوجوه المألوفة' },
  { key: 'infant-grasp', group: 'infant', domainAr: 'حركي', labelAr: 'يمسك الأشياء وينقلها بين يديه' },
  { key: 'infant-babble', group: 'infant', domainAr: 'لغوي', labelAr: 'يُصدر أصوات مناغاة متنوعة' },
  { key: 'toddler-walk', group: 'toddler', domainAr: 'حركي', labelAr: 'يمشي بثبات ويحاول الركض' },
  { key: 'toddler-words', group: 'toddler', domainAr: 'لغوي', labelAr: 'يستخدم كلمات مفردة للطلب والتسمية' },
  { key: 'toddler-stack', group: 'toddler', domainAr: 'معرفي', labelAr: 'يركّب مكعبين أو ثلاثة فوق بعضها' },
  { key: 'young-phrases', group: 'young', domainAr: 'لغوي', labelAr: 'يكوّن جملًا من كلمتين أو ثلاث' },
  { key: 'young-play', group: 'young', domainAr: 'اجتماعي', labelAr: 'يلعب بجانب الأطفال ويقلّد الكبار' },
  { key: 'young-spoon', group: 'young', domainAr: 'استقلالية', labelAr: 'يأكل بالملعقة بمساعدة بسيطة' },
  { key: 'preschool-sentence', group: 'preschool', domainAr: 'لغوي', labelAr: 'يتحدث بجمل كاملة ويروي حدثًا بسيطًا' },
  { key: 'preschool-colors', group: 'preschool', domainAr: 'معرفي', labelAr: 'يسمّي الألوان الأساسية ويعدّ حتى خمسة' },
  { key: 'preschool-dress', group: 'preschool', domainAr: 'استقلالية', labelAr: 'يلبس ويخلع ملابسه بمساعدة محدودة' },
  { key: 'kg-letters', group: 'kg', domainAr: 'معرفي', labelAr: 'يتعرف على بعض الحروف وأصواتها' },
  { key: 'kg-friends', group: 'kg', domainAr: 'اجتماعي', labelAr: 'يكوّن صداقات ويلعب تعاونيًا' },
  { key: 'kg-scissors', group: 'kg', domainAr: 'حركي', labelAr: 'يستخدم المقص الآمن ويرسم أشكالًا واضحة' },
];
export type MilestoneStatus = 'observed' | 'emerging' | 'not_yet';
export const MILESTONE_STATUS_AR: Record<MilestoneStatus, string> = {
  observed: 'لوحظ', emerging: 'يظهر تدريجيًا', not_yet: 'لم يُلاحظ بعد',
};
export function milestoneProgress(
  group: AgeGroupKey, observations: { milestoneKey: string; status: string }[],
): { total: number; observed: number; emerging: number; notYet: number; unrecorded: number; observedPct: number } {
  const defs = MILESTONES.filter((m) => m.group === group);
  const byKey = new Map(observations.map((o) => [o.milestoneKey, o.status]));
  const observed = defs.filter((d) => byKey.get(d.key) === 'observed').length;
  const emerging = defs.filter((d) => byKey.get(d.key) === 'emerging').length;
  const notYet = defs.filter((d) => byKey.get(d.key) === 'not_yet').length;
  return {
    total: defs.length, observed, emerging, notYet,
    unrecorded: defs.length - observed - emerging - notYet,
    observedPct: defs.length ? Math.round((observed / defs.length) * 100) : 0,
  };
}

// ---------- Revenue ----------
export interface RevenueSummary {
  collectedMinor: number; outstandingMinor: number; overdueMinor: number;
  expectedMonthlyMinor: number; feesCount: number;
}
export function revenueSummary(
  fees: { monthlyMinor: number; discountPct: number; status: string }[],
  installments: { amountMinor: number; paidMinor: number; dueDate: string }[],
  today: string,
): RevenueSummary {
  let collectedMinor = 0; let outstandingMinor = 0; let overdueMinor = 0;
  for (const i of installments) {
    collectedMinor += i.paidMinor;
    const owed = Math.max(0, i.amountMinor - i.paidMinor);
    outstandingMinor += owed;
    if (owed > 0 && i.dueDate < today) overdueMinor += owed;
  }
  const expectedMonthlyMinor = fees
    .filter((f) => f.status === 'active')
    .reduce((s, f) => s + Math.round((f.monthlyMinor * (100 - f.discountPct)) / 100), 0);
  return { collectedMinor, outstandingMinor, overdueMinor, expectedMonthlyMinor, feesCount: fees.length };
}

// ---------- CSV (UTF-8 BOM so Excel renders Arabic) ----------
export const csvCell = (v: string | number | null | undefined): string => {
  const s = String(v ?? '');
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function buildCsv(headers: string[], rows: (string | number | null | undefined)[][]): string {
  return '\uFEFF' + [headers, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
}
export const moneyAr = (minor: number, currency = 'ILS'): string => {
  const symbol = currency === 'ILS' ? '₪' : currency === 'JOD' ? 'د.أ' : currency === 'EGP' ? 'ج.م' : currency;
  return `${(minor / 100).toFixed(2)} ${symbol}`;
};
