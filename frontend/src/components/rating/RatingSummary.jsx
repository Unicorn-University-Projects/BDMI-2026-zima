import React from 'react';

import Icon from '../Icons';
import { formatAverage, ratingCountLabel } from '../../utils/rating';

// ==========================================
// SOUHRN HODNOCENÍ SPORTOVIŠTĚ (US-07)
// ==========================================
//
// Průměr a počet chodí z backendu, rozložení hvězdiček se dopočítává
// z načtených hodnocení – review service ho neposílá.
//
// Pruh je dlouhý podle podílu na celku, ne podle nejčastější hodnoty:
// v návrhu má 13 z 19 pětihvězdičkových zhruba dvě třetiny šířky.

const STARS = [5, 4, 3, 2, 1];
const PREVIEW_STARS = [1, 2, 3, 4, 5];

export default function RatingSummary({ average, count, distribution, sportsGroundName }) {
  return (
    <section className="rating-summary" aria-label="Souhrn hodnocení">
      <div className="rating-summary-score">
        <p className="rating-summary-average">{formatAverage(average)}</p>
        <div className="rating-summary-meta">
          <span className="rating-summary-stars" aria-hidden="true">
            {PREVIEW_STARS.map(star => (
              <Icon
                key={star}
                name="star"
                size={20}
                // Zaokrouhlení nahoru od poloviny, ať 4,6 ukáže pět hvězdiček.
                fill={Math.round(average ?? 0) >= star ? 'currentColor' : 'none'}
              />
            ))}
          </span>
          <span className="rating-summary-count">({count})</span>
        </div>
      </div>

      <p className="rating-summary-note">
        {ratingCountLabel(count)}
        {sportsGroundName ? ` · ${sportsGroundName}` : ''}
      </p>

      <div className="rating-summary-distribution">
        {STARS.map(star => {
          const value = distribution[star] ?? 0;
          const share = count > 0 ? (value / count) * 100 : 0;

          return (
            <div className="rating-summary-row" key={star}>
              <span className="rating-summary-label">{star} ★</span>
              <span className="rating-summary-bar">
                <span className="rating-summary-bar-fill" style={{ width: `${share}%` }} />
              </span>
              <span className="rating-summary-value">{value}</span>
            </div>
          );
        })}
      </div>
    </section>
  );
}
