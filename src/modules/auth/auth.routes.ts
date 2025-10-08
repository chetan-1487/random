import { Router } from "express";
import { authLimiter } from "../../shared/middlewares/rateLimit.js";
import * as Auth from "./auth.controller.js";
import * as Otp from "./otp.controller.js";
import { requireAuth } from "../../shared/middlewares/auth.js";

const authRoutes = Router();
authRoutes.post("/register", authLimiter, Auth.register);
authRoutes.post("/login", authLimiter, Auth.login);
authRoutes.post("/refresh", Auth.refresh);
authRoutes.post("/forgot-password", Otp.forgotPassword);
authRoutes.post("/reset-password", Otp.resetPassword);
authRoutes.post("/verify-otp", Otp.verifyOtp);

export default authRoutes;
