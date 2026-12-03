const START_HOUR_PATTERN = /^([01]\d|2[0-3]):00$/;
const END_HOUR_PATTERN = /^([01]\d|2[0-3]|24):00$/;

const pragueDateTimeFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Prague",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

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

function getPragueDateTime(now) {
  const parts = Object.fromEntries(
    pragueDateTimeFormat.formatToParts(now).map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
  };
}

/** Převod lokálního data+času Europe/Prague na UTC Instant; null = neexistující hodina (DST). */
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

function isValidPragueLocalDateTime(date, startTime) {
  return pragueLocalToUtc(date, startTime) != null;
}

function isSlotInPast(date, startTime, now = new Date()) {
  const pragueNow = getPragueDateTime(now);
  return date < pragueNow.date || (date === pragueNow.date && startTime <= pragueNow.time);
}

/** Sportovec smí zrušit jen pokud do začátku slotu zbývá alespoň 24 hodin. */
function canAthleteCancel(date, startTime, now = new Date()) {
  const startsAt = pragueLocalToUtc(date, startTime);
  if (!startsAt) return false;
  return startsAt.getTime() - now.getTime() >= 24 * 60 * 60 * 1000;
}

function hasSlotEnded(date, startTime, now = new Date()) {
  const pragueNow = getPragueDateTime(now);
  return date < pragueNow.date || (date === pragueNow.date && addOneHour(startTime) <= pragueNow.time);
}

function isWithinOpeningHours(dayHours, startTime) {
  if (!dayHours || dayHours.isClosed || !dayHours.openFrom || !dayHours.openTo) {
    return false;
  }
  if (!START_HOUR_PATTERN.test(startTime) || !END_HOUR_PATTERN.test(dayHours.openTo)) {
    return false;
  }
  const endTime = addOneHour(startTime);
  return (
    timeToMinutes(startTime) >= timeToMinutes(dayHours.openFrom) &&
    timeToMinutes(endTime) <= timeToMinutes(dayHours.openTo)
  );
}

function resolveSlotPrice(priceList, dayOfWeek, startTime) {
  const basePrice = Number(priceList.basePrice ?? priceList.regularPrice);
  const hasPeak = Boolean(priceList.hasPeak);
  const peakDays = priceList.peakDays ?? [];
  const inPeak =
    hasPeak &&
    peakDays.map(Number).includes(dayOfWeek) &&
    timeToMinutes(priceList.peakFrom) <= timeToMinutes(startTime) &&
    timeToMinutes(startTime) < timeToMinutes(priceList.peakTo);

  return {
    price: inPeak ? Number(priceList.peakPrice) : basePrice,
    isPeak: inPeak,
  };
}

export {
  addOneHour,
  canAthleteCancel,
  dayOfWeekFromDate,
  getPragueDateTime,
  hasSlotEnded,
  isSlotInPast,
  isValidPragueLocalDateTime,
  isWithinOpeningHours,
  pragueLocalToUtc,
  resolveSlotPrice,
  timeToMinutes,
};
