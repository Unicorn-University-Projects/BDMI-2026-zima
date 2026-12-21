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
    code: "audit/invalidDtoIn",
    message: "Vstupní data nejsou validní.",
    params: { invalidFields: invalidFieldsFromErrors(errors) },
  };
}

function unsupportedKeysWarning(command, unsupportedKeyList) {
  return {
    code: `audit/${command}/unsupportedKeys`,
    message: "Vstup obsahuje nepodporované klíče.",
    params: { unsupportedKeyList },
  };
}

export { invalidDtoIn, trimDtoIn, unsupportedKeysWarning };
