import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { clearToken } from '../../calls/api';
import { listMyReservations } from '../../calls/reservations';
import { mapRatingsByReservation } from '../../calls/ratings';
import AthleteTopBar from '../../components/athlete/AthleteTopBar';
import Icon from '../../components/Icons';
import CurrentUserProvider from '../../providers/CurrentUserProvider';
import { formatPrice } from '../../utils/openingHours';
import { addOneHour, formatSummaryDate, formatTimeRange, formatVenueAddress } from '../../utils/reservation';
import { formatShortDate } from '../../utils/searchParams';
import '../../styles/search.css';
import '../../styles/my-reservations.css';

const stateLabels = {
  created: 'Čeká na potvrzení',
  confirmed: 'Potvrzená',
  cancelled: 'Zrušeno',
  completed: 'Proběhlo'
};

const pragueDateTime = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Prague',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23'
});

function timestamp(date, time) {
  return `${date}T${time}`;
}

function reservationPlace({ venue, venueName, venueAddress }) {
  return [venueName ?? venue?.name, venueAddress ?? formatVenueAddress(venue)]
    .filter(Boolean).join(' · ');
}

function reservationLabel({ state, rejectionReason }) {
  if (state === 'cancelled' && rejectionReason) return 'Zamítnutá';
  return stateLabels[state] ?? state;
}

function ReservationFacts({ reservation, fullDate = false }) {
  const { date, startTime, price } = reservation;
  const shortDate = formatShortDate(date);
  const label = fullDate ? formatSummaryDate(date) : shortDate.charAt(0).toUpperCase() + shortDate.slice(1);

  return (
    <div className="my-reservations-facts">
      <span><Icon name="calendar" size={14} />{label}</span>
      <span><Icon name="clock" size={14} />{formatTimeRange(startTime)}</span>
      <span><Icon name="tag" size={14} />{formatPrice(price)}</span>
    </div>
  );
}

// Vlastní hodnocení na kartě proběhlé rezervace. Zároveň je to značka,
// že hodnotit už nejde – tlačítko se pak nenabízí.
function OwnRating({ rating }) {
  return (
    <p className="my-reservations-rating">
      <span className="my-reservations-rating-stars" aria-label={`Tvoje hodnocení: ${rating.stars} z 5`}>
        {[1, 2, 3, 4, 5].map(star => (
          <Icon key={star} name="star" size={14} fill={rating.stars >= star ? 'currentColor' : 'none'} />
        ))}
      </span>
      Tvoje hodnocení
    </p>
  );
}

function ReservationCard({ reservation, onShow, rating }) {
  const { sportsGroundName, state } = reservation;
  const place = reservationPlace(reservation);

  return (
    <li className="my-reservations-card">
      <div className="my-reservations-card-header">
        <h2>{sportsGroundName ?? 'Sportoviště'}</h2>
        <span className={`my-reservations-badge my-reservations-badge--${state}`}>
          {reservationLabel(reservation)}
        </span>
      </div>
      {place && <p>{place}</p>}
      <ReservationFacts reservation={reservation} />
      {/* Hodnotit jde jen proběhlá rezervace, a každá nejvýš jednou.
          Jakmile hodnocení existuje, karta ho ukáže místo tlačítka. */}
      {rating && <OwnRating rating={rating} />}

      <div className="my-reservations-actions">
        <button type="button" className="ps-btn ps-btn-outline" onClick={onShow}>Zobrazit</button>
        {state === 'completed' && !rating && (
          <Link className="ps-btn ps-btn-primary" to={`/moje-rezervace/${reservation.id}/hodnoceni`}>
            Ohodnotit
          </Link>
        )}
      </div>
    </li>
  );
}

function ReservationDialog({ reservation, onClose }) {
  const dialog = useRef(null);
  const place = reservationPlace(reservation);

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  return (
    <dialog
      className="my-reservations-dialog"
      ref={dialog}
      aria-labelledby="reservation-dialog-title"
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
    >
      <h2 id="reservation-dialog-title">Detail rezervace</h2>
      <p><strong>{reservation.sportsGroundName ?? 'Sportoviště'}</strong></p>
      {place && <p>{place}</p>}
      <ReservationFacts reservation={reservation} fullDate />
      <p>Stav: {reservationLabel(reservation)}</p>
      {reservation.note && <p>Poznámka: {reservation.note}</p>}
      {reservation.rejectionReason && <p>Důvod: {reservation.rejectionReason}</p>}
      <div className="my-reservations-actions">
        <button type="button" className="ps-btn ps-btn-outline" onClick={onClose}>Zavřít</button>
      </div>
    </dialog>
  );
}

export default function MyReservations() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const history = params.get('zobrazeni') === 'historie';
  const [attempt, setAttempt] = useState(0);
  const [reservations, setReservations] = useState(null);
  const [error, setError] = useState('');
  const [selection, setSelection] = useState(null);
  // reservationId → hodnocení. Prázdná mapa znamená „zatím nevíme“
  // i „nic ohodnoceného“ – karta v obou případech nabídne hodnocení
  // a případné druhé odeslání odmítne backend.
  const [ratings, setRatings] = useState(new Map());

  useEffect(() => {
    const controller = new AbortController();
    listMyReservations(controller.signal)
      .then(items => {
        if (controller.signal.aborted) return;
        setReservations(items);

        // Hodnocení dává smysl hledat jen u proběhlých rezervací.
        const done = items.filter(item => item.state === 'completed').map(item => item.id);
        return mapRatingsByReservation(done, controller.signal).then(found => {
          if (!controller.signal.aborted) setRatings(found);
        });
      })
      .catch(error => {
        if (controller.signal.aborted) return;
        if (error.status === 401) {
          clearToken();
          navigate('/prihlaseni', { replace: true });
          return;
        }
        if (error.status === 403) {
          setError('Přehled rezervací je dostupný pouze pro sportovce.');
        } else if (error.status === 404) {
          setError('Služba pro načtení rezervací zatím není dostupná.');
        } else {
          setError('Rezervace se nepodařilo načíst.');
        }
      });
    return () => controller.abort();
  }, [attempt, navigate]);

  const { year, month, day, hour, minute } = Object.fromEntries(
    pragueDateTime.formatToParts(new Date()).map(({ type, value }) => [type, value])
  );
  const now = timestamp(`${year}-${month}-${day}`, `${hour}:${minute}`);
  const visible = reservations?.filter(({ state, date, startTime }) => {
    const isHistory = state === 'cancelled' || state === 'completed' ||
      timestamp(date, addOneHour(startTime)) <= now;
    return history === isHistory;
  }).sort((a, b) => {
    const order = timestamp(a.date, a.startTime).localeCompare(timestamp(b.date, b.startTime));
    return history ? -order : order;
  });

  function retry() {
    setError('');
    setAttempt(value => value + 1);
  }

  return (
    <CurrentUserProvider>
      <div className="search-page my-reservations-page">
        <AthleteTopBar active="rezervace" />
        <main className="search-content my-reservations">
          <h1 className="search-title">Moje rezervace</h1>
          <nav className="my-reservations-tabs" aria-label="Přehled rezervací">
            <Link to="/moje-rezervace" aria-current={!history ? 'page' : undefined}>Nadcházející</Link>
            <Link to="?zobrazeni=historie" aria-current={history ? 'page' : undefined}>Historie</Link>
          </nav>
          {error ? (
            <div className="my-reservations-message" role="alert">
              <p>{error}</p>
              <button className="ps-btn ps-btn-outline" type="button" onClick={retry}>Zkusit znovu</button>
            </div>
          ) : !visible ? (
            <p className="my-reservations-message" role="status">Načítám rezervace…</p>
          ) : visible.length === 0 ? (
            <div className="my-reservations-message">
              <Icon name="calendar" size={28} />
              <p>{history ? 'Historie rezervací je zatím prázdná.' : 'Nemáš žádné aktuální rezervace.'}</p>
              {!history && <Link className="ps-btn ps-btn-primary" to="/hledat">Najít sportoviště</Link>}
            </div>
          ) : (
            <ul className="my-reservations-list">
              {visible.map(reservation => (
                <ReservationCard
                  key={reservation.id}
                  reservation={reservation}
                  rating={ratings.get(reservation.id)}
                  onShow={() => setSelection(reservation)}
                />
              ))}
            </ul>
          )}
          {selection && (
            <ReservationDialog
              reservation={selection}
              onClose={() => setSelection(null)}
            />
          )}
        </main>
      </div>
    </CurrentUserProvider>
  );
}
