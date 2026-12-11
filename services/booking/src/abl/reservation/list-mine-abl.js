import Ajv from "ajv";
import addFormats from "ajv-formats";
import reservationDao from "../../dao/reservation-dao.js";
import { enrichReservation } from "../../utils/reservation-details.js";
import { forbidden, invalidDtoIn, trimDtoIn, unauthenticated } from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const schema = {
  type: "object",
  properties: {},
  additionalProperties: true,
};

const validate = ajv.compile(schema);

function readDtoIn(req) {
  return trimDtoIn(req.method === "GET" ? (req.query ?? {}) : (req.body ?? {}));
}

async function listMineAbl(req, res) {
  try {
    const userId = req.get("X-User-Id");
    if (!userId) return unauthenticated(res);

    const role = req.get("X-User-Role");
    if (role !== "athlete") return forbidden(res, role);

    const dtoIn = readDtoIn(req);
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn(validate.errors));
    }

    const unsupportedKeyList = Object.keys(dtoIn);
    const requestContext = { userId, role };
    const reservations = await reservationDao.listByAthlete(userId);
    const itemList = [];
    for (const reservation of reservations) {
      itemList.push(await enrichReservation(reservation, requestContext));
    }

    const dtoOut = { itemList };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [
        {
          code: "reservation/listMine/unsupportedKeys",
          message: "Vstup obsahuje nepodporované klíče.",
          params: { unsupportedKeyList },
        },
      ];
    }
    return res.json(dtoOut);
  } catch (e) {
    console.error(e);
    return res.status(500).json({
      code: "reservation/listMine/failed",
      message: "Načtení rezervací se nezdařilo.",
      params: {},
    });
  }
}

export default listMineAbl;
