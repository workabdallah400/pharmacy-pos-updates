import { ErrorBoundary } from './components/ErrorBoundary';
import React, { useState, useEffect } from 'react';
import { AlertCircle, Download, RefreshCw } from 'lucide-react';
import { LoginScreen } from './components/LoginScreen';
import { PasswordRecoveryScreen } from './components/PasswordRecoveryScreen';
import { TopHeader } from './components/TopHeader';
import { Sidebar } from './components/Sidebar';
import { POSView } from './components/POSView';
import { ProductsView } from './components/ProductsView';
import { PurchasesView } from './components/PurchasesView';
import { ShortagesView } from './components/ShortagesView';
import { ExpiryView } from './components/ExpiryView';
import { CustomersView } from './components/CustomersView';
import { ShiftsView } from './components/ShiftsView';
import { ReportsView } from './components/ReportsView';
import { AuditLogView } from './components/AuditLogView';
import { AccountsView } from './components/AccountsView';
import { StockTakeView } from './components/StockTakeView';
import { ReturnsView } from './components/ReturnsView';
import { SettingsView } from './components/SettingsView';
import { PlaceholderView } from './components/PlaceholderView';
import { ActivationScreen } from './components/ActivationScreen';
import { FirstRunSetupScreen } from './components/FirstRunSetupScreen';
import { ForcePasswordChangeScreen } from './components/ForcePasswordChangeScreen';
import { PharmacyIdentityGate } from './components/PharmacyIdentityGate';
import { OpenShiftModal } from './components/OpenShiftModal';
import { ConfirmHost } from './components/ConfirmDialog';
import { checkLicenseStatus } from './utils/licenseManager';
import { createClockGuard } from './utils/clockGuard';
import { getElectronBridge } from './utils/electronBridge';
import {
  initReportServer,
  readSettings,
  setTunnelUrl,
  claimCloudIdentity,
  ensureCloudToken
} from './utils/reportServer';
import {
  getTunnelState,
  startTunnel,
  downloadCloudflared,
  isTunnelSupported,
  onTunnelUrl
} from './utils/tunnel';
import { checkForUpdates, downloadUpdate, installUpdate, onUpdateStatus } from './utils/updater';
import { sqliteService } from './db/sqliteService';
import { hasPermission } from './utils/permissions';
import { INITIAL_MEDICINES } from './data/mockMedicines';
import { INITIAL_SUPPLIERS, INITIAL_PURCHASES } from './data/mockPurchases';

// Deep-link support: `#tab=settings&settingsTab=cloud` opens that screen
// directly. Handy for support, for bookmarks and for quick access from a
// browser (the desktop app normally starts on the POS screen).
const VALID_TABS = [
  'pos', 'returns', 'stocktake', 'products', 'purchases', 'shortages', 'expiry',
  'accounts', 'customers', 'shifts', 'reports', 'audit', 'settings'
];
const VALID_SETTINGS_TABS = [
  'receipt', 'hardware', 'backup', 'license', 'users', 'security', 'cloud'
];

function resolveDeepLinkTab() {
  try {
    const hash = String(window.location.hash || '');
    const m = /[#&]tab=([a-z]+)/i.exec(hash);
    if (m && VALID_TABS.includes(m[1].toLowerCase())) return m[1].toLowerCase();
  } catch (e) {}
  return '';
}

function resolveDeepLinkSettingsTab() {
  try {
    const hash = String(window.location.hash || '');
    const m = /[#&]settingsTab=([a-z]+)/i.exec(hash);
    if (m && VALID_SETTINGS_TABS.includes(m[1].toLowerCase())) return m[1].toLowerCase();
  } catch (e) {}
  return '';
}

export default function App() {
  const [currentUser, setCurrentUser] = useState(null);
  const [activeTab, setActiveTab] = useState(() => resolveDeepLinkTab() || 'pos');
  const [pendingPurchaseData, setPendingPurchaseData] = useState(null);
  // «نسيت كلمة المرور» page (owner-signed recovery code, verified offline)
  const [showPasswordRecovery, setShowPasswordRecovery] = useState(false);
  const [recoveryUsername, setRecoveryUsername] = useState('');
  
  // Shifts State
  const [currentShift, setCurrentShift] = useState(() => {
    try {
      const saved = localStorage.getItem('PHARMACY_ACTIVE_SHIFT');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed) return parsed;
      }
    } catch (e) {}
    return null;
  });
  const [showOpenShiftModal, setShowOpenShiftModal] = useState(false);

  // Discover the embedded LAN report server (Electron) as early as possible,
  // so the sync engine can point at it and shift QRs open the hosted report.
  useEffect(() => {
    initReportServer()
      .then((info) => {
        if (info?.token && typeof localStorage !== 'undefined') {
          try {
            const raw = JSON.parse(localStorage.getItem('PHARMACY_SETTINGS') || '{}') || {};
            if (raw.lanReportToken !== info.token) {
              localStorage.setItem('PHARMACY_SETTINGS', JSON.stringify({ ...raw, lanReportToken: info.token }));
            }
          } catch (e) {}
        }
        if (typeof window !== 'undefined' && info) {
          window.dispatchEvent(new CustomEvent('pharmacy:report-server-ready', { detail: info }));
        }
      })
      .catch(() => {});
  }, []);

  // --- Cloud identity (Opt-In ONLY — app is 100% offline-first by default) ---
  useEffect(() => {
    const settings = readSettings();
    if (settings.enableCloudSync !== true) return undefined;

    let cancelled = false;
    const run = async () => {
      ensureCloudToken();
      const res = await claimCloudIdentity().catch(() => null);
      if (cancelled || !res) return;
      if (res.ok) {
        // The cloud copy may be missing (new machine) — push the database.
        setTimeout(() => {
          sqliteService.refreshCloudReports().catch(() => {});
        }, 4000);
      }
    };
    const timer = setTimeout(run, 2500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, []);

  // --- Optional Cloudflare tunnel (Opt-In ONLY) ----------------------------
  useEffect(() => {
    const initialSettings = readSettings();
    if (initialSettings.enableCloudSync !== true || initialSettings.useCloudflareTunnel !== true) {
      return undefined;
    }

    let cancelled = false;

    const off = onTunnelUrl((url) => {
      setTunnelUrl(url);
      initReportServer(true).catch(() => {});
    });

    const run = async () => {
      const settings = readSettings();
      if (settings.enableCloudSync !== true) return;
      if (settings.useCloudflareTunnel !== true) return;
      if (settings.autoStartTunnel !== true) return;
      if (!isTunnelSupported()) return;
      if (String(settings.reportBaseUrl || '').trim()) return;
      if (String(settings.permanentReportUrl || '').trim()) return;

      const state = await getTunnelState().catch(() => null);
      if (cancelled) return;
      if (state && state.running && state.url) {
        setTunnelUrl(state.url);
        await initReportServer(true).catch(() => {});
        return;
      }

      if (!state || !state.available) {
        const dl = await downloadCloudflared().catch(() => null);
        if (cancelled) return;
        if (!dl || !dl.ok) return;
      }

      const res = await startTunnel().catch(() => null);
      if (cancelled || !res || !res.ok) return;
      setTunnelUrl(res.url);
      await initReportServer(true).catch(() => {});
    };

    const timer = setTimeout(run, 1500);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      if (typeof off === 'function') off();
    };
  }, []);

  // --- Silent auto-update check (Opt-In ONLY) ------------------------------
  const [updateBanner, setUpdateBanner] = useState(null);

  // Keep the hosted reports fresh ONLY when the pharmacy explicitly opted into
  // online cloud sync. Offline pharmacies never touch the internet.
  useEffect(() => {
    const settings = readSettings();
    if (settings.enableCloudSync !== true) return undefined;

    const remoteReport = String(settings.reportBaseUrl || settings.permanentReportUrl || '').trim();
    sqliteService.startHeartbeat(remoteReport ? 15 * 60 * 1000 : 60 * 60 * 1000);
    const initial = setTimeout(() => {
      claimCloudIdentity().catch(() => {});
      sqliteService.refreshCloudReports().catch(() => {});
    }, 15000);

    const handleOnline = () => {
      if (readSettings().enableCloudSync !== true) return;
      claimCloudIdentity().catch(() => {});
      sqliteService.refreshCloudReports().catch(() => {});
    };
    window.addEventListener('online', handleOnline);

    return () => {
      clearTimeout(initial);
      window.removeEventListener('online', handleOnline);
      sqliteService.stopHeartbeat();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        return;
      }
      // Auto-update checks are strictly opt-in: offline-first is the default.
      // Manual checks from Settings always remain available.
      if (readSettings().autoCheckUpdates !== true) {
        return;
      }
      const res = await checkForUpdates();
      if (!cancelled && res && res.available) {
        setUpdateBanner((prev) => {
          if (prev && (prev.stage === 'downloading' || prev.stage === 'installing')) return prev;
          return {
            version: res.version,
            mandatory: Boolean(res.mandatory),
            stage: 'available',
            progress: 0
          };
        });
      }
    };
    run();
    const handleOnline = () => {
      if (!cancelled) run();
    };
    window.addEventListener('online', handleOnline);
    const interval = window.setInterval(run, 30 * 60 * 1000);

    const off = onUpdateStatus((payload) => {
      if (cancelled || !payload) return;
      if (payload.status === 'available') {
        setUpdateBanner((prev) => {
          if (prev && (prev.stage === 'downloading' || prev.stage === 'installing')) return prev;
          return {
            version: payload.version,
            mandatory: Boolean(payload.mandatory),
            stage: 'available',
            progress: 0
          };
        });
      } else if (payload.status === 'downloading') {
        setUpdateBanner((prev) => (
          prev && (prev.stage === 'downloading' || prev.stage === 'installing')
            ? { ...prev, stage: 'downloading', progress: Number(payload.progress) || 0 }
            : prev
        ));
      } else if (payload.status === 'downloaded') {
        setUpdateBanner((prev) => (
          prev ? { ...prev, version: payload.version || prev.version, stage: 'installing', progress: 100 } : prev
        ));
      } else if (payload.status === 'error') {
        setUpdateBanner((prev) => (
          prev && (prev.stage === 'downloading' || prev.stage === 'installing')
            ? { ...prev, stage: 'error', error: payload.message || 'تعذر تحميل التحديث' }
            : prev
        ));
      }
    });
    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnline);
      window.clearInterval(interval);
      if (typeof off === 'function') off();
    };
  }, []);

  const handleApplyUpdate = async () => {
    const version = updateBanner?.version;
    const mandatory = Boolean(updateBanner?.mandatory);
    setUpdateBanner({ version, mandatory, stage: 'downloading', progress: 0 });
    const res = await downloadUpdate();
    if (!res || !res.success) {
      setUpdateBanner({
        version,
        mandatory,
        stage: 'error',
        progress: 0,
        error: (res && res.error) || 'تعذر تحميل التحديث. تأكد من اتصال الإنترنت وحاول مرة أخرى.'
      });
      return;
    }
    setUpdateBanner({ version, mandatory, stage: 'installing', progress: 100 });
    await installUpdate();
  };

  const updateBannerNode = updateBanner ? (
    <div
      className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4 font-cairo"
      role="dialog"
      aria-modal="true"
      aria-labelledby="update-dialog-title"
    >
      <div className="w-full max-w-md bg-[#111A2B] border border-teal-500/40 rounded-2xl shadow-2xl p-6 text-center">
        <div className="mx-auto w-14 h-14 rounded-2xl bg-teal-500/15 border border-teal-500/40 flex items-center justify-center mb-4">
          {updateBanner.stage === 'installing' ? (
            <RefreshCw className="w-7 h-7 text-teal-300 animate-spin" />
          ) : updateBanner.stage === 'error' ? (
            <AlertCircle className="w-7 h-7 text-rose-300" />
          ) : (
            <Download className="w-7 h-7 text-teal-300" />
          )}
        </div>

        <h2 id="update-dialog-title" className="text-base font-bold text-white">
          {updateBanner.stage === 'installing'
            ? 'جارٍ تثبيت التحديث...'
            : updateBanner.stage === 'downloading'
            ? 'جارٍ تحميل التحديث...'
            : updateBanner.stage === 'error'
            ? 'تعذر إتمام التحديث'
            : updateBanner.mandatory === true
            ? `تحديث إجباري متوفر${updateBanner.version ? ` (الإصدار v${updateBanner.version})` : ''}`
            : `تحديث جديد متوفر${updateBanner.version ? ` (الإصدار v${updateBanner.version})` : ''}`}
        </h2>

        <p className="text-xs text-slate-400 mt-2 leading-relaxed">
          {updateBanner.stage === 'installing'
            ? 'سيغلق البرنامج تلقائياً ثم يفتح مرة أخرى على الإصدار الجديد. لا تفصل الكهرباء.'
            : updateBanner.stage === 'downloading'
            ? `يتم تحميل الإصدار ${updateBanner.version ? `v${updateBanner.version}` : 'الجديد'} ثم تثبيته وإعادة تشغيل البرنامج تلقائياً.`
            : updateBanner.stage === 'error'
            ? updateBanner.error
            : updateBanner.mandatory === true
            ? `الإصدار ${updateBanner.version ? `v${updateBanner.version}` : 'الجديد'} متاح الآن ويجب تثبيته للمتابعة. اضغط زر التحديث وسيتم التحميل والتثبيت وإعادة التشغيل تلقائياً.`
            : `الإصدار ${updateBanner.version ? `v${updateBanner.version}` : 'الجديد'} متاح الآن. اضغط زر التحديث وسيتم التحميل والتثبيت وإعادة التشغيل تلقائياً.`}
        </p>

        {updateBanner.stage === 'downloading' && (
          <div className="mt-4">
            <div className="h-2.5 rounded-full bg-[#0B1220] overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-teal-500 to-emerald-400 transition-all"
                style={{ width: `${Math.max(4, Number(updateBanner.progress) || 0)}%` }}
              />
            </div>
            <div className="text-[11px] font-mono text-teal-300 mt-1.5">
              {Math.round(Number(updateBanner.progress) || 0)}%
            </div>
          </div>
        )}

        <div className="flex items-center justify-center gap-2 mt-5">
          {updateBanner.stage === 'available' && (
            <>
              <button
                type="button"
                onClick={handleApplyUpdate}
                className="px-5 py-2.5 rounded-xl bg-gradient-to-l from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white text-xs font-bold flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                تحديث الآن
              </button>
              {updateBanner.mandatory !== true && (
                <button
                  type="button"
                  onClick={() => setUpdateBanner(null)}
                  className="px-4 py-2.5 rounded-xl bg-[#0B1220] border border-[#23324D] hover:border-slate-400 text-slate-300 text-xs font-bold"
                >
                  لاحقاً
                </button>
              )}
            </>
          )}
          {updateBanner.stage === 'error' && (
            <>
              <button
                type="button"
                onClick={handleApplyUpdate}
                className="px-5 py-2.5 rounded-xl bg-teal-500/15 border border-teal-500/40 hover:border-teal-400 text-teal-300 text-xs font-bold"
              >
                إعادة المحاولة
              </button>
              <button
                type="button"
                onClick={() => setUpdateBanner(null)}
                className="px-4 py-2.5 rounded-xl bg-[#0B1220] border border-[#23324D] hover:border-slate-400 text-slate-300 text-xs font-bold"
              >
                لاحقاً
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  ) : null;

  // Sync Shift from SQLite on initial load
  useEffect(() => {
    let isCurrent = true;
    sqliteService.getCurrentShift().then((shift) => {
      // The database is the source of truth: a shift restored from
      // localStorage must not keep the POS "open" after a DB reset/restore.
      if (isCurrent) setCurrentShift(shift || null);
    }).catch(() => {});
    return () => { isCurrent = false; };
  }, []);

  // Persist Shift to localStorage
  useEffect(() => {
    try {
      if (currentShift) {
        localStorage.setItem('PHARMACY_ACTIVE_SHIFT', JSON.stringify(currentShift));
      } else {
        localStorage.removeItem('PHARMACY_ACTIVE_SHIFT');
      }
    } catch (e) {}
  }, [currentShift]);

  const handleOpenShift = async (newShift) => {
    try {
      await sqliteService.openShift(newShift);
      setCurrentShift(newShift);
      localStorage.setItem('PHARMACY_ACTIVE_SHIFT', JSON.stringify(newShift));
      setShowOpenShiftModal(false);
    } catch (e) {
      console.warn('SQLite open shift error:', e);
      // Do not show a shift as open when persistence rejected it.
    }
  };

  // Startup License & Activation Guard State
  const [licenseInfo, setLicenseInfo] = useState(null);
  const [isCheckingLicense, setIsCheckingLicense] = useState(true);
  const [liveClockTamper, setLiveClockTamper] = useState(null);
  const [settingsInitialTab, setSettingsInitialTab] = useState(() => resolveDeepLinkSettingsTab() || 'receipt');
  const [setupState, setSetupState] = useState(null);
  const [isCheckingSetup, setIsCheckingSetup] = useState(true);

  // Check Setup State (Needs owner account creation?)
  const refreshSetupState = async () => {
    try {
      const state = await sqliteService.getSetupState();
      setSetupState(state);
    } catch (e) {
      console.warn('Setup state error:', e);
    } finally {
      setIsCheckingSetup(false);
    }
  };

  useEffect(() => {
    refreshSetupState();
  }, []);



  // Check License on Application Startup
  useEffect(() => {
    let isCurrent = true;
    const verifyLicense = async () => {
      try {
        const info = await checkLicenseStatus();
        if (isCurrent) {
          setLicenseInfo(info);
        }
      } catch (err) {
        console.warn('License verification error:', err);
      } finally {
        if (isCurrent) setIsCheckingLicense(false);
      }
    };

    verifyLicense();
    return () => { isCurrent = false; };
  }, []);

  // Live In-Session Clock Tamper Guard: checks every 5s (and on CLOCK_TAMPER)
  // Detects any sudden forward or backward clock change while open, locks the UI
  // with "تم تغيير الوقت، لازم ترجع الوقت للأصل", and auto-unlocks when restored.
  useEffect(() => {
    const guard = createClockGuard({ toleranceMs: 2 * 60 * 1000 });
    let pendingResume = false;
    const bridge = getElectronBridge();
    const offPowerResume = bridge ? bridge.on('power:resume', () => { pendingResume = true; }) : null;

    const tick = async () => {
      const res = guard.check({ allowForwardResume: pendingResume });
      pendingResume = false;

      if (!res.ok && res.tampered) {
        setLiveClockTamper({
          reason: res.reason,
          expectedWallMs: res.expectedWallMs,
          currentWallMs: Date.now()
        });
        return;
      }

      if (res.recovered) {
        setLiveClockTamper(null);
      }

      // If startup hit CLOCK_TAMPER, re-check once the clock is fixed
      if (licenseInfo && licenseInfo.status === 'CLOCK_TAMPER') {
        try {
          const fresh = await checkLicenseStatus();
          if (fresh && fresh.status !== 'CLOCK_TAMPER') {
            setLicenseInfo(fresh);
          }
        } catch (_) {}
      }
    };

    const timer = setInterval(tick, 5000);
    const onFocusOrVisible = () => { tick(); };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      if (typeof offPowerResume === 'function') offPowerResume();
    };
  }, [licenseInfo?.status]);

  const [pharmacyName, setPharmacyName] = useState(() => {
    try {
      const saved = localStorage.getItem('PHARMACY_SETTINGS');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed.pharmacyName) return parsed.pharmacyName;
      }
    } catch (e) {}
    return '';
  });

  // True until the owner enters the real pharmacy identity. Gates the whole
  // workspace so no sale can happen with empty/placeholder receipt data.
  const [identityMissing, setIdentityMissing] = useState(null);

  const refreshPharmacyIdentity = async () => {
    try {
      const s = await sqliteService.getSettings();
      const name = String(s?.pharmacyName || '').trim();
      setPharmacyName(name);
      setIdentityMissing(!name);
    } catch (e) {
      setIdentityMissing(true);
    }
  };

  // Sync pharmacy name & settings from SQLite DB on boot
  useEffect(() => {
    refreshPharmacyIdentity();
  }, []);

  // 1. Shared Master Medicines State (Clean 0 items)
  const [medicines, setMedicines] = useState([]);

  // Low-RAM mode for 4GB pharmacy PCs: never load 70k-100k medicines into root
  // React state. Every screen (POS, Products, Shortages, Purchases, Alternatives)
  // queries SQLite's indexed tables directly in 1-5ms.
  const reloadMedicinesFromDb = async () => {};

  // Navigation. Shortage alerts are intentionally NOT announced on the
  // dashboard: they live only inside the "كشكول النواقص" screen.
  const handleSelectTab = (tabId) => {
    setActiveTab(tabId);
  };

  // 2. Shared Suppliers State — always read from SQLite (never cached in
  // localStorage, which used to resurrect the old fake seed suppliers).
  const [suppliers, setSuppliers] = useState([]);

  // 3. Shared Purchases Invoices State
  const [purchases, setPurchases] = useState(() => {
    try {
      const saved = localStorage.getItem('PHARMACY_PURCHASES_LIST');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch (e) {}
    return [];
  });

  // Sync Suppliers & Purchases from SQLite on startup
  useEffect(() => {
    let isCurrent = true;
    sqliteService.getSuppliers().then((dbSups) => {
      // Always mirror SQLite (an empty list is a valid state: never resurrect
      // old fake suppliers from localStorage).
      if (isCurrent) setSuppliers(Array.isArray(dbSups) ? dbSups : []);
    }).catch(console.warn);

    sqliteService.getPurchases().then((dbPurchases) => {
      if (isCurrent && dbPurchases && dbPurchases.length > 0) {
        setPurchases(dbPurchases);
      }
    }).catch(console.warn);

    return () => { isCurrent = false; };
  }, []);

  useEffect(() => {
    try {
      if (suppliers.length > 0) {
        localStorage.setItem('PHARMACY_SUPPLIERS_LIST', JSON.stringify(suppliers));
      } else {
        localStorage.removeItem('PHARMACY_SUPPLIERS_LIST');
      }
    } catch (e) {}
  }, [suppliers]);

  useEffect(() => {
    try {
      if (purchases.length > 0) {
        localStorage.setItem('PHARMACY_PURCHASES_LIST', JSON.stringify(purchases));
      } else {
        localStorage.removeItem('PHARMACY_PURCHASES_LIST');
      }
    } catch (e) {}
  }, [purchases]);

  const handleLoginSuccess = (user) => {
    setCurrentUser(user);
    try {
      sqliteService.setCurrentUser(user);
    } catch (e) {}
    refreshPharmacyIdentity();
    // Respect a deep-linked screen (e.g. #tab=settings&settingsTab=cloud).
    setActiveTab(resolveDeepLinkTab() || 'pos');
  };

  // Role-based view permissions (enforced on BOTH Sidebar AND rendered routes so hash deep-links cannot bypass RBAC)
  const canManageStock = hasPermission(currentUser, 'canManageStock');
  const canCloseShift = hasPermission(currentUser, 'canCloseShift');
  const canViewReports = hasPermission(currentUser, 'canViewReports');
  const canViewAuditLog = hasPermission(currentUser, 'canViewAuditLog');
  const canManageSettings = hasPermission(currentUser, 'canManageSettings');
  const canManageCash = hasPermission(currentUser, 'canManageCash');
  const canRefund = hasPermission(currentUser, 'canRefund');

  const handleOpenLicenseSettings = () => {
    if (!canManageSettings) return;
    setSettingsInitialTab('license');
    setActiveTab('settings');
  };

  const handleLogout = async () => {
    try {
      await sqliteService.recordAudit(
        'LOGOUT',
        'app_users',
        currentUser?.username || '',
        'تسجيل خروج من البرنامج',
        ''
      );
    } catch (e) {}
    try {
      sqliteService.clearCurrentUser();
    } catch (e) {}
    setCurrentUser(null);
  };

  // Save / Add / Update Medicine from ProductsView
  const handleSaveMedicine = (savedMedicine) => {
    setMedicines((prev) => {
      const index = prev.findIndex((m) => m.id === savedMedicine.id);
      if (index > -1) {
        const updated = [...prev];
        updated[index] = savedMedicine;
        return updated;
      } else {
        return [savedMedicine, ...prev];
      }
    });
  };

  // Delete Medicine from ProductsView
  const handleDeleteMedicine = (id) => {
    setMedicines((prev) => prev.filter((m) => m.id !== id));
  };

  // Save New Purchase Supply Invoice & Augment Stock in Real-time!
  const handleSavePurchase = async (newInvoice) => {
    // 1. Persist to SQLite first (source of truth). Abort UI updates on failure.
    await sqliteService.savePurchase(newInvoice);

    // 2. Add to purchases list (refresh from DB so aliases/items are consistent)
    try {
      const dbPurchases = await sqliteService.getPurchases();
      setPurchases(dbPurchases && dbPurchases.length > 0 ? dbPurchases : [newInvoice]);
    } catch (e) {
      setPurchases((prev) => [newInvoice, ...prev]);
    }

    // 3. Augment Stock in Medicines Catalog
    setMedicines((prevMeds) => {
      const copy = [...prevMeds];
      newInvoice.items.forEach((item) => {
        const idx = copy.findIndex((m) => m.id === item.medicine_id);
        if (idx > -1) {
          const med = { ...copy[idx] };
          const addedBoxes = item.quantity + (item.bonus || 0);
          med.stock_boxes = (med.stock_boxes || 0) + addedBoxes;
          if (item.price_box > 0) med.price_box = item.price_box;
          copy[idx] = med;
        }
      });
      return copy;
    });

    // 4. Ensure supplier in state & increase debt balance if credit
    setSuppliers((prevSups) => {
      const exists = prevSups.some((s) => s.id === newInvoice.supplier_id || s.name === newInvoice.supplier_name);
      if (exists) {
        if (newInvoice.payment_method === 'آجل') {
          return prevSups.map((s) => {
            if (s.id === newInvoice.supplier_id || s.name === newInvoice.supplier_name) {
              return { ...s, balance: (s.balance || 0) + newInvoice.net_total };
            }
            return s;
          });
        }
        return prevSups;
      } else {
        const newSup = {
          id: newInvoice.supplier_id || Date.now(),
          name: newInvoice.supplier_name,
          contact_person: 'مسؤول التوريد',
          phone: '',
          balance: newInvoice.payment_method === 'آجل' ? newInvoice.net_total : 0
        };
        return [...prevSups, newSup];
      }
    });
  };

  // Pay Supplier Debt
  const handlePaySupplier = async (supplierId, amount) => {
    const target = suppliers.find((s) => s.id === supplierId);
    if (!target?.name) return;
    // paySupplier writes the supplier ledger row, deducts the cash from the
    // open shift and refuses the payment when the drawer is short, so the
    // statement and the Z-Report always match what really left the drawer.
    const res = await sqliteService.paySupplier({
      supplierId,
      supplierName: target.name,
      amount,
      method: 'كاش'
    });
    setSuppliers((prevSups) =>
      prevSups.map((s) =>
        s.id === supplierId ? { ...s, balance: Number(res?.balance) || 0 } : s
      )
    );
  };

  // Convert the selected shortages into a real purchase invoice draft: the
  // chosen medicines and their order quantities are carried over. The operator
  // still enters the paper invoice number, batch, expiry and prices; the
  // purchase modal validates each line before saving.
  const handleConvertToPurchase = (targetItems = [], supplierFilter = 'ALL') => {
    const list = Array.isArray(targetItems) ? targetItems : [];
    const items = list.map((it) => {
      const qty = Math.max(
        1,
        parseInt(it.order_quantity, 10) ||
          parseInt(it.suggested_quantity, 10) ||
          parseInt(it.reorder_level, 10) ||
          1
      );
      const priceBox = Number(it.price_box) || 0;
      const spb = Math.max(1, parseInt(it.strips_per_box, 10) || 2);
      const ups = Math.max(1, parseInt(it.units_per_strip, 10) || 10);
      return {
        medicine_id: it.isCustom ? null : it.id || it.medicine_id || null,
        barcode: it.barcode || '',
        trade_name_ar: it.trade_name_ar || it.trade_name || '',
        trade_name: it.trade_name || it.trade_name_ar || '',
        generic_name: it.generic_name || '',
        stock_boxes: Number(it.stock_boxes) || 0,
        stock_strips: Number(it.stock_strips) || 0,
        unit_type: it.unit_type || 'tablets',
        strips_per_box: spb,
        units_per_strip: ups,
        quantity: qty,
        bonus: 0,
        price_box: priceBox,
        discount_pct: 0,
        net_box_price: priceBox,
        total_net: parseFloat((priceBox * qty).toFixed(2)),
        profit_per_box: 0,
        profit_margin_pct: 0,
        batch_no: '',
        expiry: it.expiry || ''
      };
    });

    let supplierId = null;
    if (supplierFilter && supplierFilter !== 'ALL') {
      const match = (suppliers || []).find(
        (s) => s.name === supplierFilter || s.name.includes(supplierFilter) || supplierFilter.includes(s.name)
      );
      supplierId = match ? match.id : null;
    }

    setPendingPurchaseData({ supplierId, items });
    setActiveTab('purchases');
  };

  // Supplier return deduction (reduces supplier debt balance)
  const handleReturnToSupplier = async (supplierName, amount) => {
    const delta = Number(amount) || 0;
    try {
      if (delta > 0) {
        await sqliteService.adjustSupplierBalanceByName(supplierName, -Math.abs(delta));
      }
      // Reload instead of guessing: a purchase-batch return is credited inside
      // closeExpiredPurchaseBatch(), so the UI must read the real balances.
      const fresh = await sqliteService.getSuppliers();
      if (Array.isArray(fresh)) {
        setSuppliers(fresh);
        return;
      }
    } catch (e) {
      console.warn('Failed to persist supplier return balance:', e);
    }
    if (delta > 0) {
      setSuppliers((prevSups) =>
        prevSups.map((s) => {
          if (s.name.includes(supplierName) || supplierName.includes(s.name)) {
            const newBal = Math.max(0, s.balance - delta);
            return { ...s, balance: newBal };
          }
          return s;
        })
      );
    }
  };

  // Deduct stock for expired / disposed medicines
  const handleDeductMedicineStock = (medicineId, boxes) => {
    if (!medicineId) return;
    const amount = Math.abs(Number(boxes) || 0);
    if (!amount) return;
    sqliteService
      .deductMedicineStockAcrossTiers(medicineId, amount)
      .then((res) => {
        if (!res) return;
        setMedicines((prevMeds) =>
          prevMeds.map((m) => (m.id === medicineId ? { ...m, ...res } : m))
        );
      })
      .catch(console.warn);
  };

  // --- STARTUP ACTIVATION GUARD CHECKS ---

  // 1. Loading splash while verifying license
  if (isCheckingLicense) {
    return (
      <>
        {updateBannerNode}
        <div className="h-screen w-screen bg-[#0B1220] flex flex-col items-center justify-center font-cairo select-none text-slate-200">
          <div className="w-14 h-14 rounded-2xl bg-teal-500/20 border border-teal-500/40 flex items-center justify-center text-3xl shadow-glow-teal mb-4 animate-pulse">
            💊
          </div>
          <div className="text-base font-bold text-white mb-1">صيدليتي - نقاط البيع الذكية</div>
          <div className="text-xs text-teal-400 font-medium">جارٍ فحص ترخيص وحماية النظام...</div>
        </div>
      </>
    );
  }

  // 1b. Live Clock Tamper Lock Screen (auto-unlocks once Windows clock returns to original)
  if (liveClockTamper) {
    const fmt = (ms) => {
      try {
        return new Date(ms).toLocaleString('ar-EG', {
          year: 'numeric', month: '2-digit', day: '2-digit',
          hour: '2-digit', minute: '2-digit', second: '2-digit'
        });
      } catch (_) {
        return new Date(ms).toISOString();
      }
    };
    return (
      <>
        {updateBannerNode}
        <div className="h-screen w-screen bg-[#0B1220] flex flex-col items-center justify-center font-cairo select-none text-slate-100 p-4" dir="rtl">
          <div className="max-w-md w-full bg-[#111A2B] border border-rose-500/40 rounded-3xl p-7 text-center space-y-4 shadow-2xl">
            <div className="w-16 h-16 rounded-2xl bg-rose-500/20 text-rose-400 border border-rose-500/40 flex items-center justify-center mx-auto text-3xl">
              ⛔
            </div>
            <h2 className="text-xl font-black text-white">تم تغيير الوقت، لازم ترجع الوقت للأصل</h2>
            <p className="text-xs text-rose-200 leading-relaxed font-semibold">
              تم إيقاف البرنامج مؤقتاً لحماية الفواتير والورديات والتراخيص من تعديل ساعة الجهاز.
              أعد ضبط ساعة الويندوز إلى الوقت الأصلي وسيعمل البرنامج تلقائياً فوراً.
            </p>
            <div className="bg-[#0B1220] border border-[#23324D] rounded-2xl p-3.5 text-xs space-y-2 text-right">
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">الوقت المتوقع الصحيح:</span>
                <span className="font-mono font-bold text-emerald-400" dir="ltr">{fmt(liveClockTamper.expectedWallMs)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-400">وقت الجهاز الحالي:</span>
                <span className="font-mono font-bold text-rose-400" dir="ltr">{fmt(liveClockTamper.currentWallMs)}</span>
              </div>
            </div>
            <div className="text-[11px] text-teal-400 font-bold">
              🔄 جاري مراقبة الساعة تلقائياً — بمجرد إرجاع الوقت للأصل سيُفتح البرنامج...
            </div>
          </div>
        </div>
      </>
    );
  }

  // 2. Strict Full-Screen Activation Screen (Locks the app completely if unlicensed)
  if (!licenseInfo || !licenseInfo.isLicensed || licenseInfo.isExpired) {
    return (
      <>
        {updateBannerNode}
        <ActivationScreen
          machineId={licenseInfo?.machineId || ''}
          initialStatus={licenseInfo?.status || 'UNLICENSED'}
          expiresDate={licenseInfo?.expiresAt || ''}
          onActivationSuccess={async (status) => {
            // Re-read the real persisted license so expiry/days remaining are accurate
            try {
              const fresh = await checkLicenseStatus();
              setLicenseInfo(fresh);
              await refreshSetupState();
            } catch (e) {
              setLicenseInfo((prev) => ({
                ...prev,
                isLicensed: true,
                isTrial: false,
                isExpired: false,
                status
              }));
            }
          }}
          onRevoke={() => {
            setLicenseInfo((prev) => ({
              ...prev,
              isLicensed: false,
              isExpired: true,
              status: 'REVOKED'
            }));
          }}
        />
      </>
    );
  }

  // 3. First-Run Owner Setup Guard (After license activation)
  if (setupState?.needsSetup) {
    return (
      <>
        {updateBannerNode}
        <FirstRunSetupScreen
          onSetupSuccess={async (ownerUser) => {
            await refreshSetupState();
            handleLoginSuccess(ownerUser);
          }}
        />
      </>
    );
  }

  // 4. Missing Owner Account State (setup completed but 0 users remain)
  if (setupState?.setupCompleted && setupState.userCount === 0) {
    return (
      <>
        {updateBannerNode}
        <div className="h-screen w-screen bg-[#0B1220] flex flex-col items-center justify-center font-cairo select-none text-slate-200 p-4" dir="rtl">
          <div className="max-w-md w-full bg-[#111A2B] border border-rose-500/30 rounded-3xl p-6 text-center space-y-4 shadow-2xl">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/20 text-rose-400 border border-rose-500/40 flex items-center justify-center mx-auto text-2xl font-black">
              ⚠️
            </div>
            <h2 className="text-lg font-black text-white">لا يوجد حساب مالك مسجل</h2>
            <p className="text-xs text-slate-400 leading-relaxed">
              تم إعداد النظام مسبقاً ولكن لا توجد أي حسابات مستخدمين حالياً في قاعدة البيانات. لأسباب أمنية لا يمكن إنشاء حساب مالك جديد. يرجى استيراد نسخة احتياطية رسمية لقاعدة البيانات للمتابعة.
            </p>
          </div>
        </div>
      </>
    );
  }

  // 5. User Authentication Login Screen
  if (!currentUser) {
    return (
      <>
        {updateBannerNode}
        {showPasswordRecovery ? (
          <PasswordRecoveryScreen
            initialUsername={recoveryUsername}
            onBack={() => setShowPasswordRecovery(false)}
            onSuccess={(user) => {
              setShowPasswordRecovery(false);
              handleLoginSuccess(user);
            }}
          />
        ) : (
          <LoginScreen
            onLoginSuccess={handleLoginSuccess}
            onForgotPassword={(typedUsername) => {
              setRecoveryUsername(String(typedUsername || ''));
              setShowPasswordRecovery(true);
            }}
          />
        )}
      </>
    );
  }

  // 5b. Mandatory Password Change Gate (enforces must_change_password flag from SQLite)
  if (currentUser.must_change_password === true || Number(currentUser.must_change_password) === 1) {
    return (
      <>
        {updateBannerNode}
        <ForcePasswordChangeScreen
          currentUser={currentUser}
          onPasswordChanged={() => {
            const updatedUser = { ...currentUser, must_change_password: 0 };
            setCurrentUser(updatedUser);
            try {
              sqliteService.setCurrentUser(updatedUser);
              localStorage.setItem('PHARMACY_CURRENT_USER', JSON.stringify(updatedUser));
            } catch (e) {}
          }}
        />
      </>
    );
  }

  

  // 5c. Mandatory Pharmacy Identity Gate (before any sale, for owners/managers
  // who upgraded from a version that shipped placeholder receipt data).
  if (identityMissing === true) {
    return (
      <>
        {updateBannerNode}
        <PharmacyIdentityGate
          currentUser={currentUser}
          canEdit={canManageSettings}
          onSaved={(nextSettings) => {
            setPharmacyName(String(nextSettings?.pharmacyName || '').trim());
            setIdentityMissing(false);
          }}
          onLogout={handleLogout}
        />
      </>
    );
  }

  // 4. Master Shell & Workspace
  return (
    <div className="h-screen w-screen flex flex-col bg-[#0B1220] text-slate-100 overflow-hidden font-cairo">
      {updateBannerNode}
      {/* Top Header Bar with Live License Status Badge */}
      <TopHeader
        pharmacyName={pharmacyName}
        shiftNumber={currentShift?.shift_number || 1}
        isShiftOpen={!!currentShift}
        licenseInfo={licenseInfo}
        onOpenActivation={canManageSettings ? handleOpenLicenseSettings : null}
      />

      {/* Main Workspace with Sidebar on Right (RTL) */}
      <div className="flex-1 flex flex-row overflow-hidden relative">
        {/* Right Sidebar */}
        <Sidebar
          activeTab={activeTab}
          onSelectTab={handleSelectTab}
          currentUser={currentUser}
          onLogout={handleLogout}
        />

        {/* Center Main Content Area */}
        <main className="flex-1 flex flex-col overflow-hidden bg-[#0B1220] relative">
          <ErrorBoundary>
          {activeTab === 'pos' ? (
            <POSView
              currentUser={currentUser}
              medicines={medicines}
              onUpdateMedicines={setMedicines}
              currentShift={currentShift}
              isShiftOpen={!!currentShift}
              pharmacyName={pharmacyName}
              onOpenShiftModal={() => setShowOpenShiftModal(true)}
              onSaleCompleted={async (soldIds) => {
                try {
                  // Refresh only the medicines that were actually sold. Reloading
                  // the whole 70k catalogue after every invoice made the cashier
                  // wait several seconds per sale. Shortage alerts are not shown
                  // on the dashboard — they stay inside the shortages screen.
                  const freshShift = await sqliteService.getCurrentShift();
                  if (freshShift) setCurrentShift(freshShift);
                } catch (e) {}
              }}
            />
          ) : activeTab === 'returns' && canRefund ? (
            <ReturnsView
              currentUser={currentUser}
              currentShift={currentShift}
              onExit={() => setActiveTab('pos')}
              onRefundCompleted={async (soldIds) => {
                try {
                  const freshShift = await sqliteService.getCurrentShift();
                  if (freshShift) setCurrentShift(freshShift);
                } catch (e) {}
              }}
            />
          ) : activeTab === 'stocktake' && canManageStock ? (
            <StockTakeView
              currentUser={currentUser}
              onExit={() => setActiveTab('products')}
              onCompleted={() => setActiveTab('stocktake')}
            />
          ) : activeTab === 'products' && canManageStock ? (
            <ProductsView
              currentUser={currentUser}
              medicines={medicines}
              onSaveMedicine={handleSaveMedicine}
              onDeleteMedicine={handleDeleteMedicine}
            />
          ) : activeTab === 'purchases' && canManageStock ? (
            <PurchasesView
              purchases={purchases}
              suppliers={suppliers}
              medicines={medicines}
              onSavePurchase={handleSavePurchase}
              onSaveMedicine={handleSaveMedicine}
              onPaySupplier={handlePaySupplier}
              initialPurchaseData={pendingPurchaseData}
              onClearInitialPurchaseData={() => setPendingPurchaseData(null)}
            />
          ) : activeTab === 'shortages' && canManageStock ? (
            <ShortagesView
              medicines={medicines}
              suppliers={suppliers}
              onConvertToPurchase={handleConvertToPurchase}
            />
          ) : activeTab === 'expiry' && canManageStock ? (
            <ExpiryView
              currentUser={currentUser}
              suppliers={suppliers}
              onReturnToSupplier={handleReturnToSupplier}
              onDeductMedicineStock={handleDeductMedicineStock}
            />
          ) : activeTab === 'customers' && canCloseShift ? (
            <CustomersView />
          ) : activeTab === 'accounts' && canViewReports ? (
            <AccountsView currentUser={currentUser} />
          ) : activeTab === 'shifts' && canCloseShift ? (
            <ShiftsView
              currentShift={currentShift}
              currentUser={currentUser}
              onUpdateCurrentShift={setCurrentShift}
            />
          ) : activeTab === 'reports' && canViewReports ? (
            <ReportsView currentUser={currentUser} />
          ) : activeTab === 'audit' && canViewAuditLog ? (
            <AuditLogView currentUser={currentUser} />
          ) : activeTab === 'settings' && canManageSettings ? (
            <SettingsView
              currentUser={currentUser}
              initialTab={settingsInitialTab}
              onUpdatePharmacyName={setPharmacyName}
              onRevokeDevice={() => {
                setCurrentUser(null);
                setLicenseInfo((prev) => ({
                  ...prev,
                  isLicensed: false,
                  isExpired: true,
                  status: 'REVOKED'
                }));
              }}
            />
          ) : (
            <PlaceholderView activeTabId={activeTab} />
          )}
        </ErrorBoundary>
        </main>
      </div>

      {/* Global Open Shift Modal triggered from POS or Header */}
      {showOpenShiftModal && (
        <OpenShiftModal
          isOpen={true}
          currentUser={currentUser}
          onClose={() => setShowOpenShiftModal(false)}
          onOpenShift={handleOpenShift}
        />
      )}

      {/* Global non-blocking confirmation host (replaces window.confirm) */}
      <ConfirmHost />
    </div>
  );
}
