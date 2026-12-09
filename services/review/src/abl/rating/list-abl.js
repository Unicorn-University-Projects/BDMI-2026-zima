import Ajv from "ajv";
import addFormats from "ajv-formats";
import ratingDao from "../../dao/rating-dao.js";
import {
  forbidden,
  invalidDtoIn,
  trimDtoIn,
  unauthenticated,
  unsupportedKeysWarning,
} from "../../utils/validation.js";

const MAX_ITEMS = 1000;
const DEFAULT_PAGE_SIZE = 50;
const allowedRoles = ["athlete", "operator"];

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const schema = {
  type: "object",
  properties: {
    sportsGroundId: { type: "string", format: "uuid" },
    reservationIdList: {
      type: "array",
      items: { type: "string", format: "uuid" },
      minItems: 1,
      maxItems: MAX_ITEMS,
    },
    pageIndex: { type: "integer", minimum: 0 },
    pageSize: { type: "integer", minimum: 1, maximum: MAX_ITEMS },
  },
  additionalProperties: true,
};

const validate = ajv.compile(schema);

function readDtoIn(req) {
  if (req.method !== "GET") return trimDtoIn(req.body ?? {});

  const dtoIn = trimDtoIn(req.query ?? {});
  if (typeof dtoIn.reservationIdList === "string") {
    dtoIn.reservationIdList = dtoIn.reservationIdList
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean);
  }
  for (const key of ["pageIndex", "pageSize"]) {
    if (typeof dtoIn[key] === "string" && /^\d+$/.test(dtoIn[key])) {
      dtoIn[key] = Number(dtoIn[key]);
    }
  }
  return dtoIn;
}

async function listAbl(req, res) {
  try {
    const userId = req.get("X-User-Id");
    if (!userId) return unauthenticated(res);

    const role = req.get("X-User-Role");
    if (!allowedRoles.includes(role)) return forbidden(res, role);

    const dtoIn = readDtoIn(req);
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn(validate.errors));
    }

    const bySportsGround = dtoIn.sportsGroundId !== undefined;
    if (bySportsGround === (dtoIn.reservationIdList !== undefined)) {
      return res.status(400).json({
        code: "rating/invalidDtoIn",
        message: "Zadejte buď sportsGroundId, nebo reservationIdList.",
        params: { invalidFields: ["sportsGroundId", "reservationIdList"] },
      });
    }

    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));

    let dtoOut;
    if (bySportsGround) {
      const pageInfo = {
        pageIndex: dtoIn.pageIndex ?? 0,
        pageSize: dtoIn.pageSize ?? DEFAULT_PAGE_SIZE,
      };
      const [page, summary] = await Promise.all([
        ratingDao.listBySportsGround(dtoIn.sportsGroundId, pageInfo),
        ratingDao.getAverageBySportsGround(dtoIn.sportsGroundId),
      ]);
      dtoOut = { ...page, ...summary };
    } else {
      dtoOut = await ratingDao.listByReservationList(dtoIn.reservationIdList);
    }

    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [unsupportedKeysWarning("list", unsupportedKeyList)];
    }
    return res.json(dtoOut);
  } catch (e) {
    console.error(e);
    return res.status(500).json({
      code: "rating/list/failed",
      message: "Načtení hodnocení se nezdařilo.",
      params: {},
    });
  }
}

export default listAbl;
