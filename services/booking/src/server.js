import app, { SERVICE_NAME } from "./app.js";
import startCompleteReservationsJob from "./jobs/complete-reservations-job.js";

const PORT = process.env.PORT || 4003;

app.listen(PORT, (error) => {
  if (error) throw error;
  console.log(`${SERVICE_NAME} bezi, port: ${PORT}`);
  startCompleteReservationsJob();
});
