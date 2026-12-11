import React from 'react';

import Icon from '../Icons';
import { formatAverage } from '../../utils/rating';

// ==========================================
// PRŮMĚRNÉ HODNOCENÍ – MALÝ ŠTÍTEK (US-07)
// ==========================================
//
// Varianta S z návrhu: hvězdička, průměr a počet. Používá se v hlavičce
// detailu sportoviště („4,2 · 12 hodnocení“) i nad výpisem hodnocení,
// kde je počet v závorce. Liší se jen text počtu, proto ho bere zvenčí.
//
// Bez hodnocení se štítek nevykresluje vůbec – prázdná hvězdička by
// vypadala jako nejhorší známka.

export default function RatingBadge({ average, count, countLabel }) {
  if (average == null || !count) return null;

  return (
    <span className="rating-badge">
      <Icon name="star" size={16} fill="currentColor" />
      <span className="rating-badge-score">{formatAverage(average)}</span>
      <span className="rating-badge-count">{countLabel}</span>
    </span>
  );
}
