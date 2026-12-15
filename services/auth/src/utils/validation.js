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

function invalidDtoIn(command, errors) {
  return {
    code: `user/${command}/invalidDtoIn`,
    message: "Vstupní data nejsou validní.",
    params: {
      invalidFields: invalidFieldsFromErrors(errors),
      validationErrors: errors,
    },
  };
}

export { invalidDtoIn, invalidFieldsFromErrors };
