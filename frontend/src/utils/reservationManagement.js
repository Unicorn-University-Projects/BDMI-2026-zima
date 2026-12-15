import { dayOfWeekFromIsoDate } from './reservation';
import { addDays, shortDateLabel } from './slotDates';

// ==========================================
// PŘEHLED REZERVACÍ PROVOZOVATELE – POMOCNÉ FUNKCE (US-09)
// ==========================================
//
// Čisté funkce bez Reactu: týden, mřížka obsazenosti, časová osa dne
// a popisky. Datum je vždy text "RRRR-MM-DD", hodina celé číslo.

const DAYS_LONG_LOWER = ['pondělí', 'úterý', 'středa', 'čtvrtek', 'pátek', 'sobota', 'neděle'];
const DAYS_SHORT_LOWER = ['po', 'út', 'st', 'čt', 'pá', 'so', 'ne'];

// Stavy, které drží slot obsazený (zrušená rezervace slot uvolní).
const OCCUPYING_STATES = ['created', 'confirmed', 'completed'];

const DEFAULT_FROM = 8;
const DEFAULT_TO = 22;

function parts(date) {
  const [year, month, day] = date.split('-').map(Number);
  return { year, month, day };
}

export function pad(hour) {
  return String(hour).padStart(2, '0');
}

// "17:00" -> 17, "08:00:00" -> 8
export function hourOf(time) {
  return Number(String(time).split(':')[0]);
}

// ---------- Týden ----------

export function weekStart(date) {
  return addDays(date, -(dayOfWeekFromIsoDate(date) - 1));
}

export function weekDays(start) {
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

// "2.–8. 11. 2026", přes hranici měsíce "30. 11.–6. 12. 2026"
export function weekRangeLabel(start) {
  const a = parts(start);
  const b = parts(addDays(start, 6));

  if (a.year !== b.year) {
    return `${a.day}. ${a.month}. ${a.year}–${b.day}. ${b.month}. ${b.year}`;
  }
  if (a.month !== b.month) {
    return `${a.day}. ${a.month}.–${b.day}. ${b.month}. ${b.year}`;
  }
  return `${a.day}.–${b.day}. ${b.month}. ${b.year}`;
}

// "úterý 3. 11."
export function dayLongLabel(date) {
  const { month, day } = parts(date);
  return `${DAYS_LONG_LOWER[dayOfWeekFromIsoDate(date) - 1]} ${day}. ${month}.`;
}

// "út 3. 11."
export function dayShortLabel(date) {
  return shortDateLabel(date).toLowerCase();
}

// Čas vytvoření rezervace: "po 2. 11. 9:14" (pražský čas)
export function createdLabel(createdAt) {
  if (!createdAt) return '';
  const value = new Date(createdAt);
  if (Number.isNaN(value.getTime())) return '';

  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Prague',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      hourCycle: 'h23'
    })
      .formatToParts(value)
      .map(part => [part.type, part.value])
  );

  const isoDate = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  const weekday = DAYS_SHORT_LOWER[dayOfWeekFromIsoDate(isoDate) - 1];
  return `${weekday} ${Number(p.day)}. ${Number(p.month)}. ${Number(p.hour)}:${p.minute}`;
}

// ---------- Sportovec ----------

export function athleteName(reservation) {
  const name = [reservation.athleteFirstName, reservation.athleteSurName]
    .filter(Boolean)
    .join(' ')
    .trim();
  return name || 'Sportovec';
}

export function athleteInitials(reservation) {
  const initials = `${reservation.athleteFirstName?.[0] ?? ''}${reservation.athleteSurName?.[0] ?? ''}`;
  return initials.toUpperCase() || '?';
}

// Příjmení na -ová / -á: v hláškách je „dostala“, jinak „dostal“.
export function isFeminine(reservation) {
  return /(ová|á)$/i.test(reservation.athleteSurName ?? '');
}

export const STATE_LABELS = {
  created: 'Čeká na potvrzení',
  confirmed: 'Potvrzená',
  cancelled: 'Zrušená',
  rejected: 'Zamítnutá',
  completed: 'Proběhlá'
};

// ---------- Otevírací doba ----------

// { from, to } v hodinách (konec je první hodina, kdy už je zavřeno), nebo null.
export function openRange(sportsGround, date) {
  const dayOfWeek = dayOfWeekFromIsoDate(date);
  const day = (sportsGround.openingHours ?? []).find(item => Number(item.dayOfWeek) === dayOfWeek);
  const from = day?.openFrom == null ? null : hourOf(day.openFrom);
  const to = day?.openTo == null ? null : hourOf(day.openTo);

  if (!day || day.isClosed || !Number.isInteger(from) || !Number.isInteger(to) || to <= from) {
    return null;
  }
  return { from, to };
}

// ---------- Mřížka obsazenosti ----------

function occupying(reservation) {
  return OCCUPYING_STATES.includes(reservation.state);
}

// Sloupce mřížky: od nejčasnějšího otevření po nejpozdější zavření sportovišť
// ten den, rozšířené o hodiny existujících rezervací. Bez otevírací doby 8–21.
export function gridHours(sportsGrounds, date, reservations) {
  let from = Infinity;
  let to = -Infinity;

  sportsGrounds.forEach(ground => {
    const range = openRange(ground, date);
    if (range) {
      from = Math.min(from, range.from);
      to = Math.max(to, range.to);
    }
  });

  reservations.filter(r => r.date === date && occupying(r)).forEach(r => {
    const times = r.startTimeList?.length ? r.startTimeList : [r.startTime];
    times.forEach(startTime => {
      const hour = hourOf(startTime);
      from = Math.min(from, hour);
      to = Math.max(to, hour + 1);
    });
  });

  if (!Number.isFinite(from)) {
    from = DEFAULT_FROM;
    to = DEFAULT_TO;
  }

  return Array.from({ length: to - from }, (_, i) => from + i);
}

// Stav jedné buňky: 'confirmed' | 'created' | 'free' | 'closed' (+ rezervace).
function coversHour(reservation, hour) {
  const times = reservation.startTimeList?.length
    ? reservation.startTimeList
    : [reservation.startTime];
  return times.some(startTime => hourOf(startTime) === hour);
}

export function cellFor(sportsGround, date, hour, reservations) {
  const reservation = reservations.find(
    r =>
      r.sportsGroundId === sportsGround.id &&
      r.date === date &&
      coversHour(r, hour) &&
      occupying(r)
  );

  if (reservation) {
    return {
      status: reservation.state === 'created' ? 'created' : 'confirmed',
      reservation
    };
  }

  const range = openRange(sportsGround, date);
  if (!range || hour < range.from || hour >= range.to) {
    return { status: 'closed', reservation: null };
  }
  return { status: 'free', reservation: null };
}

// ---------- Časová osa sportoviště v detailu ----------

// Řádky „15:00–17:00 Obsazeno“, „17:00–18:00 Tato rezervace“, „18:00–22:00 Volno“.
// Sousední volné nebo cizí hodiny se spojují, tato rezervace má vlastní řádek.
export function buildDayTimeline(sportsGround, date, reservations, currentId) {
  const sameDay = reservations.filter(
    r => r.sportsGroundId === sportsGround.id && r.date === date && occupying(r)
  );

  const current = sameDay.find(r => r.id === currentId);
  let range = openRange(sportsGround, date);

  // Zavřený den s existující rezervací (změna otevírací doby): ukážeme aspoň rezervace.
  if (!range && sameDay.length > 0) {
    const hours = sameDay.flatMap(r =>
      (r.startTimeList?.length ? r.startTimeList : [r.startTime]).map(hourOf)
    );
    range = { from: Math.min(...hours), to: Math.max(...hours) + 1 };
  }
  if (!range) return [];

  const rows = [];
  for (let hour = range.from; hour < range.to; hour += 1) {
    const reservation = sameDay.find(r => coversHour(r, hour));
    let kind = 'free';
    if (reservation) {
      kind = reservation.id === currentId ? 'current' : 'busy';
    }

    const last = rows[rows.length - 1];
    if (last && last.kind === kind && kind !== 'current') {
      last.to = hour + 1;
    } else {
      rows.push({ kind, from: hour, to: hour + 1, reservation: kind === 'current' ? current : null });
    }
  }

  return rows.map(row => ({
    ...row,
    label: `${pad(row.from)}:00–${pad(row.to)}:00`
  }));
}
