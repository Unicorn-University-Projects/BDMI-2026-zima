import React from 'react';
import { Link } from 'react-router-dom';

import Icon from '../Icons';
import ReviewCard from './ReviewCard';
import { useCurrentUser } from '../../providers/CurrentUserProvider';
import { shortAthleteName } from '../../utils/rating';

// ==========================================
// HODNOCENÍ ODESLÁNO (US-07)
// ==========================================
//
// Poděkování ukazuje rovnou i odeslané hodnocení tak, jak ho uvidí
// ostatní – kartu plní z toho, co vrátil backend, ne z rozepsaného
// formuláře, takže sedí s uloženým stavem.

export default function RatingDone({ rating }) {
  const { user, initials } = useCurrentUser();

  return (
    <div className="rating-done">
      <span className="reservation-done-check" aria-hidden="true">
        <Icon name="check" size={40} />
      </span>

      <div className="rating-done-heading">
        <h1>Díky za hodnocení!</h1>
        <p className="rating-done-note">
          Hodnocení se už zobrazuje na detailu kurtu a započítalo se do průměru.
        </p>
      </div>

      <ReviewCard
        name={shortAthleteName(user)}
        initials={initials}
        stars={rating.stars}
        date={rating.date}
        comment={rating.comment}
        isNew
      />

      <div className="rating-done-actions">
        <Link className="ps-btn ps-btn-primary" to={`/sportoviste/${rating.sportsGroundId}`}>
          Zobrazit detail kurtu
        </Link>
        <Link className="ps-btn ps-btn-outline" to="/moje-rezervace?zobrazeni=historie">
          Zpět do historie
        </Link>
      </div>
    </div>
  );
}
