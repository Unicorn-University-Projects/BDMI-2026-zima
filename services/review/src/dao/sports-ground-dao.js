const venueUrl = process.env.VENUE_URL || "http://127.0.0.1:4002";
const gatewaySecret = process.env.GATEWAY_INTERNAL_SECRET;
const TIMEOUT_MS = 5000;

class VenueUnavailableError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = "VenueUnavailableError";
  }
}

async function get(id, { userId, role } = {}) {
  const url = new URL("/sportsGround/get", venueUrl);
  url.searchParams.set("id", id);

  let response;
  try {
    response = await fetch(url, {
      headers: {
        "X-Gateway-Secret": gatewaySecret,
        ...(userId ? { "X-User-Id": userId } : {}),
        ...(role ? { "X-User-Role": role } : {}),
      },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    throw new VenueUnavailableError("Venue sportsGround/get is not reachable", { cause: error });
  }

  if (response.status === 404) return null;
  if (!response.ok) {
    const body = await response.text();
    throw new VenueUnavailableError(`Venue sportsGround/get failed (${response.status}): ${body}`);
  }

  const { sportsGround } = await response.json();
  return sportsGround;
}

export { VenueUnavailableError };

export default { get };
