import jwt from "jsonwebtoken";
import passwordChanges from "../password-changes.js";
import permissions from "../permissions.js";

const publicKey = Buffer.from(process.env.JWT_PUBLIC_KEY ?? "", "base64")
  .toString("utf8")
  .replace(/\\n/g, "\n");

const ISSUED_AT_TOLERANCE_MS = 2000;

function unauthenticated(res, message = "Pro tuto akci se musíte přihlásit.") {
  return res.status(401).json({
    code: "user/unauthenticated",
    message,
    params: {},
  });
}

function issuedBeforePasswordChange(payload, account) {
  if (account.passwordChangedAt === null) return false;
  return (payload.iat ?? 0) * 1000 + ISSUED_AT_TOLERANCE_MS < account.passwordChangedAt;
}

async function authenticate(req, res, next) {
  req.commandPath = permissions.getCommandPath(req);
  req.profiles = permissions.getProfiles(req.commandPath);
  req.user = null;

  if (!req.profiles || req.profiles.includes("Public")) {
    return next();
  }

  const [scheme, token] = (req.get("Authorization") ?? "").split(" ");
  if (scheme !== "Bearer" || !token) {
    return unauthenticated(res);
  }

  let payload;
  try {
    payload = jwt.verify(token, publicKey, { algorithms: ["RS256"] });
    req.user = { id: payload.sub, role: payload.role ?? null };
  } catch (err) {
    console.error("GATEWAY AUTH ERROR:", err);
    return unauthenticated(res);
  }

  if (!req.user.id) {
    return unauthenticated(res);
  }

  let account;
  try {
    account = await passwordChanges.getAccount(req.user.id);
  } catch (err) {
    console.error("GATEWAY PASSWORD CHECK ERROR:", err.message);
    return next();
  }

  if (!account.exists) {
    return unauthenticated(res);
  }
  if (issuedBeforePasswordChange(payload, account)) {
    return unauthenticated(res, "Heslo se změnilo, přihlaste se prosím znovu.");
  }
  return next();
}

export default authenticate;
