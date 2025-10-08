import { z } from "zod";

export const oneTimeCheckoutSchema = z.object({
  // Currency units (e.g., 10 => $10 / ₹10). We convert to minor units for Stripe.
  currency: z.enum(["usd", "inr"]),
  amount: z.number().int().positive().min(1), // at least 1 unit
});

export const subscriptionCheckoutSchema = z.object({
  plan: z.enum(["basic", "pro", "business"]),
  interval: z.enum(["month", "year"]),
  currency: z.enum(["usd", "inr"]),
});

export const listPlansQuerySchema = z.object({
  currency: z.enum(["usd", "inr"]).default("usd"),
});
export type ListPlansQuery = z.infer<typeof listPlansQuerySchema>;
export type OneTimeCheckoutInput = z.infer<typeof oneTimeCheckoutSchema>;
export type SubscriptionCheckoutInput = z.infer<
  typeof subscriptionCheckoutSchema
>;
