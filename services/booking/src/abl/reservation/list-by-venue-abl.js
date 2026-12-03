import Ajv from "ajv";
import addFormats from "ajv-formats";
import reservationDao from "../../dao/reservation-dao.js";
import venueDao from "../../dao/venue-dao.js";
import { forbidden, invalidDtoIn, trimDtoIn, unauthenticated } from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const schema = {
  type: "object",
  properties: {
    venueId: { type: "string", format: "uuid" },
    state: { type: "string", enum: ["created", "confirmed", "cancelled", "completed"] },
    dateFrom: { type: "string", format: "date" },
    dateTo: { type: "string", format: "date" },
  },
  required: ["venueId"],
  additionalProperties: true,
};

const validate = ajv.compile(schema);

function readDtoIn(req) {
  return trimDtoIn(req.method === "GET" ? (req.query ?? {}) : (req.body ?? {}));
}

async function listByVenueAbl(req, res) {
  try {
    const userId = req.get("X-User-Id");
    if (!userId) return unauthenticated(res);

    const role = req.get("X-User-Role");
    if (role !== "operator") return forbidden(res, role);

    const dtoIn = readDtoIn(req);
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn(validate.errors));
    }

    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));

    const venue = await venueDao.get(dtoIn.venueId, { userId, role });
    if (!venue) {
      return res.status(404).json({
        code: "venue/notFound",
        message: "Areál neexistuje.",
        params: { id: dtoIn.venueId },
      });
    }
    if (venue.operatorId !== userId) {
      return res.status(403).json({
        code: "user/forbidden",
        message: "K tomuto areálu nemáte oprávnění.",
        params: { role },
      });
    }

    const itemList = await reservationDao.listByVenue(
      dtoIn.venueId,
      {
        state: dtoIn.state,
        dateFrom: dtoIn.dateFrom,
        dateTo: dtoIn.dateTo,
      },
      { userId, role },
    );

    const dtoOut = { itemList };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [
        {
          code: "reservation/listByVenue/unsupportedKeys",
          message: "Vstup obsahuje nepodporované klíče.",
          params: { unsupportedKeyList },
        },
      ];
    }
    return res.json(dtoOut);
  } catch (e) {
    console.error(e);
    return res.status(500).json({
      code: "reservation/listByVenue/failed",
      message: "Načtení rezervací areálu se nezdařilo.",
      params: {},
    });
  }
}

export default listByVenueAbl;
