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

function isSlotInPast(date, startTime, now = new Date()) {
  const pragueNow = getPragueDateTime(now);
  return date < pragueNow.date || (date === pragueNow.date && startTime <= pragueNow.time);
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
  dayOfWeekFromDate,
  getPragueDateTime,
  hasSlotEnded,
  isSlotInPast,
  isWithinOpeningHours,
  resolveSlotPrice,
  timeToMinutes,
};
