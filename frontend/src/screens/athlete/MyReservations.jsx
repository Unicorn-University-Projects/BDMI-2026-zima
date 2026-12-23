import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { clearToken } from '../../calls/api';
import { cancelMyReservation, listMyReservations } from '../../calls/reservations';
import { mapRatingsByReservation } from '../../calls/ratings';
import AthleteTopBar from '../../components/athlete/AthleteTopBar';
import Icon from '../../components/Icons';
import CurrentUserProvider from '../../providers/CurrentUserProvider';
import { formatPrice } from '../../utils/openingHours';
import { addOneHour, formatSummaryDate, formatTimeRanges, formatVenueAddress } from '../../utils/reservation';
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

function hasEnded({ date, startTime, startTimeList }, now) {
  const last = startTimeList?.at(-1) ?? startTime;
  return timestamp(date, addOneHour(last)) <= now;
}

function reservationLabel(reservation, now) {
  const { state, cancelledBy, rejectionReason } = reservation;
  if ((state === 'created' && hasEnded(reservation, now)) ||
      (state === 'cancelled' && cancelledBy === 'system_unconfirmed')) {
    return 'Nepotvrzená po termínu';
  }
  if (state === 'cancelled') {
    if (cancelledBy === 'operator_reject') return 'Zamítnutá';
    if (cancelledBy == null && rejectionReason) return 'Zamítnutá';
    return 'Zrušená';
  }
  return stateLabels[state] ?? state;
}

function ReservationFacts({ reservation, fullDate = false }) {
  const { date, startTime, startTimeList, price } = reservation;
  const shortDate = formatShortDate(date);
  const label = fullDate ? formatSummaryDate(date) : shortDate.charAt(0).toUpperCase() + shortDate.slice(1);

  return (
    <div className="my-reservations-facts">
      <span><Icon name="calendar" size={14} />{label}</span>
      <span><Icon name="clock" size={14} />{formatTimeRanges(startTimeList, startTime)}</span>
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

function ReservationCard({ now, reservation, onShow, rating, ratingsKnown }) {
  const { sportsGroundName, state } = reservation;
  const place = reservationPlace(reservation);

  return (
    <li className="my-reservations-card">
      <div className="my-reservations-card-header">
        <h2>{sportsGroundName ?? 'Sportoviště'}</h2>
        <span className={`my-reservations-badge my-reservations-badge--${state}`}>
          {reservationLabel(reservation, now)}
        </span>
      </div>
      {place && <p>{place}</p>}
      <ReservationFacts reservation={reservation} />
      {/* Hodnotit jde jen proběhlá rezervace, a každá nejvýš jednou.
          Jakmile hodnocení existuje, karta ho ukáže místo tlačítka.
          Dokud se hodnocení nenačtou, tlačítko se nenabízí – nevíme, jestli
          rezervace ohodnocená není. */}
      {rating && <OwnRating rating={rating} />}

      <div className="my-reservations-actions">
        <button type="button" className="ps-btn ps-btn-outline" onClick={onShow}>Zobrazit</button>
        {state === 'completed' && ratingsKnown && !rating && (
          <Link className="ps-btn ps-btn-primary" to={`/moje-rezervace/${reservation.id}/hodnoceni`}>
            Ohodnotit
          </Link>
        )}
      </div>
    </li>
  );
}

// Čas rezervace je v pražském pásmu. Převod zohlední i letní čas.
function formatTimeRemaining({ date, startTime }, now = Date.now()) {
  const localStart = Date.parse(timestamp(date, startTime) + 'Z');
  if (!Number.isFinite(localStart)) return '';

  let start = localStart;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const { year, month, day, hour, minute } = Object.fromEntries(
      pragueDateTime.formatToParts(new Date(start)).map(({ type, value }) => [type, value])
    );
    const shown = Date.parse(timestamp(year + '-' + month + '-' + day, hour + ':' + minute) + 'Z');

    if (shown === localStart) {
      if (start <= now) return '';
      const hours = Math.floor((start - now) / 3_600_000);
      const duration = hours > 0
        ? new Intl.NumberFormat('cs-CZ', { style: 'unit', unit: 'hour', unitDisplay: 'long' }).format(hours)
        : 'méně než hodina';
      return 'Do ' + formatShortDate(date) + ' ' + startTime + ' zbývá ' + duration + '.';
    }

    start += localStart - shown;
  }

  return '';
}

function ReservationDialog({ reservation, now, onCancelled, onClose }) {
  const dialog = useRef(null);
  const dismissButton = useRef(null);
  const navigate = useNavigate();
  const place = reservationPlace(reservation);
  const [confirming, setConfirming] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState(null);

  // Tlačítko nabídneme u čekající nebo potvrzené rezervace před začátkem.
  // Limit 24 hodin ověřuje backend.
  const earliest = reservation.startTimeList?.[0] ?? reservation.startTime;
  const canCancel = ['created', 'confirmed'].includes(reservation.state) &&
    timestamp(reservation.date, earliest) > now;
  const tooLate = cancelError?.code === 'reservation/cancel/tooLate';

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    // Po změně obsahu přesuneme fokus na bezpečné tlačítko.
    if (confirming) dismissButton.current?.focus();
  }, [confirming, tooLate]);

  function closeOrBack() {
    if (confirming && !tooLate) {
      setConfirming(false);
      setCancelError(null);
    } else {
      onClose();
    }
  }

  async function handleCancellation() {
    // První kliknutí otevře potvrzení. Pouze potvrzení odešle storno na server.
    if (!confirming) {
      setConfirming(true);
      return;
    }

    setCancelling(true);
    setCancelError(null);

    try {
      onCancelled(await cancelMyReservation(reservation.id));
    } catch (error) {
      if (error.status === 401) {
        clearToken();
        navigate('/prihlaseni', { replace: true });
        return;
      }

      setCancelError(error);
    } finally {
      setCancelling(false);
    }
  }

  function handleEscape(event) {
    event.preventDefault();
    if (!cancelling) closeOrBack();
  }

  if (confirming) {
    // Po odmítnutí kvůli limitu zobrazíme ve stejném okně kontakt na areál.
    const contact = tooLate ? (cancelError.venueContact ?? reservation.venueContact) : null;
    const phone = contact?.phoneNumber;
    const email = contact?.emailAddress;
    const contactUrl = phone ? 'tel:' + phone.replace(/[^\d+]/g, '') : email ? 'mailto:' + email : null;
    const reservationName = [reservation.sportsGroundName, reservation.venueName]
      .filter(Boolean).join(' · ') || 'Sportoviště';

    return (
      <dialog
        className="my-reservations-dialog my-reservations-dialog--cancel"
        ref={dialog}
        aria-labelledby="reservation-dialog-title"
        aria-describedby="cancellation-description"
        onCancel={handleEscape}
      >
        <span
          className={'my-reservations-cancel-icon' + (tooLate ? ' my-reservations-cancel-icon--warning' : '')}
          aria-hidden="true"
        >
          <Icon name={tooLate ? 'warning' : 'trash'} size={22} />
        </span>

        <h2 id="reservation-dialog-title">
          {tooLate ? 'Rezervaci už nejde zrušit' : 'Zrušit rezervaci?'}
        </h2>
        <p id="cancellation-description" className="my-reservations-cancel-description">
          {tooLate
            ? [
                'Zrušit jde nejpozději 24 hodin před začátkem.',
                formatTimeRemaining(reservation),
                'Domluv se přímo s areálem.'
              ].filter(Boolean).join(' ')
            : 'Termín se hned uvolní ostatním. Zrušení nejde vrátit zpět.'}
        </p>

        {tooLate ? (
          contactUrl && (
            <div className="my-reservations-cancel-summary">
              <strong>{contact?.name || reservation.venueName || 'Kontakt na areál'}</strong>
              <div>{phone ? 'Telefon: ' + phone : 'E-mail: ' + email}</div>
            </div>
          )
        ) : (
          <div className="my-reservations-cancel-summary">
            <strong>{reservationName}</strong>
            <div>{formatShortDate(reservation.date)} · {formatTimeRanges(reservation.startTimeList, reservation.startTime)}</div>
          </div>
        )}

        {cancelError && !tooLate && (
          <p className="my-reservations-cancel-error" role="alert">
            {cancelError.status ? cancelError.message : 'Rezervaci se nepodařilo zrušit. Zkus to znovu.'}
          </p>
        )}

        <div className="my-reservations-cancel-actions">
          {tooLate ? (
            contactUrl && (
              <a className="ps-btn ps-btn-primary" href={contactUrl}>
                <Icon name={phone ? 'phone' : 'mail'} size={18} />
                {phone ? 'Zavolat do areálu' : 'Napsat do areálu'}
              </a>
            )
          ) : (
            <button type="button" className="ps-btn my-reservations-cancel-danger" onClick={handleCancellation} disabled={cancelling}>
              {cancelling ? 'Ruším rezervaci…' : 'Ano, zrušit rezervaci'}
            </button>
          )}
          <button type="button" className="ps-btn ps-btn-outline" ref={dismissButton} onClick={closeOrBack} disabled={cancelling}>
            {tooLate ? 'Rozumím' : 'Ponechat rezervaci'}
          </button>
        </div>
      </dialog>
    );
  }

  return (
    <dialog
      className="my-reservations-dialog"
      ref={dialog}
      aria-labelledby="reservation-dialog-title"
      onCancel={handleEscape}
    >
      <h2 id="reservation-dialog-title">Detail rezervace</h2>
      <p><strong>{reservation.sportsGroundName ?? 'Sportoviště'}</strong></p>
      {place && <p>{place}</p>}
      <ReservationFacts reservation={reservation} fullDate />
      <p>Stav: {reservationLabel(reservation, now)}</p>
      {reservation.note && <p>Poznámka: {reservation.note}</p>}
      {reservation.rejectionReason && <p>Důvod: {reservation.rejectionReason}</p>}
      <div className="my-reservations-actions">
        <button type="button" className="ps-btn ps-btn-outline" onClick={onClose}>Zavřít</button>
        {canCancel && (
          <button type="button" className="ps-btn ps-btn-outline" onClick={handleCancellation}>
            Zrušit rezervaci
          </button>
        )}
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
  // reservationId → hodnocení, dokud se nenačtou, je tu null. Prázdná
  // mapa znamená „nic ohodnoceného“, null „zatím nevíme“ – hodnotit se
  // nabízí jen ve druhém případě, jinak by se nabídlo i u rezervace,
  // která hodnocení má.
  const [ratings, setRatings] = useState(null);
  const [ratingsFailed, setRatingsFailed] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    listMyReservations(controller.signal)
      .then(items => {
        if (controller.signal.aborted) return;
        setReservations(items);

        // Hodnocení dává smysl hledat jen u proběhlých rezervací.
        const done = items.filter(item => item.state === 'completed').map(item => item.id);
        return mapRatingsByReservation(done, controller.signal)
          .then(found => {
            if (!controller.signal.aborted) setRatings(found);
          })
          // Nedostupná review služba nemá shodit celý přehled rezervací,
          // jen se u proběhlých nenabídne hodnocení.
          .catch(e => {
            if (controller.signal.aborted || e.name === 'AbortError') return;
            setRatingsFailed(true);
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

  const [, refreshClock] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => refreshClock(value => value + 1), 30_000);
    return () => clearInterval(timer);
  }, []);

  const { year, month, day, hour, minute } = Object.fromEntries(
    pragueDateTime.formatToParts(new Date()).map(({ type, value }) => [type, value])
  );
  const now = timestamp(`${year}-${month}-${day}`, `${hour}:${minute}`);
  const visible = reservations?.filter(reservation => {
    const { state } = reservation;
    const isHistory = state === 'cancelled' || state === 'completed' || hasEnded(reservation, now);
    return history === isHistory;
  }).sort((a, b) => {
    const aStart = a.startTimeList?.[0] ?? a.startTime;
    const bStart = b.startTimeList?.[0] ?? b.startTime;
    const order = timestamp(a.date, aStart).localeCompare(timestamp(b.date, bStart));
    return history ? -order : order;
  });

  function retry() {
    setError('');
    setRatings(null);
    setRatingsFailed(false);
    setAttempt(value => value + 1);
  }

  function handleCancelled(updated) {
    /// Stav bereme z odpovědi backendu a ponecháme údaje pro kartu rezervace.
    setReservations(items => items.map(item => {
      if (item.id !== updated.id) return item;
      return {
        ...item,
        state: updated.state,
        rejectionReason: updated.rejectionReason ?? '',
        cancelledBy: updated.cancelledBy ?? null,
        cancelledAt: updated.cancelledAt ?? null,
        updatedAt: updated.updatedAt
      };
    }));

    // Zrušenou rezervaci existující filtr zobrazí v historii.
    setSelection(null);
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
          {/* Hodnocení se týká jen proběhlých rezervací, proto hláška
              jen v historii – tam chybí tlačítko „Ohodnotit“. */}
          {ratingsFailed && history && (
            <p className="my-reservations-note" role="status">
              Hodnocení se teď nepodařilo načíst, hodnotit zkus prosím později.
            </p>
          )}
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
                  now={now}
                  key={reservation.id}
                  reservation={reservation}
                  rating={ratings?.get(reservation.id)}
                  ratingsKnown={Boolean(ratings)}
                  onShow={() => setSelection(reservation)}
                />
              ))}
            </ul>
          )}
          {selection && (
            <ReservationDialog
              reservation={selection}
              now={now}
              onCancelled={handleCancelled}
              onClose={() => setSelection(null)}
            />
          )}
        </main>
      </div>
    </CurrentUserProvider>
  );
}
