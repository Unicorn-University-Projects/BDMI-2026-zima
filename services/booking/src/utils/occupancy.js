// Obsazenost areálu: mřížka sportoviště × dny × hodinové sloty pro přehled
// provozovatele (US-09, reservation/listByVenue). Staví na stejném generování
// slotů jako getAvailability a doplní do nich rezervace.
import { addDays, formatHour, generateSlots, getOpeningHoursForDay, parseHour } from "./slots.js";

// Nejdelší období, pro které se obsazenost počítá (týden je 7 dní).
export const MAX_OCCUPANCY_DAY_COUNT = 31;

// Stavy, které slot obsazují. Zrušená rezervace slot uvolní (US-09 A1),
// proběhlá ho v historii dál drží.
export const OCCUPYING_STATES = ["created", "confirmed", "completed"];

// Počet dní v období včetně obou krajních; null, když dateFrom > dateTo.
export function countDays(dateFrom, dateTo) {
  const days = Math.round((Date.parse(`${dateTo}T00:00:00Z`) - Date.parse(`${dateFrom}T00:00:00Z`)) / 86_400_000);
  return days < 0 ? null : days + 1;
}

function listDates(dateFrom, dateTo) {
  const dateList = [];
  for (let date = dateFrom; date <= dateTo; date = addDays(date, 1)) dateList.push(date);
  return dateList;
}

function emptySummary() {
  return { slotCount: 0, occupiedCount: 0, freeCount: 0, reservationCount: 0 };
}

function addSummary(target, source) {
  target.slotCount += source.slotCount;
  target.occupiedCount += source.occupiedCount;
  target.freeCount += source.freeCount;
  target.reservationCount += source.reservationCount;
  return target;
}

// Podíl obsazených slotů v otevírací době, 0–1 na dvě desetinná místa;
// null, když v období není žádný slot (zavřeno, bez ceníku).
function withRate(summary) {
  const occupancyRate =
    summary.slotCount === 0 ? null : Math.round((summary.occupiedCount / summary.slotCount) * 100) / 100;
  return { ...summary, occupancyRate };
}

// Rezervace podle sportoviště a dne, jen obsazující stavy.
function groupReservations(reservationList) {
  const map = new Map();
  for (const reservation of reservationList) {
    if (!OCCUPYING_STATES.includes(reservation.state)) continue;
    const key = `${reservation.sportsGroundId}|${reservation.date}`;
    if (!map.has(key)) map.set(key, new Map());
    const byStart = map.get(key);
    const startTime = formatHour(parseHour(reservation.startTime));
    // Na slotu může být jen jedna nezrušená rezervace; kdyby jich bylo víc,
    // přednost má aktivní (vytvořená/potvrzená) před proběhlou.
    const current = byStart.get(startTime);
    if (!current || current.state === "completed") byStart.set(startTime, reservation);
  }
  return map;
}

function buildDay(sportsGround, date, reservationsByStart, now) {
  const { dayOfWeek, isClosed, slotList } = generateSlots({
    openingHours: sportsGround.openingHours,
    priceList: sportsGround.priceList,
    date,
    now,
  });
  const openingHours = isClosed ? null : getOpeningHoursForDay(sportsGround.openingHours, dayOfWeek);

  const summary = emptySummary();
  const usedStartTimes = new Set();

  const resultSlotList = slotList.map((slot) => {
    summary.slotCount += 1;
    const reservation = reservationsByStart.get(slot.startTime);
    if (!reservation) {
      if (slot.status === "free") summary.freeCount += 1;
      return { ...slot, reservationId: null, isOutsideOpeningHours: false };
    }
    usedStartTimes.add(slot.startTime);
    summary.occupiedCount += 1;
    summary.reservationCount += 1;
    // Rezervace si drží cenu z okamžiku rezervace (Application Model).
    return {
      ...slot,
      price: reservation.price,
      status: reservation.state,
      reservationId: reservation.id,
      isOutsideOpeningHours: false,
    };
  });

  // Rezervace mimo dnešní otevírací dobu (otevírací doba se po proběhlé
  // rezervaci změnila) – v mřížce zůstanou, ale do obsazenosti se nepočítají.
  for (const [startTime, reservation] of reservationsByStart) {
    if (usedStartTimes.has(startTime)) continue;
    summary.reservationCount += 1;
    resultSlotList.push({
      startTime,
      endTime: formatHour(parseHour(startTime) + 1),
      price: reservation.price,
      isPeak: false,
      status: reservation.state,
      reservationId: reservation.id,
      isOutsideOpeningHours: true,
    });
  }
  resultSlotList.sort((a, b) => a.startTime.localeCompare(b.startTime));

  return {
    date,
    dayOfWeek,
    isClosed,
    openFrom: openingHours ? formatHour(openingHours.openFrom) : null,
    openTo: openingHours ? formatHour(openingHours.openTo) : null,
    slotList: resultSlotList,
    summary: withRate(summary),
  };
}

/**
 * Obsazenost sportovišť areálu v období.
 *
 * @param {object} input
 * @param {Array} input.sportsGroundList sportoviště areálu s openingHours a priceList
 * @param {Array} input.reservationList  rezervace těchto sportovišť v období (libovolné stavy)
 * @param {string} input.dateFrom        "YYYY-MM-DD"
 * @param {string} input.dateTo          "YYYY-MM-DD", nejvýše MAX_OCCUPANCY_DAY_COUNT dní od dateFrom
 * @param {object} input.now             { date, hour } v Praze – volné sloty, které začaly, jsou "past"
 */
export function buildOccupancy({ sportsGroundList, reservationList, dateFrom, dateTo, now }) {
  const reservationMap = groupReservations(reservationList);
  const dateList = listDates(dateFrom, dateTo);
  const venueSummary = emptySummary();

  const resultList = sportsGroundList.map((sportsGround) => {
    const groundSummary = emptySummary();
    const dayList = dateList.map((date) => {
      const reservationsByStart = reservationMap.get(`${sportsGround.id}|${date}`) ?? new Map();
      const day = buildDay(sportsGround, date, reservationsByStart, now);
      addSummary(groundSummary, day.summary);
      return day;
    });
    addSummary(venueSummary, groundSummary);
    return {
      id: sportsGround.id,
      name: sportsGround.name,
      status: sportsGround.status,
      dayList,
      summary: withRate(groundSummary),
    };
  });

  return {
    dateFrom,
    dateTo,
    sportsGroundList: resultList,
    summary: withRate(venueSummary),
  };
}

export default { buildOccupancy, countDays, MAX_OCCUPANCY_DAY_COUNT, OCCUPYING_STATES };
