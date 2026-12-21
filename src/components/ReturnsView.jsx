import React from 'react';
import { ReturnInvoiceModal } from './ReturnInvoiceModal';

/**
 * Standalone customer returns / exchange screen (مرتجعات واستبدال العملاء).
 * Reuses the audited refund workflow (partial returns, refund reason, shift
 * cash impact) but exposes it as its own menu entry instead of hiding it
 * inside the sales reports modal.
 */
export function ReturnsView({ currentUser, currentShift, onExit, onRefundCompleted }) {
  return (
    <ReturnInvoiceModal
      isOpen
      currentUser={currentUser}
      currentShift={currentShift}
      onClose={() => {
        if (typeof onExit === 'function') onExit();
      }}
      onRefundCompleted={onRefundCompleted}
    />
  );
}

export default ReturnsView;
