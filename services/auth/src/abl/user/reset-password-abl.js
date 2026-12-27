import crypto from "node:crypto";
import Ajv from "ajv";
import bcrypt from "bcryptjs";
import userDao from "../../dao/user-dao.js";
import audit from "../../utils/audit-client.js";
import { invalidDtoIn } from "../../utils/validation.js";

const ajv = new Ajv({ allErrors: true });

const schema = {
  type: "object",
  properties: {
    token: { type: "string", pattern: "^[0-9a-f]{64}$" },
    newPassword: { type: "string", minLength: 8, maxLength: 72 },
  },
  required: ["token", "newPassword"],
};

const validate = ajv.compile(schema);

function invalidResetLink(res) {
  return res.status(400).json({
    code: "user/resetPassword/invalidResetLink",
    message: "Odkaz pro obnovu hesla už neplatí.",
    params: {},
  });
}

async function resetPasswordAbl(req, res) {
  try {
    const dtoIn = req.body ?? {};
    if (!validate(dtoIn)) {
      return res.status(400).json(invalidDtoIn("resetPassword", validate.errors));
    }
    const unsupportedKeyList = Object.keys(dtoIn).filter((key) => !(key in schema.properties));

    const tokenHash = crypto.createHash("sha256").update(dtoIn.token).digest("hex");
    const user = await userDao.getByPasswordResetToken(tokenHash);
    if (!user || user.passwordResetExpiresAt < new Date()) return invalidResetLink(res);

    const passwordHash = await bcrypt.hash(dtoIn.newPassword, 10);
    const updatedUser = await userDao.updatePasswordByResetToken(user.id, tokenHash, passwordHash);
    if (!updatedUser) return invalidResetLink(res);

    await audit.record({
      entityType: "user",
      entityId: user.id,
      action: "update",
      userId: user.id,
      changes: {
        passwordChangedAt: { from: user.passwordChangedAt, to: updatedUser.passwordChangedAt },
        method: "resetLink",
      },
    });

    const dtoOut = {
      hasPassword: true,
      passwordChangedAt: updatedUser.passwordChangedAt,
    };
    if (unsupportedKeyList.length > 0) {
      dtoOut.warnings = [
        {
          code: "user/resetPassword/unsupportedKeys",
          message: "Vstup obsahuje nepodporované klíče.",
          params: { unsupportedKeyList },
        },
      ];
    }
    return res.json(dtoOut);
  } catch (e) {
    console.error(e);
    return res.status(500).json({
      code: "user/resetPassword/failed",
      message: "Obnova hesla se nezdařila.",
      params: {},
    });
  }
}

export default resetPasswordAbl;
