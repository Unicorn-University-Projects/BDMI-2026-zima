import Ajv from "ajv";
import userDao from "../../dao/user-dao.js";
import audit from "../../utils/audit-client.js";
import { invalidDtoIn } from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });

const schema = {
  type: "object",
  properties: {
    firstName: { type: "string", minLength: 1, maxLength: 100 },
    surName: { type: "string", minLength: 1, maxLength: 100 },
    phoneNumber: { type: ["string", "null"], maxLength: 21, pattern: "^\\+?(?:[\\s()-]*\\d){9,}[\\s()-]*$" },
  },
  required: ["firstName", "surName"],
};

const validate = ajv.compile(schema);

function readDtoIn(body) {
  const dtoIn = { ...body };
  for (const key of Object.keys(schema.properties)) {
    if (typeof dtoIn[key] === "string") dtoIn[key] = dtoIn[key].trim();
  }
  if (dtoIn.phoneNumber === "") dtoIn.phoneNumber = null;
  return dtoIn;
}

async function updateAbl(req, res) {
  try {
    const userId = req.get("X-User-Id");
    if (!userId) {
      return res.status(401).json({
        code: "user/unauthenticated",
        message: "Uživatel není přihlášený.",
        params: {},
      });
    }

    const dtoIn = readDtoIn(req.body ?? {});
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn("update", validate.errors));
    }
    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));

    const user = await userDao.get(userId);
    if (!user) {
      return res.status(404).json({
        code: "user/notFound",
        message: "Uživatel neexistuje.",
        params: { userId },
      });
    }

    const profile = {
      firstName: dtoIn.firstName,
      surName: dtoIn.surName,
      phoneNumber: dtoIn.phoneNumber === undefined ? user.phoneNumber : dtoIn.phoneNumber,
    };
    const changedFields = Object.keys(profile).filter((key) => profile[key] !== user[key]);

    let updatedUser = user;
    if (changedFields.length > 0) {
      updatedUser = await userDao.update(userId, profile);
      await audit.record({
        entityType: "user",
        entityId: userId,
        action: "update",
        userId,
        changes: { changedFields },
      });
    }

    const dtoOut = {
      user: {
        id: updatedUser.id,
        email: updatedUser.email,
        firstName: updatedUser.firstName,
        surName: updatedUser.surName,
        phoneNumber: updatedUser.phoneNumber,
        role: updatedUser.role,
        termsAcceptedAt: updatedUser.termsAcceptedAt,
      },
    };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [
        {
          code: "user/update/unsupportedKeys",
          message: "Vstup obsahuje nepodporované klíče.",
          params: { unsupportedKeyList },
        },
      ];
    }
    return res.json(dtoOut);
  } catch (e) {
    console.error(e);
    return res.status(500).json({
      code: "user/update/failed",
      message: "Uložení profilu se nezdařilo.",
      params: {},
    });
  }
}

export default updateAbl;
