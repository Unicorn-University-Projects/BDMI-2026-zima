const bookingUrl = process.env.BOOKING_URL || "http://127.0.0.1:4003";
const gatewaySecret = process.env.GATEWAY_INTERNAL_SECRET;
const TIMEOUT_MS = 5000;

class ReservationAccessDeniedError extends Error {
  constructor(id) {
    super(`Booking denied access to reservation ${id}`);
    this.name = "ReservationAccessDeniedError";
  }
}

class BookingUnavailableError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "BookingUnavailableError";
  }
}

async function get(id, { userId, role }) {
  const url = new URL("/reservation/get", bookingUrl);
  url.searchParams.set("id", id);

  let response;
  try {
    response = await fetch(url, {
      headers: {
        "X-Gateway-Secret": gatewaySecret,
        "X-User-Id": userId,
        "X-User-Role": role,
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new BookingUnavailableError("Booking reservation/get is not reachable", { cause: error });
  }

  if (response.status === 404) return null;
  if (response.status === 403) throw new ReservationAccessDeniedError(id);
  if (!response.ok) {
    const body = await response.text();
    throw new BookingUnavailableError(`Booking reservation/get failed (${response.status}): ${body}`);
  }

  const { reservation } = await response.json();
  return reservation;
}

export { BookingUnavailableError, ReservationAccessDeniedError };

export default { get };
