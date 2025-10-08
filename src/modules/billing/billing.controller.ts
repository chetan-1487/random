// src/modules/billing/billing.controller.ts
import type { Request, Response } from "express";

import {
  cancelSubscription,
  createOneTimeCheckoutSession,
  createSubscriptionCheckoutSession,
  getActiveSubscriptionForUser,
  getPriceMeta,
  getUserStripeSubAndItem,
  listPublicPlansGrouped,
  mapPriceEnv,
  upgradeSubscription,
} from "./billing.service.js";
import { sendSuccessResponse } from "../../shared/utils/response.js";
import { CustomError, handleError } from "../../shared/utils/handleError.js";
import {
  listPlansQuerySchema,
  oneTimeCheckoutSchema,
  subscriptionCheckoutSchema,
} from "./billing.schema.js";
import { prisma } from "../../prisma.js";
import { stripe } from "./stripe.client.js";
import { env } from "../../env.js";

/**
 * POST /api/billing/checkout/one-time
 * Body: { currency: "usd"|"inr", amount: number }  // amount in currency units
 * Auth: requires req.user = { id, email }
 */
export async function createOneTimeCheckoutController(
  req: Request,
  res: Response
) {
  try {
    const { currency, amount } = oneTimeCheckoutSchema.parse(req.body);
    const user = req.user as { id: string; email: string };
    const session = await createOneTimeCheckoutSession(
      user.id,
      user.email,
      currency,
      amount
    );
    sendSuccessResponse({ res, statusCode: 200, data: session });
  } catch (error) {
    handleError(error, res);
  }
}

/**
 * POST /api/billing/checkout/subscription
 * Body: { plan: "basic"|"pro"|"business", interval: "month"|"year", currency: "usd"|"inr" }
 * Auth: requires req.user = { id, email }
 */
export async function createSubscriptionCheckoutController(
  req: Request,
  res: Response
) {
  try {
    const { plan, interval, currency } = subscriptionCheckoutSchema.parse(
      req.body
    );
    const user = req.user as { id: string; email: string };

    // Guard: if user already has an active sub, tell frontend to call /subscription/upgrade instead
    const active = await getActiveSubscriptionForUser(user.id);
    if (active) {
      throw CustomError(
        "You already have an active subscription. Use the upgrade endpoint.",
        409,
        "HAS_ACTIVE_SUBSCRIPTION"
      );
    }

    const session = await createSubscriptionCheckoutSession(
      user.id,
      user.email,
      plan,
      interval,
      currency
    );
    sendSuccessResponse({ res, statusCode: 200, data: session });
  } catch (error) {
    handleError(error, res);
  }
}

export async function changeSubscriptionController(
  req: Request,
  res: Response
) {
  try {
    const { plan, interval, currency } = subscriptionCheckoutSchema.parse(
      req.body
    );
    const requestedTiming = (req.body?.timing as "now" | "period_end") ?? "now";
    const user = req.user as { id: string; email: string };

    // must have an active subscription
    const active = await getActiveSubscriptionForUser(user.id);
    if (!active)
      throw CustomError(
        "No active subscription to change.",
        400,
        "NO_ACTIVE_SUB"
      );

    // resolve target price & meta
    const targetPriceId = mapPriceEnv(plan, interval, currency);
    const targetMeta = await getPriceMeta(targetPriceId);

    // load current sub item meta from Stripe
    const subAndItem = await getUserStripeSubAndItem(user.id);
    if (!subAndItem?.item?.price)
      throw CustomError("Subscription has no price.", 500, "NO_SUB_PRICE");

    const currentMeta = {
      currency: (subAndItem.item.price.currency ?? "usd") as "usd" | "inr",
      interval: (subAndItem.item.price.recurring?.interval ?? "month") as
        | "month"
        | "year",
      amountMinor: subAndItem.item.price.unit_amount ?? 0,
    };

    // 0) no-op guard (same price/interval/currency)
    if (
      currentMeta.currency === targetMeta.currency &&
      currentMeta.interval === targetMeta.interval &&
      currentMeta.amountMinor === targetMeta.amountMinor
    ) {
      return sendSuccessResponse({
        res,
        statusCode: 200,
        data: {
          subscriptionId: active.stripeSubscriptionId,
          timing: "unchanged",
        },
        message: "Subscription already on requested plan.",
      });
    }

    // 1) currency guard (block in-place currency change)
    if (currentMeta.currency !== targetMeta.currency) {
      throw CustomError(
        "Cannot change subscription currency in-place. Cancel at period end and create a new subscription in the new currency.",
        409,
        "CURRENCY_CHANGE_NOT_SUPPORTED"
      );
    }

    // 2) determine effective timing
    const isDowngrade = targetMeta.amountMinor < currentMeta.amountMinor;
    let effectiveTiming: "now" | "period_end" = requestedTiming;

    // force safe policy for yearly → yearly downgrades
    if (
      isDowngrade
      //   &&
      //   currentMeta.interval === "year" &&
      //   targetMeta.interval === "year"
    ) {
      effectiveTiming = "period_end";
    }

    // 3) perform change on Stripe (updates existing subscription's item price)
    const id = await upgradeSubscription(
      user.id,
      plan,
      interval,
      currency,
      effectiveTiming
    );

    // 4) maintain PendingPlanChange for UX (only for scheduled downgrades)
    const isScheduledDowngrade =
      isDowngrade && effectiveTiming === "period_end";

    if (isScheduledDowngrade) {
      // pick effectiveAt from DB if present, else from Stripe item (Basil: item-level period)
      let effectiveAt = active.currentPeriodEnd ?? null;
      if (!effectiveAt) {
        const endTs = subAndItem.item.current_period_end; // seconds
        if (!endTs)
          throw CustomError(
            "Missing current period end on subscription.",
            500,
            "NO_PERIOD_END"
          );
        effectiveAt = new Date(endTs * 1000);
      }

      await prisma.pendingPlanChange.upsert({
        where: { subscriptionId: active.id },
        update: {
          planKey: plan,
          interval,
          currency,
          effectiveAt,
        },
        create: {
          subscriptionId: active.id,
          planKey: plan,
          interval,
          currency,
          effectiveAt,
        },
      });
    } else {
      // upgrade or immediate change: clear any stale pending change
      await prisma.pendingPlanChange.deleteMany({
        where: { subscriptionId: active.id },
      });
    }

    sendSuccessResponse({
      res,
      statusCode: 200,
      data: { subscriptionId: id, timing: effectiveTiming },
      message: "Subscription updated",
    });
  } catch (error) {
    handleError(error, res);
  }
}

export async function createBillingPortalController(
  req: Request,
  res: Response
) {
  try {
    const user = req.user as { id: string };
    const me = await prisma.user.findUnique({ where: { id: user.id } });
    if (!me?.stripeCustomerId)
      throw CustomError("No Stripe customer on file.", 400);

    const session = await stripe.billingPortal.sessions.create({
      customer: me.stripeCustomerId,
      return_url: env.CHECKOUT_SUCCESS_URL, // or a specific return page
    });

    sendSuccessResponse({ res, statusCode: 200, data: { url: session.url } });
  } catch (e) {
    handleError(e, res);
  }
}

export async function listPlansController(req: Request, res: Response) {
  try {
    const { currency } = listPlansQuerySchema.parse(req.query);
    const plans = await listPublicPlansGrouped(currency);
    res.setHeader("Cache-Control", "public, max-age=300"); // 5 min
    sendSuccessResponse({ res, statusCode: 200, data: plans });
  } catch (error) {
    handleError(error, res);
  }
}

// billing.controller.ts
export async function cancelSubscriptionController(
  req: Request,
  res: Response
) {
  try {
    const { when, reason, message } = { when: "period_end", ...req.body };
    const user = req.user as { id: string };
    const id = await cancelSubscription(user.id, when, { reason, message });
    sendSuccessResponse({
      res,
      statusCode: 200,
      data: { subscriptionId: id, when },
      message:
        when === "now"
          ? "Subscription canceled."
          : "Will cancel at period end.",
    });
  } catch (e) {
    handleError(e, res);
  }
}
