// src/modules/billing/billing.routes.ts
import { Router } from "express";
import { requireAuth } from "../../shared/middlewares/auth.js";
import {
  cancelSubscriptionController,
  changeSubscriptionController,
  createBillingPortalController,
  createOneTimeCheckoutController,
  createSubscriptionCheckoutController,
  listPlansController,
} from "./billing.controller.js";
import { stripeWebhookController } from "./webhook.controller.js";
import { getMyBillingController } from "./billing.read.controller.js";

const r = Router();

r.get("/me", requireAuth, getMyBillingController);
r.post("/checkout/one-time", requireAuth, createOneTimeCheckoutController);
r.post(
  "/checkout/subscription",
  requireAuth,
  createSubscriptionCheckoutController
);
r.post("/subscription/change", requireAuth, changeSubscriptionController);
r.post("/subscription/cancel", requireAuth, cancelSubscriptionController);
r.post("/portal", requireAuth, createBillingPortalController);

r.get("/plans", listPlansController);
r.post("/webhook", stripeWebhookController);

export default r;
