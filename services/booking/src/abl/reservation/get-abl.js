import Ajv from "ajv";
import addFormats from "ajv-formats";
import reservationDao from "../../dao/reservation-dao.js";
import { getOwnedSportsGround } from "../../utils/ownership.js";
import { enrichReservation } from "../../utils/reservation-details.js";
import { forbidden, invalidDtoIn, trimDtoIn, unauthenticated } from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const schema = {
  type: "object",
  properties: {
    id: { type: "string", format: "uuid" },
  },
  required: ["id"],
  additionalProperties: true,
};

const validate = ajv.compile(schema);
const allowedRoles = ["athlete", "operator"];

function readDtoIn(req) {
  return trimDtoIn(req.method === "GET" ? (req.query ?? {}) : (req.body ?? {}));
}

async function getAbl(req, res) {
  try {
    const userId = req.get("X-User-Id");
    if (!userId) return unauthenticated(res);

    const role = req.get("X-User-Role");
    if (!allowedRoles.includes(role)) return forbidden(res, role);

    const dtoIn = readDtoIn(req);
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

    if (role === "athlete") {
      if (reservation.athleteId !== userId) {
        return res.status(403).json({
          code: "user/forbidden",
          message: "K této rezervaci nemáte oprávnění.",
          params: { role },
        });
      }
    } else {
      const sportsGround = await getOwnedSportsGround(reservation.sportsGroundId, requestContext);
      if (!sportsGround) {
        return res.status(403).json({
          code: "user/forbidden",
          message: "K této rezervaci nemáte oprávnění.",
          params: { role },
        });
      }
    }

    const dtoOut = { reservation: await enrichReservation(reservation, requestContext) };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [
        {
          code: "reservation/get/unsupportedKeys",
          message: "Vstup obsahuje nepodporované klíče.",
          params: { unsupportedKeyList },
        },
      ];
    }
    return res.json(dtoOut);
  } catch (e) {
    console.error(e);
    return res.status(500).json({
      code: "reservation/get/failed",
      message: "Načtení rezervace se nezdařilo.",
      params: {},
    });
  }
}

export default getAbl;
