import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

import AthleteTopBar from '../../components/athlete/AthleteTopBar';
import BackLink from '../../components/common/BackLink';
import Icon from '../../components/Icons';
import RatingSummary from '../../components/rating/RatingSummary';
import ReviewCard from '../../components/rating/ReviewCard';
import { listRatingsBySportsGround, ratingDistribution } from '../../calls/ratings';
import { getSportsGround } from '../../calls/venues';
import CurrentUserProvider, { useCurrentUser } from '../../providers/CurrentUserProvider';
import { shortAthleteName } from '../../utils/rating';
import '../../styles/search.css';
import '../../styles/rating.css';

// ==========================================
// HODNOCENÍ SPORTOVCŮ (US-07)
// ==========================================
//
// Výpis hodnocení jednoho sportoviště: vlevo průměr s rozložením
// hvězdiček, vpravo jednotlivá hodnocení. Chodí se sem z detailu
// sportoviště, proto odkaz zpět nese jeho název.
//
// POZOR – jména: review service vrací u hodnocení jen athleteId, ne
// jméno sportovce (rating-dao.js, SELECT_RATING). Vlastní hodnocení
// se proto podepíše podle přihlášeného uživatele a cizí zůstanou jako
// „Sportovec“. Až backend jméno doplní, stačí ho tady vzít z položky.

function RatingsContent() {
  const { sportsGroundId } = useParams();
  const { user, initials } = useCurrentUser();

  const [data, setData] = useState(null);
  const [sportsGround, setSportsGround] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();

    Promise.all([
      listRatingsBySportsGround(sportsGroundId, controller.signal),
      // Název sportoviště je jen ozdoba odkazu zpět a popisku, kvůli
      // němu nemá smysl shodit celou obrazovku.
      getSportsGround(sportsGroundId).catch(() => null)
    ])
      .then(([ratings, ground]) => {
        setData(ratings);
        setSportsGround(ground);
        setError('');
      })
      .catch(e => {
        if (e.name === 'AbortError') return;
        setError(e.message || 'Hodnocení se nepodařilo načíst.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [sportsGroundId]);

  if (loading) {
    return <p className="search-message" role="status">Načítám hodnocení…</p>;
  }

  if (error) {
    return <div className="search-message" role="alert"><p>{error}</p></div>;
  }

  const name = sportsGround?.name ?? 'Sportoviště';

  return (
    <>
      <BackLink to={`/sportoviste/${sportsGroundId}`} className="rating-back">
        <Icon name="arrow" size={18} />
        {name}
      </BackLink>

      <h1 className="rating-title">Hodnocení sportovců</h1>

      {data.ratingCount === 0 ? (
        <div className="search-message">
          <Icon name="star" size={28} />
          <p>Tohle sportoviště zatím nikdo neohodnotil.</p>
        </div>
      ) : (
        <div className="rating-columns">
          <RatingSummary
            average={data.averageRating}
            count={data.ratingCount}
            distribution={ratingDistribution(data.itemList)}
            sportsGroundName={name}
          />

          <div className="rating-list">
            {data.itemList.map(item => {
              const mine = Boolean(item.isMine) || Boolean(user?.id && item.athleteId === user.id);

              return (
                <ReviewCard
                  key={item.id}
                  name={mine ? shortAthleteName(user) : 'Sportovec'}
                  initials={mine ? initials : ''}
                  stars={item.stars}
                  date={item.date}
                  comment={item.comment}
                  isNew={Boolean(mine)}
                />
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

export default function SportsGroundRatings() {
  return (
    <CurrentUserProvider>
      <div className="search-page">
        <AthleteTopBar active="hledat" />
        <main className="search-content rating-page rating-page-wide">
          <RatingsContent />
        </main>
      </div>
    </CurrentUserProvider>
  );
}
