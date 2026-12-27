import express from "express";
import createAbl from "../abl/audit/create-abl.js";

const router = express.Router();

router.post("/create", createAbl);

export default router;
