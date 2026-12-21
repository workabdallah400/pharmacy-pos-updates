import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ShieldCheck,
  ShieldAlert,
  Search,
  RefreshCw,
  Download,
  Printer,
  X,
  Users,
  Activity,
  CalendarDays,
  ChevronRight,
  ChevronLeft,
  Lock
} from 'lucide-react';
import { sqliteService } from '../db/sqliteService';
import { printTable } from '../utils/printTable';
import { downloadXlsx } from '../utils/xlsxExport';

/**
 * سجل العمليات والتدقيق الكامل (Audit Trail).
 *
 * كل عملية في البرنامج (بيع، شراء، مرتجع، خزنة، وردية، مخزن، مستخدمين،
 * إعدادات، نسخ احتياطي، دخول وخروج...) تُكتب هنا مع اسم المستخدم ودوره
 * والتوقيت والتفاصيل. الجدول في قاعدة البيانات append-only (ممنوع التعديل
 * أو الحذف عبر triggers)، والاستعادة من نسخة احتياطية لا تمسّه.
 */

const ACTION_LABELS = {
  LOGIN: 'تسجيل دخول',
  LOGOUT: 'تسجيل خروج',
  LOGIN_FAILED: 'محاولة دخول فاشلة',
  LOGIN_BLOCKED: 'دخول لحساب معطّل',
  LOGIN_LOCKED: 'قفل الحساب بعد محاولات خاطئة',
  OWNER_CREATE: 'إنشاء حساب المالك',
  USER_CREATE: 'إضافة مستخدم',
  USER_UPDATE: 'تعديل مستخدم',
  USER_DELETE: 'حذف مستخدم',
  USER_PASSWORD_CHANGE: 'تغيير كلمة مرور',
  PASSWORD_RESET_RECOVERY_CODE: 'استعادة كلمة مرور (كود طوارئ)',
  PASSWORD_RESET_SIGNED_TOKEN: 'استعادة كلمة مرور (رمز موقّع)',
  SALE: 'فاتورة بيع',
  DISCOUNT: 'خصم على فاتورة',
  REFUND: 'مرتجع عميل',
  PURCHASE: 'فاتورة شراء',
  PURCHASE_ITEM_EDIT: 'تعديل بند شراء',
  PURCHASE_ITEM_DELETE: 'حذف بند شراء',
  SUPPLIER_RETURN: 'مرتجع إلى المورد',
  DAMAGE_RETURN: 'إتلاف / تالف',
  SHIFT_OPEN: 'فتح وردية',
  SHIFT_CLOSE: 'إغلاق وردية',
  PETTY_EXPENSE: 'مصروف نقدي',
  FIXED_EXPENSE_ADD: 'إضافة مصروف ثابت',
  FIXED_EXPENSE_DELETE: 'حذف مصروف ثابت',
  STOCK_TAKE: 'جرد المخزن',
  STOCK_ADJUST: 'تعديل مخزون',
  STOCK_CLEAR: 'تصفير مخزون',
  MEDICINE_ADD: 'إضافة صنف',
  MEDICINE_UPDATE: 'تعديل صنف',
  MEDICINE_EXPIRY_EDIT: 'تعديل تاريخ انتهاء',
  DELETE_MEDICINE: 'حذف صنف',
  CLEAR_ALL_MEDICINES: 'حذف كل الأصناف',
  PRICE_CHANGE: 'تغيير سعر',
  IMPORT_MEDICINES: 'استيراد أصناف',
  IMPORT_EXTERNAL_CATALOG: 'استيراد كتالوج خارجي',
  CUSTOMER_ADD: 'إضافة عميل',
  CUSTOMER_UPDATE: 'تعديل عميل',
  CUSTOMER_PAYMENT: 'تحصيل من عميل',
  CUSTOMER_DISCOUNT: 'خصم مديونية عميل',
  SUPPLIER_SAVE: 'حفظ بيانات مورد',
  SUPPLIER_PAYMENT: 'سداد للمورد',
  SUPPLIER_DISCOUNT: 'خصم من مورد',
  SUPPLIER_BALANCE_ADJUST: 'تعديل رصيد مورد',
  SETTINGS_UPDATE: 'تعديل إعدادات',
  BACKUP_EXPORT: 'تصدير نسخة احتياطية',
  BACKUP_RESTORE: 'استعادة نسخة احتياطية',
  LICENSE_ACTIVATE: 'تفعيل ترخيص',
  LICENSE_REVOKE: 'إلغاء ترخيص'
};

const ACTION_TONE = {
  REFUND: 'rose',
  DAMAGE_RETURN: 'rose',
  DELETE_MEDICINE: 'rose',
  CLEAR_ALL_MEDICINES: 'rose',
  USER_DELETE: 'rose',
  LOGIN_FAILED: 'amber',
  LOGIN_BLOCKED: 'amber',
  LOGIN_LOCKED: 'amber',
  PRICE_CHANGE: 'amber',
  DISCOUNT: 'amber',
  STOCK_TAKE: 'purple',
  STOCK_ADJUST: 'purple',
  STOCK_CLEAR: 'purple',
  SALE: 'emerald',
  LOGIN: 'teal',
  SHIFT_OPEN: 'teal',
  SHIFT_CLOSE: 'teal',
  LICENSE_REVOKE: 'rose'
};

const TONE_CLASS = {
  rose: 'bg-rose-500/20 text-rose-300 border-rose-500/30',
  amber: 'bg-amber-500/20 text-amber-300 border-amber-500/30',
  purple: 'bg-purple-500/20 text-purple-300 border-purple-500/30',
  emerald: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30',
  teal: 'bg-teal-500/20 text-teal-300 border-teal-500/30'
};

const ROLE_LABELS = {
  admin: 'مدير',
  pharmacist: 'صيدلي',
  cashier: 'كاشير'
};

const PAGE_SIZE = 100;

function formatDateTime(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  return d.toLocaleString('ar-EG', {
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
}

function actionLabel(action) {
  return ACTION_LABELS[action] || String(action || '—').replace(/_/g, ' ');
}

export function AuditLogView({ currentUser }) {
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(true);
  const [facets, setFacets] = useState({ users: [], actions: [], totals: {} });
  const [selected, setSelected] = useState(null);
  const [chain, setChain] = useState(null);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState('');

  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [userFilter, setUserFilter] = useState('');
  const [actionFilter, setActionFilter] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  useEffect(() => {
    const t = setTimeout(() => setSearch(searchInput.trim()), 350);
    return () => clearTimeout(t);
  }, [searchInput]);

  useEffect(() => {
    setPage(0);
  }, [search, userFilter, actionFilter, fromDate, toDate]);

  const filters = useMemo(() => {
    const out = { search, user: userFilter, action: actionFilter };
    if (fromDate) out.from = new Date(`${fromDate}T00:00:00`).toISOString();
    if (toDate) out.to = new Date(`${toDate}T23:59:59.999`).toISOString();
    return out;
  }, [search, userFilter, actionFilter, fromDate, toDate]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await sqliteService.getAuditLogs({
        ...filters,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE
      });
      if (Array.isArray(res)) {
        setRows(res);
        setTotal(res.length);
      } else {
        setRows(res?.rows || []);
        setTotal(Number(res?.total) || 0);
      }
    } catch (e) {
      console.error('Audit log load failed:', e);
      setRows([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [filters, page]);

  const loadFacets = useCallback(async () => {
    try {
      const f = await sqliteService.getAuditLogFacets();
      setFacets(f || { users: [], actions: [], totals: {} });
    } catch (e) {}
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    loadFacets();
  }, [loadFacets]);

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
  };

  const handleRefresh = async () => {
    await Promise.all([load(), loadFacets()]);
    showToast('تم تحديث السجل ✓');
  };

  const handleVerify = async () => {
    try {
      const res = await sqliteService.verifyAuditLogChain();
      setChain(res);
      showToast(
        res?.ok
          ? `السجل سليم ومتصل (${res.entries} عملية) ✓`
          : 'تحذير: تم العبث بالسجل من خارج البرنامج!'
      );
    } catch (e) {
      showToast('تعذر فحص السجل');
    }
  };

  const exportRows = async () => {
    setExporting(true);
    try {
      const res = await sqliteService.getAuditLogs({ ...filters, limit: 5000, offset: 0 });
      const all = Array.isArray(res) ? res : (res?.rows || []);
      const columns = [
        { key: 'id', label: '#' },
        { key: 'when', label: 'التاريخ والوقت' },
        { key: 'user_name', label: 'المستخدم' },
        { key: 'role', label: 'الدور' },
        { key: 'action', label: 'العملية' },
        { key: 'entity', label: 'العنصر' },
        { key: 'entity_id', label: 'المعرّف' },
        { key: 'details', label: 'التفاصيل' },
        { key: 'shift_id', label: 'الوردية' }
      ];
      const data = all.map((r) => ({
        ...r,
        when: formatDateTime(r.date_time),
        action: actionLabel(r.action),
        role: ROLE_LABELS[r.role] || r.role || '-'
      }));
      downloadXlsx(`سجل-العمليات-${new Date().toISOString().slice(0, 10)}`, columns, data, 'Audit');
      showToast(`تم تصدير ${data.length} عملية ✓`);
    } catch (e) {
      showToast('تعذر التصدير');
    } finally {
      setExporting(false);
    }
  };

  const printRows = async () => {
    const res = await sqliteService.getAuditLogs({ ...filters, limit: 2000, offset: 0 });
    const all = Array.isArray(res) ? res : (res?.rows || []);
    printTable({
      title: 'سجل العمليات والتدقيق',
      subtitle: `عدد العمليات: ${all.length} — طُبع بواسطة: ${currentUser?.full_name || currentUser?.username || 'المدير'}`,
      columns: [
        { key: 'id', label: '#', align: 'center' },
        { key: 'when', label: 'التاريخ والوقت' },
        { key: 'user_name', label: 'المستخدم' },
        { key: 'role', label: 'الدور', align: 'center' },
        { key: 'action', label: 'العملية' },
        { key: 'details', label: 'التفاصيل' }
      ],
      rows: all.map((r) => ({
        ...r,
        when: formatDateTime(r.date_time),
        action: actionLabel(r.action),
        role: ROLE_LABELS[r.role] || r.role || '-'
      }))
    });
  };

  const lastPage = Math.max(0, Math.ceil(total / PAGE_SIZE) - 1);

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden p-4 gap-3 font-cairo select-text">
      {toast && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-50 bg-gradient-to-r from-teal-600 to-emerald-600 text-white px-5 py-2.5 rounded-xl shadow-2xl border border-teal-400/30 text-xs font-bold">
          {toast}
        </div>
      )}

      {/* Header */}
      <div className="bg-[#111A2B] border border-[#23324D] rounded-2xl p-4 flex items-center justify-between gap-3 shadow-lg shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-teal-500/15 text-teal-400 border border-teal-500/30 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-white">سجل العمليات والتدقيق</h3>
            <p className="text-[11px] text-slate-400 flex items-center gap-1.5">
              <Lock className="w-3 h-3" />
              سجل دائم غير قابل للتعديل أو الحذف — كل عملية باسم من نفّذها ووقتها
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleVerify}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
              chain?.ok
                ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                : chain && !chain.ok
                ? 'bg-rose-500/15 border-rose-500/40 text-rose-300'
                : 'bg-[#0B1220] border-[#23324D] text-slate-300 hover:border-teal-400'
            }`}
            title="فحص سلامة السجل (سلسلة التشفير)"
          >
            {chain && !chain.ok ? <ShieldAlert className="w-4 h-4" /> : <ShieldCheck className="w-4 h-4" />}
            <span>{chain ? (chain.ok ? 'السجل سليم' : 'تلاعب مكتشف') : 'فحص السلامة'}</span>
          </button>
          <button
            type="button"
            onClick={handleRefresh}
            className="px-3 py-2 rounded-xl bg-[#0B1220] border border-[#23324D] hover:border-teal-400 text-teal-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>تحديث</span>
          </button>
          <button
            type="button"
            onClick={exportRows}
            disabled={exporting}
            className="px-3 py-2 rounded-xl bg-[#0B1220] border border-[#23324D] hover:border-teal-400 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-4 h-4" />
            <span>تصدير إكسيل</span>
          </button>
          <button
            type="button"
            onClick={printRows}
            className="px-3 py-2 rounded-xl bg-[#0B1220] border border-[#23324D] hover:border-teal-400 text-slate-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <Printer className="w-4 h-4" />
            <span>طباعة</span>
          </button>
        </div>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-4 gap-3 shrink-0">
        {[
          { label: 'إجمالي العمليات', value: facets.totals?.total ?? total, icon: Activity, tone: 'text-teal-300' },
          { label: 'عمليات اليوم', value: facets.totals?.today ?? 0, icon: CalendarDays, tone: 'text-emerald-300' },
          { label: 'عدد المستخدمين', value: facets.totals?.users ?? 0, icon: Users, tone: 'text-sky-300' },
          { label: 'آخر عملية', value: facets.totals?.last_at ? new Date(facets.totals.last_at).toLocaleDateString('ar-EG') : '—', icon: ShieldCheck, tone: 'text-amber-300' }
        ].map((s) => {
          const Icon = s.icon;
          return (
            <div key={s.label} className="bg-[#111A2B] border border-[#23324D] rounded-xl p-3 flex items-center gap-3">
              <Icon className={`w-5 h-5 ${s.tone}`} />
              <div>
                <div className="text-[10px] text-slate-400 font-bold">{s.label}</div>
                <div className="text-sm text-white font-black">{s.value}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Filters */}
      <div className="bg-[#111A2B] border border-[#23324D] rounded-2xl p-3 flex flex-wrap items-center gap-2 shrink-0">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2" />
          <input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="ابحث في التفاصيل، العملية، رقم الفاتورة، اسم المستخدم..."
            className="w-full bg-[#0B1220] border border-[#23324D] rounded-xl py-2 pr-9 pl-3 text-xs text-white placeholder:text-slate-500 outline-none focus:border-teal-400"
          />
        </div>
        <select
          value={userFilter}
          onChange={(e) => setUserFilter(e.target.value)}
          className="bg-[#0B1220] border border-[#23324D] rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-teal-400 min-w-[150px]"
        >
          <option value="">كل المستخدمين</option>
          {facets.users.map((u) => (
            <option key={u.name} value={u.name}>{u.name} ({u.count})</option>
          ))}
        </select>
        <select
          value={actionFilter}
          onChange={(e) => setActionFilter(e.target.value)}
          className="bg-[#0B1220] border border-[#23324D] rounded-xl px-3 py-2 text-xs text-white outline-none focus:border-teal-400 min-w-[170px]"
        >
          <option value="">كل العمليات</option>
          {facets.actions.map((a) => (
            <option key={a.name} value={a.name}>{actionLabel(a.name)} ({a.count})</option>
          ))}
        </select>
        <input
          type="date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="bg-[#0B1220] border border-[#23324D] rounded-xl px-2 py-2 text-xs text-white outline-none focus:border-teal-400"
          title="من تاريخ"
        />
        <input
          type="date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="bg-[#0B1220] border border-[#23324D] rounded-xl px-2 py-2 text-xs text-white outline-none focus:border-teal-400"
          title="إلى تاريخ"
        />
        {(search || userFilter || actionFilter || fromDate || toDate) && (
          <button
            type="button"
            onClick={() => {
              setSearchInput(''); setSearch(''); setUserFilter(''); setActionFilter('');
              setFromDate(''); setToDate('');
            }}
            className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            مسح الفلاتر
          </button>
        )}
        <div className="text-[11px] text-slate-400 font-bold mr-auto">
          {total.toLocaleString('ar-EG')} عملية
        </div>
      </div>

      {/* Table */}
      <div className="flex-1 min-h-0 bg-[#0B1220] border border-[#23324D] rounded-2xl overflow-hidden flex flex-col">
        <div className="flex-1 overflow-auto">
          <table className="w-full text-right text-xs">
            <thead className="bg-[#141E30] text-slate-300 border-b border-[#23324D] font-bold sticky top-0 z-10">
              <tr>
                <th className="p-3 w-16">#</th>
                <th className="p-3 w-44">التاريخ والوقت</th>
                <th className="p-3 w-40">المستخدم</th>
                <th className="p-3 w-44">العملية</th>
                <th className="p-3 w-40">العنصر</th>
                <th className="p-3">التفاصيل</th>
                <th className="p-3 w-20">الوردية</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#23324D]/60 font-medium">
              {loading ? (
                <tr>
                  <td colSpan="7" className="text-center py-16 text-slate-400">
                    <RefreshCw className="w-5 h-5 animate-spin mx-auto mb-2" />
                    جاري تحميل السجل...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan="7" className="text-center py-16 text-slate-400">
                    لا توجد عمليات مطابقة لبحثك.
                  </td>
                </tr>
              ) : (
                rows.map((log) => {
                  const tone = TONE_CLASS[ACTION_TONE[log.action]] || TONE_CLASS.teal;
                  return (
                    <tr
                      key={log.id}
                      onClick={() => setSelected(log)}
                      className="hover:bg-[#17233A]/60 transition-colors cursor-pointer"
                    >
                      <td className="p-3 font-mono text-slate-400 text-[11px]">#{log.id}</td>
                      <td className="p-3 font-mono text-slate-300 text-[11px] whitespace-nowrap">
                        {formatDateTime(log.date_time)}
                      </td>
                      <td className="p-3">
                        <div className="text-white font-bold">{log.user_name || 'غير معروف'}</div>
                        <div className="text-[10px] text-slate-400">
                          {ROLE_LABELS[log.role] || log.role || '—'}
                        </div>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded-lg text-[10px] font-bold border whitespace-nowrap ${tone}`}>
                          {actionLabel(log.action)}
                        </span>
                      </td>
                      <td className="p-3 font-mono text-slate-300 text-[11px]">
                        {log.entity || '—'}{log.entity_id ? ` #${log.entity_id}` : ''}
                      </td>
                      <td className="p-3 text-slate-200">{log.details}</td>
                      <td className="p-3 font-mono text-slate-400 text-[11px]">
                        {log.shift_id ? `#${log.shift_id}` : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="border-t border-[#23324D] bg-[#111A2B] px-3 py-2 flex items-center justify-between text-[11px] text-slate-300 shrink-0">
          <div>
            عرض {total === 0 ? 0 : page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, total)} من {total.toLocaleString('ar-EG')}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 0}
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              className="px-2 py-1 rounded-lg border border-[#23324D] hover:border-teal-400 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
            >
              <ChevronRight className="w-3.5 h-3.5" /> السابق
            </button>
            <span className="font-bold">صفحة {page + 1} / {lastPage + 1}</span>
            <button
              type="button"
              disabled={page >= lastPage}
              onClick={() => setPage((p) => Math.min(lastPage, p + 1))}
              className="px-2 py-1 rounded-lg border border-[#23324D] hover:border-teal-400 disabled:opacity-40 flex items-center gap-1 cursor-pointer"
            >
              التالي <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Detail modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSelected(null)}
        >
          <div
            className="bg-[#111A2B] border border-[#23324D] rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-4 border-b border-[#23324D] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-teal-400" />
                <h4 className="text-sm font-black text-white">تفاصيل العملية #{selected.id}</h4>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-4 space-y-3 text-xs">
              {[
                ['التاريخ والوقت', formatDateTime(selected.date_time)],
                ['المستخدم', `${selected.user_name || 'غير معروف'} (${ROLE_LABELS[selected.role] || selected.role || '—'})`],
                ['العملية', `${actionLabel(selected.action)} — ${selected.action}`],
                ['العنصر', `${selected.entity || '—'}${selected.entity_id ? ` #${selected.entity_id}` : ''}`],
                ['الوردية', selected.shift_id ? `#${selected.shift_id}` : '—'],
                ['التفاصيل', selected.details || '—']
              ].map(([k, v]) => (
                <div key={k} className="flex gap-3">
                  <div className="w-28 shrink-0 text-slate-400 font-bold">{k}</div>
                  <div className="text-white font-medium break-words">{v}</div>
                </div>
              ))}
              <div className="pt-2 border-t border-[#23324D] space-y-1">
                <div className="text-[10px] text-slate-500 font-mono break-all">
                  hash: {selected.hash || '—'}
                </div>
                <div className="text-[10px] text-slate-500 font-mono break-all">
                  prev: {selected.prev_hash || '—'}
                </div>
                <p className="text-[10px] text-slate-500 leading-relaxed">
                  كل عملية مربوطة بالعملية السابقة برمز تشفير (SHA-256)؛ أي تعديل من خارج البرنامج
                  يكسر السلسلة ويظهر عند فحص السلامة.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AuditLogView;
