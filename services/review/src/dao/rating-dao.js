import pool, { useMemory } from "../db.js";
import memoryStore from "./memory-store.js";
import { toMysqlDateTime, toPragueDate } from "../utils/date.js";

const RESERVATION_UNIQUE_INDEX = "uq_ratings_reservation";

const SELECT_RATING = `
  SELECT rt.id, rt.reservationId, r.athleteId, r.sportsGroundId, rt.rating, rt.comment, rt.createdAt
  FROM ratings rt
  JOIN reservations r ON r.id = rt.reservationId`;

class AlreadyRatedError extends Error {
  constructor(reservationId) {
    super(`Reservation ${reservationId} already has a rating`);
    this.name = "AlreadyRatedError";
    this.reservationId = reservationId;
  }
}

function mapRating(row) {
  return {
    id: row.id,
    reservationId: row.reservationId,
    athleteId: row.athleteId,
    sportsGroundId: row.sportsGroundId,
    stars: Number(row.rating),
    date: toPragueDate(row.createdAt),
    comment: row.comment ?? null,
  };
}

function roundToOneDecimal(value) {
  return Math.round(Number(value) * 10) / 10;
}

function placeholders(list) {
  return list.map(() => "?").join(", ");
}

function memoryRows(filter) {
  return [...memoryStore.state.ratings.values()]
    .filter(filter)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
}

async function create(rating) {
  const row = {
    id: rating.id,
    reservationId: rating.reservationId,
    athleteId: rating.athleteId,
    sportsGroundId: rating.sportsGroundId,
    rating: rating.stars,
    comment: rating.comment ?? null,
    createdAt: rating.createdAt.toISOString(),
  };

  if (useMemory) {
    if (memoryRows((item) => item.reservationId === row.reservationId).length > 0) {
      throw new AlreadyRatedError(row.reservationId);
    }
    memoryStore.state.ratings.set(row.id, row);
    return mapRating(row);
  }

  try {
    await pool.execute(
      `INSERT INTO ratings (id, reservationId, rating, comment, createdAt)
       VALUES (?, ?, ?, ?, ?)`,
      [row.id, row.reservationId, row.rating, row.comment, toMysqlDateTime(rating.createdAt)],
    );
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY" && String(e.sqlMessage ?? e.message).includes(RESERVATION_UNIQUE_INDEX)) {
      throw new AlreadyRatedError(row.reservationId);
    }
    throw e;
  }
  return mapRating(row);
}

async function getByReservation(reservationId) {
  if (useMemory) {
    const [row] = memoryRows((item) => item.reservationId === reservationId);
    return row ? mapRating(row) : null;
  }
  const [rows] = await pool.execute(`${SELECT_RATING} WHERE rt.reservationId = ?`, [reservationId]);
  return rows[0] ? mapRating(rows[0]) : null;
}

async function listBySportsGround(sportsGroundId, { pageIndex, pageSize }) {
  const offset = pageIndex * pageSize;

  if (useMemory) {
    const rows = memoryRows((item) => item.sportsGroundId === sportsGroundId);
    return {
      itemList: rows.slice(offset, offset + pageSize).map(mapRating),
      pageInfo: { pageIndex, pageSize, total: rows.length },
    };
  }

  const [[{ total }]] = await pool.execute(
    `SELECT COUNT(*) AS total
     FROM ratings rt
     JOIN reservations r ON r.id = rt.reservationId
     WHERE r.sportsGroundId = ?`,
    [sportsGroundId],
  );
  const [rows] = await pool.execute(
    `${SELECT_RATING}
     WHERE r.sportsGroundId = ?
     ORDER BY rt.createdAt DESC, rt.id DESC
     LIMIT ? OFFSET ?`,
    [sportsGroundId, String(pageSize), String(offset)],
  );
  return {
    itemList: rows.map(mapRating),
    pageInfo: { pageIndex, pageSize, total: Number(total) },
  };
}

async function listByReservationList(reservationIdList) {
  if (useMemory) {
    return {
      itemList: memoryRows((item) => reservationIdList.includes(item.reservationId)).map(mapRating),
    };
  }
  const [rows] = await pool.execute(
    `${SELECT_RATING}
     WHERE rt.reservationId IN (${placeholders(reservationIdList)})
     ORDER BY rt.createdAt DESC, rt.id DESC`,
    reservationIdList,
  );
  return { itemList: rows.map(mapRating) };
}

async function getAverageBySportsGround(sportsGroundId) {
  let summary;
  if (useMemory) {
    const starList = memoryRows((item) => item.sportsGroundId === sportsGroundId).map((item) => item.rating);
    summary = {
      averageRating: starList.reduce((sum, stars) => sum + stars, 0) / (starList.length || 1),
      ratingCount: starList.length,
    };
  } else {
    [[summary]] = await pool.execute(
      `SELECT AVG(rt.rating) AS averageRating, COUNT(*) AS ratingCount
       FROM ratings rt
       JOIN reservations r ON r.id = rt.reservationId
       WHERE r.sportsGroundId = ?`,
      [sportsGroundId],
    );
  }

  const ratingCount = Number(summary.ratingCount);
  return {
    averageRating: ratingCount > 0 ? roundToOneDecimal(summary.averageRating) : null,
    ratingCount,
  };
}

export { AlreadyRatedError };

export default {
  create,
  getByReservation,
  listBySportsGround,
  listByReservationList,
  getAverageBySportsGround,
};
