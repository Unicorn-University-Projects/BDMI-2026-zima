import express from "express";
import requireGateway from "./middleware/require-gateway.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handlers.js";
import ratingController from "./controllers/rating-controller.js";

export const SERVICE_NAME = "review";

const app = express();
app.use(express.json());

app.get("/health", (req, res) => {
  res.json({ status: "ok", service: SERVICE_NAME });
});

app.use(requireGateway);
app.use("/rating", ratingController);

app.use(notFoundHandler);
app.use(errorHandler);

export default app;
