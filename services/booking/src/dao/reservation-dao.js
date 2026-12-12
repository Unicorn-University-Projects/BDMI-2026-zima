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

function formatDateTime(value) {
  if (value == null) return null;
  if (value instanceof Date) return value.toISOString();
  const text = String(value);
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(text)) {
    return new Date(`${text.replace(" ", "T")}Z`).toISOString();
  }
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
    cancelledAt: formatDateTime(row.cancelledAt),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt ?? null,
  };
}

function mapReservationWithDetails(row) {
  const reservation = mapReservation(row);
  if (!reservation) return null;
  return {
    ...reservation,
    sportsGroundName: row.sportsGroundName ?? null,
    athleteFirstName: row.athleteFirstName ?? null,
    athleteSurName: row.athleteSurName ?? null,
    athletePhoneNumber: row.athletePhoneNumber ?? null,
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
      cancelledAt: null,
      createdAt: now,
      updatedAt: null,
    };
    memoryStore.state.reservations.set(row.id, row);
    return mapReservation(row);
  }

  try {
    await pool.execute(
      `INSERT INTO reservations
        (id, sportsGroundId, athleteId, date, startTime, price, state, note, rejectionReason, cancelledAt)
       VALUES (?, ?, ?, ?, ?, ?, 'created', ?, NULL, NULL)`,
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

// Rezervace sportovišť v období ve všech stavech (Application Model,
// Reservation.listBySportsGroundListAndDateRange) – podklad pro obsazenost areálu.
// Vrací jen pole potřebná pro mřížku obsazenosti.
function mapSlotReservation(row) {
  return {
    id: row.id,
    sportsGroundId: row.sportsGroundId,
    date: formatDate(row.date),
    startTime: formatTime(row.startTime),
    price: Number(row.price),
    state: row.state,
  };
}

async function listBySportsGroundListAndDateRange(sportsGroundIdList, dateFrom, dateTo) {
  if (sportsGroundIdList.length === 0) return [];
  if (useMemory) {
    return [...memoryStore.state.reservations.values()]
      .filter(
        (item) =>
          sportsGroundIdList.includes(item.sportsGroundId) && item.date >= dateFrom && item.date <= dateTo,
      )
      .map(mapSlotReservation);
  }
  const [rows] = await pool.execute(
    `SELECT id, sportsGroundId, DATE_FORMAT(\`date\`, '%Y-%m-%d') AS \`date\`, startTime, price, state
     FROM reservations
     WHERE sportsGroundId IN (${placeholders(sportsGroundIdList)})
       AND \`date\` BETWEEN ? AND ?
     ORDER BY \`date\` ASC, startTime ASC`,
    [...sportsGroundIdList, dateFrom, dateTo],
  );
  return rows.map(mapSlotReservation);
}

// Aktivní rezervace jednoho sportoviště pro jeden den (Application Model).
async function listActiveBySportsGroundAndDate(sportsGroundId, date) {
  return listActiveBySportsGroundListAndDateRange([sportsGroundId], date, date);
}

async function updateState(id, expectedState, newState, rejectionReason) {
  const nowIso = new Date().toISOString();
  const setCancelledAt = newState === "cancelled";

  if (useMemory) {
    const row = memoryStore.state.reservations.get(id);
    if (!row || row.state !== expectedState) return null;
    row.state = newState;
    if (rejectionReason !== undefined) {
      row.rejectionReason = rejectionReason;
    }
    if (setCancelledAt) {
      row.cancelledAt = nowIso;
    }
    row.updatedAt = nowIso;
    return mapReservation(row);
  }

  const params = [newState];
  let extraSql = "";
  if (rejectionReason !== undefined) {
    extraSql += ", rejectionReason = ?";
    params.push(rejectionReason);
  }
  if (setCancelledAt) {
    extraSql += ", cancelledAt = ?";
    params.push(nowIso.slice(0, 19).replace("T", " "));
  }
  params.push(id, expectedState);

  const [result] = await pool.execute(
    `UPDATE reservations
     SET state = ?${extraSql}
     WHERE id = ? AND state = ?`,
    params,
  );
  if (result.affectedRows === 0) return null;
  return get(id);
}

async function listByAthlete(athleteId) {
  if (useMemory) {
    return [...memoryStore.state.reservations.values()]
      .filter((item) => item.athleteId === athleteId)
      .map(mapReservation)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  }

  const [rows] = await pool.execute(
    `SELECT * FROM reservations
     WHERE athleteId = ?
     ORDER BY \`date\` ASC, startTime ASC`,
    [athleteId],
  );
  return rows.map(mapReservation);
}

async function listByVenue(venueId, { state, dateFrom, dateTo } = {}, requestContext = {}) {
  if (useMemory) {
    const sportsGroundDao = (await import("./sports-ground-dao.js")).default;
    const candidates = [...memoryStore.state.reservations.values()].filter((item) => {
      if (state && item.state !== state) return false;
      if (dateFrom && item.date < dateFrom) return false;
      if (dateTo && item.date > dateTo) return false;
      return true;
    });

    const groundCache = new Map();
    const itemList = [];
    for (const item of candidates) {
      let ground = groundCache.get(item.sportsGroundId);
      if (ground === undefined) {
        ground = await sportsGroundDao.get(item.sportsGroundId, requestContext);
        groundCache.set(item.sportsGroundId, ground ?? null);
      }
      if (!ground || ground.venueId !== venueId) continue;
      itemList.push(
        mapReservationWithDetails({
          ...item,
          sportsGroundName: ground.name ?? null,
        }),
      );
    }
    return itemList.sort(
      (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime),
    );
  }

  const filters = ["sg.venueId = ?"];
  const params = [venueId];
  if (state) {
    filters.push("r.state = ?");
    params.push(state);
  }
  if (dateFrom) {
    filters.push("r.`date` >= ?");
    params.push(dateFrom);
  }
  if (dateTo) {
    filters.push("r.`date` <= ?");
    params.push(dateTo);
  }

  const [rows] = await pool.execute(
    `SELECT r.*,
            sg.name AS sportsGroundName,
            u.firstName AS athleteFirstName,
            u.surName AS athleteSurName,
            u.phoneNumber AS athletePhoneNumber
     FROM reservations r
     JOIN sports_grounds sg ON sg.id = r.sportsGroundId
     LEFT JOIN users u ON u.id = r.athleteId
     WHERE ${filters.join(" AND ")}
     ORDER BY r.\`date\` ASC, r.startTime ASC`,
    params,
  );
  return rows.map(mapReservationWithDetails);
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
  listActiveBySportsGroundAndDate,
  listActiveBySportsGroundListAndDateRange,
  listBySportsGroundListAndDateRange,
  listByAthlete,
  listByVenue,
  updateState,
  updateStateToCompleted,
};
