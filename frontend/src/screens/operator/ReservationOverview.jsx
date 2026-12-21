import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';

import OccupancyGrid from '../../components/reservationManagement/OccupancyGrid';
import ReservationCard from '../../components/reservationManagement/ReservationCard';
import Toast from '../../components/reservationManagement/Toast';
import WeekStrip from '../../components/reservationManagement/WeekStrip';

import { clearToken } from '../../calls/api';
import { listReservationsByVenue } from '../../calls/reservations';
import { listSportsGrounds, listVenues } from '../../calls/venues';

import { addDays, isSlotInPast, pragueToday } from '../../utils/slotDates';
import {
  dayLongLabel,
  gridHours,
  weekDays,
  weekRangeLabel,
  weekStart
} from '../../utils/reservationManagement';

import '../../styles/reservation-management.css';

// ==========================================
// PŘEHLED REZERVACÍ PROVOZOVATELE (US-09)
// ==========================================
//
// Týden s přepínačem dnů, mřížka obsazenosti vybraného dne a vpravo
// seznam rezervací: nahoře ty, které čekají na rozhodnutí, pod nimi
// potvrzené a zrušené ve vybraném dni.
//
// Stav drží adresa: /prehled?areal=<uuid>&den=2026-11-03
// Obojí je nepovinné (výchozí je první areál a dnešek). Po potvrzení,
// zamítnutí nebo zrušení se sem detail vrací s hláškou ve stavu cesty.

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function flashText(flash) {
  const name = flash.firstName || 'Sportovec';

  if (flash.kind === 'confirmed') {
    return `Rezervace potvrzena. ${name} ji uvidí jako potvrzenou.`;
  }
  if (flash.kind === 'rejected') {
    return `Rezervace zamítnuta. Slot je znovu volný a ${name} uvidí důvod.`;
  }
  return `Rezervace zrušena. Slot je znovu volný. ${name} uvidí důvod v Moje rezervace.`;
}

export default function ReservationOverview() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();

  const today = useMemo(() => pragueToday(), []);

  const denParam = searchParams.get('den');
  const day = denParam && DATE_PATTERN.test(denParam) ? denParam : today;
  const from = weekStart(day);
  const to = addDays(from, 6);

  // Areály provozovatele
  const [venues, setVenues] = useState(null);
  const [venuesError, setVenuesError] = useState('');

  // Data vybraného areálu
  const [data, setData] = useState({ loading: true, error: '', sportsGrounds: [], week: [], pending: [] });
  const [reloadKey, setReloadKey] = useState(0);

  const [toast, setToast] = useState('');

  // Neplatný token -> zpátky na přihlášení
  const handleAuthError = useCallback(
    e => {
      if (e?.status === 401) {
        clearToken();
        navigate('/prihlaseni', { replace: true });
        return true;
      }
      return false;
    },
    [navigate]
  );

  // ---------- Areály ----------
  useEffect(() => {
    let cancelled = false;

    listVenues()
      .then(list => {
        if (!cancelled) setVenues(list);
      })
      .catch(e => {
        if (cancelled || handleAuthError(e)) return;
        setVenuesError(e.message || 'Načtení areálů se nezdařilo.');
      });

    return () => {
      cancelled = true;
    };
  }, [handleAuthError, reloadKey]);

  const venueParam = searchParams.get('areal');
  const venue = venues?.find(item => item.id === venueParam) ?? venues?.[0] ?? null;
  const venueId = venue?.id ?? null;

  // ---------- Sportoviště a rezervace areálu ----------
  useEffect(() => {
    if (!venueId) return undefined;
    let cancelled = false;

    setData(previous => ({ ...previous, loading: true, error: '' }));

    Promise.all([
      listSportsGrounds(venueId),
      listReservationsByVenue(venueId, { dateFrom: from, dateTo: to }),
      listReservationsByVenue(venueId, { state: 'created', dateFrom: today })
    ])
      .then(([sportsGrounds, week, pending]) => {
        // Rezervace, jejíž termín už začal, nejde potvrdit ani zamítnout, proto se nenabízí
        const actionablePending = pending.filter(item => !isSlotInPast(item.date, item.startTime));
        if (!cancelled) {
          setData({ loading: false, error: '', sportsGrounds, week, pending: actionablePending });
        }
      })
      .catch(e => {
        if (cancelled || handleAuthError(e)) return;
        setData(previous => ({
          ...previous,
          loading: false,
          error: e.message || 'Načtení rezervací se nezdařilo.'
        }));
      });

    return () => {
      cancelled = true;
    };
  }, [venueId, from, to, today, reloadKey, handleAuthError]);

  // ---------- Hláška po akci z detailu ----------
  const flash = location.state?.flash;

  useEffect(() => {
    if (!flash) return;

    setToast(flashText(flash));

    // Stav cesty přežívá obnovení stránky, hláška se proto ukáže jen jednou.
    navigate({ pathname: location.pathname, search: location.search }, { replace: true, state: null });
  }, [flash, location.pathname, location.search, navigate]);

  // ---------- Akce ----------
  const updateParams = changes => {
    const next = new URLSearchParams(searchParams);
    Object.entries(changes).forEach(([key, value]) => next.set(key, value));
    setSearchParams(next);
  };

  const closeToast = useCallback(() => setToast(''), []);

  // ---------- Odvozená data ----------
  // Zamítnutá = operator_reject; bez cancelledBy fallback na rejectionReason (starší data).
  function isRejected(item) {
    if (item.state !== 'cancelled') return false;
    if (item.cancelledBy === 'operator_reject') return true;
    if (item.cancelledBy == null && item.rejectionReason) return true;
    return false;
  }

  const { sportsGrounds, week, pending } = data;
  const dayReservations = week.filter(item => item.date === day);
  const confirmed = dayReservations.filter(item => item.state === 'confirmed');
  const completed = dayReservations.filter(item => item.state === 'completed');
  const rejected = dayReservations.filter(isRejected);
  const cancelled = dayReservations.filter(item => item.state === 'cancelled' && !isRejected(item));

  const hours = useMemo(() => gridHours(sportsGrounds, day, week), [sportsGrounds, day, week]);

  const isToday = day === today;
  const dayName = isToday ? 'dnes' : dayLongLabel(day);

  const detailQuery = venueId ? `?areal=${encodeURIComponent(venueId)}&den=${day}` : '';
  const detailUrl = reservation => `/prehled/rezervace/${reservation.id}${detailQuery}`;

  const groups = [
    { key: 'confirmed', title: `Potvrzené ${dayName}`, items: confirmed },
    { key: 'rejected', title: `Zamítnuté ${dayName}`, items: rejected, chipState: 'rejected' },
    { key: 'cancelled', title: `Zrušené ${dayName}`, items: cancelled },
    { key: 'completed', title: `Proběhlé ${dayName}`, items: completed }
  ].filter(group => group.items.length > 0);

  // ---------- Vykreslení ----------
  if (venuesError) {
    return (
      <div className="rm-page">
        <h1 className="rm-title">Přehled rezervací</h1>
        <div className="rm-alert" role="alert">
          {venuesError}
          <button type="button" className="rm-retry" onClick={() => setReloadKey(key => key + 1)}>
            Zkusit znovu
          </button>
        </div>
      </div>
    );
  }

  if (venues === null) {
    return (
      <div className="rm-page">
        <h1 className="rm-title">Přehled rezervací</h1>
        <p className="rm-state">Načítám areály…</p>
      </div>
    );
  }

  if (!venue) {
    return (
      <div className="rm-page">
        <h1 className="rm-title">Přehled rezervací</h1>
        <p className="rm-state">
          Zatím nemáš žádný areál, takže tu nejsou žádné rezervace.{' '}
          <Link to="/arealy/novy" className="rm-inline-link">Vytvořit areál</Link>
        </p>
      </div>
    );
  }

  return (
    <div className="rm-page">
      <Toast message={toast} onClose={closeToast} />

      <header className="rm-header">
        <h1 className="rm-title">Přehled rezervací</h1>

        <p className="rm-subtitle">
          {venues.length > 1 ? (
            <select
              className="rm-venue-select"
              value={venueId}
              aria-label="Areál"
              onChange={event => updateParams({ areal: event.target.value })}
            >
              {venues.map(item => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          ) : (
            venue.name
          )}
          {' · týden '}
          {weekRangeLabel(from)}
        </p>
      </header>

      {data.error && (
        <div className="rm-alert" role="alert">
          {data.error}
          <button type="button" className="rm-retry" onClick={() => setReloadKey(key => key + 1)}>
            Zkusit znovu
          </button>
        </div>
      )}

      <div className="rm-layout">
        <div className="rm-left">
          <WeekStrip
            days={weekDays(from)}
            selected={day}
            today={today}
            onSelect={next => updateParams({ den: next })}
            onPrevWeek={() => updateParams({ den: addDays(day, -7) })}
            onNextWeek={() => updateParams({ den: addDays(day, 7) })}
          />

          {data.loading && sportsGrounds.length === 0 ? (
            <p className="rm-state">Načítám obsazenost…</p>
          ) : (
            <OccupancyGrid
              sportsGrounds={sportsGrounds}
              hours={hours}
              date={day}
              reservations={week}
              detailQuery={detailQuery}
            />
          )}
        </div>

        <aside className="rm-side" aria-label="Rezervace">
          <h2 className="rm-side-title">Čeká na potvrzení ({pending.length})</h2>

          {pending.length === 0 ? (
            <p className="rm-empty-card">
              {data.loading ? 'Načítám…' : 'Žádné rezervace ke schválení.'}
            </p>
          ) : (
            pending.map(item => <ReservationCard key={item.id} reservation={item} to={detailUrl(item)} />)
          )}

          {groups.map(group => (
            <section key={group.key}>
              <h2 className="rm-side-title">{group.title}</h2>
              {group.items.map(item => (
                <ReservationCard
                  key={item.id}
                  reservation={item}
                  to={detailUrl(item)}
                  chipState={group.chipState}
                />
              ))}
            </section>
          ))}
        </aside>
      </div>
    </div>
  );
}
