const PRICE_MIN = 1;
const PRICE_MAX = 99999;

export const PRICE_ERROR = 'Zadej cenu od 1 do 99 999 Kč, nejvýše na dvě desetinná místa.';

export function isValidPrice(value) {
  const price = Number(value);
  if (!Number.isFinite(price) || price < PRICE_MIN || price > PRICE_MAX) return false;
  const cents = price * 100;
  return Math.abs(cents - Math.round(cents)) < 1e-6;
}
