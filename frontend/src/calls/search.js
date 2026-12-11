import { apiFetch } from './api';

// ==========================================
// VYHLEDÁVÁNÍ SPORTOVIŠŤ (BUC-01)
// ==========================================
//
// Jediné místo, které komponenty volají.
// Backend: GET /booking/sportsGround/search?sportCode=…&city=…&date=RRRR-MM-DD
// Odpověď: { date, itemList, nextAvailableDate }
// Položka:  { sportsGround: { id, name, surface, coverType, sport },
//             venue: { id, name, street, city },
//             freeSlotCount, priceFrom, averageRating, ratingCount }
//
// Sport, město i datum jsou povinné a hledat smí jen přihlášený sportovec –
// formulář proto kritéria kontroluje už před odesláním.

// Karta výsledku čeká sportoviště naplocho, backend posílá sportoviště
// a areál zvlášť. Mapování je tady, ať komponenty o tvaru API nevědí.
function mapSearchResult(item) {
  const { sportsGround, venue } = item;

  return {
    id: sportsGround.id,
    name: sportsGround.name,
    surface: sportsGround.surface,
    coverType: sportsGround.coverType,
    sportCode: sportsGround.sport?.code ?? '',
    sportName: sportsGround.sport?.name ?? '',
    venueId: venue.id,
    venue: {
      id: venue.id,
      name: venue.name,
      street: venue.street,
      city: venue.city
    },
    // Cena od = nejnižší cena volného slotu v hledaný den.
    regularPrice: Number(item.priceFrom),
    freeSlotCount: item.freeSlotCount,
    // Bez hodnocení se hvězdička na kartě vůbec neukáže, proto null.
    rating:
      item.averageRating == null
        ? null
        : { average: Number(item.averageRating), count: item.ratingCount ?? 0 }
  };
}

// Backend řadí podle názvu areálu, obrazovka nabízí i cenu a hodnocení.
// Přeřadit se dá až po namapování, kde jsou hodnoty naplocho.
function sortItems(itemList, sort) {
  const sorted = [...itemList];
  if (sort === 'rating') {
    return sorted.sort((a, b) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0));
  }
  if (sort === 'name') {
    return sorted.sort((a, b) => a.name.localeCompare(b.name, 'cs'));
  }
  return sorted.sort((a, b) => a.regularPrice - b.regularPrice);
}

export async function searchSportsGrounds({ sport, lokalita, datum, sort } = {}) {
  const query = new URLSearchParams({
    sportCode: sport ?? '',
    city: (lokalita ?? '').trim(),
    date: datum ?? ''
  });

  const data = await apiFetch(`/booking/sportsGround/search?${query}`);
  const itemList = sortItems((data.itemList ?? []).map(mapSearchResult), sort);

  return {
    itemList,
    total: itemList.length,
    // Pro prázdný stav (1.2-A1): kdy je nejbližší volno.
    nextFreeDate: data.nextAvailableDate ?? null
  };
}
