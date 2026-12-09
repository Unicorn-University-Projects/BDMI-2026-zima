const ACTIVE_STATES = ["created", "confirmed"];

function timeToMinutes(value) {
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
}

function addOneHour(startTime) {
  const minutes = timeToMinutes(startTime) + 60;
  const hours = Math.floor(minutes / 60);
  return `${String(hours).padStart(2, "0")}:00`;
}

/** Schema: 1 = pondělí … 7 = neděle (JS getUTCDay: neděle = 0). */
function dayOfWeekFromDate(date) {
  const jsDay = new Date(`${date}T00:00:00.000Z`).getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

const pragueDateTimeFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Prague",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function getPragueDateTime(now = new Date()) {
  const parts = Object.fromEntries(
    pragueDateTimeFormat.formatToParts(now).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

function pragueLocalToUtc(date, startTime) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = startTime.split(":").map(Number);
  const wantedAsUtc = Date.UTC(year, month - 1, day, hour, minute);

  let guess = wantedAsUtc;
  for (let i = 0; i < 4; i += 1) {
    const parts = getPragueDateTime(new Date(guess));
    const [py, pm, pd] = parts.date.split("-").map(Number);
    const [ph, pmin] = parts.time.split(":").map(Number);
    const shownAsUtc = Date.UTC(py, pm - 1, pd, ph, pmin);
    const diff = wantedAsUtc - shownAsUtc;
    if (diff === 0) break;
    guess += diff;
  }

  const verified = getPragueDateTime(new Date(guess));
  const expectedTime = `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
  if (verified.date !== date || verified.time !== expectedTime) {
    return null;
  }
  return new Date(guess);
}

function hasSlotStarted(date, startTime, now = new Date()) {
  const startsAt = pragueLocalToUtc(date, startTime);
  if (!startsAt) return true;
  return startsAt.getTime() <= now.getTime();
}

function conflictsWithOpeningHours(reservation, openingHours) {
  const dayHours = openingHours.find((day) => day.dayOfWeek === dayOfWeekFromDate(reservation.date));
  if (!dayHours || dayHours.isClosed || !dayHours.openFrom || !dayHours.openTo) {
    return true;
  }
  return (
    timeToMinutes(reservation.startTime) < timeToMinutes(dayHours.openFrom) ||
    timeToMinutes(addOneHour(reservation.startTime)) > timeToMinutes(dayHours.openTo)
  );
}

function findConflictingReservations(reservations, openingHours, now = new Date()) {
  return reservations
    .filter((item) => ACTIVE_STATES.includes(item.state))
    .filter((item) => !hasSlotStarted(item.date, item.startTime, now))
    .filter((item) => conflictsWithOpeningHours(item, openingHours))
    .map((item) => ({
      id: item.id,
      date: item.date,
      startTime: item.startTime,
      state: item.state,
    }));
}

export {
  ACTIVE_STATES,
  addOneHour,
  dayOfWeekFromDate,
  findConflictingReservations,
  getPragueDateTime,
  hasSlotStarted,
};
