// audit/create: uloží záznam o změně (NP-04 – kdo, co a kdy). Volají jen jiné služby
// se systémovým klíčem (require-system.js), uživatel ho přes gateway zavolat nemůže.
import crypto from "node:crypto";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import auditLogDao from "../../dao/audit-log-dao.js";
import { invalidDtoIn, trimDtoIn, unsupportedKeysWarning } from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

// Hodnoty odpovídají výčtům ve sloupcích tabulky audit_log.
const ENTITY_TYPES = ["user", "venue", "sports_ground", "price_list", "opening_hours", "reservation", "rating"];
const ACTIONS = ["create", "update", "delete", "status_change", "sign_in", "sign_in_failed"];

const schema = {
  type: "object",
  properties: {
    entityType: { type: "string", enum: ENTITY_TYPES },
    entityId: { type: ["string", "null"], format: "uuid" },
    action: { type: "string", enum: ACTIONS },
    userId: { type: ["string", "null"], format: "uuid" },
    changes: { type: ["object", "null"] },
  },
  required: ["entityType", "entityId", "action"],
  if: { type: "object", properties: { action: { const: "sign_in_failed" } } },
  else: { type: "object", properties: { entityId: { type: "string" } } },
  additionalProperties: true,
};

const validate = ajv.compile(schema);

async function createAbl(req, res) {
  try {
    const dtoIn = trimDtoIn(req.body ?? {});
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn(validate.errors));
    }

    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));

    const auditLog = await auditLogDao.create({
      id: crypto.randomUUID(),
      userId: dtoIn.userId ?? null,
      entityType: dtoIn.entityType,
      entityId: dtoIn.entityId,
      action: dtoIn.action,
      changes: dtoIn.changes ?? null,
    });

    const dtoOut = { auditLog };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [unsupportedKeysWarning("create", unsupportedKeyList)];
    }
    return res.status(201).json(dtoOut);
  } catch (e) {
    console.error(e);
    return res.status(500).json({
      code: "audit/create/failed",
      message: "Uložení auditního záznamu se nezdařilo.",
      params: {},
    });
  }
}

export default createAbl;
