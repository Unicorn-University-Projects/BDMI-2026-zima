import pool from "../db.js";

let ready;
let hasCancelledAt = false;

async function columnExists(tableName, columnName) {
  const [rows] = await pool.execute(
    `SELECT 1 AS ok
     FROM information_schema.COLUMNS
     WHERE TABLE_SCHEMA = DATABASE()
       AND TABLE_NAME = ?
       AND COLUMN_NAME = ?
     LIMIT 1`,
    [tableName, columnName],
  );
  return rows.length > 0;
}

async function tryAddCancelledAt() {
  try {
    await pool.execute("ALTER TABLE reservations ADD COLUMN cancelledAt DATETIME NULL");
    return true;
  } catch (e) {
    if (e.errno === 1060 || e.code === "ER_DUP_FIELDNAME") {
      return true;
    }
    // Bez ALTER práv (typicky sdílená DB) nesmí služba spadnout – DAO běží bez sloupce.
    console.warn(
      `[booking] Sloupec reservations.cancelledAt chybí a ALTER TABLE selhalo (${e.code ?? e.errno ?? "error"}). ` +
        "Spusťte db/migrations/002_reservations_cancelled_at.sql jako správce DB. Do té doby se cancelledAt neukládá.",
    );
    return false;
  }
}

async function ensureSchema() {
  if (process.env.BOOKING_MEMORY_DB === "1") {
    hasCancelledAt = true;
    return { hasCancelledAt };
  }
  if (ready) return ready;

  ready = (async () => {
    try {
      hasCancelledAt = await columnExists("reservations", "cancelledAt");
      if (!hasCancelledAt) {
        hasCancelledAt = await tryAddCancelledAt();
        if (hasCancelledAt) {
          hasCancelledAt = await columnExists("reservations", "cancelledAt");
        }
      }
    } catch (e) {
      // Chyba information_schema / připojení – raději bezpečný fallback než 500 na každém requestu.
      console.warn(
        `[booking] Kontrola schématu reservations.cancelledAt selhala (${e.code ?? e.message}). ` +
          "Předpokládám, že sloupec chybí, dokud migrace 002 neproběhne.",
      );
      hasCancelledAt = false;
    }
    return { hasCancelledAt };
  })();

  return ready;
}

function hasCancelledAtColumn() {
  return hasCancelledAt;
}

export { hasCancelledAtColumn };
export default ensureSchema;
