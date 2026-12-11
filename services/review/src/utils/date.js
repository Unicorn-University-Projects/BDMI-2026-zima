const pragueDateFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Prague",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function toPragueDate(value) {
  return pragueDateFormat.format(new Date(value));
}

function toMysqlDateTime(date) {
  return date.toISOString().slice(0, 19).replace("T", " ");
}

export { toMysqlDateTime, toPragueDate };
