import React, { useState } from 'react';
import { Building2, AlertCircle, LogOut, CheckCircle2 } from 'lucide-react';
import { sqliteService } from '../db/sqliteService';
import { nameInput } from '../utils/inputGuards';
import { notifyPharmacyIdentityUpdated } from '../utils/pharmacyIdentity';

/**
 * Blocking first-use gate: the pharmacy identity (at least its name) must be
 * filled before any sale so receipts never print placeholder or empty data.
 * Shown to owners/managers; cashiers see a message asking the manager to
 * complete it (they cannot edit settings).
 */
export function PharmacyIdentityGate({ currentUser, canEdit, onSaved, onLogout }) {
  const [pharmacyName, setPharmacyName] = useState('');
  const [pharmacyBranch, setPharmacyBranch] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [taxNumber, setTaxNumber] = useState('');
  const [commercialRegister, setCommercialRegister] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSave = async (e) => {
    e.preventDefault();
    setError('');
    if (!pharmacyName.trim()) {
      setError('اسم الصيدلية إلزامي لأنه يظهر على كل فاتورة وإيصال.');
      return;
    }
    setSaving(true);
    try {
      const current = await sqliteService.getSettings();
      const next = {
        ...current,
        pharmacyName: pharmacyName.trim(),
        pharmacyBranch: pharmacyBranch.trim(),
        phone: phone.trim(),
        address: address.trim(),
        taxNumber: taxNumber.trim(),
        commercialRegister: commercialRegister.trim()
      };
      try {
        localStorage.setItem('PHARMACY_SETTINGS', JSON.stringify(next));
      } catch (e) {}
      await sqliteService.saveSettings(next);
      notifyPharmacyIdentityUpdated();
      if (typeof onSaved === 'function') onSaved(next);
    } catch (err) {
      setError(err?.message || 'تعذر حفظ بيانات الصيدلية.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#0B1220] flex items-center justify-center p-4 select-none font-cairo overflow-y-auto" dir="rtl">
      <div className="w-full max-w-[600px] bg-[#111A2B] border border-[#23324D] rounded-3xl shadow-2xl overflow-hidden">
        <div className="p-6 bg-gradient-to-b from-[#17233A] to-[#111A2B] border-b border-[#23324D] text-center">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-500 flex items-center justify-center text-slate-950 mx-auto mb-3">
            <Building2 className="w-8 h-8" />
          </div>
          <h1 className="text-xl font-black text-white">إعداد هوية الصيدلية</h1>
          <p className="text-xs text-slate-400 mt-1">
            قبل بدء البيع، أدخل بيانات صيدليتك الحقيقية التي ستُطبع على الفواتير والإيصالات.
          </p>
        </div>

        {!canEdit ? (
          <div className="p-6 space-y-4 text-center">
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-sm font-bold">
              لم يقم مدير النظام بعد بإدخال بيانات الصيدلية. اطلب من المدير فتح الإعدادات وإكمال هوية الصيدلية قبل بدء البيع.
            </div>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                className="px-4 py-2.5 rounded-xl bg-[#17233A] hover:bg-[#202E4C] border border-[#23324D] text-slate-200 text-xs font-bold inline-flex items-center gap-2"
              >
                <LogOut className="w-4 h-4" />
                <span>تسجيل الخروج</span>
              </button>
            )}
          </div>
        ) : (
          <form onSubmit={handleSave} className="p-6 space-y-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-300">اسم الصيدلية: *</label>
              <input
                type="text"
                value={pharmacyName}
                onChange={(e) => setPharmacyName(nameInput(e.target.value))}
                placeholder="مثال: صيدلية النور"
                className="w-full bg-[#0B1220] border border-[#23324D] focus:border-teal-400 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none"
                autoFocus
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-300">الفرع / العنوان المختصر:</label>
                <input
                  type="text"
                  value={pharmacyBranch}
                  onChange={(e) => setPharmacyBranch(nameInput(e.target.value))}
                  placeholder="مثال: الفرع الرئيسي"
                  className="w-full bg-[#0B1220] border border-[#23324D] focus:border-teal-400 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-300">رقم الهاتف:</label>
                <input
                  type="tel"
                  dir="ltr"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/[^\d+\s-]/g, ''))}
                  placeholder="رقم هاتف الصيدلية"
                  className="w-full bg-[#0B1220] border border-[#23324D] focus:border-teal-400 rounded-xl px-3 py-2 text-sm text-white font-mono focus:outline-none text-left"
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-bold text-slate-300">العنوان الكامل:</label>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="الشارع - المنطقة - المحافظة"
                className="w-full bg-[#0B1220] border border-[#23324D] focus:border-teal-400 rounded-xl px-3 py-2 text-sm text-white focus:outline-none"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-300">الرقم الضريبي (اختياري):</label>
                <input
                  type="text"
                  dir="ltr"
                  value={taxNumber}
                  onChange={(e) => setTaxNumber(e.target.value)}
                  placeholder="اتركه فارغاً إن لم يكن مسجلاً"
                  className="w-full bg-[#0B1220] border border-[#23324D] focus:border-teal-400 rounded-xl px-3 py-2 text-sm text-white font-mono focus:outline-none text-left"
                />
              </div>
              <div className="space-y-1.5">
                <label className="block text-xs font-bold text-slate-300">السجل التجاري (اختياري):</label>
                <input
                  type="text"
                  dir="ltr"
                  value={commercialRegister}
                  onChange={(e) => setCommercialRegister(e.target.value)}
                  placeholder="اتركه فارغاً إن لم يكن مسجلاً"
                  className="w-full bg-[#0B1220] border border-[#23324D] focus:border-teal-400 rounded-xl px-3 py-2 text-sm text-white font-mono focus:outline-none text-left"
                />
              </div>
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-center gap-2 pt-1">
              <button
                type="submit"
                disabled={saving}
                className="flex-1 py-3 rounded-2xl bg-gradient-to-r from-teal-500 to-emerald-500 hover:from-teal-400 hover:to-emerald-400 text-slate-950 font-black text-sm flex items-center justify-center gap-2 disabled:opacity-50"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{saving ? 'جارٍ الحفظ...' : 'حفظ هوية الصيدلية وبدء الاستخدام'}</span>
              </button>
              {onLogout && (
                <button
                  type="button"
                  onClick={onLogout}
                  className="px-4 py-3 rounded-2xl bg-[#17233A] hover:bg-[#202E4C] border border-[#23324D] text-slate-200 text-xs font-bold"
                >
                  خروج
                </button>
              )}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
