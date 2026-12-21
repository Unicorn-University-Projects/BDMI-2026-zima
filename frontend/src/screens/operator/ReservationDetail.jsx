import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';

import Icon from '../../components/Icons';
import KeyValueRow from '../../components/common/KeyValueRow';
import DayTimeline from '../../components/reservationManagement/DayTimeline';
import DecisionDialog from '../../components/reservationManagement/DecisionDialog';
import StateChip from '../../components/reservationManagement/StateChip';

import { clearToken } from '../../calls/api';
import {
  cancelReservation,
  confirmReservation,
  getReservation,
  listReservationsByVenue,
  rejectReservation
} from '../../calls/reservations';
import { getSportsGround } from '../../calls/venues';

import { formatTimeRanges } from '../../utils/reservation';
import { formatPrice, isSlotInPast, longDateLabel } from '../../utils/slotDates';
import { athleteName, createdLabel, isFeminine } from '../../utils/reservationManagement';

import '../../styles/reservation-management.css';

// ==========================================
// DETAIL REZERVACE PRO PROVOZOVATELE (US-09)
// ==========================================
//
// Údaje rezervace, panel s rozhodnutím podle stavu a časová osa sportoviště
// v ten den. Čekající rezervaci jde potvrdit nebo zamítnout, potvrzenou jen
// zrušit (vždy s důvodem). Ostatní stavy tlačítka nemají.
//
// Adresa: /prehled/rezervace/<uuid>?areal=<uuid>&den=2026-11-03
// Parametry areal a den slouží jen k návratu na stejný týden v přehledu.

function backToOverview(venueId, date) {
  return `/prehled?areal=${encodeURIComponent(venueId)}&den=${date}`;
}

export default function ReservationDetail() {
  const { reservationId } = useParams();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [state, setState] = useState({ loading: true, error: '', status: 0, data: null });
  const [dialog, setDialog] = useState(null); // 'reject' | 'cancel' | null
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState('');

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

  // Rezervace, sportoviště a rezervace sportoviště v ten den. Jméno sportovce
  // a název sportoviště se berou z get, a když v něm nejsou, ze seznamu areálu.
  const load = useCallback(async () => {
    const reservation = await getReservation(reservationId);
    const sportsGround = await getSportsGround(reservation.sportsGroundId);

    let dayReservations = [];
    try {
      dayReservations = await listReservationsByVenue(sportsGround.venueId, {
        dateFrom: reservation.date,
        dateTo: reservation.date
      });
    } catch (e) {
      if (e.status === 401) throw e;
      // Bez seznamu se jen nezobrazí časová osa a jméno sportovce.
    }

    const fromList = dayReservations.find(item => item.id === reservation.id);

    return {
      reservation: {
        ...reservation,
        sportsGroundName: reservation.sportsGroundName || fromList?.sportsGroundName || sportsGround.name,
        athleteFirstName: reservation.athleteFirstName || fromList?.athleteFirstName || '',
        athleteSurName: reservation.athleteSurName || fromList?.athleteSurName || '',
        athletePhoneNumber: reservation.athletePhoneNumber || fromList?.athletePhoneNumber || ''
      },
      sportsGround,
      dayReservations
    };
  }, [reservationId]);

  useEffect(() => {
    let cancelled = false;

    setState({ loading: true, error: '', status: 0, data: null });
    setActionError('');

    load()
      .then(data => {
        if (!cancelled) setState({ loading: false, error: '', status: 200, data });
      })
      .catch(e => {
        if (cancelled || handleAuthError(e)) return;
        setState({
          loading: false,
          status: e.status ?? 0,
          error: e.message || 'Načtení rezervace se nezdařilo.',
          data: null
        });
      });

    return () => {
      cancelled = true;
    };
  }, [load, handleAuthError]);

  // Po změně stavu na backendu (409) obnovíme údaje, ať se ukáže skutečný stav.
  const refresh = async () => {
    try {
      const data = await load();
      setState({ loading: false, error: '', status: 200, data });
    } catch (e) {
      handleAuthError(e);
    }
  };

  // ---------- Vykreslení stavů načítání ----------
  const overviewLink = (
    <Link to={backToOverviewFallback(searchParams, state.data)} className="rm-back">
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M19 12H5m6-6-6 6 6 6" />
      </svg>
      Přehled rezervací
    </Link>
  );

  if (state.loading) {
    return (
      <div className="rm-page">
        {overviewLink}
        <p className="rm-state">Načítám rezervaci…</p>
      </div>
    );
  }

  if (state.error || !state.data) {
    const message =
      state.status === 404
        ? 'Rezervace nebyla nalezena.'
        : state.status === 403
          ? 'K této rezervaci nemáš oprávnění.'
          : state.error;

    return (
      <div className="rm-page">
        {overviewLink}
        <div className="rm-alert" role="alert">
          {message}
        </div>
      </div>
    );
  }

  const { reservation, sportsGround, dayReservations } = state.data;
  const name = athleteName(reservation);
  const firstName = reservation.athleteFirstName || 'Sportovec';
  const overviewUrl = backToOverview(sportsGround.venueId, reservation.date);

  // Po akci se jde zpět do přehledu, hlášku nese stav cesty.
  const finish = (kind) => {
    navigate(overviewUrl, {
      state: {
        flash: {
          kind,
          firstName: reservation.athleteFirstName,
          feminine: isFeminine(reservation),
          reservationId: reservation.id
        }
      }
    });
  };

  const handleConfirm = async () => {
    setConfirming(true);
    setActionError('');
    try {
      await confirmReservation(reservation.id);
      finish('confirmed');
    } catch (e) {
      if (handleAuthError(e)) return;
      setActionError(
        e.code === 'reservation/confirm/slotInPast'
          ? e.message
          : e.status === 409
            ? 'Stav rezervace se mezitím změnil, údaje jsme obnovili.'
            : e.message || 'Rezervaci se nepodařilo potvrdit.'
      );
      setConfirming(false);
      if (e.status === 409) await refresh();
    }
  };

  const handleDecision = async reason => {
    const kind = dialog;
    try {
      if (kind === 'reject') {
        await rejectReservation(reservation.id, reason);
      } else {
        await cancelReservation(reservation.id, reason);
      }
    } catch (e) {
      if (e.status === 401) {
        handleAuthError(e);
        return;
      }
      if (e.status === 409) await refresh();
      throw e;
    }
    finish(kind === 'reject' ? 'rejected' : 'cancelled');
  };

  return (
    <div className="rm-page">
      {overviewLink}

      <div className="rm-detail-head">
        <h1 className="rm-title">{name}</h1>
        <StateChip state={reservation.state} />
      </div>

      <div className="rm-detail-layout">
        <div className="rm-detail-left">
          <section className="rm-card rm-facts" aria-label="Údaje rezervace">
            <dl>
              <KeyValueRow label="Sportoviště" value={reservation.sportsGroundName} />
              <KeyValueRow label="Datum" value={longDateLabel(reservation.date)} />
              <KeyValueRow
                label="Čas"
                value={
                  formatTimeRanges(reservation.startTimeList, reservation.startTime) ||
                  `${reservation.startTime}–${reservation.endTime}`
                }
              />
              <KeyValueRow label="Cena" value={`${formatPrice(reservation.price)} · platba na místě`} />
              <KeyValueRow label="Vytvořeno" value={createdLabel(reservation.createdAt)} />
            </dl>
          </section>

          {reservation.note && (
            <section className="rm-note-box">
              <strong>Poznámka sportovce</strong>
              <p>{reservation.note}</p>
            </section>
          )}

          {reservation.state === 'cancelled' && reservation.rejectionReason && (
            <section className="rm-note-box">
              <strong>Důvod zrušení</strong>
              <p>{reservation.rejectionReason}</p>
            </section>
          )}
        </div>

        <div className="rm-detail-right">
          <section className="rm-card rm-decision" aria-label="Rozhodnutí">
            {reservation.state === 'created' && isSlotInPast(reservation.date, reservation.startTime) && (
              <>
                <h2>Termín už proběhl</h2>
                <p>
                  Termín už proběhl, rezervaci nelze potvrdit ani zamítnout. Nepotvrzená rezervace
                  se po skončení termínu zruší sama.
                </p>
              </>
            )}

            {reservation.state === 'created' && !isSlotInPast(reservation.date, reservation.startTime) && (
              <>
                <h2>Čeká na tvoje rozhodnutí</h2>
                <p>{firstName} uvidí výsledek hned v Moje rezervace.</p>

                <button
                  type="button"
                  className="rm-btn rm-btn-primary rm-btn-block"
                  onClick={handleConfirm}
                  disabled={confirming}
                >
                  <Icon name="checkPlain" size={18} />
                  {confirming ? 'Potvrzuji…' : 'Potvrdit rezervaci'}
                </button>
                <button
                  type="button"
                  className="rm-btn rm-btn-outline rm-btn-block"
                  onClick={() => setDialog('reject')}
                  disabled={confirming}
                >
                  Zamítnout
                </button>
              </>
            )}

            {reservation.state === 'confirmed' && (
              <>
                <h2>Rezervace je potvrzená</h2>
                <p>Když ji musíš zrušit (např. údržba), {firstName} uvidí důvod v Moje rezervace.</p>

                <button
                  type="button"
                  className="rm-btn rm-btn-outline rm-btn-block"
                  onClick={() => setDialog('cancel')}
                >
                  Zrušit rezervaci
                </button>
              </>
            )}

            {reservation.state === 'cancelled' && (
              <>
                <h2>Rezervace je zrušená</h2>
                <p>Slot je znovu volný a rezervaci už nejde změnit.</p>
              </>
            )}

            {reservation.state === 'completed' && (
              <>
                <h2>Rezervace proběhla</h2>
                <p>Proběhlou rezervaci už nejde změnit.</p>
              </>
            )}

            {actionError && (
              <div className="rm-alert" role="alert">
                {actionError}
              </div>
            )}
          </section>

          <DayTimeline
            sportsGround={sportsGround}
            date={reservation.date}
            reservations={dayReservations}
            reservation={reservation}
          />
        </div>
      </div>

      {dialog && (
        <DecisionDialog
          kind={dialog}
          reservation={reservation}
          onSubmit={handleDecision}
          onClose={() => setDialog(null)}
        />
      )}
    </div>
  );
}

// Odkaz zpět drží týden a areál, odkud uživatel přišel. Než se rezervace
// načte (nebo když se nenačte), použije se adresa z odkazu, případně přehled.
function backToOverviewFallback(searchParams, data) {
  if (data) return backToOverview(data.sportsGround.venueId, data.reservation.date);

  const venue = searchParams.get('areal');
  const day = searchParams.get('den');
  if (venue && day) return backToOverview(venue, day);
  return '/prehled';
}
