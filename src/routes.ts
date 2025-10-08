import { Router } from "express";
import authRoutes from "./modules/auth/auth.routes.js";
import billingRoutes from "./modules/billing/billing.routes.js";
import { userRoutes } from "./modules/user/user.routes.js";
import downloadRoutes from "./modules/download/download.routes.js"
const api = Router();
api.use("/auth", authRoutes);
api.use("/billing", billingRoutes);
api.use("/user", userRoutes);
api.use("/video",downloadRoutes)
export default api;
