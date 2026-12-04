import React from 'react';

import { STATE_LABELS } from '../../utils/reservationManagement';

// ==========================================
// ODZNAK STAVU REZERVACE
// ==========================================
//
// Barvy mají předponu rm-tone-, protože obecné třídy .warning a .success
// už ve style.css existují a změnily by celý vzhled odznaku.
//
// `rejected` backend nezná (zamítnutá i zrušená rezervace jsou „cancelled“),
// zamítnutá se proto ukazuje jen těsně po zamítnutí v přehledu.

const TONES = {
  created: 'warning',
  confirmed: 'success',
  cancelled: 'neutral',
  rejected: 'danger',
  completed: 'neutral'
};

export default function StateChip({ state }) {
  return (
    <span className={`rm-chip rm-tone-${TONES[state] ?? 'neutral'}`}>
      <span className="rm-chip-dot" aria-hidden="true" />
      {STATE_LABELS[state] ?? state}
    </span>
  );
}
