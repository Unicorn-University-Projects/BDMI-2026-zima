import crypto from "node:crypto";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import ratingDao, { AlreadyRatedError } from "../../dao/rating-dao.js";
import reservationDao, {
  BookingUnavailableError,
  ReservationAccessDeniedError,
} from "../../dao/reservation-dao.js";
import audit from "../../utils/audit-client.js";
import clock from "../../utils/clock.js";
import {
  forbidden,
  invalidDtoIn,
  trimDtoIn,
  unauthenticated,
  unsupportedKeysWarning,
} from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const schema = {
  type: "object",
  properties: {
    reservationId: { type: "string", format: "uuid" },
    stars: { type: "integer", minimum: 1, maximum: 5 },
    comment: { type: "string", nullable: true, maxLength: 500 },
  },
  required: ["reservationId", "stars"],
  additionalProperties: true,
};

const validate = ajv.compile(schema);

function notReservationAuthor(res, role) {
  return forbidden(res, role, "Hodnotit může jen autor rezervace.");
}

function alreadyRated(res, reservationId) {
  return res.status(409).json({
    code: "rating/create/alreadyRated",
    message: "Tato rezervace už je ohodnocená.",
    params: { reservationId },
  });
}

function currentSecond() {
  return new Date(Math.floor(clock.now().getTime() / 1000) * 1000);
}

async function createAbl(req, res) {
  try {
    const athleteId = req.get("X-User-Id");
    if (!athleteId) return unauthenticated(res);

    const role = req.get("X-User-Role");
    if (role !== "athlete") return forbidden(res, role, "Hodnotit může jen sportovec.");

    const dtoIn = trimDtoIn(req.body ?? {});
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn(validate.errors));
    }

    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));

    const reservation = await reservationDao.get(dtoIn.reservationId, { userId: athleteId, role });
    if (!reservation) {
      return res.status(404).json({
        code: "rating/create/reservationNotFound",
        message: "Rezervace neexistuje.",
        params: { reservationId: dtoIn.reservationId },
      });
    }
    if (reservation.athleteId !== athleteId) return notReservationAuthor(res, role);

    if (reservation.state !== "completed") {
      return res.status(409).json({
        code: "rating/create/reservationNotCompleted",
        message: "Hodnotit lze jen proběhlou rezervaci.",
        params: { reservationId: dtoIn.reservationId, state: reservation.state },
      });
    }

    if (await ratingDao.getByReservation(dtoIn.reservationId)) {
      return alreadyRated(res, dtoIn.reservationId);
    }

    const rating = await ratingDao.create({
      id: crypto.randomUUID(),
      reservationId: dtoIn.reservationId,
      athleteId,
      sportsGroundId: reservation.sportsGroundId,
      stars: dtoIn.stars,
      comment: dtoIn.comment || null,
      createdAt: currentSecond(),
    });
    await audit.record({
      entityType: "rating",
      entityId: rating.id,
      action: "create",
      userId: athleteId,
      changes: {
        reservationId: rating.reservationId,
        sportsGroundId: rating.sportsGroundId,
        stars: rating.stars,
      },
    });
    const { averageRating, ratingCount } = await ratingDao.getAverageBySportsGround(
      rating.sportsGroundId,
    );

    const dtoOut = { rating, averageRating, ratingCount };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [unsupportedKeysWarning("create", unsupportedKeyList)];
    }
    return res.status(201).json(dtoOut);
  } catch (e) {
    if (e instanceof AlreadyRatedError) return alreadyRated(res, e.reservationId);
    if (e instanceof ReservationAccessDeniedError) {
      return notReservationAuthor(res, req.get("X-User-Role"));
    }
    console.error(e);
    if (e instanceof BookingUnavailableError) {
      return res.status(502).json({
        code: "rating/create/bookingUnavailable",
        message: "Rezervaci se teď nepodařilo ověřit. Zkuste to prosím později.",
        params: {},
      });
    }
    return res.status(500).json({
      code: "rating/create/failed",
      message: "Uložení hodnocení se nezdařilo.",
      params: {},
    });
  }
}

export default createAbl;
