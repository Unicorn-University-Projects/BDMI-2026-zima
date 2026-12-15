import Ajv from "ajv";
import addFormats from "ajv-formats";
import reservationDao from "../../dao/reservation-dao.js";
import sportsGroundDao from "../../dao/sports-ground-dao.js";
import venueDao from "../../dao/venue-dao.js";
import clock from "../../utils/clock.js";
import { buildOccupancy, countDays, MAX_OCCUPANCY_DAY_COUNT } from "../../utils/occupancy.js";
import { getPragueNow } from "../../utils/slots.js";
import {
  forbidden,
  invalidFieldsFromErrors,
  trimDtoIn,
  unauthenticated,
} from "../../utils/validation.js";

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

// Obsazenost areálu (sportoviště × dny × sloty) pro období dateFrom–dateTo.
// Filtr state se na ni nevztahuje – slot obsazují všechny nezrušené rezervace.
async function loadOccupancy(venueId, dateFrom, dateTo, requestContext) {
  const sportsGroundList = await sportsGroundDao.listByVenue(venueId, requestContext);
  const reservationList = await reservationDao.listBySportsGroundListAndDateRange(
    sportsGroundList.map((item) => item.id),
    dateFrom,
    dateTo,
  );
  return buildOccupancy({
    sportsGroundList,
    reservationList,
    dateFrom,
    dateTo,
    now: getPragueNow(clock.now()),
  });
}

async function listByVenueAbl(req, res) {
  try {
    const userId = req.get("X-User-Id");
    if (!userId) return unauthenticated(res);

    const role = req.get("X-User-Role");
    if (role !== "operator") return forbidden(res, role);

    const dtoIn = readDtoIn(req);
    if (!validate(dtoIn)) {
      return res.status(400).json({
        code: "reservation/listByVenue/invalidDtoIn",
        message: "Vstupní data nejsou validní.",
        params: { invalidFields: invalidFieldsFromErrors(validate.errors) },
      });
    }

    if (dtoIn.dateFrom && dtoIn.dateTo && dtoIn.dateFrom > dtoIn.dateTo) {
      return res.status(400).json({
        code: "reservation/listByVenue/invalidDtoIn",
        message: "Datum dateFrom nesmí být po dateTo.",
        params: { invalidFields: ["dateTo"], dateFrom: dtoIn.dateFrom, dateTo: dtoIn.dateTo },
      });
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
    const warnings = [];
    if (unsupportedKeyList.length > 0) {
      warnings.push({
        code: "reservation/listByVenue/unsupportedKeys",
        message: "Vstup obsahuje nepodporované klíče.",
        params: { unsupportedKeyList },
      });
    }

    // Obsazenost jen pro ohraničené období (týdenní přehled). Bez dateFrom
    // a dateTo (např. seznam čekajících rezervací) se nepočítá.
    if (dtoIn.dateFrom && dtoIn.dateTo) {
      const dayCount = countDays(dtoIn.dateFrom, dtoIn.dateTo);
      if (dayCount != null && dayCount <= MAX_OCCUPANCY_DAY_COUNT) {
        dtoOut.occupancy = await loadOccupancy(dtoIn.venueId, dtoIn.dateFrom, dtoIn.dateTo, { userId, role });
      } else {
        warnings.push({
          code: "reservation/listByVenue/occupancyRangeInvalid",
          message: `Obsazenost lze zobrazit jen pro období nejvýše ${MAX_OCCUPANCY_DAY_COUNT} dní, kde dateFrom není po dateTo.`,
          params: { dateFrom: dtoIn.dateFrom, dateTo: dtoIn.dateTo, maxDayCount: MAX_OCCUPANCY_DAY_COUNT },
        });
      }
    }

    if (warnings.length > 0) dtoOut.warnings = warnings;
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
