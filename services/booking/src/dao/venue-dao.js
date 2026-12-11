// Čtení areálů pro vyhledávání (tabulku venues vlastní služba venue).
import pool, { useMemory } from "../db.js";
import memoryStore from "./memory-store.js";

const venueUrl = process.env.VENUE_URL;
const gatewaySecret = process.env.GATEWAY_INTERNAL_SECRET;

// "Žižkov" -> "zizkov"
function normalize(value) {
  return String(value)
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .trim();
}

function escapeLike(value) {
  return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

function mapVenue(row) {
  if (!row) return null;
  return {
    id: row.id,
    operatorId: row.operatorId,
    name: row.name,
    street: row.street,
    streetNumber: row.streetNumber ?? null,
    city: row.city,
    phone: row.phone ?? row.phoneNumber ?? null,
    email: row.email ?? row.emailAddress ?? null,
    phoneNumber: row.phoneNumber ?? row.phone ?? null,
    emailAddress: row.emailAddress ?? row.email ?? null,
  };
}

async function getFromVenue(id, { userId, role } = {}) {
  if (!venueUrl) return null;

  const url = new URL("/venue/get", venueUrl);
  url.searchParams.set("id", id);

  const response = await fetch(url, {
    headers: {
      "X-Gateway-Secret": gatewaySecret,
      ...(userId ? { "X-User-Id": userId } : {}),
      ...(role ? { "X-User-Role": role } : {}),
    },
  });

  if (response.status === 404) return null;
  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Venue venue/get failed (${response.status}): ${body}`);
  }

  const { venue } = await response.json();
  return mapVenue(venue);
}

async function get(id, requestContext = {}) {
  if (useMemory) {
    const seeded = mapVenue(memoryStore.state.venues.find((item) => item.id === id));
    return seeded ?? getFromVenue(id, requestContext);
  }
  const [rows] = await pool.execute(
    "SELECT id, operatorId, name, street, streetNumber, city, phone, email FROM venues WHERE id = ?",
    [id],
  );
  return mapVenue(rows[0]);
}

// Areály, jejichž město začíná zadaným textem, bez ohledu na velikost písmen
// a diakritiku (Application Model, Venue.listByCity): "olom" najde "Olomouc",
// "praha" najde "Praha 4".
async function listByCity(city) {
  if (useMemory) {
    const prefix = normalize(city);
    return memoryStore.state.venues
      .filter((venue) => normalize(venue.city).startsWith(prefix))
      .map(({ id, name, street, city: venueCity }) => ({ id, name, street, city: venueCity }))
      .sort((a, b) => a.name.localeCompare(b.name, "cs"));
  }
  // utf8mb4_unicode_ci nerozlišuje velikost písmen ani diakritiku.
  const [rows] = await pool.execute(
    `SELECT id, name, street, city
     FROM venues
     WHERE city COLLATE utf8mb4_unicode_ci LIKE ?
     ORDER BY name ASC`,
    [`${escapeLike(city.trim())}%`],
  );
  return rows;
}

export default {
  get,
  listByCity,
};
