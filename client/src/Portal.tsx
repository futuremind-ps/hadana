import { useState, type FormEvent } from 'react';
import { money, type Any } from './api';
import { Badge, Empty, Field, Stat, useToast } from './ui';

async function portalCall(slug: string, body: Any): Promise<Any> {
  const res = await fetch(`/api/portal/${slug}/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'حدث خطأ غير متوقع');
  return data;
}

export default function Portal({ slug }: { slug: string }) {
  const toast = useToast();
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [data, setData] = useState<Any>(null);
  const [busy, setBusy] = useState(false);

  const login = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { setData(await portalCall(slug, { phone, code })); }
    catch (err) { toast((err as Error).message, 'err'); }
    finally { setBusy(false); }
  };

  if (!data) return (
    <div className="auth-wrap">
      <div className="brand" style={{ textAlign: 'center' }}>حضانة<small>بوابة الأهل</small></div>
      <form className="card" onSubmit={login} style={{ display: 'grid', gap: '.9rem' }}>
        <h2>دخول الأهل</h2>
        <p className="muted">أدخل رقم هاتف ولي الأمر وكود الطفل المطبوع على بطاقته لعرض التقرير اليومي والأقساط والحضور.</p>
        <Field label="رقم هاتف ولي الأمر"><input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="0599…" required dir="ltr" /></Field>
        <Field label="كود الطفل"><input value={code} onChange={(e) => setCode(e.target.value)} placeholder="HD-XXXXXX" required dir="ltr" /></Field>
        <button className="btn" disabled={busy}>{busy ? 'جارٍ الدخول…' : 'دخول'}</button>
        <p className="muted">تجريبي (بيانات خيالية): هاتف <span dir="ltr">0599111001</span> · كود <span dir="ltr">HD-DEMO01</span></p>
      </form>
    </div>
  );

  const r = data.todayReport;
  return (
    <div className="portal-wrap">
      <div className="page-head">
        <div>
          <div className="brand">{data.kindergarten.name}</div>
          <div className="muted">أهلًا {data.guardian.name} · طفلكم {data.child.name} ({data.child.code}){data.child.className ? ` · ${data.child.className}` : ''}</div>
        </div>
        <button className="btn ghost" onClick={() => setData(null)}>خروج</button>
      </div>
      <div className="grid" style={{ marginBottom: '1rem' }}>
        <Stat label="حضور اليوم" value={<Badge status={data.child.todayStatus} />} hint={`الدوام ${data.kindergarten.openTime} – ${data.kindergarten.closeTime}`} />
        <Stat label="العمر" value={data.child.placement.ageLabel} hint={data.child.placement.suggestedLabel} />
        <Stat label="نسبة الحضور" value={`${data.attendanceStats.attendanceRatePct}٪`} hint={`حضر ${data.attendanceStats.presentThisMonth} أيام هذا الشهر`} />
        <Stat label="المستحق" value={money(data.balanceMinor, data.kindergarten.currency)}
          hint={data.overdueMinor > 0 ? `منه متأخر: ${money(data.overdueMinor, data.kindergarten.currency)}` : 'لا متأخرات'} />
      </div>

      <h2 style={{ margin: '1rem 0 .8rem' }}>🌞 تقرير اليوم</h2>
      {r ? (
        <div className="card">
          <p><strong>الوجبات:</strong> {r.meals || '—'}</p>
          <p><strong>القيلولة:</strong> {r.nap_minutes ? `${r.nap_minutes} دقيقة` : 'لم ينم اليوم'}</p>
          <p><strong>المزاج:</strong> {r.mood || '—'}</p>
          <p><strong>الأنشطة:</strong> {r.activities || '—'}</p>
          {r.note && <p><strong>ملاحظة المعلمة:</strong> {r.note}</p>}
        </div>
      ) : <Empty text="لم يُنشر تقرير اليوم بعد — عودوا لاحقًا" />}

      {data.mealsToday.length > 0 && <>
        <h2 style={{ margin: '1.4rem 0 .8rem' }}>🍽️ وجبات اليوم</h2>
        <div className="grid">
          {data.mealsToday.map((m: Any, i: number) => (
            <div className={`card ${m.conflicts.length ? 'warn' : ''}`} key={i}>
              <h3>{m.title}</h3>
              {m.conflicts.length > 0
                ? <p>⚠️ تنبيه حساسية لطفلكم: {m.conflicts.join('، ')} — سيقدَّم بديل آمن، تواصلوا مع الإدارة عند أي قلق.</p>
                : <p className="muted">لا تعارض مع حساسية طفلكم المسجلة.</p>}
            </div>
          ))}
        </div>
        <p className="muted" style={{ fontSize: '.85rem' }}>{data.allergyDisclaimer}</p>
      </>}

      <h2 style={{ margin: '1.4rem 0 .8rem' }}>💰 الأقساط</h2>
      {data.fees.length === 0 ? <Empty text="لا رسوم مسجلة بعد" /> : data.fees.map((f: Any) => (
        <div className="card" key={f.id} style={{ marginBottom: '.8rem' }}>
          <h3>{f.term_label || 'رسوم'} · المجموع {money(f.total_minor, data.kindergarten.currency)}
            {f.discount_pct ? ` (خصم أخوة ${f.discount_pct}٪)` : ''}</h3>
          <div className="table-wrap" style={{ border: 0, padding: 0 }}><table>
            <thead><tr><th>#</th><th>الاستحقاق</th><th>المبلغ</th><th>المدفوع</th><th>الحالة</th></tr></thead>
            <tbody>{f.installments.map((i: Any) => (
              <tr key={i.id}><td>{i.seq}</td><td dir="ltr">{i.due_date}</td>
                <td>{money(i.amount_minor, data.kindergarten.currency)}</td>
                <td>{money(i.paid_minor, data.kindergarten.currency)}</td>
                <td><Badge status={i.status} /></td></tr>
            ))}</tbody>
          </table></div>
        </div>
      ))}

      <h2 style={{ margin: '1.4rem 0 .8rem' }}>🛡️ المصرّح لهم بالاستلام</h2>
      <div className="card">
        {data.authorizedGuardians.length
          ? data.authorizedGuardians.map((g: Any, i: number) => <p key={i}>✅ {g.name}{g.relation ? ` (${g.relation})` : ''}</p>)
          : <p>لا يوجد مصرّح لهم — تواصلوا مع الإدارة فورًا.</p>}
        <p className="muted">لا يُسلَّم الطفل إلا لشخص من هذه القائمة مع كود الاستلام الخاص به.</p>
      </div>

      <h2 style={{ margin: '1.4rem 0 .8rem' }}>🌱 ملاحظات النمو الصفّية</h2>
      <div className="card">
        <p className="muted">{data.milestones.disclaimer}</p>
        {data.milestones.defs.map((d: Any) => {
          const obs = data.milestones.observations.find((o: Any) => o.milestone_key === d.key);
          return <p key={d.key}>{d.domainAr}: {d.labelAr} — {obs ? <Badge status={obs.status} /> : <span className="badge muted">لم تُسجَّل</span>}</p>;
        })}
      </div>

      <h2 style={{ margin: '1.4rem 0 .8rem' }}>📅 الحضور الأخير</h2>
      {data.attendance.length === 0 ? <Empty text="لا سجلات حضور بعد" /> : (
        <div className="table-wrap"><table><tbody>
          {data.attendance.slice(0, 14).map((a: Any, i: number) => (
            <tr key={i}><td dir="ltr">{a.date}</td><td><Badge status={a.status} /></td>
              <td className="muted">{a.check_in_time ? `دخول ${a.check_in_time}` : ''}{a.check_out_time ? ` · خروج ${a.check_out_time}` : ''}</td></tr>
          ))}
        </tbody></table></div>
      )}
    </div>
  );
}
