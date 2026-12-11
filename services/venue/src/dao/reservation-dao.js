import pool from "../db.js";
import memoryStore from "./memory-store.js";
import { ACTIVE_STATES } from "../utils/reservation-conflict.js";

const useMemory = process.env.VENUE_MEMORY_DB === "1";
const bookingUrl = process.env.BOOKING_URL;
const gatewaySecret = process.env.GATEWAY_INTERNAL_SECRET;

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
    date: formatDate(row.date),
    startTime: formatTime(row.startTime),
    state: row.state,
  };
}

async function listActiveFromBooking(sportsGroundId, venueId, { userId, role } = {}) {
  if (!bookingUrl || !venueId) return [];

  const url = new URL("/reservation/listByVenue", bookingUrl);
  url.searchParams.set("venueId", venueId);

  const response = await fetch(url, {
    headers: {
      "X-Gateway-Secret": gatewaySecret,
      ...(userId ? { "X-User-Id": userId } : {}),
      ...(role ? { "X-User-Role": role } : {}),
    },
  });

  if (!response.ok) return [];
  const { itemList = [] } = await response.json();
  return itemList
    .filter(
      (item) =>
        item.sportsGroundId === sportsGroundId && ACTIVE_STATES.includes(item.state),
    )
    .map(mapReservation);
}

async function listActiveBySportsGround(sportsGroundId, { venueId, userId, role } = {}) {
  if (useMemory) {
    const local = [...memoryStore.state.reservations.values()]
      .filter(
        (item) =>
          item.sportsGroundId === sportsGroundId && ACTIVE_STATES.includes(item.state),
      )
      .map(mapReservation);
    if (local.length > 0) return local;
    return listActiveFromBooking(sportsGroundId, venueId, { userId, role });
  }

  const [rows] = await pool.execute(
    `SELECT id, sportsGroundId, DATE_FORMAT(\`date\`, '%Y-%m-%d') AS \`date\`, startTime, state
     FROM reservations
     WHERE sportsGroundId = ?
       AND state IN ('created', 'confirmed')`,
    [sportsGroundId],
  );
  return rows.map(mapReservation);
}

export default {
  listActiveBySportsGround,
};
