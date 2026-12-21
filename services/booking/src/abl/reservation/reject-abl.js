import Ajv from "ajv";
import addFormats from "ajv-formats";
import reservationDao from "../../dao/reservation-dao.js";
import audit from "../../utils/audit-client.js";
import clock from "../../utils/clock.js";
import { getOwnedSportsGround } from "../../utils/ownership.js";
import { isSlotInPast } from "../../utils/slot.js";
import { forbidden, invalidDtoIn, normalizeText, trimDtoIn, unauthenticated } from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
    rejectionReason: { type: "string", minLength: 1, maxLength: 200 },
  },
  required: ["id", "rejectionReason"],
  additionalProperties: true,
};

const validate = ajv.compile(schema);

async function rejectAbl(req, res) {
  try {
    const userId = req.get("X-User-Id");
    if (!userId) return unauthenticated(res);

    const role = req.get("X-User-Role");
    if (role !== "operator") return forbidden(res, role);

    const dtoIn = trimDtoIn(req.body ?? {});
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn(validate.errors));
    }

    const rejectionReason = normalizeText(dtoIn.rejectionReason);
    if (!rejectionReason || rejectionReason.length > 200) {
      return res.status(400).json({
        code: "reservation/invalidDtoIn",
        message: "Vstupní data nejsou validní.",
        params: { invalidFields: ["rejectionReason"] },
      });
    }

    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));

    const reservation = await reservationDao.get(dtoIn.id);
    if (!reservation) {
      return res.status(404).json({
        code: "reservation/notFound",
        message: "Rezervace neexistuje.",
        params: { id: dtoIn.id },
      });
    }

    const sportsGround = await getOwnedSportsGround(reservation.sportsGroundId, { userId, role });
    if (!sportsGround) {
      return res.status(403).json({
        code: "user/forbidden",
        message: "K této rezervaci nemáte oprávnění.",
        params: { role },
      });
    }

    if (reservation.state !== "created") {
      return res.status(409).json({
        code: "reservation/reject/invalidState",
        message: "Rezervaci v tomto stavu nelze zamítnout.",
        params: { id: reservation.id, state: reservation.state },
      });
    }

    // Zamítnout jde jen rezervaci s budoucím termínem; po začátku ji dořeší automatický přechod.
    if (isSlotInPast(reservation.date, reservation.startTime, clock.now())) {
      return res.status(409).json({
        code: "reservation/reject/slotInPast",
        message: "Termín už proběhl, rezervaci nelze zamítnout.",
        params: { id: reservation.id, date: reservation.date, startTime: reservation.startTime },
      });
    }

    const updated = await reservationDao.updateState(
      reservation.id,
      "created",
      "cancelled",
      rejectionReason,
      "operator_reject",
    );
    if (!updated) {
      return res.status(409).json({
        code: "reservation/reject/invalidState",
        message: "Rezervaci v tomto stavu nelze zamítnout.",
        params: { id: reservation.id, state: reservation.state },
      });
    }

    await audit.record({
      entityType: "reservation",
      entityId: reservation.id,
      action: "status_change",
      userId,
      changes: {
        status: { from: reservation.state, to: updated.state },
        cancelledBy: "operator_reject",
        rejectionReason,
      },
    });

    const dtoOut = { reservation: updated };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [
        {
          code: "reservation/reject/unsupportedKeys",
          message: "Vstup obsahuje nepodporované klíče.",
          params: { unsupportedKeyList },
        },
      ];
    }
    return res.json(dtoOut);
  } catch (e) {
    console.error(e);
    return res.status(500).json({
      code: "reservation/reject/failed",
      message: "Zamítnutí rezervace se nezdařilo.",
      params: {},
    });
  }
}

export default rejectAbl;
