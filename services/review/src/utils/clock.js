let fixedNow = null;

function now() {
  return fixedNow ? new Date(fixedNow) : new Date();
}

function setNow(value) {
  fixedNow = value == null ? null : new Date(value);
}

export default { now, setNow };
