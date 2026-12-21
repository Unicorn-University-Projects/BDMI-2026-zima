import express from "express";
import requireSystem from "./middleware/require-system.js";
import auditController from "./controllers/audit-controller.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handlers.js";

export const SERVICE_NAME = "audit";

const app = express();
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "ok", service: SERVICE_NAME });
});

app.use("/audit", requireSystem);
app.use("/audit", auditController);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
