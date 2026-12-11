import React from 'react';

import Icon from '../Icons';
import { fromIsoDate } from '../../utils/searchParams';

// ==========================================
// KARTA HODNOCENÍ (US-07)
// ==========================================
//
// Jedna karta pro poděkování po odeslání i pro výpis hodnocení
// sportoviště – v návrhu je to taky jedna komponenta.
//
// Jméno hodnotícího umí doplnit jen vlastní hodnocení: review service
// vrací u hodnocení athleteId, ale ne jméno. U cizích proto zůstává
// zástupné označení (podrobnosti v komentáři u RatingList).

const STARS = [1, 2, 3, 4, 5];

// „21. 10. 2026“ – na kartě je datum bez názvu dne.
function formatCardDate(value) {
  const date = fromIsoDate(value);
  if (!date) return '';
  return `${date.getDate()}. ${date.getMonth() + 1}. ${date.getFullYear()}`;
}

function Stars({ stars }) {
  return (
    <span className="rating-review-stars" aria-label={`${stars} z 5 hvězdiček`}>
      {STARS.map(star => (
        <Icon key={star} name="star" size={14} fill={stars >= star ? 'currentColor' : 'none'} />
      ))}
    </span>
  );
}

export default function ReviewCard({ name, initials, stars, date, comment, isNew = false, compact = false }) {
  // Ukázka na detailu sportoviště je bez jména i data – jen hvězdičky
  // a text, ať nepřebíjí výběr termínu vedle.
  if (compact) {
    return (
      <article className="rating-review-card">
        <Stars stars={stars} />
        {comment && <p className="rating-review-comment">{comment}</p>}
      </article>
    );
  }

  return (
    <article className="rating-review-card">
      <header className="rating-review-head">
        <span className="rating-review-avatar" aria-hidden="true">
          {initials || <Icon name="user" size={16} />}
        </span>

        <div className="rating-review-who">
          <p className="rating-review-name">{name}</p>
          <p className="rating-review-meta">
            <Stars stars={stars} />
            {` · ${formatCardDate(date)}`}
          </p>
        </div>

        {isNew && <span className="rating-review-badge">Nové</span>}
      </header>

      {comment && <p className="rating-review-comment">{comment}</p>}
    </article>
  );
}
