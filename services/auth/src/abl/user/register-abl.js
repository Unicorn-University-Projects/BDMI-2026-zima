import crypto from "node:crypto";
import Ajv from "ajv";
import addFormats from "ajv-formats";
import bcrypt from "bcryptjs";
import userDao from "../../dao/user-dao.js";
import audit from "../../utils/audit-client.js";
import token from "../../token.js";
import { invalidDtoIn } from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });
addFormats(ajv);

const schema = {
  type: "object",
  properties: {
    firstName: { type: "string", minLength: 1, maxLength: 100 },
    surName: { type: "string", minLength: 1, maxLength: 100 },
    email: { type: "string", format: "email", maxLength: 255 },
    password: { type: "string", minLength: 8, maxLength: 72 },
    role: { type: "string", enum: ["athlete", "operator"] },
    termsAccepted: { type: "boolean", const: true },
  },
  required: ["firstName", "surName", "email", "password", "role", "termsAccepted"],
};

const validate = ajv.compile(schema);

function readDtoIn(body) {
  const dtoIn = { ...body };
  for (const key of ["firstName", "surName"]) {
    if (typeof dtoIn[key] === "string") dtoIn[key] = dtoIn[key].trim();
  }
  return dtoIn;
}

async function registerAbl(req, res) {
  try {
    const dtoIn = readDtoIn(req.body ?? {});

    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn("register", validate.errors));
    }
    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));

    const email = dtoIn.email.toLowerCase();
    if (await userDao.getByEmail(email)) {
      return res.status(409).json({
        code: "user/register/emailAlreadyExists",
        message: "Uživatel s tímto emailem už existuje.",
        params: { email },
      });
    }

    const passwordHash = await bcrypt.hash(dtoIn.password, 10);

    const now = new Date();
    const user = await userDao.create({
      id: crypto.randomUUID(),
      email,
      firstName: dtoIn.firstName,
      surName: dtoIn.surName,
      phoneNumber: null,
      role: dtoIn.role,
      termsAcceptedAt: now,
      passwordHash,
      passwordChangedAt: now,
    });
    await audit.record({
      entityType: "user",
      entityId: user.id,
      action: "create",
      userId: user.id,
      changes: { role: user.role, method: "password" },
    });

    const dtoOut = {
      token: token.createToken(user),
      user: {
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        surName: user.surName,
        phoneNumber: user.phoneNumber,
        role: user.role,
        termsAcceptedAt: user.termsAcceptedAt,
      },
    };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [
        {
          code: "user/register/unsupportedKeys",
          message: "Vstup obsahuje nepodporované klíče.",
          params: { unsupportedKeyList },
        },
      ];
    }
    return res.json(dtoOut);
  } catch (e) {
    if (e.code === "ER_DUP_ENTRY") {
      return res.status(409).json({
        code: "user/register/emailAlreadyExists",
        message: "Uživatel s tímto emailem už existuje.",
        params: {},
      });
    }
    console.error(e);
    return res.status(500).json({
      code: "user/register/failed",
      message: "Registrace se nezdařila.",
      params: {},
    });
  }
}

export default registerAbl;