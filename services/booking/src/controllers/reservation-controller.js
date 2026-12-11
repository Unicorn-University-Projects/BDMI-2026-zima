import express from "express";
import cancelAbl from "../abl/reservation/cancel-abl.js";
import confirmAbl from "../abl/reservation/confirm-abl.js";
import createAbl from "../abl/reservation/create-abl.js";
import getAbl from "../abl/reservation/get-abl.js";
import listByVenueAbl from "../abl/reservation/list-by-venue-abl.js";
import listMineAbl from "../abl/reservation/list-mine-abl.js";
import rejectAbl from "../abl/reservation/reject-abl.js";

const router = express.Router();

router.post("/create", createAbl);
router.post("/confirm", confirmAbl);
router.post("/reject", rejectAbl);
router.post("/cancel", cancelAbl);
router.get("/get", getAbl);
router.post("/get", getAbl);
router.get("/listMine", listMineAbl);
router.post("/listMine", listMineAbl);
router.get("/listByVenue", listByVenueAbl);
router.post("/listByVenue", listByVenueAbl);

export default router;
