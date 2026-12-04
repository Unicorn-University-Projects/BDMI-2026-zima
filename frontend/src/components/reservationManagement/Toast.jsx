import React, { useEffect } from 'react';

// ==========================================
// HLÁŠKA PO AKCI (tmavý pruh vpravo nahoře)
// ==========================================
//
// Zmizí sama po pár sekundách, jde i zavřít kliknutím.

export default function Toast({ message, onClose, duration = 6000 }) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = setTimeout(onClose, duration);
    return () => clearTimeout(timer);
  }, [message, onClose, duration]);

  if (!message) return null;

  return (
    <div className="rm-toast" role="status" onClick={onClose}>
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="3" width="18" height="18" rx="4" />
        <path d="m8 12.5 3 3 5-6" />
      </svg>
      <span>{message}</span>
    </div>
  );
}
