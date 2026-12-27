import { apiFetch } from './api';

// ==========================================
// HODNOCENÍ SPORTOVIŠŤ (US-07)
// ==========================================
//
// Hodnotí se rezervace, ne sportoviště: review služba váže hodnocení na
// reservationId, pustí dál jen proběhlou rezervaci jejího autora a víc
// než jedno hodnocení k téže rezervaci odmítne (409).
//
// Průměr za sportoviště chodí rovnou v odpovědi, takže obrazovka kvůli
// němu nemusí volat ještě list.

// Review service bere komentář do 500 znaků. V init.sql je sloupec
// VARCHAR(1000), ale závazná je ta nižší hodnota z validace.
export const COMMENT_MAX_LENGTH = 500;

function mapRating(rating) {
  return {
    id: rating.id,
    reservationId: rating.reservationId,
    sportsGroundId: rating.sportsGroundId,
    athleteId: rating.athleteId ?? null,
    isMine: Boolean(rating.isMine),
    stars: Number(rating.stars),
    comment: rating.comment ?? '',
    date: rating.date
  };
}

// Rozložení hvězdiček (kolik pětek, kolik čtyřek…) backend neposílá,
// dopočítává se z načtených hodnocení. Proto se bere rovnou nejvyšší
// povolená stránka – do tolika hodnocení sedí histogram přesně.
const MAX_PAGE_SIZE = 1000;

export async function listRatingsBySportsGround(sportsGroundId, signal) {
  const query = new URLSearchParams({
    sportsGroundId,
    pageSize: String(MAX_PAGE_SIZE)
  });

  const data = await apiFetch(`/review/rating/list?${query}`, { signal });
  const itemList = (data.itemList ?? []).map(mapRating);

  return {
    itemList,
    averageRating: data.averageRating == null ? null : Number(data.averageRating),
    ratingCount: Number(data.ratingCount ?? 0),
    // Kolik hodnocení se vešlo do stránky – nad tím histogram nesedí.
    loadedCount: itemList.length
  };
}

// Které z rezervací už mají hodnocení – vrací mapu reservationId → hodnocení.
// Seznam rezervací se podle ní rozhoduje, jestli nabídne „Ohodnotit“.
//
// Chyba se vyhazuje: dřív se zahazovala a prázdná mapa vypadala stejně
// jako „nic ohodnoceného“, takže při výpadku review služby nabízel přehled
// hodnocení i u rezervací, které už ohodnocené byly. Volající si pak sám
// rozhodne, co s tím – hodnocení je jen doplněk obrazovky.
export async function mapRatingsByReservation(reservationIdList, signal) {
  if (!reservationIdList?.length) return new Map();

  const query = new URLSearchParams({ reservationIdList: reservationIdList.join(',') });
  const data = await apiFetch(`/review/rating/list?${query}`, { signal });
  return new Map((data.itemList ?? []).map(item => [item.reservationId, mapRating(item)]));
}

// { 5: 13, 4: 5, 3: 1, 2: 0, 1: 0 }
export function ratingDistribution(itemList) {
  const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  for (const { stars } of itemList) {
    if (counts[stars] !== undefined) counts[stars] += 1;
  }
  return counts;
}

export async function createRating({ reservationId, stars, comment }) {
  const dtoOut = await apiFetch('/review/rating/create', {
    method: 'POST',
    body: JSON.stringify({
      reservationId,
      stars,
      // Prázdný komentář neposíláme, je nepovinný.
      ...(comment?.trim() ? { comment: comment.trim() } : {})
    })
  });

  return {
    rating: mapRating(dtoOut.rating),
    averageRating: dtoOut.averageRating == null ? null : Number(dtoOut.averageRating),
    ratingCount: Number(dtoOut.ratingCount ?? 0)
  };
}
