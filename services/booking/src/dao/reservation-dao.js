import pool, { useMemory } from "../db.js";
import memoryStore from "./memory-store.js";
import { addOneHour, getPragueDateTime, hasSlotEnded } from "../utils/slot.js";

const ACTIVE_STATES = ["created", "confirmed"];
const ACTIVE_SLOT_INDEX = "uq_reservation_slots_active";
const UNCONFIRMED_REASON = "Provozovatel rezervaci nepotvrdil do konce termínu.";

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

function normalizeStartTimeList(startTimeList, startTime) {
  const list = (Array.isArray(startTimeList) && startTimeList.length > 0
    ? startTimeList
    : startTime
      ? [startTime]
      : []
  ).map(formatTime).filter(Boolean);
  return [...new Set(list)].sort();
}

function mapReservation(row, slotRows = null) {
  if (!row) return null;
  const slots =
    slotRows ??
    (Array.isArray(row.slotList)
      ? row.slotList
      : row.startTimeList
        ? normalizeStartTimeList(row.startTimeList, row.startTime).map((startTime) => ({
            startTime,
            price: Number(row.price),
          }))
        : [{ startTime: formatTime(row.startTime), price: Number(row.price) }]);
  const startTimeList = slots.map((slot) => formatTime(slot.startTime));
  const lastStart = startTimeList[startTimeList.length - 1];
  return {
    id: row.id,
    sportsGroundId: row.sportsGroundId,
    athleteId: row.athleteId,
    date: formatDate(row.date),
    startTime: startTimeList[0],
    startTimeList,
    endTime: addOneHour(lastStart),
    price: Number(row.price),
    slotList: slots.map((slot) => ({
      startTime: formatTime(slot.startTime),
      endTime: addOneHour(formatTime(slot.startTime)),
      price: Number(slot.price),
    })),
    state: row.state,
    note: row.note ?? null,
    rejectionReason: row.rejectionReason ?? null,
    cancelledBy: row.cancelledBy ?? null,
    cancelledAt: formatDateTime(row.cancelledAt),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt ?? null,
  };
}

function mapReservationWithDetails(row, slotRows = null) {
  const reservation = mapReservation(row, slotRows);
  if (!reservation) return null;
  return {
    ...reservation,
    sportsGroundName: row.sportsGroundName ?? null,
    athleteFirstName: row.athleteFirstName ?? null,
    athleteSurName: row.athleteSurName ?? null,
    athletePhoneNumber: row.athletePhoneNumber ?? null,
  };
}

function memorySlots(item) {
  if (Array.isArray(item.slotList) && item.slotList.length > 0) return item.slotList;
  const startTimeList = normalizeStartTimeList(item.startTimeList, item.startTime);
  const priceEach =
    startTimeList.length > 0 ? Number(item.price) / startTimeList.length : Number(item.price);
  return startTimeList.map((startTime) => ({
    startTime,
    price: item.slotPrices?.[startTime] ?? priceEach,
  }));
}

function findActiveInMemory(sportsGroundId, date, startTime) {
  return [...memoryStore.state.reservations.values()].find((item) => {
    if (item.sportsGroundId !== sportsGroundId || item.date !== date) return false;
    if (!ACTIVE_STATES.includes(item.state)) return false;
    return memorySlots(item).some((slot) => slot.startTime === startTime);
  });
}

async function loadSlotsByReservationIds(ids) {
  if (ids.length === 0) return new Map();
  const [rows] = await pool.execute(
    `SELECT reservationId, startTime, price
     FROM reservation_slots
     WHERE reservationId IN (${placeholders(ids)})
     ORDER BY startTime ASC`,
    ids,
  );
  const map = new Map();
  for (const row of rows) {
    if (!map.has(row.reservationId)) map.set(row.reservationId, []);
    map.get(row.reservationId).push({
      startTime: formatTime(row.startTime),
      price: Number(row.price),
    });
  }
  return map;
}

async function create(reservation) {
  const startTimeList = normalizeStartTimeList(reservation.startTimeList, reservation.startTime);
  const slotList =
    Array.isArray(reservation.slotList) && reservation.slotList.length > 0
      ? reservation.slotList.map((slot) => ({
          startTime: formatTime(slot.startTime),
          price: Number(slot.price),
        }))
      : startTimeList.map((startTime) => ({
          startTime,
          price: Number(reservation.price) / startTimeList.length,
        }));
  const earliest = slotList[0].startTime;
  const totalPrice = slotList.reduce((sum, slot) => sum + Number(slot.price), 0);
  const activeSlot = 1;

  if (useMemory) {
    for (const slot of slotList) {
      if (findActiveInMemory(reservation.sportsGroundId, reservation.date, slot.startTime)) {
        throw new SlotTakenError({
          sportsGroundId: reservation.sportsGroundId,
          date: reservation.date,
          startTime: slot.startTime,
        });
      }
    }
    const now = new Date().toISOString();
    const row = {
      id: reservation.id,
      sportsGroundId: reservation.sportsGroundId,
      athleteId: reservation.athleteId,
      date: reservation.date,
      startTime: earliest,
      startTimeList: slotList.map((slot) => slot.startTime),
      slotList,
      slotPrices: Object.fromEntries(slotList.map((slot) => [slot.startTime, slot.price])),
      price: totalPrice,
      state: "created",
      note: reservation.note ?? null,
      rejectionReason: null,
      cancelledBy: null,
      cancelledAt: null,
      createdAt: now,
      updatedAt: null,
    };
    memoryStore.state.reservations.set(row.id, row);
    return mapReservation(row, slotList);
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    await connection.execute(
      `INSERT INTO reservations
        (id, sportsGroundId, athleteId, date, startTime, price, state, note, rejectionReason, cancelledBy, cancelledAt)
       VALUES (?, ?, ?, ?, ?, ?, 'created', ?, NULL, NULL, NULL)`,
      [
        reservation.id,
        reservation.sportsGroundId,
        reservation.athleteId,
        reservation.date,
        earliest,
        totalPrice,
        reservation.note ?? null,
      ],
    );
    for (const slot of slotList) {
      await connection.execute(
        `INSERT INTO reservation_slots
          (reservationId, sportsGroundId, date, startTime, price, activeSlot)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          reservation.id,
          reservation.sportsGroundId,
          reservation.date,
          slot.startTime,
          slot.price,
          activeSlot,
        ],
      );
    }
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (isActiveSlotConflict(error)) {
      const match = String(error.sqlMessage ?? "").match(/'(\d{2}:\d{2})/);
      throw new SlotTakenError({
        sportsGroundId: reservation.sportsGroundId,
        date: reservation.date,
        startTime: match?.[1] ?? slotList[0].startTime,
      });
    }
    throw error;
  } finally {
    connection.release();
  }
  return get(reservation.id);
}

async function get(id) {
  if (useMemory) {
    const row = memoryStore.state.reservations.get(id);
    return row ? mapReservation(row, memorySlots(row)) : null;
  }
  const [rows] = await pool.execute("SELECT * FROM reservations WHERE id = ?", [id]);
  if (!rows[0]) return null;
  const slots = await loadSlotsByReservationIds([id]);
  return mapReservation(rows[0], slots.get(id) ?? [{ startTime: formatTime(rows[0].startTime), price: Number(rows[0].price) }]);
}

async function getActiveBySlot(sportsGroundId, date, startTime) {
  if (useMemory) {
    const row = findActiveInMemory(sportsGroundId, date, startTime);
    return row ? mapReservation(row, memorySlots(row)) : null;
  }

  const [rows] = await pool.execute(
    `SELECT r.*
     FROM reservation_slots s
     JOIN reservations r ON r.id = s.reservationId
     WHERE s.sportsGroundId = ? AND s.date = ? AND s.startTime = ?
       AND s.activeSlot = 1
     LIMIT 1`,
    [sportsGroundId, date, startTime],
  );
  if (!rows[0]) return null;
  return get(rows[0].id);
}

function placeholders(list) {
  return list.map(() => "?").join(", ");
}

function mapOccupiedSlot(row) {
  return {
    sportsGroundId: row.sportsGroundId,
    date: formatDate(row.date),
    startTime: formatTime(row.startTime),
  };
}

async function listActiveBySportsGroundListAndDateRange(sportsGroundIdList, dateFrom, dateTo) {
  if (sportsGroundIdList.length === 0) return [];
  if (useMemory) {
    const result = [];
    for (const item of memoryStore.state.reservations.values()) {
      if (!sportsGroundIdList.includes(item.sportsGroundId)) continue;
      if (item.date < dateFrom || item.date > dateTo) continue;
      if (!ACTIVE_STATES.includes(item.state)) continue;
      for (const slot of memorySlots(item)) {
        result.push({
          sportsGroundId: item.sportsGroundId,
          date: item.date,
          startTime: slot.startTime,
        });
      }
    }
    return result;
  }
  const [rows] = await pool.execute(
    `SELECT sportsGroundId, DATE_FORMAT(\`date\`, '%Y-%m-%d') AS \`date\`, startTime
     FROM reservation_slots
     WHERE sportsGroundId IN (${placeholders(sportsGroundIdList)})
       AND \`date\` BETWEEN ? AND ?
       AND activeSlot = 1`,
    [...sportsGroundIdList, dateFrom, dateTo],
  );
  return rows.map(mapOccupiedSlot);
}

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
    const result = [];
    for (const item of memoryStore.state.reservations.values()) {
      if (!sportsGroundIdList.includes(item.sportsGroundId)) continue;
      if (item.date < dateFrom || item.date > dateTo) continue;
      for (const slot of memorySlots(item)) {
        result.push({
          id: item.id,
          sportsGroundId: item.sportsGroundId,
          date: item.date,
          startTime: slot.startTime,
          price: Number(slot.price),
          state: item.state,
        });
      }
    }
    return result.sort(
      (a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime),
    );
  }
  const [rows] = await pool.execute(
    `SELECT r.id, s.sportsGroundId, DATE_FORMAT(s.\`date\`, '%Y-%m-%d') AS \`date\`,
            s.startTime, s.price, r.state
     FROM reservation_slots s
     JOIN reservations r ON r.id = s.reservationId
     WHERE s.sportsGroundId IN (${placeholders(sportsGroundIdList)})
       AND s.\`date\` BETWEEN ? AND ?
     ORDER BY s.\`date\` ASC, s.startTime ASC`,
    [...sportsGroundIdList, dateFrom, dateTo],
  );
  return rows.map(mapSlotReservation);
}

async function listActiveBySportsGroundAndDate(sportsGroundId, date) {
  return listActiveBySportsGroundListAndDateRange([sportsGroundId], date, date);
}

async function syncSlotActiveFlags(id, state, connection = pool) {
  const activeSlot = ACTIVE_STATES.includes(state) ? 1 : null;
  await connection.execute(
    `UPDATE reservation_slots SET activeSlot = ? WHERE reservationId = ?`,
    [activeSlot, id],
  );
}

async function updateState(id, expectedState, newState, rejectionReason, cancelledBy) {
  const nowIso = new Date().toISOString();
  const setCancelledAt = newState === "cancelled";

  if (useMemory) {
    const row = memoryStore.state.reservations.get(id);
    if (!row || row.state !== expectedState) return null;
    row.state = newState;
    if (rejectionReason !== undefined) {
      row.rejectionReason = rejectionReason;
    }
    if (cancelledBy !== undefined) {
      row.cancelledBy = cancelledBy;
    }
    if (setCancelledAt) {
      row.cancelledAt = nowIso;
    }
    row.updatedAt = nowIso;
    return mapReservation(row, memorySlots(row));
  }

  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const params = [newState];
    let extraSql = "";
    if (rejectionReason !== undefined) {
      extraSql += ", rejectionReason = ?";
      params.push(rejectionReason);
    }
    if (cancelledBy !== undefined) {
      extraSql += ", cancelledBy = ?";
      params.push(cancelledBy);
    }
    if (setCancelledAt) {
      extraSql += ", cancelledAt = ?";
      params.push(nowIso.slice(0, 19).replace("T", " "));
    }
    params.push(id, expectedState);

    const [result] = await connection.execute(
      `UPDATE reservations
       SET state = ?${extraSql}
       WHERE id = ? AND state = ?`,
      params,
    );
    if (result.affectedRows === 0) {
      await connection.rollback();
      return null;
    }
    await syncSlotActiveFlags(id, newState, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  return get(id);
}

async function listByAthlete(athleteId) {
  if (useMemory) {
    return [...memoryStore.state.reservations.values()]
      .filter((item) => item.athleteId === athleteId)
      .map((item) => mapReservation(item, memorySlots(item)))
      .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
  }

  const [rows] = await pool.execute(
    `SELECT * FROM reservations
     WHERE athleteId = ?
     ORDER BY \`date\` ASC, startTime ASC`,
    [athleteId],
  );
  const slots = await loadSlotsByReservationIds(rows.map((row) => row.id));
  return rows.map((row) =>
    mapReservation(
      row,
      slots.get(row.id) ?? [{ startTime: formatTime(row.startTime), price: Number(row.price) }],
    ),
  );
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
        mapReservationWithDetails(
          {
            ...item,
            sportsGroundName: ground.name ?? null,
          },
          memorySlots(item),
        ),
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
  const slots = await loadSlotsByReservationIds(rows.map((row) => row.id));
  return rows.map((row) =>
    mapReservationWithDetails(
      row,
      slots.get(row.id) ?? [{ startTime: formatTime(row.startTime), price: Number(row.price) }],
    ),
  );
}

async function moveEndedReservations(now, fromState, changes) {
  const changedAt = new Date().toISOString();

  if (useMemory) {
    let movedCount = 0;
    for (const item of memoryStore.state.reservations.values()) {
      if (item.state !== fromState) continue;
      const slots = memorySlots(item);
      const lastStart = slots[slots.length - 1]?.startTime ?? item.startTime;
      if (hasSlotEnded(item.date, lastStart, now)) {
        Object.assign(item, changes, { updatedAt: changedAt });
        if (changes.state === "cancelled") item.cancelledAt = changedAt;
        movedCount += 1;
      }
    }
    return movedCount;
  }

  const columns = Object.keys(changes);
  const values = columns.map((column) => changes[column]);
  if (changes.state === "cancelled") {
    columns.push("cancelledAt");
    values.push(changedAt.slice(0, 19).replace("T", " "));
  }

  const { date, time } = getPragueDateTime(now);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      `SELECT r.id
       FROM reservations r
       JOIN (
         SELECT reservationId, MAX(startTime) AS lastStart
         FROM reservation_slots
         GROUP BY reservationId
       ) s ON s.reservationId = r.id
       WHERE r.state = ?
         AND r.\`date\` <= ?
         AND TIMESTAMP(r.\`date\`, s.lastStart) + INTERVAL 1 HOUR <= TIMESTAMP(?, ?)`,
      [fromState, date, date, time],
    );
    let movedCount = 0;
    for (const row of rows) {
      const [result] = await connection.execute(
        `UPDATE reservations SET ${columns.map((column) => `${column} = ?`).join(", ")} WHERE id = ? AND state = ?`,
        [...values, row.id, fromState],
      );
      if (result.affectedRows === 0) continue;
      await syncSlotActiveFlags(row.id, changes.state, connection);
      movedCount += 1;
    }
    await connection.commit();
    return movedCount;
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
}

function updateStateToCompleted(now) {
  return moveEndedReservations(now, "confirmed", { state: "completed" });
}

function cancelUnconfirmedAfterEnd(now) {
  return moveEndedReservations(now, "created", {
    state: "cancelled",
    rejectionReason: UNCONFIRMED_REASON,
    cancelledBy: "system_unconfirmed",
  });
}

export { SlotTakenError, normalizeStartTimeList };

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
  cancelUnconfirmedAfterEnd,
};
