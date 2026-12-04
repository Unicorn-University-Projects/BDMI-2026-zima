import React from 'react';

import { buildDayTimeline, dayShortLabel } from '../../utils/reservationManagement';

// ==========================================
// ČASOVÁ OSA SPORTOVIŠTĚ V DETAILU REZERVACE
// ==========================================
//
// Ukazuje, co se ten den děje na sportovišti: cizí rezervace, tato
// rezervace a volné hodiny. Provozovatel tak vidí, co potvrzením obsadí.

function rowText(row, state) {
  if (row.kind === 'busy') return 'Obsazeno';
  if (row.kind === 'free') return 'Volno';

  if (state === 'confirmed') return 'Tato rezervace · potvrzená';
  if (state === 'completed') return 'Tato rezervace · proběhla';
  return 'Tato rezervace';
}

export default function DayTimeline({ sportsGround, date, reservations, reservation }) {
  const rows = buildDayTimeline(sportsGround, date, reservations, reservation.id);
  if (rows.length === 0) return null;

  return (
    <section className="rm-card rm-timeline" aria-label="Sportoviště v tento den">
      <h2>
        {sportsGround.name} · {dayShortLabel(date)}
      </h2>

      <ul>
        {rows.map(row => (
          <li
            key={`${row.kind}-${row.from}`}
            className={`rm-timeline-row ${row.kind}${row.kind === 'current' ? ` ${reservation.state}` : ''}`}
          >
            <span>{row.label}</span>
            <span>{rowText(row, reservation.state)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
