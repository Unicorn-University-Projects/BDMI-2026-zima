import app, { SERVICE_NAME } from "./app.js";
import ensureSchema from "./dao/ensure-schema.js";
import startCompleteReservationsJob from "./jobs/complete-reservations-job.js";

const PORT = process.env.PORT || 4003;

async function start() {
  try {
    await ensureSchema();
  } catch (e) {
    console.warn(`[booking] ensureSchema při startu: ${e.message}`);
  }

  app.listen(PORT, (error) => {
    if (error) throw error;
    console.log(`${SERVICE_NAME} bezi, port: ${PORT}`);
    startCompleteReservationsJob();
  });
}

start();
