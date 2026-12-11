import React from 'react';
import { Link } from 'react-router-dom';

import RatingBadge from './RatingBadge';
import ReviewCard from './ReviewCard';

// ==========================================
// HODNOCENÍ NA DETAILU SPORTOVIŠTĚ (US-07)
// ==========================================
//
// Ukázka dvou nejnovějších hodnocení s odkazem na celý výpis. Data si
// nenačítá, dostává je z useSportsGroundRatings – stejná odpověď totiž
// plní i štítek s průměrem u názvu sportoviště.
//
// Hodnocení chodí seřazená od nejnovějšího (rating-dao: ORDER BY
// createdAt DESC), takže stačí vzít první dvě.

const PREVIEW_COUNT = 2;

export default function SportsGroundReviews({ sportsGroundId, ratings }) {
  // Dokud nic nevíme nebo není co ukázat, sekce se nevykreslí.
  if (!ratings || ratings.ratingCount === 0) return null;

  return (
    <section className="sgd-reviews" aria-labelledby="sgd-reviews-title">
      <div className="sgd-reviews-head">
        <h2 id="sgd-reviews-title">Hodnocení sportovců</h2>
        <RatingBadge
          average={ratings.averageRating}
          count={ratings.ratingCount}
          countLabel={`(${ratings.ratingCount})`}
        />
      </div>

      {ratings.itemList.slice(0, PREVIEW_COUNT).map(item => (
        <ReviewCard key={item.id} stars={item.stars} comment={item.comment} compact />
      ))}

      <Link className="sgd-reviews-all" to={`/sportoviste/${sportsGroundId}/hodnoceni`}>
        Zobrazit všechna hodnocení
      </Link>
    </section>
  );
}
