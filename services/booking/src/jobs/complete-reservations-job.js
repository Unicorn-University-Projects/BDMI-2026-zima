import reservationDao from "../dao/reservation-dao.js";
import clock from "../utils/clock.js";

const INTERVAL_MS = 60 * 1000;

function startCompleteReservationsJob(intervalMs = INTERVAL_MS) {
  let running = false;

  async function run() {
    if (running) return;
    running = true;
    try {
      const completedCount = await reservationDao.updateStateToCompleted(clock.now());
      if (completedCount > 0) {
        console.log(`Rezervace presunute do historie: ${completedCount}`);
      }
    } catch (error) {
      console.error("Presun rezervaci do historie selhal:", error);
    } finally {
      running = false;
    }
  }

  const timer = setInterval(run, intervalMs);
  timer.unref();

  return {
    firstRun: run(),
    stop: () => clearInterval(timer),
  };
}

export default startCompleteReservationsJob;
