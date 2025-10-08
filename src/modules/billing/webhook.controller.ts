// src/modules/billing/billing.webhook.controller.ts
import type { Request, Response } from "express";
import { env } from "../../env.js";
import { stripe } from "./stripe.client.js";
import { processStripeEvent } from "./stripe.processor.js";

export async function stripeWebhookController(req: Request, res: Response) {
  try {
    const sig = req.headers["stripe-signature"] as string | undefined;
    if (!sig || !(req as any).rawBody) {
      return res.status(400).send({ error: "Missing signature or raw body" });
    }
    const event = stripe.webhooks.constructEvent(
      (req as any).rawBody,
      sig,
      env.STRIPE_WEBHOOK_SECRET
    );

    await processStripeEvent(event);
    return res.status(200).send({ received: true });
  } catch (err: any) {
    return res.status(400).send({ error: err?.message ?? "Webhook error" });
  }
}
