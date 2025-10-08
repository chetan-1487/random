import Stripe from "stripe";
import { env } from "../../env.js";
import { prisma } from "../../prisma.js";
import { CustomError } from "../../shared/utils/handleError.js";
import { stripe } from "./stripe.client.js";

type Currency = "usd" | "inr";
type PlanKey = "basic" | "pro" | "business";
type Interval = "month" | "year";

export function mapPriceEnv(
  plan: PlanKey,
  interval: Interval,
  currency: Currency
) {
  const key = `STRIPE_PRICE_${plan.toUpperCase()}_${
    interval === "month" ? "MONTHLY" : "YEARLY"
  }_${currency.toUpperCase()}` as const;
  const priceId = (env as any)[key] as string | undefined;
  if (!priceId)
    throw CustomError(`Missing env for ${key}`, 500, "MISSING_PRICE");
  return priceId;
}

export async function ensureStripeCustomer(userId: string, email: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw CustomError("User not found", 404, "USER_NOT_FOUND");
  if (user.stripeCustomerId) return user.stripeCustomerId;

  const customer = await stripe.customers.create({
    email,
    metadata: { userId },
  });
  await prisma.user.update({
    where: { id: userId },
    data: { stripeCustomerId: customer.id },
  });
  return customer.id;
}

/** One-time credits (minor units == credits) */
export async function createOneTimeCheckoutSession(
  userId: string,
  email: string,
  currency: Currency,
  amountUnits: number
) {
  const customerId = await ensureStripeCustomer(userId, email);
  const session = await stripe.checkout.sessions.create({
    mode: "payment",
    customer: customerId,
    success_url: env.CHECKOUT_SUCCESS_URL,
    cancel_url: env.CHECKOUT_CANCEL_URL,
    metadata: { userId, type: "one_time" },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency,
          product_data: { name: "Credit Top-up" },
          unit_amount: amountUnits * 100, // minor units
        },
      },
    ],
  });
  return { url: session.url! };
}

/** Subscriptions: create Checkout; store plan on webhook */
export async function createSubscriptionCheckoutSession(
  userId: string,
  email: string,
  plan: PlanKey,
  interval: Interval,
  currency: Currency
) {
  const customerId = await ensureStripeCustomer(userId, email);
  const priceId = mapPriceEnv(plan, interval, currency);

  const session = await stripe.checkout.sessions.create({
    mode: "subscription",
    customer: customerId,
    success_url: env.CHECKOUT_SUCCESS_URL,
    cancel_url: env.CHECKOUT_CANCEL_URL,
    metadata: { userId, type: "subscription", plan, interval, currency },
    line_items: [{ price: priceId, quantity: 1 }],
    subscription_data: {
      metadata: { userId, plan, interval, currency },
    },
  });

  return { url: session.url! };
}

/** Create/Update Plan from Stripe Price + your metadata */
export async function upsertPlanFromPrice(
  planKey: PlanKey,
  interval: Interval,
  currency: Currency,
  priceId: string
) {
  const price = await stripe.prices.retrieve(priceId);
  if (!price.unit_amount || !price.currency || !price.recurring?.interval) {
    throw CustomError("Invalid Stripe price config", 500, "INVALID_PRICE");
  }

  // Sanity align with metadata
  const priceInterval = price.recurring.interval as Interval;
  const priceCurrency = price.currency.toLowerCase() as Currency;

  if (priceInterval !== interval || priceCurrency !== currency) {
    // Not fatal, but you probably want strict matching
    // throw CustomError("Price interval/currency mismatch", 500, "PRICE_MISMATCH");
  }

  return prisma.plan.upsert({
    where: { stripePriceId: priceId },
    update: {
      key: planKey,
      interval,
      currency,
      amountMinor: price.unit_amount,
      active: true,
    },
    create: {
      key: planKey,
      interval,
      currency,
      stripePriceId: priceId,
      amountMinor: price.unit_amount,
      active: true,
    },
  });
}

/** Credits mapping. By default: 1 unit (USD/INR) = 100 credits → amountMinor (cents/paise) */
export function minorToCredits(amountMinor: number, _currency: Currency) {
  return _currency==="inr" ? amountMinor/100: amountMinor; // change here if you want currency-specific ratios
}

export async function addCredits(userId: string, credits: number) {
  await prisma.user.update({
    where: { id: userId },
    data: { creditBalance: { increment: credits } },
  });
}

/** Extract period start/end from item-level fields (Basil). */
export function extractPeriods(s: Stripe.Subscription) {
  const items = s.items?.data ?? [];
  let minStart: number | null = null;
  let maxEnd: number | null = null;
  for (const it of items) {
    const start = (it as any).current_period_start ?? null;
    const end = (it as any).current_period_end ?? null;
    if (typeof start === "number")
      minStart = minStart === null ? start : Math.min(minStart, start);
    if (typeof end === "number")
      maxEnd = maxEnd === null ? end : Math.max(maxEnd, end);
  }
  return {
    currentPeriodStart: minStart ? new Date(minStart * 1000) : null,
    currentPeriodEnd: maxEnd ? new Date(maxEnd * 1000) : null,
  };
}

/** Map a Stripe.Price to triad (key, interval, currency). Uses lookup_key if present; otherwise Product name. */
export function mapPriceToTrio(price: Stripe.Price): {
  key: PlanKey;
  interval: Interval;
  currency: Currency;
} {
  const interval = (price.recurring?.interval ?? "month") as Interval;
  const currency = (price.currency ?? "usd").toLowerCase() as Currency;

  const lk = (price.lookup_key as string | undefined)?.toLowerCase() || "";
  if (lk.startsWith("pro")) return { key: "pro", interval, currency };
  if (lk.startsWith("business")) return { key: "business", interval, currency };
  if (lk.startsWith("basic")) return { key: "basic", interval, currency };

  // fallback: product name
  const pname = (price.product as any)?.name?.toLowerCase?.() ?? "";
  if (pname.includes("pro")) return { key: "pro", interval, currency };
  if (pname.includes("business"))
    return { key: "business", interval, currency };
  return { key: "basic", interval, currency };
}

/** Upsert Plan strictly by priceId; then deactivate older rows for same (key, interval, currency). */
export async function upsertPlanForPrice(priceId: string) {
  const price = await stripe.prices.retrieve(priceId, { expand: ["product"] });
  if (!price.unit_amount || !price.currency || !price.recurring?.interval) {
    throw CustomError("Invalid Stripe price config", 500, "INVALID_PRICE");
  }

  const triad = mapPriceToTrio(price);

  const plan = await prisma.plan.upsert({
    where: { stripePriceId: price.id },
    update: {
      key: triad.key,
      interval: triad.interval,
      currency: triad.currency,
      amountMinor: price.unit_amount,
      active: true,
    },
    create: {
      key: triad.key,
      interval: triad.interval,
      currency: triad.currency,
      stripePriceId: price.id,
      amountMinor: price.unit_amount,
      active: true,
    },
  });

  // keep only one active row per triad
  await prisma.plan.updateMany({
    where: {
      key: triad.key,
      interval: triad.interval,
      currency: triad.currency,
      NOT: { id: plan.id },
    },
    data: { active: false },
  });

  return plan;
}

/** Create / Update subscription row from Stripe data. Assumes planId exists. */
export async function upsertSubscriptionFromStripe(
  userId: string,
  s: Stripe.Subscription,
  planId: string,
  customerId: string | null
) {
  const { currentPeriodStart, currentPeriodEnd } = extractPeriods(s);

  return prisma.subscription.upsert({
    where: { stripeSubscriptionId: s.id },
    update: {
      userId,
      planId,
      status: s.status as any,
      currentPeriodStart: currentPeriodStart ?? undefined,
      currentPeriodEnd: currentPeriodEnd ?? undefined,
      cancelAtPeriodEnd: !!s.cancel_at_period_end,
      canceledAt: s.canceled_at ? new Date(s.canceled_at * 1000) : null,
      stripeCustomerId: customerId ?? undefined,
    },
    create: {
      userId,
      planId,
      stripeSubscriptionId: s.id,
      status: s.status as any,
      currentPeriodStart: currentPeriodStart ?? undefined,
      currentPeriodEnd: currentPeriodEnd ?? undefined,
      cancelAtPeriodEnd: !!s.cancel_at_period_end,
      canceledAt: s.canceled_at ? new Date(s.canceled_at * 1000) : null,
      stripeCustomerId: customerId ?? undefined,
    },
  });
}

export async function getActiveSubscriptionForUser(userId: string) {
  return prisma.subscription.findFirst({
    where: { userId, status: "active" },
    orderBy: { createdAt: "desc" },
  });
}

/**
 * Switch the existing subscription to a new price.
 * timing: "now" -> bill prorations immediately, "period_end" -> switch when current period ends
 */
export async function switchSubscriptionPrice(
  userId: string,
  newPriceId: string,
  timing: "now" | "period_end" = "now"
) {
  const subRow = await getActiveSubscriptionForUser(userId);
  if (!subRow)
    throw CustomError(
      "No active subscription to upgrade.",
      400,
      "NO_ACTIVE_SUB"
    );

  // Retrieve from Stripe to get the subscription item id
  const stripeSub = await stripe.subscriptions.retrieve(
    subRow.stripeSubscriptionId
  );
  const item = stripeSub.items.data[0];
  if (!item)
    throw CustomError("Subscription has no items.", 500, "NO_SUB_ITEMS");

  const updateParams: Stripe.SubscriptionUpdateParams = {
    items: [{ id: item.id, price: newPriceId }],
  };

  if (timing === "now") {
    updateParams.proration_behavior = "create_prorations";
    updateParams.billing_cycle_anchor = "now";
  } else {
    updateParams.proration_behavior = "none";
    updateParams.billing_cycle_anchor = "unchanged";
  }

  const updated = await stripe.subscriptions.update(stripeSub.id, updateParams);
  // Webhooks (customer.subscription.updated + invoice.payment_succeeded) will update DB & add credits.
  return updated.id;
}

export async function upgradeSubscription(
  userId: string,
  plan: PlanKey,
  interval: Interval,
  currency: Currency,
  timing: "now" | "period_end" = "now"
) {
  const priceId = mapPriceEnv(plan, interval, currency);
  return switchSubscriptionPrice(userId, priceId, timing);
}

export async function getUserStripeSubAndItem(userId: string) {
  const subRow = await getActiveSubscriptionForUser(userId);
  if (!subRow) return null;
  const stripeSub = await stripe.subscriptions.retrieve(
    subRow.stripeSubscriptionId
  );
  const item = stripeSub.items.data[0];
  return { stripeSub, item };
}

export async function getPriceMeta(priceId: string) {
  const p = await stripe.prices.retrieve(priceId);
  return {
    currency: (p.currency ?? "usd") as "usd" | "inr",
    interval: (p.recurring?.interval ?? "month") as "month" | "year",
    amountMinor: p.unit_amount ?? 0,
  };
}

export async function listPublicPlansGrouped(currency: "usd" | "inr") {
  const rows = await prisma.plan.findMany({
    where: { currency, active: true },
    select: { key: true, interval: true, currency: true, amountMinor: true },
    orderBy: [{ key: "asc" }, { interval: "asc" }],
  });

  // ⬇️ per-currency credits multiplier (from .env)
  const perMajor =
    currency === "usd" ? env.CREDITS_PER_MAJOR_USD : env.CREDITS_PER_MAJOR_INR;

  const byKey: Record<string, any> = {};
  for (const r of rows) {
    if (!byKey[r.key]) {
      byKey[r.key] = {
        key: r.key as "basic" | "pro" | "business",
        currency: r.currency as "usd" | "inr",
        options: {
          month: null as null | {
            amountMinor: number;
            amountMajor: number;
            creditsPerCycle: number;
          },
          year: null as null | {
            amountMinor: number;
            amountMajor: number;
            creditsPerCycle: number;
          },
        },
      };
    }

    const entry = {
      amountMinor: r.amountMinor,
      amountMajor: r.amountMinor / 100,
      // 👇 old: creditsPerCycle: r.amountMinor,
      creditsPerCycle: Math.round((r.amountMinor / 100) * perMajor),
    };

    if (r.interval === "month") byKey[r.key].options.month = entry;
    else byKey[r.key].options.year = entry;
  }

  return ["basic", "pro", "business"].map((k) => byKey[k]).filter(Boolean);
}

// billing.service.ts
export async function cancelSubscription(
  userId: string,
  when: "period_end" | "now" = "period_end",
  opts?: { reason?: "USER_REQUESTED" | "ADMIN"; message?: string }
) {
  const subRow = await getActiveSubscriptionForUser(userId);
  if (!subRow)
    throw CustomError(
      "No active subscription to cancel.",
      400,
      "NO_ACTIVE_SUB"
    );

  if (when === "period_end") {
    await stripe.subscriptions.update(subRow.stripeSubscriptionId, {
      cancel_at_period_end: true,
      proration_behavior: "none",
    });
    // record intent for UI (still active until end)
    await prisma.subscription.update({
      where: { id: subRow.id },
      data: {
        cancelReason: (opts?.reason ?? "USER_REQUESTED") as any,
        cancelMessage: opts?.message,
      },
    });
    await prisma.pendingPlanChange
      .deleteMany({ where: { subscriptionId: subRow.id } })
      .catch(() => {});
    return subRow.stripeSubscriptionId;
  } else {
    const canceled = await stripe.subscriptions.cancel(
      subRow.stripeSubscriptionId
    );
    await prisma.subscription.update({
      where: { id: subRow.id },
      data: {
        canceledAt: new Date(canceled.canceled_at! * 1000),
        cancelReason: (opts?.reason ?? "USER_REQUESTED") as any,
        cancelMessage: opts?.message,
      },
    });
    await prisma.pendingPlanChange
      .deleteMany({ where: { subscriptionId: subRow.id } })
      .catch(() => {});
    return canceled.id;
  }
}
