import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { getElectronBridge } from './utils/electronBridge';
import './index.css';

// Global Clean Slate Zero: Clears all previous test/mock data from browser localStorage
try {
  const PURGE_TOKEN = 'PHARMACY_CLEAN_SLATE_ZERO_V6';
  if (localStorage.getItem(PURGE_TOKEN) !== 'YES') {
    const keepKeys = [
      // License & hardware identity — must survive app updates
      'PHARMACY_LICENSE_DATA',
      'PHARMACY_MACHINE_ID',
      'PHARMACY_SYS_CLOCK_TIMESTAMP',
      'PHARMACY_POS_DEVICE_MACHINE_ID',
      'PHARMACY_POS_MASTER_LICENSE_PROD',
      'PHARMACY_POS_LAST_SEEN_TIME_KEY',
      // Real operational data (never wipe on update)
      'PHARMACY_SETTINGS',
      'PHARMACY_APP_THEME_MODE_V2',
      'PHARMACY_APP_FONT_SIZE',
      'PHARMACY_ACTIVE_SHIFT',
      'PHARMACY_ACTIVE_CART',
      'PHARMACY_SHIFTS_HISTORY',
      'PHARMACY_SUPPLIERS_LIST',
      'PHARMACY_PURCHASES_LIST',
      'PHARMACY_PARKED_BILLS'
    ];
    const toRemove = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && !keepKeys.includes(k)) {
        toRemove.push(k);
      }
    }
    toRemove.forEach((k) => localStorage.removeItem(k));
    localStorage.setItem(PURGE_TOKEN, 'YES');
    console.log('✨ Clean slate zero: Purged all legacy test/mock data from browser storage.');
  }
} catch (e) {}

// Apply the saved theme + zoom before the first render so the login screen
// does not flash dark / at the wrong scale on every launch.
try {
  // The theme hook stores this under `..._V2`; the old `_V1` key made the first
  // screens (activation / setup / login) stay dark until the header mounted.
  const savedTheme = localStorage.getItem('PHARMACY_APP_THEME_MODE_V2') || 'light';
  const root = document.documentElement;
  if (savedTheme === 'dark') {
    root.classList.remove('theme-light');
    root.classList.add('dark');
  } else {
    root.classList.add('theme-light');
  }
  root.setAttribute('data-theme', savedTheme === 'dark' ? 'dark' : 'light');

  const savedSize = localStorage.getItem('PHARMACY_APP_FONT_SIZE') || 'md';
  const factor = { sm: 0.9, md: 1, lg: 1.1, xl: 1.2 }[savedSize] || 1;
  const bridge = getElectronBridge();
  if (bridge && typeof bridge.setZoomFactor === 'function') {
    bridge.setZoomFactor(factor);
  } else {
    document.documentElement.style.zoom = factor === 1 ? '' : String(factor);
  }
} catch (e) {}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </React.StrictMode>
);
