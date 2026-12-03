import express from "express";
import createAbl from "../abl/reservation/create-abl.js";
import listMineAbl from "../abl/reservation/list-mine-abl.js";

const router = express.Router();

router.post("/create", createAbl);
router.get("/listMine", listMineAbl);

export default router;
