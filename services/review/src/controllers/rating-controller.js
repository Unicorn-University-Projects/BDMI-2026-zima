import express from "express";
import createAbl from "../abl/rating/create-abl.js";
import listAbl from "../abl/rating/list-abl.js";

const router = express.Router();

router.post("/create", createAbl);
router.get("/list", listAbl);
router.post("/list", listAbl);

export default router;
