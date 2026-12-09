import sportsGroundDao from "../dao/sports-ground-dao.js";
import venueDao from "../dao/venue-dao.js";

function mapVenueContact(venue) {
  if (!venue) return null;
  return {
    venueId: venue.id,
    name: venue.name,
    phoneNumber: venue.phoneNumber ?? venue.phone ?? null,
    emailAddress: venue.emailAddress ?? venue.email ?? null,
  };
}

function formatVenueAddress(venue) {
  if (!venue) return null;
  const street = [venue.street, venue.streetNumber].filter(Boolean).join(" ");
  return [street, venue.city].filter(Boolean).join(", ") || null;
}

async function enrichReservation(reservation, requestContext = {}) {
  if (!reservation) return null;

  const sportsGround = await sportsGroundDao.get(reservation.sportsGroundId, requestContext);
  const venueId = sportsGround?.venueId ?? sportsGround?.venue?.id ?? null;
  const venue =
    (venueId ? await venueDao.get(venueId, requestContext) : null) ??
    sportsGround?.venue ??
    null;
  const venueContact = mapVenueContact(venue);

  return {
    ...reservation,
    sportsGroundName: sportsGround?.name ?? reservation.sportsGroundName ?? null,
    venueName: venue?.name ?? sportsGround?.venue?.name ?? null,
    venueAddress: formatVenueAddress(venue) ?? formatVenueAddress(sportsGround?.venue),
    venueContact,
    venue: venue
      ? {
          id: venue.id,
          name: venue.name,
          street: venue.street,
          streetNumber: venue.streetNumber ?? null,
          city: venue.city,
          phoneNumber: venueContact.phoneNumber,
          emailAddress: venueContact.emailAddress,
        }
      : null,
  };
}

export { enrichReservation, mapVenueContact };
