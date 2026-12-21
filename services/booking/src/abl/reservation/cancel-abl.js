import Ajv from "ajv";
import addFormats from "ajv-formats";
import reservationDao from "../../dao/reservation-dao.js";
import audit from "../../utils/audit-client.js";
import clock from "../../utils/clock.js";
import { getOwnedSportsGround } from "../../utils/ownership.js";
import { enrichReservation, mapVenueContact } from "../../utils/reservation-details.js";
import { canAthleteCancel } from "../../utils/slot.js";
import { forbidden, invalidDtoIn, normalizeText, trimDtoIn, unauthenticated } from "../../utils/validation.js";
import sportsGroundDao from "../../dao/sports-ground-dao.js";
import venueDao from "../../dao/venue-dao.js";

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    rejectionReason: { type: "string", maxLength: 200 },
  },
  required: ["id"],
  additionalProperties: true,
};

const validate = ajv.compile(schema);
const cancellableStates = ["created", "confirmed"];
const TOO_LATE_MESSAGE = "Rezervaci lze zrušit nejpozději 24 hodin před začátkem slotu.";

async function loadVenueContact(sportsGroundId, requestContext) {
  const sportsGround = await sportsGroundDao.get(sportsGroundId, requestContext);
  if (!sportsGround) return null;
  const venueId = sportsGround.venueId ?? sportsGround.venue?.id;
  const venue = venueId ? await venueDao.get(venueId, requestContext) : null;
  return mapVenueContact(venue ?? sportsGround.venue);
}

async function cancelAbl(req, res) {
  try {
    const userId = req.get("X-User-Id");
    if (!userId) return unauthenticated(res);

    const role = req.get("X-User-Role");
    if (role !== "athlete" && role !== "operator") return forbidden(res, role);

    const dtoIn = trimDtoIn(req.body ?? {});
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn(validate.errors));
    }

    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));
    const requestContext = { userId, role };

    const reservation = await reservationDao.get(dtoIn.id);
    if (!reservation) {
      return res.status(404).json({
        code: "reservation/notFound",
        message: "Rezervace neexistuje.",
        params: { id: dtoIn.id },
      });
    }

    if (!cancellableStates.includes(reservation.state)) {
      return res.status(409).json({
        code: "reservation/cancel/invalidState",
        message: "Rezervaci v tomto stavu nelze zrušit.",
        params: { id: reservation.id, state: reservation.state },
      });
    }

    let rejectionReason;
    let cancelledBy;
    if (role === "operator") {
      const sportsGround = await getOwnedSportsGround(reservation.sportsGroundId, requestContext);
      if (!sportsGround) {
        return res.status(403).json({
          code: "user/forbidden",
          message: "K této rezervaci nemáte oprávnění.",
          params: { role },
        });
      }

      rejectionReason =
        dtoIn.rejectionReason == null ? "" : normalizeText(dtoIn.rejectionReason);
      if (!rejectionReason || rejectionReason.length > 200) {
        return res.status(400).json({
          code: "reservation/invalidDtoIn",
          message: "Vstupní data nejsou validní.",
          params: { invalidFields: ["rejectionReason"] },
        });
      }
      cancelledBy = "operator_cancel";
    } else {
      if (reservation.athleteId !== userId) {
        return res.status(403).json({
          code: "user/forbidden",
          message: "K této rezervaci nemáte oprávnění.",
          params: { role },
        });
      }
      if (!canAthleteCancel(reservation.date, reservation.startTime, clock.now())) {
        const venueContact = await loadVenueContact(reservation.sportsGroundId, requestContext);
        return res.status(409).json({
          code: "reservation/cancel/tooLate",
          message: TOO_LATE_MESSAGE,
          params: { id: reservation.id, date: reservation.date, startTime: reservation.startTime },
          venueContact,
        });
      }
      rejectionReason = null;
      cancelledBy = "athlete";
    }

    const updated = await reservationDao.updateState(
      reservation.id,
      reservation.state,
      "cancelled",
      rejectionReason,
      cancelledBy,
    );
    if (!updated) {
      return res.status(409).json({
        code: "reservation/cancel/invalidState",
        message: "Rezervaci v tomto stavu nelze zrušit.",
        params: { id: reservation.id, state: reservation.state },
      });
    }

    const changes = { status: { from: reservation.state, to: updated.state }, cancelledBy };
    if (rejectionReason) changes.rejectionReason = rejectionReason;
    await audit.record({
      entityType: "reservation",
      entityId: reservation.id,
      action: "status_change",
      userId,
      changes,
    });

    const dtoOut = { reservation: await enrichReservation(updated, requestContext) };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [
        {
          code: "reservation/cancel/unsupportedKeys",
          message: "Vstup obsahuje nepodporované klíče.",
          params: { unsupportedKeyList },
        },
      ];
    }
    return res.json(dtoOut);
  } catch (e) {
    console.error(e);
    return res.status(500).json({
      code: "reservation/cancel/failed",
      message: "Zrušení rezervace se nezdařilo.",
      params: {},
    });
  }
}

export default cancelAbl;
