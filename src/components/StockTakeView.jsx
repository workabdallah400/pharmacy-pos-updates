import React from 'react';
import { StockTakeModal } from './StockTakeModal';

/**
 * Standalone stock-take screen (جرد المخزون) — the same audited workflow the
 * modal used to open from the products screen, promoted to its own page so it
 * can live in the main menu as a first-class operation.
 */
export function StockTakeView({ currentUser, onExit, onCompleted }) {
  return (
    <StockTakeModal
      isOpen
      currentUser={currentUser}
      onClose={() => {
        if (typeof onExit === 'function') onExit();
      }}
      onComplete={() => {
        if (typeof onCompleted === 'function') onCompleted();
      }}
    />
  );
}

export default StockTakeView;
