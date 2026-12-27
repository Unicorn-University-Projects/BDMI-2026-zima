import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';

import AthleteTopBar from '../../components/athlete/AthleteTopBar';
import BackLink from '../../components/common/BackLink';
import Icon from '../../components/Icons';
import RatingInput from '../../components/rating/RatingInput';
import RatingDone from '../../components/rating/RatingDone';
import { COMMENT_MAX_LENGTH, createRating, mapRatingsByReservation } from '../../calls/ratings';
import { listMyReservations } from '../../calls/reservations';
import CurrentUserProvider from '../../providers/CurrentUserProvider';
import { formatTimeRanges } from '../../utils/reservation';
import { formatShortDate } from '../../utils/searchParams';
import '../../styles/search.css';
// Komentář je tatáž komponenta „Textarea“ z návrhu jako poznámka
// u rezervace (112 px, počítadlo vpravo dole), proto její styly jen
// přebíráme místo třetí kopie těch samých hodnot.
import '../../styles/reservation.css';
import '../../styles/rating.css';

// ==========================================
// OHODNOTIT SPORTOVIŠTĚ (US-07)
// ==========================================
//
// Hodnotí se konkrétní proběhlá rezervace, proto se sem chodí z historie
// rezervací a v adrese je její id.
//
// Rezervaci dohledáváme ve vlastním seznamu místo samostatného volání:
// listMine vrací i název sportoviště a areálu, které potřebuje hlavička,
// a hlídání „je moje“ tím padá na backend, kam patří.

const HISTORY_PATH = '/moje-rezervace?zobrazeni=historie';
const HINT_ID = 'rating-stars-hint';
const HELPER_ID = 'rating-comment-helper';

function RateReservationContent() {
  const { reservationId } = useParams();

  const [reservation, setReservation] = useState(null);
  // Na formulář se dá přijít i odkazem, proto se hned při načtení ptáme,
  // jestli hodnocení už neexistuje. Backend druhé odeslání odmítne tak jako
  // tak, ale uživatel to nemá zjistit až po vyplnění.
  const [alreadyRated, setAlreadyRated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');

  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState('');
  const [invalid, setInvalid] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState('');
  // Po odeslání zůstáváme na téže adrese a jen vyměníme obsah za
  // poděkování – návrh to má jako stav obrazovky, ne jako další cestu.
  const [sent, setSent] = useState(null);

  useEffect(() => {
    const controller = new AbortController();

    Promise.all([
      listMyReservations(controller.signal),
      // Dokud hodnocení nejde ověřit, formulář se nenabídne – jinak by ho
      // sportovec vyplnil zbytečně a review služba odeslání odmítla.
      mapRatingsByReservation([reservationId], controller.signal).catch(e => {
        if (e.name === 'AbortError') throw e;
        throw new Error('Hodnocení se teď nepodařilo ověřit. Zkus to prosím později.');
      })
    ])
      .then(([itemList, found]) => {
        setReservation(itemList.find(item => item.id === reservationId) ?? null);
        setAlreadyRated(found.has(reservationId));
        setLoadError('');
      })
      .catch(e => {
        if (e.name === 'AbortError') return;
        setLoadError(e.message || 'Rezervaci se nepodařilo načíst.');
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [reservationId]);

  async function handleSubmit(event) {
    event.preventDefault();

    // Hvězdičky jsou povinné. Bez nich se neodesílá a pole se označí,
    // ať uživatel nenarazí až na chybu z backendu.
    if (!stars) {
      setInvalid(true);
      return;
    }

    setSending(true);
    setSendError('');
    try {
      const { rating } = await createRating({ reservationId, stars, comment });
      setSent(rating);
    } catch (e) {
      // Hlášky review service jsou české a konkrétní (už ohodnoceno,
      // neproběhlá rezervace, cizí rezervace), nemá smysl je přepisovat.
      setSendError(e.message || 'Hodnocení se nepodařilo odeslat.');
      setSending(false);
    }
  }

  function handleStars(value) {
    setStars(value);
    setInvalid(false);
  }

  if (sent) {
    return <RatingDone rating={sent} />;
  }

  if (loading) {
    return <p className="search-message" role="status">Načítám rezervaci…</p>;
  }

  if (loadError) {
    return (
      <div className="search-message" role="alert">
        <p>{loadError}</p>
      </div>
    );
  }

  if (!reservation) {
    return (
      <div className="search-message">
        <p>Tuhle rezervaci se nepodařilo najít.</p>
        <BackLink to={HISTORY_PATH} className="ps-btn ps-btn-outline">
          Zpět do historie
        </BackLink>
      </div>
    );
  }

  if (alreadyRated) {
    return (
      <div className="search-message">
        <Icon name="star" size={28} />
        {/* Hláška mluví o rezervaci, ne o sportovci – oslovení v mužském
            rodě sportovkyním nesedí a ostatní texty jsou taky neutrální. */}
        <p>Tahle rezervace už je ohodnocená. Hodnocení jde poslat jen jednou.</p>
        <BackLink to={HISTORY_PATH} className="ps-btn ps-btn-outline">
          Zpět do historie
        </BackLink>
      </div>
    );
  }

  if (reservation.state !== 'completed') {
    return (
      <div className="search-message">
        <p>Hodnotit jde až rezervaci, která proběhla.</p>
        <BackLink to={HISTORY_PATH} className="ps-btn ps-btn-outline">
          Zpět do historie
        </BackLink>
      </div>
    );
  }

  const place = [reservation.sportsGroundName, reservation.venueName]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      <BackLink to={HISTORY_PATH} className="rating-back">
        <Icon name="arrow" size={18} />
        Historie rezervací
      </BackLink>

      <h1 className="rating-title">Ohodnotit sportoviště</h1>

      <div className="rating-context">
        <span className="rating-context-thumb">
          <Icon name="image" size={22} />
        </span>
        <div className="rating-context-text">
          <p className="rating-context-name">{place || 'Sportoviště'}</p>
          <p className="rating-context-when">
            {formatShortDate(reservation.date)} · {formatTimeRanges(reservation.startTimeList, reservation.startTime)}
          </p>
        </div>
      </div>

      <form className="rating-form" onSubmit={handleSubmit} noValidate>
        <fieldset className="rating-fieldset">
          <legend className="rating-legend">Jak se ti hrálo?</legend>
          <RatingInput value={stars} onChange={handleStars} invalid={invalid} hintId={HINT_ID} />
        </fieldset>

        <div className="reservation-field">
          <label htmlFor="rating-comment">Komentář (nepovinné)</label>

          <div className="reservation-textarea">
            <textarea
              id="rating-comment"
              value={comment}
              maxLength={COMMENT_MAX_LENGTH}
              onChange={event => setComment(event.target.value)}
              aria-describedby={HELPER_ID}
            />
            <span className="reservation-counter" aria-hidden="true">
              {comment.length}/{COMMENT_MAX_LENGTH}
            </span>
          </div>

          <small id={HELPER_ID}>Komentář uvidí ostatní sportovci na detailu kurtu.</small>
        </div>

        {sendError && (
          <p className="rating-error" role="alert">{sendError}</p>
        )}

        <button type="submit" className="ps-btn ps-btn-primary ps-btn-block" disabled={sending}>
          {sending ? 'Odesílám…' : 'Odeslat hodnocení'}
        </button>
      </form>
    </>
  );
}

export default function RateReservation() {
  return (
    <CurrentUserProvider>
      <div className="search-page">
        <AthleteTopBar active="rezervace" />
        <main className="search-content rating-page">
          <RateReservationContent />
        </main>
      </div>
    </CurrentUserProvider>
  );
}
