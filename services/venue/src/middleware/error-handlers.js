function notFoundHandler(req, res) {
  return res.status(404).json({
    code: "app/notFound",
    message: "Požadovaná cesta neexistuje.",
    params: { method: req.method, path: req.originalUrl },
  });
}

function isJsonParseError(err) {
  return (
    err instanceof SyntaxError &&
    (err.status === 400 || err.statusCode === 400) &&
    ("body" in err || err.type === "entity.parse.failed")
  );
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (isJsonParseError(err)) {
    return res.status(400).json({
      code: "app/invalidJson",
      message: "Tělo požadavku není platný JSON.",
      params: {},
    });
  }

  if (err.code === "ER_DUP_ENTRY" || err.errno === 1062) {
    console.error(err);
    return res.status(409).json({
      code: "app/conflict",
      message: "Záznam v tomto tvaru už existuje.",
      params: {},
    });
  }

  if (err.code === "ER_DATA_TOO_LONG" || err.errno === 1406) {
    console.error(err);
    return res.status(400).json({
      code: "app/invalidDtoIn",
      message: "Vstupní data nejsou validní.",
      params: {},
    });
  }

  console.error(err);
  return res.status(500).json({
    code: "app/internal",
    message: "Došlo k neočekávané chybě.",
    params: {},
  });
}

export { notFoundHandler, errorHandler };
