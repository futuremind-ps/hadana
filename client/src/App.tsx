import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { api, downloadCsv, getToken, money, setToken, toMinor, todayLocal, type Any } from './api';
import { Badge, Empty, ErrorState, Field, Modal, Spinner, Stat, ToastProvider, useToast } from './ui';
import Portal from './Portal';

function useLoad<T = Any>(path: string, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState('');
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    let live = true; setError('');
    api<T>(path).then((d) => live && setData(d)).catch((e: Error) => live && setError(e.message));
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, tick, ...deps]);
  return { data, error, reload, loading: !data && !error };
}
const errToast = (toast: (t: string, k?: 'ok' | 'err') => void) => (e: unknown) => toast((e as Error).message, 'err');

const FEATURES: [string, string, string][] = [
  ['🧒', 'أطفال وفئات عمرية', 'العمر يُحسب بالشهور، والفصل المقترح يظهر تلقائيًا مع تنبيه عند عدم ملاءمة الفئة.'],
  ['👩‍🏫', 'نسب طاقم آمنة', 'كل فصل يُراقب نسبة الأطفال لكل بالغ حسب الفئة العمرية ويحذّر عند التجاوز.'],
  ['🛡️', 'استلام لا يقبل الخطأ', 'لا يخرج طفل إلا مع ولي أمر مصرّح وكود استلام صحيح — وكل محاولة تُسجَّل.'],
  ['🌞', 'تقرير يومي للأهل', 'وجبات وقيلولة ومزاج وأنشطة تصل الأهل في بوابتهم برقم الهاتف وكود الطفل.'],
  ['🍽️', 'تنبيهات حساسية', 'قائمة وجبات اليوم تُقارن بحساسية كل طفل وتُعلّم التعارض قبل التقديم.'],
  ['💰', 'أقساط وخصم أخوة', 'رسوم شهرية بأقساط ومواعيد، خصم تلقائي للأخ الثاني والثالث، وإيصالات QR.'],
];

function Landing({ go }: { go: (v: 'login' | 'register') => void }) {
  return (
    <div className="hero">
      <div className="brand">حضانة · Hadana</div>
      <h1>حضانتك تُدار <span>بالعربية</span>،<br />بأمان يليق بأطفالها</h1>
      <p>أطفال وفصول ونسب طاقم وحضور واستلام مصرّح وتقارير يومية وأقساط — نظام واحد عربي أولًا (RTL) مصمم لواقع الحضانات ورياض الأطفال في فلسطين والمنطقة: نقدًا، بالهاتف، وببطاقة QR لكل طفل.</p>
      <div className="actions">
        <button className="btn" onClick={() => go('register')}>أنشئ حضانتك مجانًا</button>
        <button className="btn ghost" onClick={() => go('login')}>تسجيل الدخول</button>
        <a className="btn ghost" href="/parent/baraem">جرّب بوابة الأهل التجريبية</a>
      </div>
      <div className="grid">
        {FEATURES.map(([icon, title, text]) => (
          <div className="card feature" key={title}><div className="icon">{icon}</div><h3>{title}</h3><p className="muted">{text}</p></div>
        ))}
      </div>
      <p className="muted" style={{ marginTop: '2.5rem' }}>FutureMind Technologies · مشروع مفتوح المصدر (MIT) · بيانات العرض خيالية بالكامل</p>
    </div>
  );
}

function AuthForm({ mode, go, onDone }: { mode: 'login' | 'register'; go: (v: 'landing' | 'login' | 'register') => void; onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ kindergartenName: '', slug: '', city: '', name: '', email: '', password: '' });
  const [busy, setBusy] = useState(false);
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      const r = await api(`/api/auth/${mode}`, { method: 'POST', body: form });
      setToken(r.token); toast(mode === 'register' ? 'أهلًا بك في حضانة!' : 'مرحبًا بعودتك'); onDone();
    } catch (err) { errToast(toast)(err); } finally { setBusy(false); }
  };
  return (
    <div className="auth-wrap">
      <button className="btn ghost small" onClick={() => go('landing')}>→ الرئيسية</button>
      <form className="card" onSubmit={submit} style={{ display: 'grid', gap: '.9rem', marginTop: '1rem' }}>
        <h2>{mode === 'register' ? 'إنشاء حساب حضانة جديدة' : 'تسجيل الدخول'}</h2>
        {mode === 'register' && <>
          <Field label="اسم الحضانة"><input value={form.kindergartenName} onChange={set('kindergartenName')} required placeholder="حضانة البراعم" /></Field>
          <Field label="رابط الحضانة (إنجليزي)"><input value={form.slug} onChange={set('slug')} required dir="ltr" placeholder="my-kindergarten" /></Field>
          <div className="form-grid">
            <Field label="المدينة"><input value={form.city} onChange={set('city')} /></Field>
            <Field label="اسمك"><input value={form.name} onChange={set('name')} required /></Field>
          </div>
        </>}
        <Field label="البريد الإلكتروني"><input type="email" value={form.email} onChange={set('email')} required dir="ltr" placeholder="you@hadana.ps" /></Field>
        <Field label="كلمة المرور"><input type="password" value={form.password} onChange={set('password')} required dir="ltr" /></Field>
        <button className="btn" disabled={busy}>{busy ? 'جارٍ…' : mode === 'register' ? 'إنشاء الحضانة' : 'دخول'}</button>
        {mode === 'login'
          ? <p className="muted">حساب تجريبي خيالي: <span dir="ltr">demo@hadana.app / demo1234</span> · لا حساب بعد؟ <a href="#" onClick={(e) => { e.preventDefault(); go('register'); }}>أنشئ حضانتك</a></p>
          : <p className="muted">لديك حساب؟ <a href="#" onClick={(e) => { e.preventDefault(); go('login'); }}>سجّل الدخول</a></p>}
      </form>
    </div>
  );
}

type Page = 'dashboard' | 'children' | 'classes' | 'attendance' | 'daily' | 'fees' | 'teachers' | 'reports' | 'settings';
const NAV: [Page, string][] = [
  ['dashboard', '🏠 لوحة التحكم'], ['attendance', '✅ الحضور والاستلام'], ['children', '🧒 الأطفال'],
  ['classes', '🎨 الفصول'], ['daily', '🌞 اليومي والوجبات'], ['fees', '💰 الأقساط'],
  ['teachers', '👩‍🏫 المعلمات'], ['reports', '📊 التقارير'], ['settings', '⚙️ الإعدادات'],
];

export default function App() {
  return <ToastProvider><Root /></ToastProvider>;
}

function Root() {
  const portalMatch = window.location.pathname.match(/^\/parent\/([^/]+)/);
  const [view, setView] = useState<'landing' | 'login' | 'register'>('landing');
  const [authed, setAuthed] = useState(Boolean(getToken()));
  const [page, setPage] = useState<Page>('dashboard');
  const [childId, setChildId] = useState<number | null>(null);
  const me = useLoad(authed ? '/api/me' : '/api/health', [authed]);
  if (portalMatch) return <Portal slug={decodeURIComponent(portalMatch[1])} />;
  if (!authed) return view === 'landing'
    ? <Landing go={setView} />
    : <AuthForm mode={view} go={setView} onDone={() => setAuthed(true)} />;
  if (me.loading) return <Spinner />;
  if (me.error || !me.data?.kindergarten) {
    return <div className="auth-wrap"><ErrorState text="انتهت الجلسة — سجّل الدخول مجددًا" />
      <button className="btn" onClick={() => { setToken(''); setAuthed(false); setView('login'); }}>تسجيل الدخول</button></div>;
  }
  const kg = me.data.kindergarten;
  const openChild = (id: number) => { setChildId(id); setPage('children'); };
  const pages: Record<Page, ReactNode> = {
    dashboard: <Dashboard kg={kg} openChild={openChild} go={setPage} />,
    children: childId
      ? <ChildDetail id={childId} kg={kg} back={() => setChildId(null)} />
      : <Children kg={kg} openChild={openChild} />,
    classes: <Classes kg={kg} />,
    attendance: <Attendance kg={kg} />,
    daily: <Daily kg={kg} />,
    fees: <Fees kg={kg} openChild={openChild} />,
    teachers: <Teachers />,
    reports: <Reports kg={kg} />,
    settings: <Settings kg={kg} reloadMe={me.reload} />,
  };
  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">حضانة<small>{kg.name} · /parent/{kg.slug}</small></div>
        {NAV.map(([key, label]) => (
          <button key={key} className={`nav-btn ${page === key ? 'active' : ''}`}
            onClick={() => { setPage(key); if (key !== 'children') setChildId(null); }}>{label}</button>
        ))}
        <div className="spacer" style={{ flex: 1 }} />
        <button className="nav-btn" onClick={async () => { await api('/api/auth/logout', { method: 'POST', body: {} }).catch(() => undefined); setToken(''); setAuthed(false); }}>
          🚪 <span className="logout-label">تسجيل الخروج</span>
        </button>
      </aside>
      <main className="main">{pages[page]}</main>
    </div>
  );
}

function Dashboard({ kg, openChild, go }: { kg: Any; openChild: (id: number) => void; go: (p: Page) => void }) {
  const { data, error, reload, loading } = useLoad('/api/dashboard');
  if (loading) return <Spinner />;
  if (error) return <ErrorState text={error} retry={reload} />;
  const a = data.todayAttendance;
  return (
    <>
      <div className="page-head"><h1>🏠 {kg.name}</h1>
        <div className="row-actions">
          <button className="btn teal" onClick={() => go('attendance')}>تسجيل الحضور والاستلام</button>
          <button className="btn ghost" onClick={() => go('daily')}>التقارير اليومية</button>
        </div>
      </div>
      {data.ratioWarnings.length > 0 && (
        <div className="alert warn">⚠️ <strong>تجاوز نسبة الطاقم:</strong>{' '}
          {data.ratioWarnings.map((c: Any) => `${c.name}: ${c.ratio.message}`).join(' · ')}</div>
      )}
      {data.allergyAlerts.length > 0 && (
        <div className="alert err">🍽️ <strong>تنبيه حساسية اليوم:</strong>{' '}
          {data.allergyAlerts.map((x: Any) => `${x.childName} (${x.conflicts.join('، ')}) في «${x.meal}»`).join(' · ')}
          <div className="muted" style={{ fontSize: '.85rem' }}>{data.allergyDisclaimer}</div></div>
      )}
      {data.placementWarnings.length > 0 && (
        <div className="alert warn">🧒 <strong>أطفال في فصل لا يناسب عمرهم:</strong>{' '}
          {data.placementWarnings.map((c: Any) => `${c.name} — ${c.message}`).join(' · ')}</div>
      )}
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <Stat label="الأطفال الفعّالون" value={data.totalChildren} hint={`${data.totalTeachers} معلمة · ${data.classes.length} فصل`} />
        <Stat label="حضور اليوم" value={`${a.present + a.late} / ${data.totalChildren}`}
          hint={`متأخر ${a.late} · غائب ${a.absent} · مريض ${a.sick} · لم يُسجَّل ${a.unmarked}`} />
        <Stat label="تقارير اليوم" value={data.reportsToday} hint={`استلامات موثقة ${data.pickupsToday}${data.rejectedPickupsToday ? ` · محاولات مرفوضة ${data.rejectedPickupsToday}` : ''}`} />
        <Stat label="المتوقع شهريًا" value={money(data.revenue.expectedMonthlyMinor, kg.currency)} hint="بعد خصومات الأخوة" />
        <Stat label="المحصّل هذا الشهر" value={money(data.collectedThisMonth, kg.currency)} hint={`المحصّل الكلي ${money(data.revenue.collectedMinor, kg.currency)}`} />
        <Stat label="المستحق" value={money(data.revenue.outstandingMinor, kg.currency)}
          hint={data.revenue.overdueMinor > 0 ? `منه متأخر ${money(data.revenue.overdueMinor, kg.currency)}` : 'لا متأخرات'} />
      </div>
      <div className="grid2">
        <div className="card">
          <h3>🎨 الفصول ونسب الطاقم</h3>
          {data.classes.length === 0 ? <Empty text="لا فصول بعد — أنشئ أول فصل" /> : data.classes.map((c: Any) => (
            <div key={c.id} style={{ marginBottom: '.9rem' }}>
              <strong>{c.name}</strong> <span className="badge coral">{c.ageGroupLabel}</span>{' '}
              <span className="muted">{c.teacherName ?? 'بدون معلمة'} · {c.childCount} طفلًا · {c.staff_count} طاقم</span>
              <div className={`progress ${c.ratio.ok ? '' : 'over'}`} style={{ marginTop: '.3rem' }}>
                <div style={{ width: `${Math.min(100, c.ratio.maxChildren ? (c.childCount / c.ratio.maxChildren) * 100 : 100)}%` }} />
              </div>
              <div className="muted" style={{ fontSize: '.85rem' }}>{c.ratio.ok ? '✅' : '⚠️'} {c.ratio.message}</div>
            </div>
          ))}
        </div>
        <div className="card">
          <h3>💰 أقساط متأخرة</h3>
          {data.overdueChildren.length === 0 ? <Empty text="لا أقساط متأخرة 🎉" /> : (
            <table><tbody>
              {data.overdueChildren.map((c: Any) => (
                <tr key={c.id}><td><a href="#" onClick={(e) => { e.preventDefault(); openChild(c.id); }}>{c.name}</a></td>
                  <td>{c.className ?? ''}</td><td>{money(c.overdueMinor, kg.currency)}</td></tr>
              ))}
            </tbody></table>
          )}
        </div>
      </div>
    </>
  );
}

function Children({ kg, openChild }: { kg: Any; openChild: (id: number) => void }) {
  const toast = useToast();
  const [q, setQ] = useState('');
  const [classId, setClassId] = useState('');
  const [showForm, setShowForm] = useState(false);
  const classes = useLoad('/api/classes');
  const { data, error, reload, loading } = useLoad(
    `/api/children?q=${encodeURIComponent(q)}${classId ? `&classId=${classId}` : ''}`, [q, classId]);
  return (
    <>
      <div className="page-head"><h1>🧒 الأطفال</h1>
        <button className="btn" onClick={() => setShowForm(true)}>+ تسجيل طفل</button></div>
      <div className="toolbar">
        <input placeholder="ابحث بالاسم أو الكود… (احمد يجد أحمد)" value={q} onChange={(e) => setQ(e.target.value)} />
        <select value={classId} onChange={(e) => setClassId(e.target.value)}>
          <option value="">كل الفصول</option>
          {(classes.data?.classes ?? []).map((c: Any) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
      </div>
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} /> :
        data.children.length === 0 ? <Empty text="لا أطفال مطابقون" /> : (
          <div className="table-wrap"><table>
            <thead><tr><th>الطفل</th><th>العمر</th><th>الفصل</th><th>اليوم</th><th>الحساسية</th><th>المستحق</th><th></th></tr></thead>
            <tbody>
              {data.children.map((c: Any) => (
                <tr key={c.id}>
                  <td><strong>{c.name}</strong><div className="muted" dir="ltr" style={{ textAlign: 'end' }}>{c.code}</div></td>
                  <td>{c.placement.ageLabel}<div className="muted" style={{ fontSize: '.8rem' }}>{c.placement.suggestedLabel}</div></td>
                  <td>{c.className ?? '—'}{c.placement.fits === false && <div className="badge amber">فئة غير ملائمة</div>}</td>
                  <td><Badge status={c.todayStatus} /></td>
                  <td>{c.allergies ? <span className="badge red">{c.allergies}</span> : '—'}</td>
                  <td>{c.balanceMinor > 0 ? money(c.balanceMinor, kg.currency) : '—'}
                    {c.overdueMinor > 0 && <div className="badge red">متأخر {money(c.overdueMinor, kg.currency)}</div>}</td>
                  <td><button className="btn ghost small" onClick={() => openChild(c.id)}>الملف</button></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      {showForm && <ChildForm classes={classes.data?.classes ?? []} onClose={() => setShowForm(false)}
        onSaved={(warning) => { setShowForm(false); reload(); toast(warning || 'تم تسجيل الطفل', warning ? 'err' : 'ok'); }} />}
    </>
  );
}

function ChildForm({ classes, child, onClose, onSaved }: { classes: Any[]; child?: Any; onClose: () => void; onSaved: (warning?: string | null) => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: child?.name ?? '', birthDate: child?.birth_date ?? '', classId: child?.class_id ?? '',
    gender: child?.gender ?? '', familyId: child?.family_id ?? '', nationalId: '',
    allergies: child?.allergies ?? '', medicalNotes: child?.medical_notes ?? '', notes: child?.notes ?? '',
  });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const body = { ...form, classId: form.classId ? Number(form.classId) : null };
      const r = child
        ? await api(`/api/children/${child.id}`, { method: 'PATCH', body })
        : await api('/api/children', { method: 'POST', body });
      onSaved(r.placementWarning);
    } catch (err) { errToast(toast)(err); }
  };
  return (
    <Modal title={child ? 'تعديل بيانات الطفل' : 'تسجيل طفل جديد'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        <div className="form-grid">
          <Field label="اسم الطفل"><input value={form.name} onChange={set('name')} required /></Field>
          <Field label="تاريخ الميلاد"><input type="date" value={form.birthDate} onChange={set('birthDate')} required dir="ltr" /></Field>
          <Field label="الفصل"><select value={form.classId} onChange={set('classId')}>
            <option value="">بدون فصل (يُقترح حسب العمر)</option>
            {classes.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.ageGroupLabel}</option>)}
          </select></Field>
          <Field label="الجنس"><select value={form.gender} onChange={set('gender')}>
            <option value="">—</option><option value="ذكر">ذكر</option><option value="أنثى">أنثى</option></select></Field>
          <Field label="معرّف العائلة (للأخوة)"><input value={form.familyId} onChange={set('familyId')} placeholder="مثال: khatib" dir="ltr" /></Field>
          <Field label={`رقم الهوية (يُحفظ آخر ٤ فقط${child?.national_id_masked ? ` — الحالي ${child.national_id_masked}` : ''})`}>
            <input value={form.nationalId} onChange={set('nationalId')} dir="ltr" placeholder="اختياري" /></Field>
        </div>
        <Field label="الحساسية (افصل بفواصل)"><input value={form.allergies} onChange={set('allergies')} placeholder="حليب، فول سوداني…" /></Field>
        <Field label="ملاحظات صحية من الأهل"><textarea value={form.medicalNotes} onChange={set('medicalNotes')} rows={2} /></Field>
        <Field label="ملاحظات عامة"><textarea value={form.notes} onChange={set('notes')} rows={2} /></Field>
        <button className="btn">حفظ</button>
      </form>
    </Modal>
  );
}

function ChildDetail({ id, kg, back }: { id: number; kg: Any; back: () => void }) {
  const toast = useToast();
  const { data, error, reload, loading } = useLoad(`/api/children/${id}`);
  const classes = useLoad('/api/classes');
  const [modal, setModal] = useState<'edit' | 'guardian' | 'fee' | 'card' | null>(null);
  const [card, setCard] = useState<Any>(null);
  if (loading) return <Spinner />;
  if (error) return <ErrorState text={error} retry={reload} />;
  const c = data.child;
  const showCard = async () => {
    try { setCard(await api(`/api/children/${id}/card`)); setModal('card'); } catch (e) { errToast(toast)(e); }
  };
  const payFee = async (fee: Any) => {
    const amount = window.prompt(`دفعة عن ${c.name} — المستحق ${money(fee.balanceMinor, kg.currency)} (بـ${kg.currency === 'ILS' ? 'الشيكل' : kg.currency})`);
    if (!amount) return;
    try {
      const r = await api(`/api/fees/${fee.id}/payments`, { method: 'POST', body: { amountMinor: toMinor(amount), method: 'cash' } });
      toast(`تم الاستلام — إيصال ${r.payment.receipt_code}`); reload();
    } catch (e) { errToast(toast)(e); }
  };
  const setMilestone = async (key: string, status: string) => {
    try { await api('/api/milestones', { method: 'POST', body: { childId: id, milestoneKey: key, status } }); reload(); }
    catch (e) { errToast(toast)(e); }
  };
  return (
    <>
      <div className="page-head">
        <div><button className="btn ghost small" onClick={back}>→ الأطفال</button>
          <h1 style={{ marginTop: '.5rem' }}>🧒 {c.name} <span className="badge coral" dir="ltr">{c.code}</span></h1>
          <div className="muted">{c.placement.ageLabel} · {c.className ?? 'بدون فصل'} · {c.placement.message}
            {c.national_id_masked ? ` · الهوية ${c.national_id_masked}` : ''}</div>
        </div>
        <div className="row-actions">
          <button className="btn ghost" onClick={showCard}>بطاقة QR</button>
          <button className="btn ghost" onClick={() => setModal('edit')}>تعديل</button>
          <button className="btn" onClick={() => setModal('fee')}>+ رسوم/أقساط</button>
        </div>
      </div>
      {c.allergies && <div className="alert err">⚠️ حساسية مسجلة: <strong>{c.allergies}</strong>
        {c.medical_notes ? ` · ${c.medical_notes}` : ''}</div>}
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <Stat label="حضور اليوم" value={<Badge status={c.todayStatus} />} />
        <Stat label="نسبة الحضور" value={`${c.attendanceStats.attendanceRatePct}٪`}
          hint={`حضر ${c.attendanceStats.attended} من ${c.attendanceStats.recorded} · سلسلة ${c.attendanceStats.currentStreak} أيام`} />
        <Stat label="المستحق" value={money(c.balanceMinor, kg.currency)}
          hint={c.overdueMinor > 0 ? `متأخر ${money(c.overdueMinor, kg.currency)}` : 'لا متأخرات'} />
        <Stat label="ملاحظات النمو" value={`${data.milestones.progress.observed}/${data.milestones.progress.total}`}
          hint="لوحظت في الصف (ملاحظة لا تشخيص)" />
      </div>
      <div className="grid2">
        <div className="card">
          <div className="page-head"><h3>👨‍👩‍👧 أولياء الأمور والمصرّح لهم</h3>
            <button className="btn teal small" onClick={() => setModal('guardian')}>+ ولي أمر</button></div>
          {c.guardians.length === 0 ? <Empty text="لا أولياء أمور — لن يُسلَّم الطفل لأحد" /> : c.guardians.map((g: Any) => (
            <p key={g.id}>{g.authorized_pickup ? '✅' : '⛔'} <strong>{g.name}</strong> ({g.relation || 'ولي أمر'})
              · <span dir="ltr">{g.phone}</span>
              <span className="muted"> · {g.authorized_pickup ? 'مصرّح بالاستلام' : 'غير مصرّح'} · كود {g.has_pickup_code ? 'مُعيَّن' : 'غير مُعيَّن'}</span>
              <button className="btn danger small" style={{ marginInlineStart: '.5rem' }} onClick={async () => {
                if (!window.confirm(`حذف ${g.name}؟`)) return;
                try { await api(`/api/guardians/${g.id}`, { method: 'DELETE' }); reload(); } catch (e) { errToast(toast)(e); }
              }}>حذف</button></p>
          ))}
        </div>
        <div className="card">
          <h3>💰 الرسوم والأقساط</h3>
          {data.fees.length === 0 ? <Empty text="لا رسوم بعد" /> : data.fees.map((f: Any) => (
            <div key={f.id} style={{ marginBottom: '1rem' }}>
              <strong>{f.term_label || 'رسوم'}</strong> · {money(f.total_minor, kg.currency)}
              {f.discount_pct ? ` (خصم أخوة ${f.discount_pct}٪)` : ''} · المستحق {money(f.balanceMinor, kg.currency)}
              {f.balanceMinor > 0 && <button className="btn small" style={{ marginInlineStart: '.5rem' }} onClick={() => payFee(f)}>استلام دفعة</button>}
              <table><tbody>{f.installments.map((i: Any) => (
                <tr key={i.id}><td>#{i.seq}</td><td dir="ltr">{i.due_date}</td>
                  <td>{money(i.amount_minor, kg.currency)}</td><td><Badge status={i.status} /></td></tr>
              ))}</tbody></table>
            </div>
          ))}
        </div>
        <div className="card">
          <h3>🌱 ملاحظات النمو الصفّية</h3>
          <p className="muted" style={{ fontSize: '.85rem' }}>{data.milestones.disclaimer}</p>
          {data.milestones.defs.map((d: Any) => {
            const obs = data.milestones.observations.find((o: Any) => o.milestone_key === d.key);
            return (
              <div key={d.key} style={{ display: 'flex', gap: '.5rem', alignItems: 'center', marginBottom: '.5rem', flexWrap: 'wrap' }}>
                <span style={{ flex: '1 1 220px' }}>{d.domainAr}: {d.labelAr}</span>
                <select style={{ width: 'auto' }} value={obs?.status ?? ''} onChange={(e) => e.target.value && setMilestone(d.key, e.target.value)}>
                  <option value="">لم تُسجَّل</option>
                  <option value="observed">لوحظ</option>
                  <option value="emerging">يظهر تدريجيًا</option>
                  <option value="not_yet">لم يُلاحظ بعد</option>
                </select>
              </div>
            );
          })}
        </div>
        <div className="card">
          <h3>🌞 آخر التقارير اليومية</h3>
          {data.reports.length === 0 ? <Empty text="لا تقارير بعد" /> : data.reports.slice(0, 5).map((r: Any) => (
            <p key={r.id}><strong dir="ltr">{r.date}</strong> · {r.mood || '—'} · قيلولة {r.nap_minutes}د
              <div className="muted">{r.meals} · {r.activities}{r.note ? ` · ${r.note}` : ''}</div></p>
          ))}
          <h3 style={{ marginTop: '1rem' }}>🛡️ سجل الاستلام</h3>
          {data.pickups.length === 0 ? <p className="muted">لا استلامات مسجلة</p> : data.pickups.slice(0, 6).map((p: Any) => (
            <p key={p.id}>{p.verified ? '✅' : '⛔'} {p.guardian_name || 'غير معروف'} · <span className="muted" dir="ltr">{String(p.picked_at).slice(0, 16)}</span>
              {!p.verified && <span className="badge red">{p.reason}</span>}</p>
          ))}
        </div>
      </div>
      {modal === 'edit' && <ChildForm classes={classes.data?.classes ?? []} child={c} onClose={() => setModal(null)}
        onSaved={(w) => { setModal(null); reload(); if (w) toast(w, 'err'); }} />}
      {modal === 'guardian' && <GuardianForm childId={id} onClose={() => setModal(null)}
        onSaved={() => { setModal(null); reload(); toast('تمت إضافة ولي الأمر'); }} />}
      {modal === 'fee' && <FeeForm kg={kg} child={c} onClose={() => setModal(null)}
        onSaved={() => { setModal(null); reload(); toast('تم إنشاء الرسوم والأقساط'); }} />}
      {modal === 'card' && card && (
        <Modal title="بطاقة الطفل" onClose={() => setModal(null)}>
          <div className="print-area">
            <div className="kg-name">{card.kindergarten.name}</div>
            <img src={card.qr} alt="QR" />
            <div><strong>{card.child.name}</strong> · {card.child.className ?? ''}</div>
            <div className="code" dir="ltr">{card.child.code}</div>
            <div className="muted">بوابة الأهل: /parent/{card.kindergarten.slug}</div>
          </div>
          <button className="btn no-print" style={{ marginTop: '1rem' }} onClick={() => window.print()}>طباعة</button>
        </Modal>
      )}
    </>
  );
}

function GuardianForm({ childId, onClose, onSaved }: { childId: number; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', relation: '', phone: '', pickupCode: '', authorizedPickup: true });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try { await api('/api/guardians', { method: 'POST', body: { ...form, childId } }); onSaved(); }
    catch (err) { errToast(toast)(err); }
  };
  return (
    <Modal title="إضافة ولي أمر" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        <div className="form-grid">
          <Field label="الاسم"><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required /></Field>
          <Field label="صلة القرابة"><input value={form.relation} onChange={(e) => setForm({ ...form, relation: e.target.value })} placeholder="الأم / الأب / الجدة…" /></Field>
          <Field label="الهاتف"><input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required dir="ltr" placeholder="0599…" /></Field>
          <Field label="كود الاستلام (٤–٦ أرقام)"><input value={form.pickupCode} onChange={(e) => setForm({ ...form, pickupCode: e.target.value })} dir="ltr" inputMode="numeric" /></Field>
        </div>
        <label style={{ display: 'flex', gap: '.5rem', alignItems: 'center' }}>
          <input type="checkbox" style={{ width: 'auto' }} checked={form.authorizedPickup}
            onChange={(e) => setForm({ ...form, authorizedPickup: e.target.checked })} />
          مصرّح له باستلام الطفل (مع الكود)
        </label>
        <button className="btn">حفظ</button>
      </form>
    </Modal>
  );
}

function FeeForm({ kg, child, onClose, onSaved }: { kg: Any; child?: Any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const children = useLoad(child ? '/api/health' : '/api/children?status=active');
  const [form, setForm] = useState({
    childId: child?.id ?? '', termLabel: 'الفصل الأول', months: '4',
    monthly: String((kg.monthlyTuitionMinor ?? 60000) / 100),
    registration: String((kg.registrationFeeMinor ?? 20000) / 100),
    installments: '4', startDate: todayLocal(),
  });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/fees', {
        method: 'POST',
        body: {
          childId: Number(form.childId), termLabel: form.termLabel, months: Number(form.months),
          monthlyMinor: toMinor(form.monthly), registrationMinor: toMinor(form.registration),
          installments: Number(form.installments), startDate: form.startDate,
        },
      });
      onSaved();
    } catch (err) { errToast(toast)(err); }
  };
  return (
    <Modal title="رسوم وأقساط جديدة" onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        {!child && <Field label="الطفل"><select value={form.childId} onChange={set('childId')} required>
          <option value="">اختر طفلًا…</option>
          {(children.data?.children ?? []).map((c: Any) => <option key={c.id} value={c.id}>{c.name} — {c.className ?? ''}</option>)}
        </select></Field>}
        <div className="form-grid">
          <Field label="الفصل/الفترة"><input value={form.termLabel} onChange={set('termLabel')} /></Field>
          <Field label="عدد الشهور"><input type="number" min="1" max="12" value={form.months} onChange={set('months')} dir="ltr" /></Field>
          <Field label="الرسوم الشهرية"><input type="number" step="0.01" value={form.monthly} onChange={set('monthly')} dir="ltr" /></Field>
          <Field label="رسوم التسجيل"><input type="number" step="0.01" value={form.registration} onChange={set('registration')} dir="ltr" /></Field>
          <Field label="عدد الأقساط"><input type="number" min="1" max="12" value={form.installments} onChange={set('installments')} dir="ltr" /></Field>
          <Field label="تاريخ البدء"><input type="date" value={form.startDate} onChange={set('startDate')} dir="ltr" /></Field>
        </div>
        <p className="muted">خصم الأخوة ({kg.siblingDiscountPct}٪ للثاني، +٥ للثالث) يُطبَّق تلقائيًا عند ربط الأطفال بمعرّف عائلة واحد.</p>
        <button className="btn">إنشاء</button>
      </form>
    </Modal>
  );
}

function Classes({ kg: _kg }: { kg: Any }) {
  const toast = useToast();
  const { data, error, reload, loading } = useLoad('/api/classes');
  const teachers = useLoad('/api/teachers');
  const [editing, setEditing] = useState<Any | null>(null);
  const [showForm, setShowForm] = useState(false);
  if (loading) return <Spinner />;
  if (error) return <ErrorState text={error} retry={reload} />;
  return (
    <>
      <div className="page-head"><h1>🎨 الفصول</h1>
        <button className="btn" onClick={() => { setEditing(null); setShowForm(true); }}>+ فصل جديد</button></div>
      <p className="muted">حدود النسبة الافتراضية للتخطيط: رضّع ٤، دارجون ٦، صغار ٨، ما قبل الروضة ١٠، روضة ١٥ طفلًا لكل بالغ — راجعوا متطلبات الترخيص المحلية.</p>
      {data.classes.length === 0 ? <Empty text="لا فصول بعد" /> : (
        <div className="grid">
          {data.classes.map((c: Any) => (
            <div className={`card ${c.ratio.ok ? '' : 'warn'}`} key={c.id}>
              <h3>{c.name} {!c.active && <span className="badge muted">غير فعّال</span>}</h3>
              <p><span className="badge coral">{c.ageGroupLabel}</span> {c.room && <span className="muted">{c.room}</span>}</p>
              <p className="muted">المعلمة: {c.teacherName ?? '—'} · الطاقم: {c.staff_count} · السعة: {c.capacity}</p>
              <p><strong>{c.childCount}</strong> طفلًا · الحد حسب النسبة {c.ratio.maxChildren}
                {c.overCapacity && <span className="badge red">فوق السعة</span>}</p>
              <div className={`progress ${c.ratio.ok ? '' : 'over'}`}>
                <div style={{ width: `${Math.min(100, c.ratio.maxChildren ? (c.childCount / c.ratio.maxChildren) * 100 : 100)}%` }} />
              </div>
              <p className="muted" style={{ fontSize: '.88rem' }}>{c.ratio.ok ? '✅' : '⚠️'} {c.ratio.message}</p>
              <div className="row-actions">
                <button className="btn ghost small" onClick={() => { setEditing(c); setShowForm(true); }}>تعديل</button>
                {Boolean(c.active) && <button className="btn danger small" onClick={async () => {
                  try { await api(`/api/classes/${c.id}`, { method: 'DELETE' }); reload(); } catch (e) { errToast(toast)(e); }
                }}>تعطيل</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {showForm && <ClassForm cls={editing} ageGroups={data.ageGroups} teachers={teachers.data?.teachers ?? []}
        onClose={() => setShowForm(false)} onSaved={() => { setShowForm(false); reload(); toast('تم حفظ الفصل'); }} />}
    </>
  );
}

function ClassForm({ cls, ageGroups, teachers, onClose, onSaved }: { cls?: Any; ageGroups: Any[]; teachers: Any[]; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: cls?.name ?? '', ageGroup: cls?.age_group ?? 'preschool', teacherId: cls?.teacher_id ?? '',
    staffCount: String(cls?.staff_count ?? 1), capacity: String(cls?.capacity ?? 20), room: cls?.room ?? '',
  });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const body = {
      ...form, teacherId: form.teacherId ? Number(form.teacherId) : null,
      staffCount: Number(form.staffCount), capacity: Number(form.capacity),
    };
    try {
      if (cls) await api(`/api/classes/${cls.id}`, { method: 'PATCH', body });
      else await api('/api/classes', { method: 'POST', body });
      onSaved();
    } catch (err) { errToast(toast)(err); }
  };
  return (
    <Modal title={cls ? 'تعديل الفصل' : 'فصل جديد'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        <div className="form-grid">
          <Field label="اسم الفصل"><input value={form.name} onChange={set('name')} required placeholder="فصل الفراشات" /></Field>
          <Field label="الفئة العمرية"><select value={form.ageGroup} onChange={set('ageGroup')}>
            {ageGroups.map((g) => <option key={g.key} value={g.key}>{g.labelAr} — حد {g.maxPerStaff}/بالغ</option>)}
          </select></Field>
          <Field label="المعلمة المسؤولة"><select value={form.teacherId} onChange={set('teacherId')}>
            <option value="">—</option>
            {teachers.filter((t) => t.active).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
          </select></Field>
          <Field label="عدد الطاقم (بالغون)"><input type="number" min="0" value={form.staffCount} onChange={set('staffCount')} dir="ltr" /></Field>
          <Field label="السعة"><input type="number" min="1" value={form.capacity} onChange={set('capacity')} dir="ltr" /></Field>
          <Field label="القاعة"><input value={form.room} onChange={set('room')} /></Field>
        </div>
        <button className="btn">حفظ</button>
      </form>
    </Modal>
  );
}

function Attendance({ kg: _kg }: { kg: Any }) {
  const toast = useToast();
  const [date, setDate] = useState(todayLocal());
  const [classId, setClassId] = useState('');
  const classes = useLoad('/api/classes');
  const { data, error, reload, loading } = useLoad(
    `/api/attendance?date=${date}${classId ? `&classId=${classId}` : ''}`, [date, classId]);
  const pickups = useLoad(`/api/pickups?date=${date}`, [date]);
  const [pickup, setPickup] = useState<Any | null>(null);
  const mark = async (childId: number, status: string) => {
    try {
      await api('/api/attendance', { method: 'POST', body: { childId, date, status, checkInTime: new Date().toTimeString().slice(0, 5) } });
      reload();
    } catch (e) { errToast(toast)(e); }
  };
  const markAllPresent = async () => {
    const records = (data?.records ?? []).filter((r: Any) => !r.status)
      .map((r: Any) => ({ childId: r.childId, status: 'present' }));
    if (!records.length) { toast('الكل مسجل أصلًا'); return; }
    try {
      const r = await api('/api/attendance/bulk', { method: 'POST', body: { date, records } });
      toast(`تم تسجيل حضور ${r.saved} طفلًا`); reload();
    } catch (e) { errToast(toast)(e); }
  };
  return (
    <>
      <div className="page-head"><h1>✅ الحضور والاستلام</h1>
        <button className="btn teal" onClick={markAllPresent}>تسجيل الكل حاضرًا</button></div>
      <div className="toolbar">
        <Field label="التاريخ"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" /></Field>
        <Field label="الفصل"><select value={classId} onChange={(e) => setClassId(e.target.value)}>
          <option value="">كل الفصول</option>
          {(classes.data?.classes ?? []).map((c: Any) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select></Field>
      </div>
      {loading ? <Spinner /> : error ? <ErrorState text={error} retry={reload} /> : <>
        <p className="muted">حاضر {data.summary.present} · متأخر {data.summary.late} · غائب {data.summary.absent} ·
          مريض {data.summary.sick} · لم يُسجَّل {data.summary.unmarked} من {data.summary.total}</p>
        <div className="table-wrap"><table>
          <thead><tr><th>الطفل</th><th>الفصل</th><th>الحالة</th><th>تسجيل</th><th>الاستلام</th></tr></thead>
          <tbody>
            {data.records.map((r: Any) => (
              <tr key={r.childId}>
                <td><strong>{r.childName}</strong>{r.allergies && <span className="badge red" style={{ marginInlineStart: '.4rem' }}>{r.allergies}</span>}
                  <div className="muted" dir="ltr" style={{ textAlign: 'end' }}>{r.childCode}</div></td>
                <td>{r.className ?? '—'}</td>
                <td><Badge status={r.status} />
                  {r.checkInTime && <div className="muted" style={{ fontSize: '.8rem' }}>دخول {r.checkInTime}{r.checkOutTime ? ` · خروج ${r.checkOutTime}` : ''}</div>}</td>
                <td><div className="row-actions">
                  {(['present', 'late', 'absent', 'sick'] as const).map((s) => (
                    <button key={s} className={`btn small ${r.status === s ? '' : 'ghost'}`} onClick={() => mark(r.childId, s)}>
                      {{ present: 'حاضر', late: 'متأخر', absent: 'غائب', sick: 'مريض' }[s]}
                    </button>
                  ))}
                </div></td>
                <td><button className="btn teal small" onClick={() => setPickup(r)}>🛡️ تسليم</button></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </>}
      <h2 style={{ margin: '1.4rem 0 .8rem' }}>سجل استلام {date}</h2>
      {(pickups.data?.pickups ?? []).length === 0 ? <Empty text="لا استلامات في هذا اليوم" /> : (
        <div className="table-wrap"><table><tbody>
          {pickups.data.pickups.map((p: Any) => (
            <tr key={p.id}><td>{p.verified ? '✅' : '⛔'} {p.child_name}</td><td>{p.guardian_name || 'غير معروف'}</td>
              <td>{p.verified ? <span className="badge teal">موثّق</span> : <span className="badge red">مرفوض: {p.reason}</span>}</td>
              <td className="muted" dir="ltr">{String(p.picked_at).slice(11, 16)}</td></tr>
          ))}
        </tbody></table></div>
      )}
      {pickup && <PickupModal record={pickup} onClose={() => setPickup(null)}
        onDone={() => { setPickup(null); reload(); pickups.reload(); }} />}
    </>
  );
}

function PickupModal({ record, onClose, onDone }: { record: Any; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const guardians = useLoad(`/api/guardians?childId=${record.childId}`);
  const [guardianId, setGuardianId] = useState('');
  const [code, setCode] = useState('');
  const [result, setResult] = useState<Any>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api('/api/pickup', {
        method: 'POST',
        body: { childId: record.childId, guardianId: guardianId ? Number(guardianId) : null, pickupCode: code },
      });
      setResult({ ok: true, message: r.message });
      toast(r.message);
      setTimeout(onDone, 1200);
    } catch (err) {
      setResult({ ok: false, message: (err as Error).message });
      toast((err as Error).message, 'err');
    }
  };
  return (
    <Modal title={`تسليم ${record.childName}`} onClose={onClose}>
      <div className="alert info">🛡️ لا يُسلَّم الطفل إلا لولي أمر <strong>مصرّح</strong> مع كود الاستلام الصحيح. كل محاولة تُسجَّل.</div>
      {result && <div className={`alert ${result.ok ? 'ok' : 'err'}`}>{result.ok ? '✅' : '⛔'} {result.message}</div>}
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        <Field label="من يستلم الطفل؟"><select value={guardianId} onChange={(e) => setGuardianId(e.target.value)} required>
          <option value="">اختر من المسجلين…</option>
          {(guardians.data?.guardians ?? []).map((g: Any) => (
            <option key={g.id} value={g.id}>{g.name} ({g.relation || 'ولي أمر'}){g.authorized_pickup ? '' : ' — غير مصرّح'}</option>
          ))}
        </select></Field>
        <Field label="كود الاستلام"><input value={code} onChange={(e) => setCode(e.target.value)} required dir="ltr" inputMode="numeric" placeholder="••••" /></Field>
        <button className="btn teal">تحقق وسلّم</button>
      </form>
    </Modal>
  );
}

function Daily({ kg: _kg }: { kg: Any }) {
  const toast = useToast();
  const [date, setDate] = useState(todayLocal());
  const reports = useLoad(`/api/daily-reports?date=${date}`, [date]);
  const meals = useLoad(`/api/meals?date=${date}`, [date]);
  const children = useLoad('/api/children?status=active');
  const [reportFor, setReportFor] = useState<Any | null>(null);
  const [showMeal, setShowMeal] = useState(false);
  const reportedIds = new Set((reports.data?.reports ?? []).map((r: Any) => r.child_id));
  return (
    <>
      <div className="page-head"><h1>🌞 اليومي والوجبات</h1>
        <button className="btn" onClick={() => setShowMeal(true)}>+ وجبة اليوم</button></div>
      <div className="toolbar">
        <Field label="التاريخ"><input type="date" value={date} onChange={(e) => setDate(e.target.value)} dir="ltr" /></Field>
      </div>
      <h2 style={{ marginBottom: '.8rem' }}>🍽️ وجبات {date}</h2>
      {(meals.data?.meals ?? []).length === 0 ? <Empty text="لا وجبات مسجلة لهذا اليوم" /> : (
        <div className="grid" style={{ marginBottom: '1rem' }}>
          {meals.data.meals.map((m: Any) => (
            <div className={`card ${m.conflicts.length ? 'danger-card' : ''}`} key={m.id}>
              <h3>{m.title}</h3>
              <p className="muted">{m.ingredients}{m.allergens ? ` · مسببات: ${m.allergens}` : ''}</p>
              {m.conflicts.length > 0
                ? <p>⚠️ <strong>تعارض حساسية:</strong> {m.conflicts.map((c: Any) => `${c.childName} (${c.conflicts.join('، ')})`).join(' · ')}</p>
                : <p className="muted">✅ لا تعارض مع حساسية الأطفال المسجلة</p>}
              <button className="btn danger small" onClick={async () => {
                try { await api(`/api/meals/${m.id}`, { method: 'DELETE' }); meals.reload(); } catch (e) { errToast(toast)(e); }
              }}>حذف</button>
            </div>
          ))}
        </div>
      )}
      <p className="muted" style={{ fontSize: '.85rem' }}>{meals.data?.disclaimer}</p>
      <h2 style={{ margin: '1.2rem 0 .8rem' }}>📝 التقارير اليومية — {(reports.data?.reports ?? []).length} من {(children.data?.children ?? []).length}</h2>
      <div className="table-wrap"><table>
        <thead><tr><th>الطفل</th><th>الفصل</th><th>التقرير</th><th></th></tr></thead>
        <tbody>
          {(children.data?.children ?? []).map((c: Any) => {
            const r = (reports.data?.reports ?? []).find((x: Any) => x.child_id === c.id);
            return (
              <tr key={c.id}><td><strong>{c.name}</strong></td><td>{c.className ?? '—'}</td>
                <td>{r ? <span>{r.mood || '—'} · قيلولة {r.nap_minutes}د · <span className="muted">{r.meals}</span></span>
                  : <span className="badge amber">لم يُكتب بعد</span>}</td>
                <td><button className="btn ghost small" onClick={() => setReportFor({ child: c, report: r })}>
                  {reportedIds.has(c.id) ? 'تعديل' : 'كتابة تقرير'}</button></td></tr>
            );
          })}
        </tbody>
      </table></div>
      {reportFor && <ReportForm date={date} child={reportFor.child} report={reportFor.report}
        onClose={() => setReportFor(null)}
        onSaved={() => { setReportFor(null); reports.reload(); toast('تم حفظ التقرير — يظهر في بوابة الأهل'); }} />}
      {showMeal && <MealForm date={date} onClose={() => setShowMeal(false)}
        onSaved={() => { setShowMeal(false); meals.reload(); }} />}
    </>
  );
}

function ReportForm({ date, child, report, onClose, onSaved }: { date: string; child: Any; report?: Any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    meals: report?.meals ?? '', napMinutes: String(report?.nap_minutes ?? 0),
    mood: report?.mood ?? 'سعيد', activities: report?.activities ?? '', note: report?.note ?? '',
  });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/daily-reports', { method: 'POST', body: { ...form, childId: child.id, date, napMinutes: Number(form.napMinutes) } });
      onSaved();
    } catch (err) { errToast(toast)(err); }
  };
  return (
    <Modal title={`تقرير ${child.name} — ${date}`} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        <Field label="الوجبات"><input value={form.meals} onChange={set('meals')} placeholder="أكل جيدًا: أرز وخضار…" /></Field>
        <div className="form-grid">
          <Field label="القيلولة (دقائق)"><input type="number" min="0" value={form.napMinutes} onChange={set('napMinutes')} dir="ltr" /></Field>
          <Field label="المزاج"><select value={form.mood} onChange={set('mood')}>
            {['سعيد', 'هادئ', 'نشيط', 'متحمس', 'متعب', 'منزعج'].map((m) => <option key={m} value={m}>{m}</option>)}
          </select></Field>
        </div>
        <Field label="الأنشطة"><input value={form.activities} onChange={set('activities')} placeholder="مكعبات، رسم، قصة…" /></Field>
        <Field label="ملاحظة للأهل"><textarea value={form.note} onChange={set('note')} rows={2} /></Field>
        <button className="btn">حفظ ونشر للأهل</button>
      </form>
    </Modal>
  );
}

function MealForm({ date, onClose, onSaved }: { date: string; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ title: '', ingredients: '', allergens: '' });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const r = await api('/api/meals', { method: 'POST', body: { ...form, date } });
      if (r.meal.conflicts.length)
        toast(`⚠️ تعارض حساسية: ${r.meal.conflicts.map((c: Any) => c.childName).join('، ')}`, 'err');
      else toast('تمت إضافة الوجبة — لا تعارض حساسية');
      onSaved();
    } catch (err) { errToast(toast)(err); }
  };
  return (
    <Modal title={`وجبة ${date}`} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        <Field label="اسم الوجبة"><input value={form.title} onChange={set('title')} required placeholder="معكرونة بالجبنة" /></Field>
        <Field label="المكونات"><input value={form.ingredients} onChange={set('ingredients')} placeholder="معكرونة، جبنة، خضار" /></Field>
        <Field label="مسببات الحساسية"><input value={form.allergens} onChange={set('allergens')} placeholder="حليب، قمح، بيض…" /></Field>
        <p className="muted">تُقارن الوجبة تلقائيًا بحساسية كل طفل وتُعلَّم التعارضات.</p>
        <button className="btn">إضافة وفحص الحساسية</button>
      </form>
    </Modal>
  );
}

function Fees({ kg, openChild }: { kg: Any; openChild: (id: number) => void }) {
  const toast = useToast();
  const { data, error, reload, loading } = useLoad('/api/fees');
  const payments = useLoad('/api/payments');
  const [showForm, setShowForm] = useState(false);
  const [receipt, setReceipt] = useState<Any>(null);
  if (loading) return <Spinner />;
  if (error) return <ErrorState text={error} retry={reload} />;
  const pay = async (fee: Any) => {
    const amount = window.prompt(`دفعة عن ${fee.childName} — المستحق ${money(fee.balanceMinor, kg.currency)}`);
    if (!amount) return;
    try {
      const r = await api(`/api/fees/${fee.id}/payments`, { method: 'POST', body: { amountMinor: toMinor(amount), method: 'cash' } });
      setReceipt(r); reload(); payments.reload();
    } catch (e) { errToast(toast)(e); }
  };
  return (
    <>
      <div className="page-head"><h1>💰 الأقساط والرسوم</h1>
        <button className="btn" onClick={() => setShowForm(true)}>+ رسوم جديدة</button></div>
      {(payments.data?.overdue ?? []).length > 0 && (
        <div className="alert warn">⚠️ أقساط متأخرة: {payments.data.overdue.map((o: Any) =>
          `${o.child_name} (${money(o.amount_minor - o.paid_minor, kg.currency)} منذ ${o.due_date})`).join(' · ')}</div>
      )}
      {data.fees.length === 0 ? <Empty text="لا رسوم بعد" /> : (
        <div className="table-wrap"><table>
          <thead><tr><th>الطفل</th><th>الفترة</th><th>المجموع</th><th>المدفوع</th><th>المستحق</th><th>الأقساط</th><th></th></tr></thead>
          <tbody>
            {data.fees.map((f: Any) => (
              <tr key={f.id}>
                <td><a href="#" onClick={(e) => { e.preventDefault(); openChild(f.child_id); }}>{f.childName}</a>
                  {f.discount_pct > 0 && <span className="badge teal" style={{ marginInlineStart: '.4rem' }}>خصم أخوة {f.discount_pct}٪</span>}</td>
                <td>{f.term_label || '—'}<div className="muted" style={{ fontSize: '.8rem' }}>{f.months} شهور من {f.start_date}</div></td>
                <td>{money(f.total_minor, kg.currency)}</td>
                <td>{money(f.paidMinor, kg.currency)}</td>
                <td>{money(f.balanceMinor, kg.currency)}
                  {f.overdueMinor > 0 && <div className="badge red">متأخر {money(f.overdueMinor, kg.currency)}</div>}</td>
                <td>{f.installments.map((i: Any) => <Badge key={i.id} status={i.status} />)}</td>
                <td>{f.balanceMinor > 0 && <button className="btn small" onClick={() => pay(f)}>استلام</button>}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <h2 style={{ margin: '1.4rem 0 .8rem' }}>آخر الدفعات</h2>
      {(payments.data?.payments ?? []).length === 0 ? <Empty text="لا دفعات بعد" /> : (
        <div className="table-wrap"><table><tbody>
          {payments.data.payments.slice(0, 15).map((p: Any) => (
            <tr key={p.id}><td className="muted" dir="ltr">{String(p.paid_at).slice(0, 16)}</td>
              <td>{p.child_name}</td><td>{money(p.amount_minor, kg.currency)}</td>
              <td>{p.method === 'cash' ? 'نقدًا' : p.method}</td><td dir="ltr">{p.receipt_code}</td></tr>
          ))}
        </tbody></table></div>
      )}
      {showForm && <FeeForm kg={kg} onClose={() => setShowForm(false)}
        onSaved={() => { setShowForm(false); reload(); toast('تم إنشاء الرسوم'); }} />}
      {receipt && (
        <Modal title="إيصال الاستلام" onClose={() => setReceipt(null)}>
          <div className="print-area">
            <div className="kg-name">{kg.name}</div>
            <img src={receipt.qr} alt="QR" />
            <div>المبلغ: <strong>{money(receipt.payment.amount_minor, kg.currency)}</strong></div>
            <div className="code" dir="ltr">{receipt.payment.receipt_code}</div>
            <div className="muted">المستحق المتبقي: {money(receipt.fee.balanceMinor, kg.currency)}</div>
          </div>
          <button className="btn no-print" style={{ marginTop: '1rem' }} onClick={() => window.print()}>طباعة</button>
        </Modal>
      )}
    </>
  );
}

function Teachers() {
  const toast = useToast();
  const { data, error, reload, loading } = useLoad('/api/teachers');
  const [editing, setEditing] = useState<Any | null>(null);
  const [showForm, setShowForm] = useState(false);
  if (loading) return <Spinner />;
  if (error) return <ErrorState text={error} retry={reload} />;
  return (
    <>
      <div className="page-head"><h1>👩‍🏫 المعلمات والطاقم</h1>
        <button className="btn" onClick={() => { setEditing(null); setShowForm(true); }}>+ إضافة</button></div>
      {data.teachers.length === 0 ? <Empty text="لا طاقم بعد" /> : (
        <div className="grid">
          {data.teachers.map((t: Any) => (
            <div className="card" key={t.id}>
              <h3>{t.name} {!t.active && <span className="badge muted">غير فعّالة</span>}</h3>
              <p className="muted">{t.role_title}{t.qualification ? ` · ${t.qualification}` : ''}</p>
              <p className="muted"><span dir="ltr">{t.phone || '—'}</span> · مسؤولة عن {t.classCount} فصل</p>
              <div className="row-actions">
                <button className="btn ghost small" onClick={() => { setEditing(t); setShowForm(true); }}>تعديل</button>
                {Boolean(t.active) && <button className="btn danger small" onClick={async () => {
                  try { await api(`/api/teachers/${t.id}`, { method: 'DELETE' }); reload(); } catch (e) { errToast(toast)(e); }
                }}>تعطيل</button>}
              </div>
            </div>
          ))}
        </div>
      )}
      {showForm && <TeacherForm teacher={editing} onClose={() => setShowForm(false)}
        onSaved={() => { setShowForm(false); reload(); toast('تم الحفظ'); }} />}
    </>
  );
}

function TeacherForm({ teacher, onClose, onSaved }: { teacher?: Any; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: teacher?.name ?? '', phone: teacher?.phone ?? '',
    roleTitle: teacher?.role_title ?? 'معلمة فصل', qualification: teacher?.qualification ?? '',
  });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      if (teacher) await api(`/api/teachers/${teacher.id}`, { method: 'PATCH', body: form });
      else await api('/api/teachers', { method: 'POST', body: form });
      onSaved();
    } catch (err) { errToast(toast)(err); }
  };
  return (
    <Modal title={teacher ? 'تعديل بيانات المعلمة' : 'إضافة معلمة'} onClose={onClose}>
      <form onSubmit={submit} style={{ display: 'grid', gap: '.8rem' }}>
        <div className="form-grid">
          <Field label="الاسم"><input value={form.name} onChange={set('name')} required /></Field>
          <Field label="الهاتف"><input value={form.phone} onChange={set('phone')} dir="ltr" placeholder="0599…" /></Field>
          <Field label="الدور"><select value={form.roleTitle} onChange={set('roleTitle')}>
            {['معلمة فصل', 'مساعدة معلمة', 'مشرفة', 'إدارية'].map((r) => <option key={r} value={r}>{r}</option>)}
          </select></Field>
          <Field label="المؤهل"><input value={form.qualification} onChange={set('qualification')} placeholder="تربية طفولة مبكرة" /></Field>
        </div>
        <button className="btn">حفظ</button>
      </form>
    </Modal>
  );
}

function Reports({ kg }: { kg: Any }) {
  const toast = useToast();
  const notifications = useLoad('/api/notifications');
  const auditLog = useLoad('/api/audit');
  const portalQr = useLoad(`/api/portal/${kg.slug}/qr`);
  const dl = (path: string, name: string) => downloadCsv(path, name).catch(errToast(toast));
  return (
    <>
      <div className="page-head"><h1>📊 التقارير والسجلات</h1></div>
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <div className="card"><h3>🧒 الأطفال</h3><p className="muted">الاسم، العمر، الفصل، الحساسية، ولي الأمر، المستحق (CSV بترميز عربي سليم).</p>
          <button className="btn" onClick={() => dl('/api/reports/children.csv', 'hadana-children.csv')}>تنزيل CSV</button></div>
        <div className="card"><h3>💰 الدفعات</h3><p className="muted">كل دفعة بمبلغها وطريقتها ورقم إيصالها.</p>
          <button className="btn" onClick={() => dl('/api/reports/payments.csv', 'hadana-payments.csv')}>تنزيل CSV</button></div>
        <div className="card"><h3>✅ الحضور</h3><p className="muted">سجل الحضور والغياب وأوقات الدخول والخروج.</p>
          <button className="btn" onClick={() => dl('/api/reports/attendance.csv', 'hadana-attendance.csv')}>تنزيل CSV</button></div>
        <div className="card"><h3>📱 بوابة الأهل</h3>
          <p className="muted">اطبعوا هذا الرمز عند المدخل: الأهل يدخلون برقم الهاتف وكود الطفل.</p>
          {portalQr.data?.qr && <div className="print-area"><div className="kg-name">{kg.name}</div>
            <img src={portalQr.data.qr} alt="QR بوابة الأهل" />
            <div dir="ltr">/parent/{kg.slug}</div></div>}
          <button className="btn ghost no-print" style={{ marginTop: '.6rem' }} onClick={() => window.print()}>طباعة الرمز</button></div>
      </div>
      <div className="grid2">
        <div className="card">
          <h3>🔔 سجل الإشعارات (تسجيل فقط)</h3>
          <p className="muted" style={{ fontSize: '.85rem' }}>حضانة لا ترسل رسائل فعليًا بعد — تُسجَّل الأحداث هنا حتى يُربط مزوّد واتساب/رسائل.</p>
          {(notifications.data?.notifications ?? []).length === 0 ? <Empty text="لا إشعارات مسجلة" /> :
            notifications.data.notifications.slice(0, 12).map((n: Any) => (
              <p key={n.id}><span className="badge coral">{n.template}</span> {n.body}
                <div className="muted" style={{ fontSize: '.8rem' }} dir="ltr">{n.recipient} · {String(n.created_at).slice(0, 16)}</div></p>
            ))}
        </div>
        <div className="card">
          <h3>🧾 سجل التدقيق</h3>
          {(auditLog.data?.audit ?? []).length === 0 ? <Empty text="لا سجلات" /> :
            auditLog.data.audit.slice(0, 15).map((a: Any) => (
              <p key={a.id}><span className="badge muted" dir="ltr">{a.action}</span> {a.detail}
                <span className="muted" style={{ fontSize: '.8rem' }}> · {String(a.created_at).slice(0, 16)}</span></p>
            ))}
        </div>
      </div>
    </>
  );
}

function Settings({ kg, reloadMe }: { kg: Any; reloadMe: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: kg.name, slug: kg.slug, city: kg.city, currency: kg.currency,
    siblingDiscountPct: String(kg.siblingDiscountPct), openTime: kg.openTime, closeTime: kg.closeTime,
    monthlyTuition: String((kg.monthlyTuitionMinor ?? 0) / 100),
    registrationFee: String((kg.registrationFeeMinor ?? 0) / 100),
  });
  const set = (k: string) => (e: { target: { value: string } }) => setForm({ ...form, [k]: e.target.value });
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api('/api/kindergarten', {
        method: 'PATCH',
        body: {
          name: form.name, slug: form.slug, city: form.city, currency: form.currency,
          siblingDiscountPct: Number(form.siblingDiscountPct), openTime: form.openTime, closeTime: form.closeTime,
          monthlyTuitionMinor: toMinor(form.monthlyTuition), registrationFeeMinor: toMinor(form.registrationFee),
        },
      });
      toast('تم حفظ الإعدادات'); reloadMe();
    } catch (err) { errToast(toast)(err); }
  };
  return (
    <>
      <div className="page-head"><h1>⚙️ إعدادات الحضانة</h1></div>
      <form className="card" onSubmit={submit} style={{ display: 'grid', gap: '.9rem', maxWidth: 720 }}>
        <div className="form-grid">
          <Field label="اسم الحضانة"><input value={form.name} onChange={set('name')} required /></Field>
          <Field label="رابط بوابة الأهل"><input value={form.slug} onChange={set('slug')} required dir="ltr" /></Field>
          <Field label="المدينة"><input value={form.city} onChange={set('city')} /></Field>
          <Field label="العملة"><select value={form.currency} onChange={set('currency')}>
            <option value="ILS">شيكل ₪</option><option value="JOD">دينار أردني</option><option value="EGP">جنيه مصري</option>
          </select></Field>
          <Field label="بداية الدوام"><input type="time" value={form.openTime} onChange={set('openTime')} dir="ltr" /></Field>
          <Field label="نهاية الدوام"><input type="time" value={form.closeTime} onChange={set('closeTime')} dir="ltr" /></Field>
          <Field label="الرسوم الشهرية الافتراضية"><input type="number" step="0.01" value={form.monthlyTuition} onChange={set('monthlyTuition')} dir="ltr" /></Field>
          <Field label="رسوم التسجيل الافتراضية"><input type="number" step="0.01" value={form.registrationFee} onChange={set('registrationFee')} dir="ltr" /></Field>
          <Field label="خصم الأخ الثاني ٪"><input type="number" min="0" max="90" value={form.siblingDiscountPct} onChange={set('siblingDiscountPct')} dir="ltr" /></Field>
        </div>
        <p className="muted">بوابة الأهل: <a href={`/parent/${kg.slug}`} target="_blank" rel="noreferrer" dir="ltr">/parent/{kg.slug}</a> —
          يدخل الأهل برقم هاتف ولي الأمر وكود الطفل. أكواد الاستلام منفصلة وتُحفظ مشفّرة.</p>
        <button className="btn" style={{ justifySelf: 'start' }}>حفظ الإعدادات</button>
      </form>
    </>
  );
}
