import React from 'react';

import Icon from '../Icons';

// ==========================================
// ZADÁNÍ HODNOCENÍ 1–5 (US-07)
// ==========================================
//
// Hvězdičky jsou doopravdy radiopřepínače, jen skryté pod obrázkem.
// Klávesnice tak dostane šipky mezi možnostmi a čtečka jednu skupinu
// s pěti volbami zadarmo, aniž by se změnil vzhled.
//
// Popis pod hvězdičkami slovně potvrzuje výběr – dokud se nevybere,
// vyzývá k výběru; po neúspěšném odeslání se mění na chybu.

const STAR_LABELS = {
  1: 'Špatné',
  2: 'Slabé',
  3: 'Průměrné',
  4: 'Velmi dobré',
  5: 'Výborné'
};

const STARS = [1, 2, 3, 4, 5];

function hint(value, invalid) {
  if (invalid) return 'Vyber počet hvězdiček od 1 do 5.';
  if (!value) return 'Vyber počet hvězdiček';
  return `${value} z 5 · ${STAR_LABELS[value]}`;
}

export default function RatingInput({ value, onChange, invalid = false, hintId }) {
  return (
    <div
      className={`rating-input${value ? ' rating-input-chosen' : ''}${invalid ? ' rating-input-invalid' : ''}`}
    >
      <div className="rating-stars">
        {STARS.map(star => (
          <label key={star} className="rating-star">
            <input
              type="radio"
              name="rating-stars"
              value={star}
              checked={value === star}
              aria-label={`${star} z 5 · ${STAR_LABELS[star]}`}
              aria-describedby={hintId}
              onChange={() => onChange(star)}
            />
            <Icon
              name="star"
              size={36}
              // Vyplněné jsou hvězdičky až po tu vybranou, zbytek zůstane obrys.
              fill={value >= star ? 'currentColor' : 'none'}
            />
          </label>
        ))}
      </div>

      <p id={hintId} className="rating-hint" role={invalid ? 'alert' : undefined}>
        {hint(value, invalid)}
      </p>
    </div>
  );
}
