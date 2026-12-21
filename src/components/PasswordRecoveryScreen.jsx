import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  KeyRound,
  Copy,
  Check,
  ShieldCheck,
  Eye,
  EyeOff,
  RefreshCw,
  AlertCircle,
  User,
  Store,
  LogIn,
  Send
} from 'lucide-react';
import { sqliteService } from '../db/sqliteService';
import { getMachineId, getLicenseRecoveryHash } from '../utils/licenseManager';

/**
 * Dedicated «نسيت كلمة المرور» page.
 *
 * Step 1 — the screen shows the pharmacy code + the username. The customer
 * copies that short request and sends it to the owner (WhatsApp, phone…).
 * Step 2 — the owner issues a one-time signed reset code from Licence Studio
 * (separate tab, never the licence generator) and sends it back. The customer
 * pastes it here with a new password and signs in immediately.
 *
 * The page also accepts the legacy recovery code embedded in a licence token
 * (rkh) so older installations keep working.
 */
export function PasswordRecoveryScreen({ onBack, onSuccess, initialUsername = '' }) {
  const [username, setUsername] = useState(initialUsername || '');
  const [resetCode, setResetCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPass, setShowNewPass] = useState(false);
  const [showConfirmPass, setShowConfirmPass] = useState(false);
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [copied, setCopied] = useState(false);

  const machineId = useMemo(() => {
    try {
      return getMachineId() || '';
    } catch (e) {
      return '';
    }
  }, []);

  const requestText = useMemo(() => {
    const cleanUser = username.trim() || '—';
    return [
      'طلب استعادة كلمة مرور — صيدليتي',
      `كود الصيدلية: ${machineId || '—'}`,
      `المستخدم: ${cleanUser}`
    ].join('\n');
  }, [machineId, username]);

  const handleCopyRequest = async () => {
    setCopied(false);
    const text = requestText;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch (e) {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        document.body.removeChild(ta);
      } catch (err) {
        ok = false;
      }
    }
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } else {
      setError('تعذر النسخ التلقائي — حدّد النص وانسخه يدوياً.');
    }
  };

  const handleSubmit = async (e) => {
    e?.preventDefault();
    setError('');

    const cleanUser = username.trim();
    const code = resetCode.trim();

    if (!cleanUser) {
      setError('اكتب اسم المستخدم الذي تريد استعادة كلمة المرور الخاصة به.');
      return;
    }
    if (!code) {
      setError('الصق كود استعادة كلمة المرور الذي وصلك من المالك.');
      return;
    }
    if (!newPassword) {
      setError('اكتب كلمة المرور الجديدة.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('كلمة المرور الجديدة وتأكيدها غير متطابقين.');
      return;
    }

    setIsSubmitting(true);
    try {
      const signedToken = code.startsWith('RST2.');
      const res = signedToken
        ? await sqliteService.resetPasswordWithResetToken({
            token: code,
            username: cleanUser,
            newPassword,
            machineId
          })
        : await sqliteService.resetPasswordWithRecoveryCode({
            username: cleanUser,
            recoveryCode: code,
            newPassword,
            machineId,
            expectedRkh: getLicenseRecoveryHash()
          });

      if (!res?.success) {
        setError(res?.error || 'تعذر إعادة تعيين كلمة المرور.');
        return;
      }

      const loginRes = await sqliteService.loginUser(res.username || cleanUser, newPassword);
      if (loginRes?.success) {
        onSuccess?.(loginRes.user);
        return;
      }
      setError(loginRes?.error || 'تم تغيير كلمة المرور بنجاح — ارجع لشاشة الدخول وأدخلها.');
      setResetCode('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError('حدث خطأ أثناء إعادة التعيين. حاول مجدداً.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const inputClass =
    'w-full bg-[#0B1220] border border-[#23324D] focus:border-teal-400 rounded-xl px-4 py-3 text-sm text-white font-medium focus:outline-none focus:ring-1 focus:ring-teal-500/30 placeholder:text-slate-500 transition-colors';

  return (
    <div
      className="relative min-h-screen w-full flex flex-col items-center bg-[#0B1220] text-slate-100 overflow-y-auto px-4 py-8 font-cairo"
      dir="rtl"
    >
      <div className="absolute -top-40 -right-40 w-96 h-96 bg-teal-500/10 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-40 -left-40 w-96 h-96 bg-amber-500/10 rounded-full blur-3xl pointer-events-none" />

      <div className="relative z-10 w-full max-w-2xl">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-300 hover:text-teal-300 bg-[#111A2B] border border-[#23324D] px-3 py-2 rounded-xl transition-colors mb-4"
        >
          <ArrowRight className="w-4 h-4" />
          رجوع لتسجيل الدخول
        </button>

        <header className="flex items-center gap-3 mb-5">
          <div className="w-12 h-12 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
            <KeyRound className="w-6 h-6 text-amber-400" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold text-white">استعادة كلمة المرور</h1>
            <p className="text-xs text-slate-400 mt-0.5">
              خطوتان فقط: أرسل كود الصيدلية للمالك، ثم أدخل الكود الذي يرسله لك.
            </p>
          </div>
        </header>

        {/* Step 1 — request code */}
        <section className="bg-[#111A2B] border border-[#23324D] rounded-3xl p-5 mb-4 shadow-card-dark">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-6 h-6 rounded-lg bg-teal-500/15 border border-teal-500/30 text-teal-300 text-xs font-black flex items-center justify-center">١</span>
            <h2 className="text-sm font-black text-white">أرسل هذا الطلب للمالك</h2>
          </div>

          <div className="grid sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-[11px] font-bold text-slate-300">كود الصيدلية (يُقرأ تلقائياً)</label>
              <div className="flex items-center gap-2 bg-[#0B1220] border border-[#23324D] rounded-xl px-3 py-2.5">
                <Store className="w-4 h-4 text-slate-500 shrink-0" />
                <span className="font-mono text-sm text-teal-300 truncate" dir="ltr">
                  {machineId || 'غير متاح'}
                </span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="recovery-username" className="block text-[11px] font-bold text-slate-300">اسم المستخدم</label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2" />
                <input
                  id="recovery-username"
                  type="text"
                  value={username}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    setError('');
                  }}
                  placeholder="اسم المستخدم الذي نسيت كلمة مروره"
                  autoComplete="username"
                  className={`${inputClass} pr-9`}
                  disabled={isSubmitting}
                />
              </div>
            </div>
          </div>

          <div className="mt-3 rounded-2xl bg-[#0B1220] border border-[#23324D] p-3">
            <div className="text-[10px] font-bold text-slate-400 mb-1.5">نص الطلب الجاهز للإرسال</div>
            <pre className="whitespace-pre-wrap break-words font-mono text-[11px] leading-relaxed text-slate-200 m-0" dir="rtl">
              {requestText}
            </pre>
          </div>

          <button
            type="button"
            onClick={handleCopyRequest}
            className="mt-3 w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-[#17233A] hover:bg-[#1D2C48] border border-[#23324D] text-xs font-bold text-slate-200 transition-colors"
          >
            {copied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4 text-teal-300" />}
            {copied ? 'تم نسخ الطلب ✓' : 'نسخ الطلب'}
          </button>
        </section>

        {/* Step 2 — enter the reset code */}
        <section className="bg-[#111A2B] border border-[#23324D] rounded-3xl p-5 shadow-card-dark">
          <div className="flex items-center gap-2 mb-3">
            <span className="w-6 h-6 rounded-lg bg-amber-500/15 border border-amber-500/30 text-amber-300 text-xs font-black flex items-center justify-center">٢</span>
            <h2 className="text-sm font-black text-white">أدخل الكود الذي أرسله لك المالك</h2>
          </div>

          <form onSubmit={handleSubmit} className="space-y-3">
            <div className="space-y-1.5">
              <label htmlFor="reset-code" className="block text-[11px] font-bold text-slate-300">كود استعادة كلمة المرور</label>
              <textarea
                id="reset-code"
                value={resetCode}
                onChange={(e) => {
                  setResetCode(e.target.value);
                  setError('');
                }}
                placeholder="الصق الكود هنا (يبدأ بـ RST2. أو كود الاسترداد القديم PHR-…)"
                rows={3}
                dir="ltr"
                spellCheck={false}
                className="w-full bg-[#0B1220] border border-[#23324D] focus:border-amber-400 rounded-xl px-3 py-2.5 text-xs font-mono text-amber-200 focus:outline-none focus:ring-1 focus:ring-amber-500/30 placeholder:text-slate-500 placeholder:font-cairo placeholder:text-[11px] transition-colors resize-y"
                disabled={isSubmitting}
              />
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label htmlFor="reset-new-password" className="block text-[11px] font-bold text-slate-300">كلمة المرور الجديدة</label>
                <div className="relative">
                  <input
                    id="reset-new-password"
                    type={showNewPass ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => {
                      setNewPassword(e.target.value);
                      setError('');
                    }}
                    placeholder="كلمة مرور جديدة قوية"
                    autoComplete="new-password"
                    className={`${inputClass} pl-11`}
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPass((v) => !v)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-300"
                    aria-label={showNewPass ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور'}
                    aria-pressed={showNewPass}
                    tabIndex={-1}
                  >
                    {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="reset-confirm-password" className="block text-[11px] font-bold text-slate-300">تأكيد كلمة المرور</label>
                <div className="relative">
                  <input
                    id="reset-confirm-password"
                    type={showConfirmPass ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setError('');
                    }}
                    placeholder="أعد إدخال كلمة المرور"
                    autoComplete="new-password"
                    className={`${inputClass} pl-11`}
                    disabled={isSubmitting}
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPass((v) => !v)}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-amber-300"
                    aria-label={showConfirmPass ? 'إخفاء التأكيد' : 'إظهار التأكيد'}
                    aria-pressed={showConfirmPass}
                    tabIndex={-1}
                  >
                    {showConfirmPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            <div className="min-h-[22px]">
              {error && (
                <div className="flex items-start gap-2 text-rose-300 text-[11px] font-medium bg-rose-500/10 border border-rose-500/30 px-3 py-2 rounded-xl">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span className="leading-relaxed">{error}</span>
                </div>
              )}
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full py-3 rounded-2xl font-black text-sm flex items-center justify-center gap-2 bg-gradient-to-l from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white shadow-lg shadow-amber-900/25 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
            >
              {isSubmitting ? <RefreshCw className="w-4 h-4 animate-spin" /> : <KeyRound className="w-4 h-4" />}
              {isSubmitting ? 'جارٍ التحقق من الكود…' : 'تعيين كلمة المرور والدخول'}
            </button>
          </form>
        </section>

        <div className="mt-4 flex items-start gap-2 text-[11px] leading-relaxed text-slate-400 bg-[#111A2B]/70 border border-[#23324D] rounded-2xl px-4 py-3">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>
            الكود موقّع رقمياً ومربوط بهذه الصيدلية وهذا المستخدم، ويُستخدم مرة واحدة فقط ولا ينتهي
            تلقائياً إلا بعد المدة التي حددها المالك. لا يوجد أي مفتاح سري داخل البرنامج.
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-center gap-3 text-[11px] text-slate-500">
          <span className="inline-flex items-center gap-1"><Send className="w-3.5 h-3.5" /> راسل المالك واطلب كوداً جديداً إن انتهت صلاحية الكود.</span>
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1 text-teal-300 hover:text-teal-200 font-bold"
          >
            <LogIn className="w-3.5 h-3.5" /> لدي كلمة المرور — دخول
          </button>
        </div>
      </div>
    </div>
  );
}
