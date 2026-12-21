import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Truck,
  Users,
  Boxes,
  Wallet,
  Search,
  Printer,
  Download,
  FileText,
  RefreshCw,
  X,
  CreditCard,
  Percent,
  Store
} from 'lucide-react';
import { sqliteService } from '../db/sqliteService';
import { printTable } from '../utils/printTable';
import { downloadXlsx } from '../utils/xlsxExport';
import { toBusinessDateKey } from '../utils/businessDay';
import { decimalInput } from '../utils/inputGuards';
import { hasPermission } from '../utils/permissions';

/* ───────────────────────────── helpers ───────────────────────────── */

const AR = 'ar-EG';

function money(value) {
  const n = Number(value) || 0;
  return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function qty(value) {
  const n = Number(value) || 0;
  return n.toLocaleString('en-US', { maximumFractionDigits: 3 });
}

function dateTimeLabel(value) {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  try {
    return d.toLocaleString(AR, {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (e) {
    return d.toISOString();
  }
}

function todayKey() {
  return toBusinessDateKey(new Date());
}

function monthStartKey() {
  return `${todayKey().slice(0, 7)}-01`;
}

const ACCENT = {
  suppliers: 'from-cyan-500/20 to-teal-500/5 border-cyan-500/30 text-cyan-300',
  customers: 'from-violet-500/20 to-indigo-500/5 border-violet-500/30 text-violet-300',
  inventory: 'from-emerald-500/20 to-teal-500/5 border-emerald-500/30 text-emerald-300',
  financial: 'from-amber-500/20 to-orange-500/5 border-amber-500/30 text-amber-300'
};

/* ───────────────────────────── shared UI ───────────────────────────── */

function Toast({ message, tone = 'ok', onClose }) {
  if (!message) return null;
  return (
    <div
      className={`fixed bottom-6 left-1/2 -translate-x-1/2 z-[90] px-5 py-3 rounded-xl border text-sm font-bold shadow-2xl ${
        tone === 'error'
          ? 'bg-rose-950/95 border-rose-500/60 text-rose-200'
          : 'bg-emerald-950/95 border-emerald-500/60 text-emerald-200'
      }`}
      role="status"
    >
      <div className="flex items-center gap-3">
        <span>{message}</span>
        <button type="button" onClick={onClose} className="opacity-70 hover:opacity-100" aria-label="إغلاق">
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

function PageHeader({ title, subtitle, icon: Icon, children }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-b border-[#23324D] bg-[#111A2B]">
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-xl bg-teal-500/15 border border-teal-500/30 flex items-center justify-center text-teal-300">
          <Icon className="w-5 h-5" />
        </div>
        <div>
          <h2 className="text-sm font-black text-white">{title}</h2>
          <p className="text-[11px] text-slate-400">{subtitle}</p>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 print:hidden">{children}</div>
    </div>
  );
}

function ToolButton({ icon: Icon, children, onClick, tone = 'ghost', disabled = false, title }) {
  const tones = {
    ghost: 'bg-[#17233A] hover:bg-[#1D2B47] border-[#23324D] text-slate-200',
    teal: 'bg-teal-600 hover:bg-teal-500 border-teal-500 text-white',
    emerald: 'bg-emerald-600 hover:bg-emerald-500 border-emerald-500 text-white',
    rose: 'bg-rose-600 hover:bg-rose-500 border-rose-500 text-white',
    amber: 'bg-amber-600 hover:bg-amber-500 border-amber-600 text-white',
    violet: 'bg-violet-600 hover:bg-violet-500 border-violet-500 text-white'
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-[11px] font-bold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${tones[tone] || tones.ghost}`}
    >
      {Icon ? <Icon className="w-3.5 h-3.5" /> : null}
      {children}
    </button>
  );
}

function StatCard({ label, value, tone = 'teal', hint }) {
  const tones = {
    teal: 'text-teal-300 border-teal-500/30 bg-teal-500/10',
    emerald: 'text-emerald-300 border-emerald-500/30 bg-emerald-500/10',
    rose: 'text-rose-300 border-rose-500/30 bg-rose-500/10',
    amber: 'text-amber-300 border-amber-500/30 bg-amber-500/10',
    violet: 'text-violet-300 border-violet-500/30 bg-violet-500/10',
    sky: 'text-sky-300 border-sky-500/30 bg-sky-500/10'
  };
  return (
    <div className={`ios-stat rounded-2xl border px-4 py-3 ${tones[tone] || tones.teal}`}>
      <div className="text-[11px] font-bold text-slate-400">{label}</div>
      <div className="text-lg font-black font-mono mt-0.5" dir="ltr">{value}</div>
      {hint ? <div className="text-[10px] opacity-75 mt-0.5">{hint}</div> : null}
    </div>
  );
}

function DataTable({ columns, rows, empty = 'لا توجد بيانات في هذه الفترة', onRowClick, maxHeight = 'calc(100vh - 330px)' }) {
  const [sort, setSort] = useState({ key: '', dir: 'asc' });

  const sortedRows = useMemo(() => {
    if (!sort.key) return rows;
    const copy = [...rows];
    copy.sort((a, b) => {
      const va = a[sort.key];
      const vb = b[sort.key];
      const na = typeof va === 'number' ? va : Number(String(va ?? '').replace(/,/g, ''));
      const nb = typeof vb === 'number' ? vb : Number(String(vb ?? '').replace(/,/g, ''));
      const bothNumeric = Number.isFinite(na) && Number.isFinite(nb) && String(va ?? '').trim() !== '' && String(vb ?? '').trim() !== '';
      let res;
      if (bothNumeric) res = na - nb;
      else res = String(va ?? '').localeCompare(String(vb ?? ''), 'ar');
      return sort.dir === 'asc' ? res : -res;
    });
    return copy;
  }, [rows, sort]);

  return (
    <div className="overflow-auto" style={{ maxHeight }}>
      <table className="acc-table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                className={c.align === 'center' ? 'text-center' : c.align === 'left' ? 'text-left' : 'text-right'}
                onClick={() => {
                  if (c.noSort) return;
                  setSort((prev) =>
                    prev.key === c.key
                      ? { key: c.key, dir: prev.dir === 'asc' ? 'desc' : 'asc' }
                      : { key: c.key, dir: 'asc' }
                  );
                }}
                style={{ cursor: c.noSort ? 'default' : 'pointer', whiteSpace: 'nowrap' }}
                title={c.noSort ? '' : 'اضغط للترتيب'}
              >
                {c.label}
                {sort.key === c.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sortedRows.length === 0 ? (
            <tr>
              <td colSpan={columns.length} className="text-center text-slate-400 py-8">
                {empty}
              </td>
            </tr>
          ) : (
            sortedRows.map((row, i) => (
              <tr
                key={row.__key || row.id || i}
                className={onRowClick ? 'cursor-pointer' : ''}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
              >
                {columns.map((c) => (
                  <td
                    key={c.key}
                    className={c.align === 'center' ? 'text-center' : c.align === 'left' ? 'text-left' : 'text-right'}
                    style={{ whiteSpace: c.wrap ? 'normal' : 'nowrap' }}
                  >
                    {c.render ? c.render(row) : row[c.key] ?? '-'}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

function Modal({ open, title, subtitle, onClose, children, wide = false }) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className={`w-full ${wide ? 'max-w-5xl' : 'max-w-md'} bg-[#111A2B] border border-[#23324D] rounded-2xl shadow-2xl overflow-hidden`}>
        <div className="flex items-center justify-between px-4 py-3 border-b border-[#23324D] bg-[#17233A]">
          <div>
            <h3 className="text-sm font-black text-white">{title}</h3>
            {subtitle ? <p className="text-[11px] text-slate-400 mt-0.5">{subtitle}</p> : null}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#23324D] text-slate-400 hover:text-white" aria-label="إغلاق">
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 max-h-[75vh] overflow-auto">{children}</div>
      </div>
    </div>
  );
}

function DateRange({ from, to, setFrom, setTo }) {
  return (
    <div className="flex items-center gap-1.5 text-[11px]">
      <span className="text-slate-400">من</span>
      <input
        type="date"
        value={from}
        onChange={(e) => setFrom(e.target.value)}
        className="h-8 bg-[#17233A] border border-[#23324D] rounded-lg px-2 text-slate-100 text-[11px]"
      />
      <span className="text-slate-400">إلى</span>
      <input
        type="date"
        value={to}
        onChange={(e) => setTo(e.target.value)}
        className="h-8 bg-[#17233A] border border-[#23324D] rounded-lg px-2 text-slate-100 text-[11px]"
      />
    </div>
  );
}

/* ───────────────────────────── statements ───────────────────────────── */

function LedgerStatement({ data, onClose }) {
  if (!data) return null;
  const rows = data.rows || [];
  const columns = [
    { key: 'date_time', label: 'التاريخ', render: (r) => dateTimeLabel(r.date_time) },
    { key: 'description', label: 'البيان', wrap: true },
    { key: 'debit', label: 'مدين', align: 'left', render: (r) => (Number(r.debit) ? money(r.debit) : '-') },
    { key: 'credit', label: 'دائن', align: 'left', render: (r) => (Number(r.credit) ? money(r.credit) : '-') },
    { key: 'balance', label: 'الرصيد', align: 'left', render: (r) => <span className="font-bold">{money(r.balance)}</span> }
  ];
  const printCols = [
    { key: 'date', label: 'التاريخ' },
    { key: 'description', label: 'البيان' },
    { key: 'debit', label: 'مدين' },
    { key: 'credit', label: 'دائن' },
    { key: 'balance', label: 'الرصيد' }
  ];
  const printRows = rows.map((r) => ({
    date: dateTimeLabel(r.date_time),
    description: r.description,
    debit: Number(r.debit) ? money(r.debit) : '',
    credit: Number(r.credit) ? money(r.credit) : '',
    balance: money(r.balance)
  }));

  return (
    <Modal
      open
      wide
      onClose={onClose}
      title={`كشف حساب: ${data.name}`}
      subtitle={`${data.subtitle || ''} — الرصيد الحالي: ${money(data.closing)} ج.م`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="flex flex-wrap gap-2 text-[11px] font-bold">
          <span className="px-2.5 py-1 rounded-lg bg-[#17233A] border border-[#23324D] text-slate-200">
            إجمالي المدين: <span className="text-rose-300 font-mono">{money(data.totalDebit)}</span>
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#17233A] border border-[#23324D] text-slate-200">
            إجمالي الدائن: <span className="text-emerald-300 font-mono">{money(data.totalCredit)}</span>
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-[#17233A] border border-[#23324D] text-slate-200">
            الرصيد: <span className="text-amber-300 font-mono">{money(data.closing)}</span>
          </span>
        </div>
        <div className="flex gap-2">
          <ToolButton icon={Printer} onClick={() => printTable({ title: `كشف حساب - ${data.name}`, subtitle: data.subtitle || '', columns: printCols, rows: printRows })}>
            طباعة
          </ToolButton>
          <ToolButton icon={Download} onClick={() => downloadXlsx(`statement-${data.name}.xlsx`, printCols, printRows)}>
            Excel
          </ToolButton>
        </div>
      </div>
      <DataTable columns={columns} rows={rows} maxHeight="55vh" empty="لا توجد حركات على هذا الحساب" />
    </Modal>
  );
}

/* ───────────────────────────── suppliers ───────────────────────────── */

function SuppliersAccounts({ notify, currentUser }) {
  const canPay = hasPermission(currentUser, 'canManageCash');
  const canDiscount = hasPermission(currentUser, 'canManageStock');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statement, setStatement] = useState(null);
  const [action, setAction] = useState(null); // { type: 'pay'|'discount', supplier }
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('كاش');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await sqliteService.getSupplierAccounts());
    } catch (e) {
      notify(e.message || 'تعذر تحميل حسابات الموردين', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((s) =>
      [s.name, s.phone, s.contact_person, s.hotline].some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [rows, search]);

  const totals = useMemo(
    () => ({
      balance: filtered.reduce((s, r) => s + (Number(r.balance) || 0), 0),
      purchases: filtered.reduce((s, r) => s + (Number(r.total_purchases) || 0), 0)
    }),
    [filtered]
  );

  const columns = [
    { key: 'name', label: 'المورد', render: (r) => <span className="font-bold text-white">{r.name}</span> },
    { key: 'phone', label: 'الهاتف', render: (r) => r.phone || r.hotline || '-' },
    { key: 'invoices_count', label: 'عدد الفواتير', align: 'center' },
    { key: 'total_purchases', label: 'إجمالي المشتريات', align: 'left', render: (r) => money(r.total_purchases) },
    {
      key: 'balance',
      label: 'الرصيد المستحق',
      align: 'left',
      render: (r) => (
        <span className={`font-black ${Number(r.balance) > 0 ? 'text-rose-300' : 'text-emerald-300'}`}>
          {money(r.balance)}
        </span>
      )
    },
    { key: 'last_purchase_at', label: 'آخر توريد', render: (r) => (r.last_purchase_at ? dateTimeLabel(r.last_purchase_at) : '-') },
    {
      key: 'actions',
      label: 'إجراءات',
      noSort: true,
      align: 'center',
      render: (r) => (
        <div className="flex items-center justify-center gap-1.5">
          <ToolButton icon={FileText} onClick={async () => {
              try {
                const st = await sqliteService.getSupplierStatement({ supplierId: r.id, supplierName: r.name });
                setStatement({ ...st, name: r.name, subtitle: 'حركة الحساب: مشتريات، مرتجعات، سداد وخصومات' });
              } catch (e) {
                notify(e.message || 'تعذر فتح كشف الحساب', 'error');
              }
            }}>
            كشف
          </ToolButton>
          {canPay ? (
            <ToolButton icon={CreditCard} tone="emerald" onClick={() => { setAction({ type: 'pay', supplier: r }); setAmount(''); setMethod('كاش'); setNote(''); }}>
              سداد
            </ToolButton>
          ) : null}
          {canDiscount ? (
            <ToolButton icon={Percent} tone="amber" onClick={() => { setAction({ type: 'discount', supplier: r }); setAmount(''); setNote(''); }}>
              خصم
            </ToolButton>
          ) : null}
        </div>
      )
    }
  ];

  const submit = async () => {
    const value = Number(amount);
    if (!(value > 0)) {
      notify('أدخل مبلغاً أكبر من صفر', 'error');
      return;
    }
    setSaving(true);
    try {
      if (action.type === 'pay') {
        await sqliteService.paySupplier({
          supplierId: action.supplier.id,
          supplierName: action.supplier.name,
          amount: value,
          method,
          note
        });
        notify(`تم تسجيل سداد ${money(value)} ج.م للمورد ${action.supplier.name}`);
      } else {
        await sqliteService.applySupplierDiscount({
          supplierId: action.supplier.id,
          supplierName: action.supplier.name,
          amount: value,
          note
        });
        notify(`تم خصم ${money(value)} ج.م من حساب المورد ${action.supplier.name}`);
      }
      setAction(null);
      await load();
    } catch (e) {
      notify(e.message || 'تعذر تنفيذ العملية', 'error');
    } finally {
      setSaving(false);
    }
  };

  const printCols = [
    { key: 'name', label: 'المورد' },
    { key: 'phone', label: 'الهاتف' },
    { key: 'invoices_count', label: 'الفواتير' },
    { key: 'purchases', label: 'إجمالي المشتريات' },
    { key: 'balance', label: 'الرصيد المستحق' }
  ];
  const printRows = filtered.map((r) => ({
    name: r.name,
    phone: r.phone || r.hotline || '',
    invoices_count: r.invoices_count || 0,
    purchases: money(r.total_purchases),
    balance: money(r.balance)
  }));

  return (
    <div className="flex flex-col h-full">
      <PageHeader title="حسابات الموردين" subtitle="أرصدة الموردين، كشف حساب لكل مورد، سداد وخصومات" icon={Truck}>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث باسم المورد أو الهاتف"
            className="h-8 w-56 bg-[#17233A] border border-[#23324D] rounded-lg pr-8 pl-2 text-[11px] text-white"
          />
        </div>
        <ToolButton icon={RefreshCw} onClick={load}>تحديث</ToolButton>
        <ToolButton icon={Printer} onClick={() => printTable({ title: 'أرصدة الموردين', columns: printCols, rows: printRows })}>طباعة</ToolButton>
        <ToolButton icon={Download} onClick={() => downloadXlsx('supplier-balances', printCols, printRows)}>Excel</ToolButton>
      </PageHeader>

      <div className="p-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="عدد الموردين" value={filtered.length} tone="sky" />
        <StatCard label="إجمالي المشتريات" value={money(totals.purchases)} tone="teal" />
        <StatCard label="إجمالي المديونية" value={money(totals.balance)} tone="rose" />
        <StatCard label="موردون عليهم رصيد" value={filtered.filter((r) => Number(r.balance) > 0).length} tone="amber" />
      </div>

      <div className="flex-1 min-h-0 px-4 pb-4">
        <div className="h-full bg-[#111A2B] border border-[#23324D] rounded-2xl overflow-hidden">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-400">جارٍ تحميل حسابات الموردين...</div>
          ) : (
            <DataTable columns={columns} rows={filtered} empty="لا يوجد موردون مسجلون" />
          )}
        </div>
      </div>

      {statement ? <LedgerStatement data={statement} onClose={() => setStatement(null)} /> : null}

      <Modal
        open={!!action}
        onClose={() => setAction(null)}
        title={action?.type === 'pay' ? 'سداد مديونية مورد' : 'خصم من حساب مورد'}
        subtitle={action ? `${action.supplier.name} — الرصيد الحالي ${money(action.supplier.balance)} ج.م` : ''}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">المبلغ (ج.م)</label>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(decimalInput(e.target.value))}
              className="w-full h-10 bg-[#17233A] border border-[#23324D] rounded-xl px-3 text-white font-mono"
              placeholder="0.00"
              autoFocus
            />
          </div>
          {action?.type === 'pay' ? (
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">طريقة السداد</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full h-10 bg-[#17233A] border border-[#23324D] rounded-xl px-3 text-white text-xs"
              >
                <option value="كاش">كاش (من درج الوردية)</option>
                <option value="تحويل بنكي">تحويل بنكي</option>
                <option value="محفظة إلكترونية">محفظة إلكترونية</option>
              </select>
            </div>
          ) : null}
          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">ملاحظات</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full h-10 bg-[#17233A] border border-[#23324D] rounded-xl px-3 text-white text-xs"
              placeholder="سبب الخصم أو رقم التحويل (اختياري)"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <ToolButton onClick={() => setAction(null)} disabled={saving}>إلغاء</ToolButton>
            <ToolButton tone={action?.type === 'pay' ? 'emerald' : 'amber'} onClick={submit} disabled={saving}>
              {saving ? 'جارٍ الحفظ...' : action?.type === 'pay' ? 'تأكيد السداد' : 'تأكيد الخصم'}
            </ToolButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ───────────────────────────── customers ───────────────────────────── */

function CustomersAccounts({ notify, currentUser }) {
  const canPay = hasPermission(currentUser, 'canManageCash');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statement, setStatement] = useState(null);
  const [action, setAction] = useState(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('كاش');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setRows(await sqliteService.getCustomersWithStats());
    } catch (e) {
      notify(e.message || 'تعذر تحميل حسابات العملاء', 'error');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((c) =>
      [c.name, c.phone, c.address].some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [rows, search]);

  const totals = useMemo(
    () => ({
      balance: filtered.reduce((s, r) => s + (Number(r.balance) || 0), 0),
      limits: filtered.reduce((s, r) => s + (Number(r.credit_limit) || 0), 0),
      overLimit: filtered.filter((r) => Number(r.credit_limit) > 0 && Number(r.balance) > Number(r.credit_limit)).length
    }),
    [filtered]
  );

  const columns = [
    { key: 'name', label: 'العميل', render: (r) => <span className="font-bold text-white">{r.name}</span> },
    { key: 'phone', label: 'الهاتف', render: (r) => r.phone || '-' },
    { key: 'invoices_count', label: 'الفواتير', align: 'center' },
    { key: 'credit_limit', label: 'حد الائتمان', align: 'left', render: (r) => (Number(r.credit_limit) > 0 ? money(r.credit_limit) : 'غير محدد') },
    {
      key: 'balance',
      label: 'المديونية',
      align: 'left',
      render: (r) => {
        const bal = Number(r.balance) || 0;
        const lim = Number(r.credit_limit) || 0;
        const over = lim > 0 && bal > lim;
        return (
          <span className={`font-black ${over ? 'text-rose-300' : bal > 0 ? 'text-amber-300' : 'text-emerald-300'}`}>
            {money(bal)}
            {over ? ' ⚠' : ''}
          </span>
        );
      }
    },
    { key: 'last_activity', label: 'آخر حركة', render: (r) => (r.last_activity ? dateTimeLabel(r.last_activity) : '-') },
    {
      key: 'actions',
      label: 'إجراءات',
      noSort: true,
      align: 'center',
      render: (r) => (
        <div className="flex items-center justify-center gap-1.5">
          <ToolButton
            icon={FileText}
            onClick={async () => {
              try {
                const st = await sqliteService.getCustomerStatement(r.id);
                setStatement({ ...st, name: r.name, subtitle: 'كل حركات العميل: فواتير آجلة، تحصيلات وخصومات' });
              } catch (e) {
                notify(e.message || 'تعذر فتح كشف الحساب', 'error');
              }
            }}
          >
            كشف
          </ToolButton>
          {canPay ? (
            <ToolButton icon={CreditCard} tone="emerald" onClick={() => { setAction({ type: 'pay', customer: r }); setAmount(''); setMethod('كاش'); setNote(''); }}>
              تحصيل
            </ToolButton>
          ) : null}
          {canPay ? (
            <ToolButton icon={Percent} tone="amber" onClick={() => { setAction({ type: 'discount', customer: r }); setAmount(''); setNote(''); }}>
              خصم
            </ToolButton>
          ) : null}
        </div>
      )
    }
  ];

  const submit = async () => {
    const value = Number(amount);
    if (!(value > 0)) {
      notify('أدخل مبلغاً أكبر من صفر', 'error');
      return;
    }
    setSaving(true);
    try {
      if (action.type === 'pay') {
        await sqliteService.collectCustomerPayment(action.customer.id, value, {
          paymentMethod: method,
          receiptNo: `REC-${Date.now()}`,
          notes: note
        });
        notify(`تم تحصيل ${money(value)} ج.م من العميل ${action.customer.name}`);
      } else {
        await sqliteService.applyCustomerDiscount(action.customer.id, value, note);
        notify(`تم خصم ${money(value)} ج.م من حساب العميل ${action.customer.name}`);
      }
      setAction(null);
      await load();
    } catch (e) {
      notify(e.message || 'تعذر تنفيذ العملية', 'error');
    } finally {
      setSaving(false);
    }
  };

  const printCols = [
    { key: 'name', label: 'العميل' },
    { key: 'phone', label: 'الهاتف' },
    { key: 'invoices', label: 'الفواتير' },
    { key: 'credit_limit', label: 'حد الائتمان' },
    { key: 'balance', label: 'المديونية' }
  ];
  const printRows = filtered.map((r) => ({
    name: r.name,
    phone: r.phone || '',
    invoices: r.invoices_count || 0,
    credit_limit: Number(r.credit_limit) > 0 ? money(r.credit_limit) : 'غير محدد',
    balance: money(r.balance)
  }));

  return (
    <div className="flex flex-col h-full">
      <PageHeader title="حسابات العملاء" subtitle="أرصدة العملاء، حد الائتمان، كشف حساب، تحصيل وخصومات" icon={Users}>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو الهاتف"
            className="h-8 w-56 bg-[#17233A] border border-[#23324D] rounded-lg pr-8 pl-2 text-[11px] text-white"
          />
        </div>
        <ToolButton icon={RefreshCw} onClick={load}>تحديث</ToolButton>
        <ToolButton icon={Printer} onClick={() => printTable({ title: 'أرصدة العملاء', columns: printCols, rows: printRows })}>طباعة</ToolButton>
        <ToolButton icon={Download} onClick={() => downloadXlsx('customer-balances', printCols, printRows)}>Excel</ToolButton>
      </PageHeader>

      <div className="p-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="عدد العملاء" value={filtered.length} tone="violet" />
        <StatCard label="إجمالي المديونية" value={money(totals.balance)} tone="rose" />
        <StatCard label="إجمالي حدود الائتمان" value={money(totals.limits)} tone="teal" />
        <StatCard label="تجاوزوا حد الائتمان" value={totals.overLimit} tone="amber" />
      </div>

      <div className="flex-1 min-h-0 px-4 pb-4">
        <div className="h-full bg-[#111A2B] border border-[#23324D] rounded-2xl overflow-hidden">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-400">جارٍ تحميل حسابات العملاء...</div>
          ) : (
            <DataTable columns={columns} rows={filtered} empty="لا يوجد عملاء مسجلون" />
          )}
        </div>
      </div>

      {statement ? <LedgerStatement data={statement} onClose={() => setStatement(null)} /> : null}

      <Modal
        open={!!action}
        onClose={() => setAction(null)}
        title={action?.type === 'pay' ? 'تحصيل مديونية عميل' : 'خصم من حساب عميل'}
        subtitle={action ? `${action.customer.name} — المديونية ${money(action.customer.balance)} ج.م` : ''}
      >
        <div className="space-y-3">
          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">المبلغ (ج.م)</label>
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(decimalInput(e.target.value))}
              className="w-full h-10 bg-[#17233A] border border-[#23324D] rounded-xl px-3 text-white font-mono"
              placeholder="0.00"
              autoFocus
            />
          </div>
          {action?.type === 'pay' ? (
            <div>
              <label className="block text-[11px] font-bold text-slate-300 mb-1">طريقة التحصيل</label>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value)}
                className="w-full h-10 bg-[#17233A] border border-[#23324D] rounded-xl px-3 text-white text-xs"
              >
                <option value="كاش">كاش</option>
                <option value="فيزا">فيزا</option>
                <option value="محفظة إلكترونية">محفظة إلكترونية</option>
              </select>
            </div>
          ) : null}
          <div>
            <label className="block text-[11px] font-bold text-slate-300 mb-1">ملاحظات</label>
            <input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              className="w-full h-10 bg-[#17233A] border border-[#23324D] rounded-xl px-3 text-white text-xs"
              placeholder="سبب الخصم (اختياري)"
            />
          </div>
          <div className="flex justify-end gap-2 pt-1">
            <ToolButton onClick={() => setAction(null)} disabled={saving}>إلغاء</ToolButton>
            <ToolButton tone={action?.type === 'pay' ? 'emerald' : 'amber'} onClick={submit} disabled={saving}>
              {saving ? 'جارٍ الحفظ...' : action?.type === 'pay' ? 'تأكيد التحصيل' : 'تأكيد الخصم'}
            </ToolButton>
          </div>
        </div>
      </Modal>
    </div>
  );
}

/* ───────────────────────────── inventory ───────────────────────────── */

const INVENTORY_KINDS = [
  { id: 'balances', label: 'أرصدة المخزون' },
  { id: 'movement', label: 'حركة الأصناف (وارد/منصرف)' },
  { id: 'manufacturers', label: 'دليل الشركات' },
  { id: 'purchases', label: 'دفتر المشتريات' }
];

function InventoryReports({ notify }) {
  const [kind, setKind] = useState('balances');
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState(monthStartKey());
  const [to, setTo] = useState(todayKey());
  const [search, setSearch] = useState('');
  const [hideZero, setHideZero] = useState(true);
  const [belowReorder, setBelowReorder] = useState(false);
  const [manufacturer, setManufacturer] = useState(null);
  const [purchaseInvoice, setPurchaseInvoice] = useState(null);
  const [purchaseItems, setPurchaseItems] = useState([]);
  const [supplierStatement, setSupplierStatement] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (kind === 'balances') {
        setRows(await sqliteService.getStockBalances({ excludeZero: hideZero, belowReorder }));
      } else if (kind === 'movement') {
        setRows(await sqliteService.getStockMovementReport({ from, to }));
      } else if (kind === 'manufacturers') {
        setRows(await sqliteService.getManufacturerSummary());
      } else {
        setRows(await sqliteService.getPurchasesReport({ from, to }));
      }
    } catch (e) {
      notify(e.message || 'تعذر تحميل التقرير', 'error');
    } finally {
      setLoading(false);
    }
  }, [kind, hideZero, belowReorder, from, to, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) =>
      [
        r.trade_name_ar,
        r.trade_name,
        r.generic_name,
        r.barcode,
        r.company_name,
        r.manufacturer,
        r.supplier_name,
        r.supplier_display,
        r.supplier_invoice_no,
        r.name
      ].some((v) => String(v || '').toLowerCase().includes(q))
    );
  }, [rows, search]);

  const openManufacturer = async (name) => {
    try {
      const items = await sqliteService.getMedicinesByManufacturer(name);
      setManufacturer({ name, items });
    } catch (e) {
      notify(e.message || 'تعذر تحميل أصناف الشركة', 'error');
    }
  };

  const openPurchase = async (row) => {
    try {
      const items = await sqliteService.getPurchaseItems(row.id);
      setPurchaseInvoice(row);
      setPurchaseItems(items);
    } catch (e) {
      notify(e.message || 'تعذر تحميل أصناف الفاتورة', 'error');
    }
  };

  const columnsByKind = {
    balances: [
      { key: 'trade_name_ar', label: 'الصنف', render: (r) => <span className="font-bold text-white">{r.trade_name_ar || r.trade_name}</span> },
      { key: 'company_name', label: 'الشركة' },
      { key: 'shelf', label: 'الرف', align: 'center' },
      { key: 'stock_boxes', label: 'علب', align: 'center' },
      { key: 'stock_strips', label: 'شرائط', align: 'center' },
      { key: 'stock_units', label: 'وحدات', align: 'center' },
      { key: 'effective_stock', label: 'الرصيد (علبة)', align: 'left', render: (r) => <span className="font-bold">{qty(r.effective_stock)}</span> },
      { key: 'reorder_level', label: 'حد الطلب', align: 'center' },
      {
        key: 'status',
        label: 'الحالة',
        align: 'center',
        noSort: true,
        render: (r) =>
          Number(r.effective_stock) <= Number(r.reorder_level || 0) ? (
            <span className="text-amber-300 font-bold">تحت الحد</span>
          ) : (
            <span className="text-emerald-300">متاح</span>
          )
      },
      { key: 'price_box', label: 'سعر العلبة', align: 'left', render: (r) => money(r.price_box) }
    ],
    movement: [
      { key: 'trade_name_ar', label: 'الصنف', render: (r) => <span className="font-bold text-white">{r.trade_name_ar || r.trade_name}</span> },
      { key: 'company_name', label: 'الشركة' },
      { key: 'in_boxes', label: 'وارد (علب)', align: 'center', render: (r) => <span className="text-emerald-300 font-bold">{qty(r.in_boxes)}</span> },
      { key: 'out_units', label: 'منصرف (وحدات)', align: 'center', render: (r) => <span className="text-rose-300 font-bold">{qty(r.out_units)}</span> },
      { key: 'returned_units', label: 'مرتجع (وحدات)', align: 'center', render: (r) => qty(r.returned_units) },
      {
        key: 'current',
        label: 'الرصيد الحالي',
        align: 'left',
        render: (r) => `${qty(r.stock_boxes)} علبة + ${qty(r.stock_strips)} شريط`
      }
    ],
    manufacturers: [
      { key: 'manufacturer', label: 'الشركة / المصنّع', render: (r) => <span className="font-bold text-white">{r.manufacturer}</span> },
      { key: 'items_count', label: 'عدد الأصناف', align: 'center' },
      { key: 'items_in_stock', label: 'أصناف متاحة', align: 'center' },
      { key: 'stock_boxes', label: 'علب بالمخزن', align: 'center', render: (r) => qty(r.stock_boxes) },
      { key: 'stock_retail_value', label: 'قيمة بيعية', align: 'left', render: (r) => money(r.stock_retail_value) }
    ],
    purchases: [
      { key: 'supplier_invoice_no', label: 'رقم الفاتورة', render: (r) => <span className="font-mono font-bold text-white">{r.supplier_invoice_no || r.id}</span> },
      { key: 'supplier_display', label: 'المورد' },
      { key: 'date_time', label: 'التاريخ', render: (r) => dateTimeLabel(r.date_time) },
      { key: 'gross_total', label: 'قبل الخصم', align: 'left', render: (r) => money(r.total_retail ?? r.gross_total ?? r.net_total) },
      { key: 'total_discount', label: 'الخصم', align: 'left', render: (r) => money(r.total_discount) },
      { key: 'net_total', label: 'الصافي', align: 'left', render: (r) => <span className="font-black text-teal-300">{money(r.net_total)}</span> },
      { key: 'payment_method', label: 'الدفع', align: 'center' }
    ]
  };

  const totals = useMemo(() => {
    if (kind === 'balances') {
      return {
        primary: visible.reduce((s, r) => s + (Number(r.effective_stock) || 0), 0),
        secondary: visible.reduce((s, r) => s + (Number(r.effective_stock) || 0) * (Number(r.price_box) || 0), 0)
      };
    }
    if (kind === 'purchases') {
      return {
        primary: visible.reduce((s, r) => s + (Number(r.net_total) || 0), 0),
        secondary: visible.reduce((s, r) => s + (Number(r.total_discount) || 0), 0)
      };
    }
    return null;
  }, [kind, visible]);

  const printColumns = (columnsByKind[kind] || []).map((c) => ({ key: c.key, label: c.label }));
  const printRows = visible.map((r) => {
    const out = {};
    for (const c of columnsByKind[kind] || []) {
      const raw = r[c.key];
      out[c.key] = typeof raw === 'number' ? qty(raw) : raw ?? '';
    }
    return out;
  });

  const titles = {
    balances: 'أرصدة المخزون وحد الطلب',
    movement: 'حركة الأصناف وارد ومنصرف',
    manufacturers: 'دليل الشركات والمصنعين',
    purchases: 'دفتر المشتريات للفترة'
  };

  return (
    <div className="flex flex-col h-full">
      <PageHeader title={titles[kind]} subtitle="تقارير المخزون: أرصدة، حركة، شركات، ومشتريات" icon={Boxes}>
        {(kind === 'movement' || kind === 'purchases') && <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />}
        {kind === 'balances' ? (
          <>
            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
              <input type="checkbox" checked={hideZero} onChange={(e) => setHideZero(e.target.checked)} />
              إخفاء الأصناف الصفرية
            </label>
            <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-300">
              <input type="checkbox" checked={belowReorder} onChange={(e) => setBelowReorder(e.target.checked)} />
              تحت حد الطلب فقط
            </label>
          </>
        ) : null}
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث في النتائج"
            className="h-8 w-48 bg-[#17233A] border border-[#23324D] rounded-lg pr-8 pl-2 text-[11px] text-white"
          />
        </div>
        <ToolButton icon={RefreshCw} onClick={load}>تحديث</ToolButton>
        <ToolButton icon={Printer} onClick={() => printTable({ title: titles[kind], subtitle: `عدد السجلات: ${visible.length}`, columns: printColumns, rows: printRows })}>طباعة</ToolButton>
        <ToolButton icon={Download} onClick={() => downloadXlsx(`inventory-${kind}`, printColumns, printRows)}>Excel</ToolButton>
      </PageHeader>

      <div className="px-4 pt-3 print:hidden">
        <div className="flex flex-wrap gap-1.5">
          {INVENTORY_KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKind(k.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                kind === k.id
                  ? 'bg-emerald-600 border-emerald-500 text-white'
                  : 'bg-[#17233A] border-[#23324D] text-slate-300 hover:text-white'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>

      {totals ? (
        <div className="p-4 pb-0 grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label={kind === 'purchases' ? 'إجمالي صافي المشتريات' : 'إجمالي الرصيد (علبة)'} value={money(totals.primary)} tone="teal" />
          <StatCard label={kind === 'purchases' ? 'إجمالي الخصومات' : 'القيمة البيعية للمخزون'} value={money(totals.secondary)} tone="emerald" />
          <StatCard label="عدد السجلات" value={visible.length} tone="sky" />
        </div>
      ) : null}

      <div className="flex-1 min-h-0 p-4">
        <div className="h-full bg-[#111A2B] border border-[#23324D] rounded-2xl overflow-hidden">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-400">جارٍ تحميل التقرير...</div>
          ) : (
            <DataTable
              columns={columnsByKind[kind]}
              rows={visible}
              onRowClick={
                kind === 'manufacturers'
                  ? (r) => openManufacturer(r.manufacturer)
                  : kind === 'purchases'
                  ? (r) => openPurchase(r)
                  : undefined
              }
              empty="لا توجد سجلات مطابقة"
            />
          )}
        </div>
      </div>

      {manufacturer ? (
        <Modal
          open
          wide
          onClose={() => setManufacturer(null)}
          title={`أصناف شركة: ${manufacturer.name}`}
          subtitle={`عدد الأصناف: ${manufacturer.items.length}`}
        >
          <DataTable
            maxHeight="55vh"
            rows={manufacturer.items}
            columns={[
              { key: 'trade_name_ar', label: 'الصنف', render: (r) => <span className="font-bold text-white">{r.trade_name_ar || r.trade_name}</span> },
              { key: 'barcode', label: 'الباركود', align: 'center' },
              { key: 'stock_boxes', label: 'علب', align: 'center' },
              { key: 'stock_strips', label: 'شرائط', align: 'center' },
              { key: 'stock_units', label: 'وحدات', align: 'center' },
              { key: 'reorder_level', label: 'حد الطلب', align: 'center' },
              { key: 'price_box', label: 'سعر العلبة', align: 'left', render: (r) => money(r.price_box) }
            ]}
          />
        </Modal>
      ) : null}

      {purchaseInvoice ? (
        <Modal
          open
          wide
          onClose={() => { setPurchaseInvoice(null); setPurchaseItems([]); }}
          title={`فاتورة مشتريات #${purchaseInvoice.supplier_invoice_no || purchaseInvoice.id}`}
          subtitle={`${purchaseInvoice.supplier_display || purchaseInvoice.supplier_name} — ${dateTimeLabel(purchaseInvoice.date_time)}`}
        >
          <div className="flex justify-end gap-2 mb-2">
            <ToolButton
              icon={FileText}
              onClick={async () => {
                try {
                  const st = await sqliteService.getSupplierStatement({
                    supplierId: purchaseInvoice.supplier_id,
                    supplierName: purchaseInvoice.supplier_display || purchaseInvoice.supplier_name
                  });
                  setSupplierStatement({
                    ...st,
                    name: purchaseInvoice.supplier_display || purchaseInvoice.supplier_name,
                    subtitle: 'كشف حساب المورد: مشتريات، مرتجعات، سداد وخصومات'
                  });
                } catch (e) {
                  notify(e.message || 'تعذر فتح كشف حساب المورد', 'error');
                }
              }}
            >
              كشف حساب المورد
            </ToolButton>
            <ToolButton
              icon={Printer}
              onClick={() =>
                printTable({
                  title: `فاتورة مشتريات #${purchaseInvoice.supplier_invoice_no || purchaseInvoice.id}`,
                  subtitle: `${purchaseInvoice.supplier_display || purchaseInvoice.supplier_name} — ${dateTimeLabel(purchaseInvoice.date_time)}`,
                  columns: [
                    { key: 'name', label: 'الصنف' },
                    { key: 'batch', label: 'التشغيلة' },
                    { key: 'expiry', label: 'الصلاحية' },
                    { key: 'qty', label: 'الكمية' },
                    { key: 'bonus', label: 'بونص' },
                    { key: 'price', label: 'سعر الشراء' },
                    { key: 'total', label: 'الإجمالي' }
                  ],
                  rows: purchaseItems.map((r) => ({
                    name: r.trade_name_ar || r.medicine_name || r.trade_name,
                    batch: r.batch_no || '',
                    expiry: r.expiry || '',
                    qty: qty(r.quantity),
                    bonus: qty(r.bonus),
                    price: money(r.price_box ?? r.cost_price),
                    total: money(r.total_net ?? (Number(r.quantity || 0) * Number(r.price_box || 0)))
                  }))
                })
              }
            >
              طباعة الفاتورة
            </ToolButton>
          </div>
          <DataTable
            maxHeight="50vh"
            rows={purchaseItems}
            columns={[
              { key: 'trade_name_ar', label: 'الصنف', render: (r) => <span className="font-bold text-white">{r.trade_name_ar || r.medicine_name || r.trade_name}</span> },
              { key: 'batch_no', label: 'التشغيلة', align: 'center' },
              { key: 'expiry', label: 'الصلاحية', align: 'center' },
              { key: 'quantity', label: 'الكمية', align: 'center', render: (r) => qty(r.quantity) },
              { key: 'bonus', label: 'بونص', align: 'center', render: (r) => qty(r.bonus) },
              { key: 'price_box', label: 'سعر الشراء', align: 'left', render: (r) => money(r.price_box ?? r.cost_price) },
              { key: 'line_total', label: 'الإجمالي', align: 'left', render: (r) => money(r.total_net ?? (Number(r.quantity || 0) * Number(r.price_box || r.cost_price || 0))) }
            ]}
            empty="لا توجد أصناف مسجلة لهذه الفاتورة"
          />
        </Modal>
      ) : null}

      {supplierStatement ? (
        <LedgerStatement data={supplierStatement} onClose={() => setSupplierStatement(null)} />
      ) : null}
    </div>
  );
}

/* ───────────────────────────── sales ───────────────────────────── */

function SalesAccounts({ notify }) {
  const [rows, setRows] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [from, setFrom] = useState(monthStartKey());
  const [to, setTo] = useState(todayKey());
  const [search, setSearch] = useState('');
  const [customerId, setCustomerId] = useState(0);
  const [invoice, setInvoice] = useState(null);
  const [items, setItems] = useState([]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [journal, customerRows] = await Promise.all([
        sqliteService.getSalesJournal({ from, to }),
        sqliteService.getCustomers()
      ]);
      setRows(journal);
      setCustomers(customerRows || []);
    } catch (e) {
      notify(e.message || 'تعذر تحميل دفتر المبيعات', 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    const selectedName = String(
      (customers.find((c) => Number(c.id) === Number(customerId)) || {}).name || ''
    ).toLowerCase();
    return rows.filter((r) => {
      if (customerId && String(r.customer_name || '').trim().toLowerCase() !== selectedName) return false;
      if (!q) return true;
      return [r.invoice_number, r.customer_name, r.cashier_name, r.payment_method, r.id].some((v) =>
        String(v || '').toLowerCase().includes(q)
      );
    });
  }, [rows, search, customerId, customers]);

  const totals = useMemo(
    () => ({
      retail: visible.reduce((s, r) => s + (Number(r.total_retail) || 0), 0),
      profit: visible.reduce(
        (s, r) => s + (r.net_profit != null ? Number(r.net_profit) || 0 : Number(r.total_profit) || 0),
        0
      ),
      discount: visible.reduce((s, r) => s + (Number(r.discount) || 0), 0),
      refunded: visible.reduce((s, r) => s + (Number(r.refunded_total) || 0), 0)
    }),
    [visible]
  );

  const openInvoice = async (row) => {
    try {
      const invoiceItems = await sqliteService.getInvoiceItems(row.id);
      setItems(invoiceItems || []);
      setInvoice(row);
    } catch (e) {
      notify(e.message || 'تعذر تحميل أصناف الفاتورة', 'error');
    }
  };

  const columns = [
    { key: 'invoice_number', label: 'رقم الفاتورة', render: (r) => <span className="font-mono font-bold text-white">#{r.invoice_number || r.id}</span> },
    { key: 'date_time', label: 'التاريخ', render: (r) => dateTimeLabel(r.date_time) },
    { key: 'customer_name', label: 'العميل', render: (r) => r.customer_name || 'عميل نقدي' },
    { key: 'cashier_name', label: 'الكاشير', align: 'center' },
    { key: 'items_count', label: 'الأصناف', align: 'center' },
    { key: 'total_retail', label: 'إجمالي الفاتورة', align: 'left', render: (r) => <span className="font-black text-teal-300">{money(r.total_retail)}</span> },
    { key: 'discount', label: 'الخصم', align: 'left', render: (r) => (Number(r.discount) ? <span className="text-amber-300">{money(r.discount)}</span> : '-') },
    { key: 'total_profit', label: 'الربح', align: 'left', render: (r) => { const p = r.net_profit != null ? Number(r.net_profit) : Number(r.total_profit); return <span className={p >= 0 ? 'text-emerald-300' : 'text-rose-300'}>{money(p)}</span>; } },
    { key: 'payment_method', label: 'الدفع', align: 'center' },
    { key: 'refunded_total', label: 'مرتجع', align: 'left', render: (r) => (Number(r.refunded_total) ? <span className="text-rose-300">{money(r.refunded_total)}</span> : '-') }
  ];

  const printCols = [
    { key: 'invoice', label: 'رقم الفاتورة' },
    { key: 'date', label: 'التاريخ' },
    { key: 'customer', label: 'العميل' },
    { key: 'items', label: 'الأصناف' },
    { key: 'total', label: 'الإجمالي' },
    { key: 'discount', label: 'الخصم' },
    { key: 'refunded', label: 'مرتجع' },
    { key: 'profit', label: 'الربح الصافي' },
    { key: 'payment', label: 'الدفع' }
  ];
  const printRows = visible.map((r) => ({
    invoice: r.invoice_number || r.id,
    date: dateTimeLabel(r.date_time),
    customer: r.customer_name || 'عميل نقدي',
    items: r.items_count || 0,
    total: money(r.total_retail),
    discount: money(r.discount),
    refunded: money(r.refunded_total),
    // Refunded goods go back on the shelf, so the invoice's profit is the
    // profit left after returns — never the gross figure.
    profit: money(r.net_profit != null ? Number(r.net_profit) || 0 : Number(r.total_profit) || 0),
    payment: r.payment_method || ''
  }));

  return (
    <div className="flex flex-col h-full">
      <PageHeader title="دفتر المبيعات وكشف الفواتير" subtitle="كل فواتير الفترة، أصناف كل فاتورة، وكشف مبيعات لكل عميل" icon={FileText}>
        <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <select
          value={customerId}
          onChange={(e) => setCustomerId(Number(e.target.value))}
          className="h-8 bg-[#17233A] border border-[#23324D] rounded-lg px-2 text-[11px] text-white max-w-[170px]"
        >
          <option value={0}>كل العملاء</option>
          {customers.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="رقم فاتورة أو عميل"
            className="h-8 w-44 bg-[#17233A] border border-[#23324D] rounded-lg pr-8 pl-2 text-[11px] text-white"
          />
        </div>
        <ToolButton icon={RefreshCw} onClick={load}>تحديث</ToolButton>
        <ToolButton icon={Printer} onClick={() => printTable({ title: 'دفتر المبيعات', subtitle: `من ${from} إلى ${to}`, columns: printCols, rows: printRows, footer: [['الإجمالي', '', '', '', money(totals.retail), money(totals.discount), money(totals.refunded), money(totals.profit), '']] })}>طباعة</ToolButton>
        <ToolButton icon={Download} onClick={() => downloadXlsx('sales-journal', printCols, printRows)}>Excel</ToolButton>
      </PageHeader>

      <div className="p-4 grid grid-cols-2 lg:grid-cols-5 gap-3">
        <StatCard label="عدد الفواتير" value={visible.length} tone="sky" />
        <StatCard label="إجمالي المبيعات" value={money(totals.retail)} tone="teal" />
        <StatCard label="إجمالي الخصومات" value={money(totals.discount)} tone="amber" />
        <StatCard label="إجمالي الأرباح" value={money(totals.profit)} tone="emerald" />
        <StatCard label="المرتجعات" value={money(totals.refunded)} tone="rose" />
      </div>

      <div className="flex-1 min-h-0 px-4 pb-4">
        <div className="h-full bg-[#111A2B] border border-[#23324D] rounded-2xl overflow-hidden">
          {loading ? (
            <div className="py-16 text-center text-xs text-slate-400">جارٍ تحميل دفتر المبيعات...</div>
          ) : (
            <DataTable
              columns={columns}
              rows={visible}
              onRowClick={openInvoice}
              empty="لا توجد فواتير في هذه الفترة"
            />
          )}
        </div>
      </div>

      {invoice ? (
        <Modal
          open
          wide
          onClose={() => { setInvoice(null); setItems([]); }}
          title={`فاتورة بيع #${invoice.invoice_number || invoice.id}`}
          subtitle={`${invoice.customer_name || 'عميل نقدي'} — ${dateTimeLabel(invoice.date_time)} — ${invoice.cashier_name || ''}`}
        >
          <div className="flex flex-wrap gap-2 text-[11px] font-bold mb-3">
            <span className="px-2.5 py-1 rounded-lg bg-[#17233A] border border-[#23324D]">
              الإجمالي: <span className="text-teal-300 font-mono">{money(invoice.total_retail)}</span>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#17233A] border border-[#23324D]">
              التكلفة: <span className="text-slate-200 font-mono">{money(invoice.total_cost)}</span>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#17233A] border border-[#23324D]">
              الربح: <span className="text-emerald-300 font-mono">{money(invoice.total_profit)}</span>
            </span>
            <span className="px-2.5 py-1 rounded-lg bg-[#17233A] border border-[#23324D]">
              الخصم: <span className="text-amber-300 font-mono">{money(invoice.discount)}</span>
            </span>
            <span className="mr-auto">
              <ToolButton
                icon={Printer}
                onClick={() =>
                  printTable({
                    title: `فاتورة بيع #${invoice.invoice_number || invoice.id}`,
                    subtitle: `${invoice.customer_name || 'عميل نقدي'} — ${dateTimeLabel(invoice.date_time)}`,
                    columns: [
                      { key: 'name', label: 'الصنف' },
                      { key: 'unit', label: 'الوحدة' },
                      { key: 'qty', label: 'الكمية' },
                      { key: 'price', label: 'السعر' },
                      { key: 'total', label: 'الإجمالي' }
                    ],
                    rows: items.map((r) => ({
                      name: r.trade_name_ar || r.medicine_name || r.trade_name,
                      unit: r.unit_type === 'box' ? 'علبة' : r.unit_type === 'strip' ? 'شريط' : 'وحدة',
                      qty: qty(r.quantity),
                      price: money(r.unit_price ?? r.price),
                      total: money(r.total_price ?? (Number(r.quantity || 0) * Number(r.unit_price || 0)))
                    })),
                    footer: [['الإجمالي', '', '', '', money(invoice.total_retail)]]
                  })
                }
              >
                طباعة الفاتورة
              </ToolButton>
            </span>
          </div>
          <DataTable
            maxHeight="50vh"
            rows={items}
            columns={[
              { key: 'trade_name_ar', label: 'الصنف', render: (r) => <span className="font-bold text-white">{r.trade_name_ar || r.medicine_name || r.trade_name}</span> },
              { key: 'unit_type', label: 'الوحدة', align: 'center', render: (r) => (r.unit_type === 'box' ? 'علبة' : r.unit_type === 'strip' ? 'شريط' : 'وحدة') },
              { key: 'quantity', label: 'الكمية', align: 'center', render: (r) => qty(r.quantity) },
              { key: 'unit_price', label: 'السعر', align: 'left', render: (r) => money(r.unit_price ?? r.price) },
              { key: 'line_total', label: 'الإجمالي', align: 'left', render: (r) => money(r.line_total ?? (Number(r.quantity || 0) * Number(r.unit_price ?? r.price ?? 0))) }
            ]}
            empty="لا توجد أصناف مسجلة لهذه الفاتورة"
          />
        </Modal>
      ) : null}
    </div>
  );
}

/* ───────────────────────────── financial ───────────────────────────── */

const FINANCIAL_KINDS = [
  { id: 'income', label: 'قائمة الدخل' },
  { id: 'cash', label: 'حركة الخزينة' },
  { id: 'expenses', label: 'بنود المصروفات' }
];

function FinancialReports({ notify }) {
  const [kind, setKind] = useState('income');
  const [from, setFrom] = useState(monthStartKey());
  const [to, setTo] = useState(todayKey());
  const [statement, setStatement] = useState(null);
  const [cashRows, setCashRows] = useState([]);
  const [expenseRows, setExpenseRows] = useState([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (kind === 'income') {
        setStatement(await sqliteService.getIncomeStatement({ from, to }));
      } else if (kind === 'cash') {
        setCashRows(await sqliteService.getCashMovements({ from, to }));
      } else {
        setExpenseRows(await sqliteService.getExpenseJournal({ from, to }));
      }
    } catch (e) {
      notify(e.message || 'تعذر تحميل التقرير المالي', 'error');
    } finally {
      setLoading(false);
    }
  }, [kind, from, to, notify]);

  useEffect(() => {
    load();
  }, [load]);

  const cashTotals = useMemo(
    () => ({
      in: cashRows.reduce((s, r) => s + (Number(r.in_amount) || 0), 0),
      out: cashRows.reduce((s, r) => s + (Number(r.out_amount) || 0), 0)
    }),
    [cashRows]
  );

  const expenseTotals = useMemo(
    () => ({
      total: expenseRows.reduce((s, r) => s + (Number(r.amount) || 0), 0),
      fixed: expenseRows.filter((r) => r.source === 'ثابتة').reduce((s, r) => s + (Number(r.amount) || 0), 0),
      petty: expenseRows.filter((r) => r.source !== 'ثابتة').reduce((s, r) => s + (Number(r.amount) || 0), 0)
    }),
    [expenseRows]
  );

  const titles = {
    income: 'قائمة الدخل (الأرباح والخسائر)',
    cash: 'حركة الخزينة (النقدية)',
    expenses: 'بنود المصروفات'
  };

  const renderIncome = () => {
    const s = statement || {};
    const lines = [
      { label: 'إجمالي المبيعات', value: s.gross_sales, tone: 'sky' },
      { label: 'مرتجعات المبيعات', value: -Math.abs(Number(s.refunds_total) || 0), tone: 'rose' },
      { label: 'صافي المبيعات', value: s.net_sales, tone: 'teal', bold: true },
      { label: 'تكلفة البضاعة المباعة (إجمالي)', value: -Math.abs(Number(s.cost_of_goods_gross ?? s.cost_of_goods) || 0), tone: 'rose' },
      { label: 'تكلفة مرتجع أعيد للمخزن', value: Math.abs(Number(s.returned_cost) || 0), tone: 'emerald' },
      { label: 'تكلفة البضاعة المباعة (صافي)', value: -Math.abs(Number(s.cost_of_goods) || 0), tone: 'rose', bold: true },
      { label: 'إجمالي الربح', value: s.gross_profit, tone: 'emerald', bold: true },
      { label: 'المصروفات النثرية', value: -Math.abs(Number(s.petty_expenses) || 0), tone: 'rose' },
      { label: 'المصروفات الثابتة', value: -Math.abs(Number(s.fixed_expenses) || 0), tone: 'rose' },
      { label: 'إجمالي المصروفات', value: -Math.abs(Number(s.expenses_total) || 0), tone: 'rose', bold: true },
      { label: 'صافي الربح / الخسارة', value: s.net_profit, tone: Number(s.net_profit) >= 0 ? 'emerald' : 'rose', bold: true, big: true }
    ];
    return (
      <div className="p-4 space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label="عدد الفواتير" value={String(s.invoices_count || 0)} tone="sky" />
          <StatCard label="إجمالي الخصومات" value={money(s.total_discount)} tone="amber" />
          <StatCard label="صافي المبيعات" value={money(s.net_sales)} tone="teal" />
          <StatCard
            label={Number(s.net_profit) >= 0 ? 'صافي الربح' : 'صافي الخسارة'}
            value={money(Math.abs(Number(s.net_profit) || 0))}
            tone={Number(s.net_profit) >= 0 ? 'emerald' : 'rose'}
          />
        </div>
        <div className="bg-[#111A2B] border border-[#23324D] rounded-2xl overflow-hidden">
          <table className="acc-table">
            <thead>
              <tr>
                <th className="text-right">البند</th>
                <th className="text-left">المبلغ (ج.م)</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.label}>
                  <td className={l.bold ? 'font-black text-white' : 'text-slate-300'}>{l.label}</td>
                  <td className={`text-left font-mono ${l.big ? 'text-lg font-black' : ''} ${
                    l.tone === 'rose' ? 'text-rose-300' : l.tone === 'emerald' ? 'text-emerald-300' : l.tone === 'sky' ? 'text-sky-300' : 'text-teal-300'
                  }`}>
                    {money(l.value)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="text-[11px] text-slate-400">
          * المشتريات في الفترة: <span className="font-mono text-slate-200">{money(s.purchases_total)}</span> ج.م
          ({s.purchases_count || 0} فاتورة) — لا تُحمّل على قائمة الدخل لأنها مخزون، وتظهر تكلفتها عند البيع.
        </div>
      </div>
    );
  };

  const cashColumns = [
    { key: 'date_time', label: 'التاريخ', render: (r) => dateTimeLabel(r.date_time) },
    {
      key: 'type',
      label: 'النوع',
      align: 'center',
      render: (r) => {
        const map = {
          SALE: 'بيع',
          REFUND: 'مرتجع',
          CUSTOMER_PAYMENT: 'تحصيل عميل',
          SUPPLIER_PAYMENT: 'سداد مورد',
          EXPENSE: 'مصروف',
          PURCHASE_CASH: 'شراء نقدي'
        };
        return map[r.type] || r.type;
      }
    },
    { key: 'description', label: 'البيان', wrap: true },
    { key: 'ref_no', label: 'مرجع', align: 'center' },
    { key: 'in_amount', label: 'وارد', align: 'left', render: (r) => (Number(r.in_amount) ? <span className="text-emerald-300 font-bold">{money(r.in_amount)}</span> : '-') },
    { key: 'out_amount', label: 'منصرف', align: 'left', render: (r) => (Number(r.out_amount) ? <span className="text-rose-300 font-bold">{money(r.out_amount)}</span> : '-') }
  ];

  const expenseColumns = [
    { key: 'date_time', label: 'التاريخ', render: (r) => dateTimeLabel(r.date_time) },
    { key: 'source', label: 'التصنيف', align: 'center' },
    { key: 'category', label: 'البند' },
    { key: 'title', label: 'البيان', wrap: true },
    { key: 'user_name', label: 'المستخدم', align: 'center' },
    { key: 'amount', label: 'المبلغ', align: 'left', render: (r) => <span className="font-bold text-rose-300">{money(r.amount)}</span> }
  ];

  return (
    <div className="flex flex-col h-full">
      <PageHeader title={titles[kind]} subtitle="قائمة الدخل، حركة الخزينة وبنود المصروفات" icon={Wallet}>
        <DateRange from={from} to={to} setFrom={setFrom} setTo={setTo} />
        <ToolButton icon={RefreshCw} onClick={load}>تحديث</ToolButton>
        {kind === 'income' ? (
          <ToolButton
            icon={Printer}
            onClick={() =>
              printTable({
                title: 'قائمة الدخل',
                subtitle: `من ${from} إلى ${to}`,
                columns: [
                  { key: 'label', label: 'البند' },
                  { key: 'value', label: 'المبلغ' }
                ],
                rows: [
                  { label: 'إجمالي المبيعات', value: money(statement?.gross_sales) },
                  { label: 'مرتجعات المبيعات', value: money(statement?.refunds_total) },
                  { label: 'صافي المبيعات', value: money(statement?.net_sales) },
                  { label: 'تكلفة البضاعة المباعة (إجمالي)', value: money(statement?.cost_of_goods_gross) },
                  { label: 'تكلفة مرتجعات (تُرد للمخزن)', value: money(statement?.returned_cost) },
                  { label: 'تكلفة البضاعة المباعة (صافي)', value: money(statement?.cost_of_goods) },
                  { label: 'إجمالي الربح', value: money(statement?.gross_profit) },
                  { label: 'المصروفات النثرية', value: money(statement?.petty_expenses) },
                  { label: 'المصروفات الثابتة', value: money(statement?.fixed_expenses) },
                  { label: 'صافي الربح / الخسارة', value: money(statement?.net_profit) }
                ]
              })
            }
          >
            طباعة
          </ToolButton>
        ) : kind === 'cash' ? (
          <>
            <ToolButton icon={Printer} onClick={() => printTable({ title: 'حركة الخزينة', subtitle: `من ${from} إلى ${to}`, columns: cashColumns.map((c) => ({ key: c.key, label: c.label })), rows: cashRows.map((r) => ({ ...r, date_time: dateTimeLabel(r.date_time) })) })}>
              طباعة
            </ToolButton>
            <ToolButton icon={Download} onClick={() => downloadXlsx('cash-movements', cashColumns.map((c) => ({ key: c.key, label: c.label })), cashRows.map((r) => ({ ...r, date_time: dateTimeLabel(r.date_time) })))}>
              Excel
            </ToolButton>
          </>
        ) : (
          <>
            <ToolButton icon={Printer} onClick={() => printTable({ title: 'بنود المصروفات', subtitle: `من ${from} إلى ${to}`, columns: expenseColumns.map((c) => ({ key: c.key, label: c.label })), rows: expenseRows.map((r) => ({ ...r, date_time: dateTimeLabel(r.date_time) })) })}>
              طباعة
            </ToolButton>
            <ToolButton icon={Download} onClick={() => downloadXlsx('expenses', expenseColumns.map((c) => ({ key: c.key, label: c.label })), expenseRows.map((r) => ({ ...r, date_time: dateTimeLabel(r.date_time) })))}>
              Excel
            </ToolButton>
          </>
        )}
      </PageHeader>

      <div className="px-4 pt-3 print:hidden">
        <div className="flex flex-wrap gap-1.5">
          {FINANCIAL_KINDS.map((k) => (
            <button
              key={k.id}
              type="button"
              onClick={() => setKind(k.id)}
              className={`px-3 py-1.5 rounded-lg text-[11px] font-bold border transition-colors ${
                kind === k.id
                  ? 'bg-amber-600 border-amber-500 text-white'
                  : 'bg-[#17233A] border-[#23324D] text-slate-300 hover:text-white'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
      </div>

      {kind === 'income' ? (
        loading ? <div className="py-16 text-center text-xs text-slate-400">جارٍ حساب قائمة الدخل...</div> : renderIncome()
      ) : (
        <>
          <div className="p-4 pb-0 grid grid-cols-2 lg:grid-cols-4 gap-3">
            {kind === 'cash' ? (
              <>
                <StatCard label="إجمالي الوارد" value={money(cashTotals.in)} tone="emerald" />
                <StatCard label="إجمالي المنصرف" value={money(cashTotals.out)} tone="rose" />
                <StatCard label="صافي الحركة" value={money(cashTotals.in - cashTotals.out)} tone="teal" />
                <StatCard label="عدد الحركات" value={cashRows.length} tone="sky" />
              </>
            ) : (
              <>
                <StatCard label="إجمالي المصروفات" value={money(expenseTotals.total)} tone="rose" />
                <StatCard label="مصروفات ثابتة" value={money(expenseTotals.fixed)} tone="amber" />
                <StatCard label="مصروفات نثرية" value={money(expenseTotals.petty)} tone="violet" />
                <StatCard label="عدد البنود" value={expenseRows.length} tone="sky" />
              </>
            )}
          </div>
          <div className="flex-1 min-h-0 p-4">
            <div className="h-full bg-[#111A2B] border border-[#23324D] rounded-2xl overflow-hidden">
              {loading ? (
                <div className="py-16 text-center text-xs text-slate-400">جارٍ تحميل البيانات...</div>
              ) : kind === 'cash' ? (
                <DataTable columns={cashColumns} rows={cashRows} empty="لا توجد حركات نقدية في هذه الفترة" />
              ) : (
                <DataTable columns={expenseColumns} rows={expenseRows} empty="لا توجد مصروفات في هذه الفترة" />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

/* ───────────────────────────── shell ───────────────────────────── */

const TABS = [
  { id: 'suppliers', label: 'الموردون', icon: Truck },
  { id: 'customers', label: 'العملاء', icon: Users },
  { id: 'sales', label: 'المبيعات', icon: FileText },
  { id: 'inventory', label: 'المخزون', icon: Boxes },
  { id: 'financial', label: 'الحسابات', icon: Wallet }
];

export function AccountsView({ currentUser, initialTab = 'suppliers' }) {
  const [tab, setTab] = useState(initialTab);
  const [toast, setToast] = useState(null);

  const notify = useCallback((message, tone = 'ok') => {
    setToast({ message, tone, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  return (
    <div className="flex flex-col h-full bg-[#0B1220]">
      <div className="px-4 pt-3 pb-2 border-b border-[#23324D] bg-[#111A2B] print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 ml-2">
            <Store className="w-4 h-4 text-teal-400" />
            <span className="text-xs font-black text-white">الحسابات والتقارير المحاسبية</span>
          </div>
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-[11px] font-bold transition-all ${
                  active
                    ? `bg-gradient-to-l ${ACCENT[t.id]} text-white`
                    : 'bg-[#17233A] border-[#23324D] text-slate-300 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {t.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-hidden">
        {tab === 'suppliers' ? <SuppliersAccounts notify={notify} currentUser={currentUser} /> : null}
        {tab === 'customers' ? <CustomersAccounts notify={notify} currentUser={currentUser} /> : null}
        {tab === 'sales' ? <SalesAccounts notify={notify} /> : null}
        {tab === 'inventory' ? <InventoryReports notify={notify} /> : null}
        {tab === 'financial' ? <FinancialReports notify={notify} /> : null}
      </div>

      <Toast message={toast?.message} tone={toast?.tone} onClose={() => setToast(null)} />
    </div>
  );
}

export default AccountsView;
