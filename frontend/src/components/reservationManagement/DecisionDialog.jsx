import React, { useEffect, useRef, useState } from 'react';

import Icon from '../Icons';
import { formatPrice } from '../../utils/slotDates';
import { athleteName, dayShortLabel } from '../../utils/reservationManagement';

// ==========================================
// DIALOG: ZAMÍTNOUT NEBO ZRUŠIT REZERVACI
// ==========================================
//
// Obě akce vyžadují důvod (1–200 znaků), který uvidí sportovec. Dialog
// se liší jen texty a ikonou, proto je jedna komponenta s parametrem kind.

const MAX_LENGTH = 200;

const TEXTS = {
  reject: {
    title: 'Zamítnout rezervaci?',
    label: 'Důvod zamítnutí',
    hint: 'Důvod uvidí sportovec v historii rezervací.',
    submit: 'Zamítnout rezervaci',
    icon: 'close'
  },
  cancel: {
    title: 'Zrušit potvrzenou rezervaci?',
    label: 'Důvod zrušení',
    hint: (reservation) =>
      `${reservation.athleteFirstName || 'Sportovec'} dostane e-mail s důvodem a uvidí ho v historii.`,
    submit: 'Zrušit rezervaci',
    icon: 'trash'
  }
};

export default function DecisionDialog({ kind, reservation, onSubmit, onClose }) {
  const texts = TEXTS[kind];
  const textareaRef = useRef(null);

  const [reason, setReason] = useState('');
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const trimmed = reason.trim();
  const fieldError = touched && trimmed.length === 0 ? 'Napiš důvod, je povinný.' : '';

  useEffect(() => {
    textareaRef.current?.focus();
  }, []);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !busy) onClose();
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [busy, onClose]);

  async function handleSubmit(event) {
    event.preventDefault();
    setTouched(true);
    setError('');
    if (trimmed.length === 0) return;

    setBusy(true);
    try {
      await onSubmit(trimmed);
    } catch (e) {
      setError(e.message || 'Akci se nepodařilo provést.');
      setBusy(false);
    }
  }

  const hint = typeof texts.hint === 'function' ? texts.hint(reservation) : texts.hint;

  return (
    <div
      className="rm-scrim"
      role="presentation"
      onClick={event => {
        if (event.target === event.currentTarget && !busy) onClose();
      }}
    >
      <form
        className="rm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rm-dialog-title"
        onSubmit={handleSubmit}
        noValidate
      >
        <span className="rm-dialog-icon" aria-hidden="true">
          <Icon name={texts.icon} size={24} />
        </span>

        <h2 id="rm-dialog-title">{texts.title}</h2>

        <div className="rm-dialog-summary">
          <strong>
            {athleteName(reservation)} · {reservation.sportsGroundName}
          </strong>
          <span>
            {dayShortLabel(reservation.date).replace(/^./, c => c.toUpperCase())} · {reservation.startTime}–
            {reservation.endTime} · {formatPrice(reservation.price)}
          </span>
        </div>

        <label className="rm-dialog-label" htmlFor="rm-reason">
          {texts.label} <span aria-hidden="true">*</span>
        </label>

        <div className={`rm-textarea${fieldError ? ' invalid' : ''}`}>
          <textarea
            id="rm-reason"
            ref={textareaRef}
            value={reason}
            maxLength={MAX_LENGTH}
            rows={4}
            aria-invalid={Boolean(fieldError)}
            aria-describedby="rm-reason-hint"
            onChange={event => setReason(event.target.value)}
            onBlur={() => setTouched(true)}
          />
          <span className="rm-counter">
            {reason.length}/{MAX_LENGTH}
          </span>
        </div>

        {fieldError ? (
          <p className="rm-field-error" id="rm-reason-hint">{fieldError}</p>
        ) : (
          <p className="rm-hint" id="rm-reason-hint">{hint}</p>
        )}

        {error && (
          <div className="rm-alert" role="alert">
            {error}
          </div>
        )}

        <div className="rm-dialog-actions">
          <button type="button" className="rm-btn rm-btn-outline" onClick={onClose} disabled={busy}>
            Zpět
          </button>
          <button type="submit" className="rm-btn rm-btn-danger" disabled={busy}>
            {busy ? 'Ukládám…' : texts.submit}
          </button>
        </div>
      </form>
    </div>
  );
}
