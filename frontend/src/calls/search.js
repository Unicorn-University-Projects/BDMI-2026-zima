import { apiFetch } from './api';

// ==========================================
// VYHLEDÁVÁNÍ SPORTOVIŠŤ (BUC-01)
// ==========================================
//
// Volá booking `/sportsGround/search`. Výsledek mapuje do tvaru, který
// očekávají obrazovky výsledků (karty, prázdný stav).

function sortItems(itemList, sort) {
  const sorted = [...itemList];
  if (sort === 'rating') {
    return sorted.sort((a, b) => (b.rating?.average ?? 0) - (a.rating?.average ?? 0));
  }
  if (sort === 'name') {
    return sorted.sort((a, b) => a.name.localeCompare(b.name, 'cs'));
  }
  return sorted.sort((a, b) => (a.regularPrice ?? 0) - (b.regularPrice ?? 0));
}

function mapSearchItem(item) {
  const { sportsGround, venue, freeSlotCount, priceFrom, averageRating, ratingCount } = item;
  return {
    id: sportsGround.id,
    venueId: venue.id,
    sportCode: sportsGround.sport?.code ?? null,
    sportName: sportsGround.sport?.name ?? null,
    name: sportsGround.name,
    surface: sportsGround.surface,
    coverType: sportsGround.coverType,
    status: 'active',
    regularPrice: priceFrom == null ? null : Number(priceFrom),
    peakPrice: null,
    priceList: null,
    openingHours: [],
    venue: {
      id: venue.id,
      name: venue.name,
      street: venue.street,
      streetNumber: venue.streetNumber ?? null,
      city: venue.city
    },
    photoUrl: null,
    rating:
      averageRating == null
        ? null
        : { average: Number(averageRating), count: Number(ratingCount ?? 0) },
    availability: {
      freeSlotCount: Number(freeSlotCount ?? 0),
      firstFreeFrom: null
    }
  };
}

export async function searchSportsGrounds({ sport, lokalita, datum, sort } = {}) {
  if (!sport || !lokalita?.trim() || !datum) {
    return {
      itemList: [],
      total: 0,
      criteria: { sport, lokalita, datum, sort },
      nextFreeDate: null,
      widerAreaCity: lokalita ? `${lokalita.trim()} a okolí` : null
    };
  }

  const query = new URLSearchParams({
    sportCode: sport,
    city: lokalita.trim(),
    date: datum
  });

  const data = await apiFetch(`/booking/sportsGround/search?${query}`);
  const itemList = sortItems((data.itemList ?? []).map(mapSearchItem), sort);

  return {
    itemList,
    total: itemList.length,
    criteria: { sport, lokalita, datum, sort },
    nextFreeDate: data.nextAvailableDate ?? null,
    widerAreaCity: lokalita ? `${lokalita.trim()} a okolí` : null
  };
}
