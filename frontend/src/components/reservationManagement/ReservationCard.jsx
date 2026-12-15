import React, { useState } from 'react';
import { Link } from 'react-router-dom';

import Icon from '../Icons';
import StateChip from './StateChip';
import { formatTimeRanges } from '../../utils/reservation';
import { formatPrice } from '../../utils/slotDates';
import { athleteInitials, athleteName, dayShortLabel } from '../../utils/reservationManagement';

// ==========================================
// KARTA REZERVACE V SEZNAMU
// ==========================================
//
// Celá karta vede na detail (odkaz na jméno se roztáhne přes kartu).
// „Poznámka“ rozbalí poznámku sportovce rovnou v seznamu.

export default function ReservationCard({ reservation, to, chipState }) {
  const [noteOpen, setNoteOpen] = useState(false);

  const state = chipState ?? reservation.state;
  const showReason = reservation.state === 'cancelled' && reservation.rejectionReason;

  return (
    <article className="rm-card rm-res-card">
      <div className="rm-res-top">
        <span className="rm-avatar" aria-hidden="true">{athleteInitials(reservation)}</span>
        <h3>
          <Link to={to} className="rm-res-link">{athleteName(reservation)}</Link>
        </h3>
        <StateChip state={state} />
      </div>

      <div className="rm-res-ground">
        <span>
          {reservation.sportsGroundName}
          {showReason ? ` · Důvod: ${reservation.rejectionReason}` : ''}
        </span>

        {reservation.note && (
          <button
            type="button"
            className="rm-note-toggle"
            aria-expanded={noteOpen}
            onClick={() => setNoteOpen(open => !open)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20.5l1.4-4.6A8 8 0 1 1 21 12Z" />
            </svg>
            Poznámka
          </button>
        )}
      </div>

      {noteOpen && <p className="rm-res-note">{reservation.note}</p>}

      <ul className="rm-res-meta">
        <li><Icon name="calendar" size={16} />{dayShortLabel(reservation.date).replace(/^./, c => c.toUpperCase())}</li>
        <li>
          <Icon name="clock" size={16} />
          {formatTimeRanges(reservation.startTimeList, reservation.startTime) ||
            `${reservation.startTime}–${reservation.endTime}`}
        </li>
        <li><Icon name="tag" size={16} />{formatPrice(reservation.price)}</li>
      </ul>
    </article>
  );
}
