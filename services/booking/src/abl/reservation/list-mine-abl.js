// reservation/listMine – aktuální a historické rezervace přihlášeného sportovce
// včetně stavu, termínu, sportoviště (s areálem) a ceny.
import Ajv from "ajv";
import addFormats from "ajv-formats";
import reservationDao from "../../dao/reservation-dao.js";
import sportsGroundDao from "../../dao/sports-ground-dao.js";
import clock from "../../utils/clock.js";
import { addOneHour } from "../../utils/slot.js";
import { getPragueNow } from "../../utils/slots.js";
import { invalidDtoIn, trimDtoIn } from "../../utils/validation.js";

// Query parametry přicházejí jako text – pageIndex/pageSize se převedou na čísla.
const ajv = new Ajv({ allErrors: true, coerceTypes: true, useDefaults: true });
addFormats(ajv);

export const FILTERS = ["upcoming", "history"];
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 1000; // Application Model, Reservation – Limit List maxNoi

const schema = {
  type: "object",
  properties: {
    filter: { type: "string", enum: FILTERS, default: "upcoming" },
    pageIndex: { type: "integer", minimum: 0, default: 0 },
    pageSize: { type: "integer", minimum: 1, maximum: MAX_PAGE_SIZE, default: DEFAULT_PAGE_SIZE },
  },
  additionalProperties: true,
};

const validate = ajv.compile(schema);

function toDtoOutItem(reservation, sportsGround) {
  return {
    id: reservation.id,
    sportsGroundId: reservation.sportsGroundId,
    athleteId: reservation.athleteId,
    date: reservation.date,
    startTime: reservation.startTime,
    endTime: addOneHour(reservation.startTime),
    price: reservation.price,
    state: reservation.state,
    note: reservation.note,
    rejectionReason: reservation.rejectionReason,
    createdAt: reservation.createdAt,
    updatedAt: reservation.updatedAt,
    // Sportoviště, které booking nenajde (např. v paměťovém režimu založené jen ve venue),
    // se vrátí aspoň s id, aby rezervace v seznamu nechyběla.
    sportsGround: sportsGround ?? {
      id: reservation.sportsGroundId,
      name: null,
      surface: null,
      coverType: null,
      status: null,
      sport: null,
      venue: null,
    },
  };
}

async function listMineAbl(req, res) {
  try {
    const athleteId = req.get("X-User-Id");
    if (!athleteId) {
      return res.status(401).json({
        code: "user/unauthenticated",
        message: "Uživatel není přihlášený.",
        params: {},
      });
    }

    const role = req.get("X-User-Role");
    if (role !== "athlete") {
      return res.status(403).json({
        code: "user/forbidden",
        message: "Akce je dostupná pouze pro sportovce.",
        params: { role },
      });
    }

    const dtoIn = trimDtoIn(req.query ?? {});
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn(validate.errors));
    }

    const today = getPragueNow(clock.now()).date;
    const { itemList, pageInfo } = await reservationDao.listByAthlete(
      athleteId,
      dtoIn.filter,
      { pageIndex: dtoIn.pageIndex, pageSize: dtoIn.pageSize },
      today,
    );

    const sportsGroundIdList = [...new Set(itemList.map((item) => item.sportsGroundId))];
    const sportsGroundList = await sportsGroundDao.listSummaryByIdList(sportsGroundIdList);
    const sportsGroundById = new Map(sportsGroundList.map((item) => [item.id, item]));

    return res.json({
      filter: dtoIn.filter,
      itemList: itemList.map((item) => toDtoOutItem(item, sportsGroundById.get(item.sportsGroundId))),
      pageInfo,
    });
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
