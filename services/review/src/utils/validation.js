function trimDtoIn(dtoIn = {}) {
  const result = {};
  for (const [key, value] of Object.entries(dtoIn)) {
    result[key] = typeof value === "string" ? value.trim() : value;
  }
  return result;
}

function invalidFieldsFromErrors(errors = []) {
  const fields = new Set();
  for (const error of errors) {
    if (error.instancePath) {
      fields.add(error.instancePath.replace(/^\//, "").split("/")[0]);
    } else if (error.params?.missingProperty) {
      fields.add(error.params.missingProperty);
    }
  }
  return [...fields].filter(Boolean);
}

function invalidDtoIn(errors) {
  return {
    code: "rating/invalidDtoIn",
    message: "Vstupní data nejsou validní.",
    params: { invalidFields: invalidFieldsFromErrors(errors) },
  };
}

function unauthenticated(res) {
  return res.status(401).json({
    code: "user/unauthenticated",
    message: "Uživatel není přihlášený.",
    params: {},
  });
}

function forbidden(res, role, message = "K této akci nemáte oprávnění.") {
  return res.status(403).json({
    code: "user/forbidden",
    message,
    params: { role },
  });
}

function unsupportedKeysWarning(command, unsupportedKeyList) {
  return {
    code: `rating/${command}/unsupportedKeys`,
    message: "Vstup obsahuje nepodporované klíče.",
    params: { unsupportedKeyList },
  };
}

export { forbidden, invalidDtoIn, trimDtoIn, unauthenticated, unsupportedKeysWarning };
