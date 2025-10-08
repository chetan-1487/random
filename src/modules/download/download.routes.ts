import express from "express";
import { requireAuth } from "../../shared/middlewares/auth";
import { getDownloadHistory, downloadVideoOrAudio } from "./download.controller";

const router = express.Router();

router.get("/history", requireAuth, getDownloadHistory);
router.post("/download", requireAuth, downloadVideoOrAudio);

export default router;
