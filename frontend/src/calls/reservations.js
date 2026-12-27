import { apiFetch } from './api';
import { addOneHour } from '../utils/reservation';
import { isSlotInPast } from '../utils/slotDates';
import { listVenues } from './venues';

// ==========================================
// REZERVACE (BUC-02, obrazovky 1.4, 1.4-E a 1.5)
// ==========================================
//
// Booking služba umí zatím jen vytvoření rezervace. Seznam vlastních
// rezervací (/booking/reservation/listMine) a detail sem přibydou,
// až budou obrazovky 2.x.

function mapReservation(reservation) {
  const startTimeList =
    Array.isArray(reservation.startTimeList) && reservation.startTimeList.length > 0
      ? reservation.startTimeList
      : reservation.startTime
        ? [reservation.startTime]
        : [];
  return {
    id: reservation.id,
    sportsGroundId: reservation.sportsGroundId,
    athleteId: reservation.athleteId,
    date: reservation.date,
    startTime: reservation.startTime ?? startTimeList[0] ?? null,
    startTimeList,
    endTime: reservation.endTime,
    price: reservation.price == null ? null : Number(reservation.price),
    isPeak: Boolean(reservation.isPeak),
    slotList: Array.isArray(reservation.slotList) ? reservation.slotList : null,
    note: reservation.note ?? '',
    state: reservation.state,
    createdAt: reservation.createdAt,
    updatedAt: reservation.updatedAt
  };
}

// Vytvoří rezervaci. Při obsazeném termínu vyhodí chybu s kódem
// reservation/create/slotUnavailable (HTTP 409) – obrazovka na ni
// reaguje dialogem 1.4-E. Jednoslotová i víceslotová (startTimeList).
export async function createReservation({ sportsGroundId, date, startTime, startTimeList, note }) {
  const times =
    Array.isArray(startTimeList) && startTimeList.length > 0
      ? startTimeList
      : startTime
        ? [startTime]
        : [];
  const dtoOut = await apiFetch('/booking/reservation/create', {
    method: 'POST',
    body: JSON.stringify({
      sportsGroundId,
      date,
      ...(times.length === 1 ? { startTime: times[0] } : { startTimeList: times }),
      // Prázdnou poznámku neposíláme, backend ji má jako nepovinnou.
      ...(note?.trim() ? { note: note.trim() } : {})
    })
  });

  return mapReservation(dtoOut.reservation);
}

// Seznam rezervací přihlášeného sportovce (US-04 / Moje rezervace).
// Název sportoviště a kontakt areálu dodává booking – nevolat /venue/venue/list.
export async function listMyReservations(signal) {
  const { itemList } = await apiFetch('/booking/reservation/listMine', { signal });

  if (!Array.isArray(itemList)) {
    throw new Error('Odpověď neobsahuje seznam rezervací.');
  }

  return itemList.map(reservation => {
    const mapped = mapReservation(reservation);
    const last = mapped.startTimeList[mapped.startTimeList.length - 1] ?? mapped.startTime;
    return {
      ...mapped,
      endTime: reservation.endTime ?? addOneHour(last),
      rejectionReason: reservation.rejectionReason ?? '',
      cancelledBy: reservation.cancelledBy ?? null,
      cancelledAt: reservation.cancelledAt ?? null,
      sportsGroundName: reservation.sportsGroundName ?? null,
      venueName: reservation.venueName ?? reservation.venue?.name ?? null,
      venueAddress: reservation.venueAddress ?? null,
      venueContact: reservation.venueContact ?? null,
      venue: reservation.venue ?? null
    };
  });
}

// ==========================================
// REZERVACE – PŘEHLED A SCHVALOVÁNÍ PROVOZOVATELEM (US-09)
// ==========================================
//
// Backend vrací u rezervace jen začátek (startTime), konec je vždy o hodinu
// později. Jméno sportovce a název sportoviště přidává listByVenue (a podle
// domluvy s Vojtěchem i get) – když chybí, zůstane prázdný text.

function mapOperatorReservation(reservation) {
  const mapped = mapReservation(reservation);
  const last = mapped.startTimeList[mapped.startTimeList.length - 1] ?? mapped.startTime;
  return {
    ...mapped,
    endTime: reservation.endTime ?? addOneHour(last),
    note: reservation.note ?? '',
    rejectionReason: reservation.rejectionReason ?? '',
    cancelledBy: reservation.cancelledBy ?? null,
    sportsGroundName: reservation.sportsGroundName ?? '',
    athleteFirstName: reservation.athleteFirstName ?? '',
    athleteSurName: reservation.athleteSurName ?? '',
    athletePhoneNumber: reservation.athletePhoneNumber ?? ''
  };
}

// Rezervace všech sportovišť areálu (jen areál přihlášeného provozovatele,
// cizí areál backend odmítne). Filtry jsou nepovinné.
export async function listReservationsByVenue(venueId, { state, dateFrom, dateTo } = {}) {
  const query = new URLSearchParams({ venueId });
  if (state) query.set('state', state);
  if (dateFrom) query.set('dateFrom', dateFrom);
  if (dateTo) query.set('dateTo', dateTo);

  const data = await apiFetch(`/booking/reservation/listByVenue?${query}`);
  return (data.itemList ?? []).map(mapOperatorReservation);
}

export async function getReservation(id) {
  const data = await apiFetch(`/booking/reservation/get?id=${encodeURIComponent(id)}`);
  return mapOperatorReservation(data.reservation);
}

// Potvrdí rezervaci ve stavu „vytvořená“. Jinak backend vrátí 409.
export async function confirmReservation(id) {
  const data = await apiFetch('/booking/reservation/confirm', {
    method: 'POST',
    body: JSON.stringify({ id })
  });
  return mapOperatorReservation(data.reservation);
}

// Zamítne rezervaci ve stavu „vytvořená“. Důvod je povinný (1–200 znaků).
export async function rejectReservation(id, rejectionReason) {
  const data = await apiFetch('/booking/reservation/reject', {
    method: 'POST',
    body: JSON.stringify({ id, rejectionReason })
  });
  return mapOperatorReservation(data.reservation);
}

// Společné volání storna pro sportovce i provozovatele.
// apiFetch připojí přihlašovací token, podle kterého backend pozná roli uživatele.
async function requestCancellation(id, rejectionReason) {
  const data = await apiFetch('/booking/reservation/cancel', {
    method: 'POST',

    // Sportovec důvod nepředává. JSON.stringify vynechá hodnotu undefined, takže v jeho požadavku zůstane pouze ID rezervace.
    body: JSON.stringify({ id, rejectionReason })
  });

  // Backend po úspěšném stornu vrátí aktualizovanou rezervaci.
  return data.reservation;
}

// Provozovatel vždy uvádí důvod. Výsledek převedeme do formátu používaného v přehledu rezervací provozovatele.
export async function cancelReservation(id, rejectionReason) {
  return mapOperatorReservation(await requestCancellation(id, rejectionReason));
}

// Sportovec posílá pouze ID rezervace. Backend ověří vlastnictví, stav rezervace a to, zda do začátku zbývá aspoň 24 hodin.
export async function cancelMyReservation(id) {
  return requestCancellation(id);
}

// Kolik rezervací čeká na potvrzení ve všech areálech provozovatele (červený odznak u položky Přehled v menu). Areál, který se nenačte, se přeskočí – odznak je jen pomůcka a nesmí shodit menu.
export async function countPendingReservations(today) {
  const venues = await listVenues();
  const results = await Promise.allSettled(
    venues.map(venue => listReservationsByVenue(venue.id, { state: 'created', dateFrom: today }))
  );

  return results.reduce(
    (sum, result) =>
      sum +
      (result.status === 'fulfilled'
        ? result.value.filter(item => !isSlotInPast(item.date, item.startTime)).length
        : 0),
    0
  );
}
