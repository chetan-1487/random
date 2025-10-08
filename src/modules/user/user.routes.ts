// src/routes/user.routes.ts
import { Router } from "express";
import { getMe } from "./user.controller.js";
import { requireAuth } from "../../shared/middlewares/auth.js";

const router = Router();

router.get("/me", requireAuth, getMe);

export const userRoutes = router;
