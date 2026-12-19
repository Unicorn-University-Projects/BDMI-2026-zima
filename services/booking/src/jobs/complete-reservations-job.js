import reservationDao from "../dao/reservation-dao.js";
import clock from "../utils/clock.js";

const INTERVAL_MS = 60 * 1000;

function startCompleteReservationsJob(intervalMs = INTERVAL_MS) {
  let running = false;

  async function run() {
    if (running) return;
    running = true;
    try {
      const now = clock.now();
      const completedCount = await reservationDao.updateStateToCompleted(now);
      if (completedCount > 0) {
        console.log(`Rezervace presunute do historie: ${completedCount}`);
      }
      const unconfirmedCount = await reservationDao.cancelUnconfirmedAfterEnd(now);
      if (unconfirmedCount > 0) {
        console.log(`Nepotvrzene rezervace zrusene po terminu: ${unconfirmedCount}`);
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
