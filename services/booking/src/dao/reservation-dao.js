import pool, { useMemory } from "../db.js";
import memoryStore from "./memory-store.js";
import { getPragueDateTime, hasSlotEnded } from "../utils/slot.js";
const ACTIVE_STATES = ["created", "confirmed"];
const ACTIVE_SLOT_INDEX = "uq_reservations_active_slot";

class SlotTakenError extends Error {
  constructor({ sportsGroundId, date, startTime }) {
    super(`Slot ${sportsGroundId} ${date} ${startTime} is already reserved.`);
    this.name = "SlotTakenError";
    this.slot = { sportsGroundId, date, startTime };
  }
}

function isActiveSlotConflict(error) {
  return (
    (error.code === "ER_DUP_ENTRY" || error.errno === 1062) &&
    String(error.sqlMessage ?? error.message).includes(ACTIVE_SLOT_INDEX)
  );
}

function formatDate(value) {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  return text.length >= 10 ? text.slice(0, 10) : text;
}

function formatTime(value) {
  if (value == null) return null;
  const text = String(value);
  if (/^\d{2}:\d{2}:\d{2}$/.test(text)) return text.slice(0, 5);
  return text;
}

function mapReservation(row) {
  if (!row) return null;
  return {
    id: row.id,
    sportsGroundId: row.sportsGroundId,
    athleteId: row.athleteId,
    date: formatDate(row.date),
    startTime: formatTime(row.startTime),
    price: Number(row.price),
    state: row.state,
    note: row.note ?? null,
    rejectionReason: row.rejectionReason ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt ?? null,
  };
}

function findActiveInMemory(sportsGroundId, date, startTime) {
  return [...memoryStore.state.reservations.values()].find(
    (item) =>
      item.sportsGroundId === sportsGroundId &&
      item.date === date &&
      item.startTime === startTime &&
      ACTIVE_STATES.includes(item.state),
  );
}

async function create(reservation) {
  if (useMemory) {
    if (findActiveInMemory(reservation.sportsGroundId, reservation.date, reservation.startTime)) {
      throw new SlotTakenError(reservation);
    }
    const now = new Date().toISOString();
    const row = {
      id: reservation.id,
      sportsGroundId: reservation.sportsGroundId,
      athleteId: reservation.athleteId,
      date: reservation.date,
      startTime: reservation.startTime,
      price: reservation.price,
      state: "created",
      note: reservation.note ?? null,
      rejectionReason: null,
      createdAt: now,
      updatedAt: null,
    };
    memoryStore.state.reservations.set(row.id, row);
    return mapReservation(row);
  }

  try {
    await pool.execute(
      `INSERT INTO reservations
        (id, sportsGroundId, athleteId, date, startTime, price, state, note, rejectionReason)
       VALUES (?, ?, ?, ?, ?, ?, 'created', ?, NULL)`,
      [
        reservation.id,
        reservation.sportsGroundId,
        reservation.athleteId,
        reservation.date,
        reservation.startTime,
        reservation.price,
        reservation.note ?? null,
      ],
    );
  } catch (error) {
    if (isActiveSlotConflict(error)) {
      throw new SlotTakenError(reservation);
    }
    throw error;
  }
  return get(reservation.id);
}

async function get(id) {
  if (useMemory) {
    return mapReservation(memoryStore.state.reservations.get(id));
  }
  const [rows] = await pool.execute("SELECT * FROM reservations WHERE id = ?", [id]);
  return mapReservation(rows[0]);
}

async function getActiveBySlot(sportsGroundId, date, startTime) {
  if (useMemory) {
    return mapReservation(findActiveInMemory(sportsGroundId, date, startTime));
  }

  const [rows] = await pool.execute(
    `SELECT * FROM reservations
     WHERE sportsGroundId = ? AND date = ? AND startTime = ?
       AND state IN ('created', 'confirmed')
     LIMIT 1`,
    [sportsGroundId, date, startTime],
  );
  return mapReservation(rows[0]);
}

function placeholders(list) {
  return list.map(() => "?").join(", ");
}

// Filtry seznamu rezervací sportovce (Application Model, Reservation.listByAthlete):
// upcoming = od dneška včetně, nejbližší první; history = před dneškem, nejnovější první.
const ATHLETE_FILTERS = {
  upcoming: { where: "`date` >= ?", order: "`date` ASC, startTime ASC" },
  history: { where: "`date` < ?", order: "`date` DESC, startTime DESC" },
};

function compareSlots(a, b) {
  return a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime);
}

// Rezervace sportovce ve všech stavech; today je dnešní datum v Praze ("YYYY-MM-DD").
async function listByAthlete(athleteId, filter, { pageIndex, pageSize }, today) {
  const definition = ATHLETE_FILTERS[filter];
  if (!definition) throw new Error(`Unknown reservation filter: ${filter}`);
  const offset = pageIndex * pageSize;

  if (useMemory) {
    const matching = [...memoryStore.state.reservations.values()]
      .map(mapReservation)
      .filter((item) => item.athleteId === athleteId)
      .filter((item) => (filter === "upcoming" ? item.date >= today : item.date < today))
      .sort((a, b) => (filter === "upcoming" ? compareSlots(a, b) : compareSlots(b, a)));
    return {
      itemList: matching.slice(offset, offset + pageSize),
      pageInfo: { pageIndex, pageSize, total: matching.length },
    };
  }

  // LIMIT/OFFSET jsou ověřená celá čísla z ABL – prepared statement je v MySQL 8 neumí jako parametry.
  const [rows] = await pool.execute(
    `SELECT * FROM reservations
     WHERE athleteId = ? AND ${definition.where}
     ORDER BY ${definition.order}
     LIMIT ${Number(pageSize)} OFFSET ${Number(offset)}`,
    [athleteId, today],
  );
  const [[{ total }]] = await pool.execute(
    `SELECT COUNT(*) AS total FROM reservations WHERE athleteId = ? AND ${definition.where}`,
    [athleteId, today],
  );
  return {
    itemList: rows.map(mapReservation),
    pageInfo: { pageIndex, pageSize, total: Number(total) },
  };
}

// Obsazený slot pro generování slotů: jen sportoviště, den a začátek.
function mapOccupiedSlot(row) {
  return {
    sportsGroundId: row.sportsGroundId,
    date: formatDate(row.date),
    startTime: formatTime(row.startTime),
  };
}

// Aktivní rezervace více sportovišť v rozmezí dnů (dateFrom i dateTo včetně).
async function listActiveBySportsGroundListAndDateRange(sportsGroundIdList, dateFrom, dateTo) {
  if (sportsGroundIdList.length === 0) return [];
  if (useMemory) {
    return [...memoryStore.state.reservations.values()]
      .filter(
        (item) =>
          sportsGroundIdList.includes(item.sportsGroundId) &&
          item.date >= dateFrom &&
          item.date <= dateTo &&
          ACTIVE_STATES.includes(item.state),
      )
      .map(mapOccupiedSlot);
  }
  const [rows] = await pool.execute(
    `SELECT sportsGroundId, DATE_FORMAT(\`date\`, '%Y-%m-%d') AS \`date\`, startTime
     FROM reservations
     WHERE sportsGroundId IN (${placeholders(sportsGroundIdList)})
       AND \`date\` BETWEEN ? AND ?
       AND state IN ('created', 'confirmed')`,
    [...sportsGroundIdList, dateFrom, dateTo],
  );
  return rows.map(mapOccupiedSlot);
}

// Aktivní rezervace jednoho sportoviště pro jeden den (Application Model).
async function listActiveBySportsGroundAndDate(sportsGroundId, date) {
  return listActiveBySportsGroundListAndDateRange([sportsGroundId], date, date);
}

async function updateStateToCompleted(now) {
  if (useMemory) {
    let completedCount = 0;
    for (const item of memoryStore.state.reservations.values()) {
      if (item.state === "confirmed" && hasSlotEnded(item.date, item.startTime, now)) {
        item.state = "completed";
        item.updatedAt = new Date().toISOString();
        completedCount += 1;
      }
    }
    return completedCount;
  }

  const { date, time } = getPragueDateTime(now);
  const [result] = await pool.execute(
    `UPDATE reservations
     SET state = 'completed'
     WHERE state = 'confirmed'
       AND \`date\` <= ?
       AND TIMESTAMP(\`date\`, startTime) + INTERVAL 1 HOUR <= TIMESTAMP(?, ?)`,
    [date, date, time],
  );
  return result.affectedRows;
}

export { SlotTakenError };

export default {
  create,
  get,
  getActiveBySlot,
  listByAthlete,
  listActiveBySportsGroundAndDate,
  listActiveBySportsGroundListAndDateRange,
  updateStateToCompleted,
};
