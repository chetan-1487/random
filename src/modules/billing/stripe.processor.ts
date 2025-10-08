// src/modules/billing/stripe.processor.ts
import Stripe from "stripe";
import { prisma } from "../../prisma.js";
import {
  upsertPlanForPrice,
  upsertSubscriptionFromStripe,
  addCredits,
  minorToCredits,
} from "./billing.service.js";

function getInvoiceSubscriptionId(invoice: Stripe.Invoice): string | null {
  const inv: any = invoice;
  if (typeof inv.subscription === "string") return inv.subscription;
  const p = inv.parent;
  if (
    p &&
    p.type === "subscription_details" &&
    p.subscription_details &&
    typeof p.subscription_details.subscription === "string"
  ) {
    return p.subscription_details.subscription as string;
  }
  for (const li of inv.lines?.data ?? []) {
    const lp = (li as any)?.parent;
    if (
      lp &&
      lp.type === "subscription_item_details" &&
      lp.subscription_item_details &&
      typeof lp.subscription_item_details.subscription === "string"
    ) {
      return lp.subscription_item_details.subscription as string;
    }
  }
  return null;
}

/**
 * Utility: extract current period start/end across subscription items.
 * Works with Basil item-level timestamps as numbers (seconds).
 */
function extractPeriods(s: Stripe.Subscription) {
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

/**
 * Helper: find our DB subscription row to update when we only have a schedule.
 * Handles `schedule.subscription` (active), `schedule.released_subscription` (released),
 * or falls back to customer → most recent sub for user.
 */
async function getDbSubForSchedule(
  sch: Stripe.SubscriptionSchedule
): Promise<{ id: string } | null> {
  const subId =
    ((sch as any).subscription as string | undefined) ??
    ((sch as any).released_subscription as string | undefined) ??
    null;

  if (subId) {
    const dbSub = await prisma.subscription.findFirst({
      where: { stripeSubscriptionId: subId },
      select: { id: true },
    });
    if (dbSub) return dbSub;
  }

  const custId =
    typeof sch.customer === "string"
      ? sch.customer
      : ((sch.customer as any)?.id as string | undefined);

  if (custId) {
    const user = await prisma.user.findFirst({
      where: { stripeCustomerId: custId },
      select: { id: true },
    });
    if (!user) return null;

    const dbSub = await prisma.subscription.findFirst({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      select: { id: true },
    });
    if (dbSub) return dbSub;
  }

  return null;
}

/**
 * Helper: from a (possibly expanded) Stripe.Price object → our triad.
 * We rely on price.lookup_key like "pro:month:usd" or at least a leading key (pro/basic/business).
 */
function mapPriceToTrioFromPriceObj(price: Stripe.Price): {
  key: "basic" | "pro" | "business";
  interval: "month" | "year";
  currency: "usd" | "inr";
} {
  const interval = (price.recurring?.interval ?? "month") as "month" | "year";
  const currency = (price.currency ?? "usd").toLowerCase() as "usd" | "inr";

  // Prefer explicit metadata if you set it on the Price
  const metaKey = (
    price.metadata?.planKey ??
    price.metadata?.plan_key ??
    ""
  ).toLowerCase();

  const fromMeta =
    metaKey === "basic" || metaKey === "pro" || metaKey === "business"
      ? (metaKey as "basic" | "pro" | "business")
      : null;

  // Next: lookup_key like "pro:month:usd"
  const rawKey = (price.lookup_key ?? "")
    .toString()
    .split(":")[0]
    .toLowerCase();
  const fromLookup =
    rawKey === "basic" || rawKey === "pro" || rawKey === "business"
      ? (rawKey as "basic" | "pro" | "business")
      : null;

  // Fallback: product name (requires expanded product)
  let fromProduct: "basic" | "pro" | "business" | null = null;
  if (!fromMeta && !fromLookup && typeof price.product !== "string") {
    const name = (price.product as Stripe.Product).name?.toLowerCase() || "";
    if (/\bbusiness\b/.test(name)) fromProduct = "business";
    else if (/\bpro\b/.test(name)) fromProduct = "pro";
    else if (/\bbasic\b|\bstarter\b|\bentry\b/.test(name))
      fromProduct = "basic";
  }

  const key = fromMeta ?? fromLookup ?? fromProduct ?? "basic";
  return { key, interval, currency };
}

export async function triadForPriceId(priceId: string) {
  const price = await stripe.prices.retrieve(priceId, {
    expand: ["product"],
  });
  return mapPriceToTrioFromPriceObj(price);
}

export async function processStripeEvent(event: Stripe.Event) {
  // Idempotency: skip if already processed
  const exists = await prisma.stripeEvent.findUnique({
    where: { id: event.id },
  });
  if (exists) return;

  // Record as 'received' with Stripe metadata
  await prisma.stripeEvent.create({
    data: {
      id: event.id,
      type: event.type ?? null,
      created:
        typeof event.created === "number"
          ? new Date(event.created * 1000)
          : null,
      status: "received",
    },
  });

  try {
    switch (event.type) {
      /**
       * Checkout completed (one-time / new subscription)
       */
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const meta = session.metadata || {};
        const mode = session.mode;

        // Attach Stripe customer → user once
        if (
          meta.userId &&
          session.customer &&
          typeof session.customer === "string"
        ) {
          const u = await prisma.user.findUnique({
            where: { id: meta.userId },
          });
          if (u && !u.stripeCustomerId) {
            await prisma.user.update({
              where: { id: meta.userId },
              data: { stripeCustomerId: session.customer },
            });
          }
        }

        // One-time credits
        if (mode === "payment" && meta.userId) {
          const amountMinor = session.amount_total ?? 0;
          const currency = (session.currency ?? "usd") as "usd" | "inr";
          if (amountMinor > 0) {
            await addCredits(
              meta.userId,
              minorToCredits(amountMinor, currency)
            );
          }
        }

        // New subscription
        if (mode === "subscription" && meta.userId && session.subscription) {
          const userId = meta.userId as string;

          // Price used in checkout
          const lineItems = await stripe.checkout.sessions.listLineItems(
            session.id,
            {
              limit: 1,
              expand: ["data.price", "data.price.product"],
            }
          );
          const priceIdFromLines = lineItems.data[0]?.price?.id;

          // Retrieve full sub for periods
          const subId =
            typeof session.subscription === "string"
              ? session.subscription
              : (session.subscription as Stripe.Subscription).id;
          const sub = await stripe.subscriptions.retrieve(subId);

          const effectivePriceId =
            priceIdFromLines ?? sub.items.data[0]?.price?.id;
          if (!effectivePriceId) break;

          const plan = await upsertPlanForPrice(effectivePriceId);

          await upsertSubscriptionFromStripe(
            userId,
            sub,
            plan.id,
            typeof session.customer === "string" ? session.customer : null
          );
        }
        break;
      }

      /**
       * Immediate upgrades/downgrades (in-place)
       */
      case "customer.subscription.updated": {
        const s = event.data.object as Stripe.Subscription;
        const customerId = typeof s.customer === "string" ? s.customer : null;

        const user = await prisma.user.findFirst({
          where: { stripeCustomerId: customerId ?? undefined },
        });
        if (!user) break;

        const currentPriceId = s.items.data[0]?.price?.id;
        if (!currentPriceId) break;

        // 1) Persist *current* plan & sub
        const plan = await upsertPlanForPrice(currentPriceId);
        await upsertSubscriptionFromStripe(user.id, s, plan.id, customerId);

        // 2) Clear any pending schedule for this sub (instant change wipes period-end change)
        const dbSub = await prisma.subscription.findFirst({
          where: { stripeSubscriptionId: s.id },
          select: { id: true },
        });
        if (dbSub) {
          await prisma.pendingPlanChange.deleteMany({
            where: { subscriptionId: dbSub.id },
          });
        }

        // Optional: capture cancel-at-period-end + reason from Portal
        const details = (s as any).cancellation_details as
          | { comment?: string; feedback?: string; reason?: string }
          | undefined;
        if (s.cancel_at_period_end && details?.reason) {
          await prisma.subscription.updateMany({
            where: { stripeSubscriptionId: s.id },
            data: {
              cancelReason: "PORTAL" as any,
              cancelMessage: details.comment ?? details.feedback ?? null,
            },
          });
        }

        break;
      }

      /**
       * Period-end schedule added/edited OR "Cancel change" flow
       */
      case "subscription_schedule.updated": {
        const schRaw = event.data.object as Stripe.SubscriptionSchedule;

        // If schedule is gone or completed -> clear pending by sub or by customer
        if (["canceled", "released", "completed"].includes(schRaw.status)) {
          const dbSub = await getDbSubForSchedule(schRaw);
          if (dbSub) {
            await prisma.pendingPlanChange.deleteMany({
              where: { subscriptionId: dbSub.id },
            });
          } else {
            const custId =
              typeof schRaw.customer === "string"
                ? schRaw.customer
                : ((schRaw.customer as any)?.id as string | undefined);
            if (custId) {
              const user = await prisma.user.findFirst({
                where: { stripeCustomerId: custId },
                select: { id: true },
              });
              if (user) {
                await prisma.pendingPlanChange.deleteMany({
                  where: { subscription: { userId: user.id } },
                });
              }
            }
          }
          break;
        }

        // Re-fetch schedule with expanded prices & products
        const sch = await stripe.subscriptionSchedules.retrieve(schRaw.id, {
          expand: ["phases.items.price", "phases.items.price.product"],
        });

        const dbSub = await getDbSubForSchedule(sch);
        if (!dbSub) break;

        const subId =
          ((sch as any).subscription as string | undefined) ??
          ((sch as any).released_subscription as string | undefined);

        // Get current triad from the live subscription
        let currentTriad: {
          key: "basic" | "pro" | "business";
          interval: "month" | "year";
          currency: "usd" | "inr";
        } | null = null;
        let refSec = Math.floor(Date.now() / 1000);

        if (subId) {
          const sub = await stripe.subscriptions.retrieve(subId);
          const { currentPeriodEnd } = extractPeriods(sub);
          if (currentPeriodEnd)
            refSec = Math.floor(currentPeriodEnd.getTime() / 1000);
          const currentPrice = sub.items.data[0]?.price;
          if (currentPrice?.id)
            currentTriad = await triadForPriceId(currentPrice.id);
        }

        // Find a future phase starting at/after the current period end
        const nextPhase = (sch.phases ?? []).find(
          (ph) => (ph.start_date ?? 0) >= refSec
        );

        if (!nextPhase || !nextPhase.items?.[0]?.price) {
          await prisma.pendingPlanChange.deleteMany({
            where: { subscriptionId: dbSub.id },
          });
          break;
        }

        const nextPrice = nextPhase.items[0].price as Stripe.Price; // expanded
        const nextTriad = mapPriceToTrioFromPriceObj(nextPrice);

        // If the future plan triad equals the current triad, clear pending
        if (
          currentTriad &&
          nextTriad.key === currentTriad.key &&
          nextTriad.interval === currentTriad.interval &&
          nextTriad.currency === currentTriad.currency
        ) {
          await prisma.pendingPlanChange.deleteMany({
            where: { subscriptionId: dbSub.id },
          });
          break;
        }

        // Otherwise, write the pending change
        await prisma.pendingPlanChange.upsert({
          where: { subscriptionId: dbSub.id },
          update: {
            planKey: nextTriad.key,
            interval: nextTriad.interval,
            currency: nextTriad.currency,
            effectiveAt: new Date((nextPhase.start_date ?? refSec) * 1000),
          },
          create: {
            subscriptionId: dbSub.id,
            planKey: nextTriad.key,
            interval: nextTriad.interval,
            currency: nextTriad.currency,
            effectiveAt: new Date((nextPhase.start_date ?? refSec) * 1000),
          },
        });
        break;
      }

      /**
       * Schedule explicitly released or canceled
       */
      case "subscription_schedule.released":
      case "subscription_schedule.canceled": {
        const sch = event.data.object as Stripe.SubscriptionSchedule;
        const dbSub = await getDbSubForSchedule(sch);
        if (dbSub) {
          await prisma.pendingPlanChange.deleteMany({
            where: { subscriptionId: dbSub.id },
          });
        } else {
          const custId =
            typeof sch.customer === "string"
              ? sch.customer
              : ((sch.customer as any)?.id as string | undefined);
          if (custId) {
            const user = await prisma.user.findFirst({
              where: { stripeCustomerId: custId },
              select: { id: true },
            });
            if (user) {
              await prisma.pendingPlanChange.deleteMany({
                where: { subscription: { userId: user.id } },
              });
            }
          }
        }
        break;
      }

      /**
       * Subscription canceled (by portal, admin, or dunning)
       */
      case "customer.subscription.deleted": {
        const s = event.data.object as Stripe.Subscription;
        const customerId = typeof s.customer === "string" ? s.customer : null;

        const billingFailure =
          (s.latest_invoice as any)?.status === "uncollectible" ||
          (s.status as string) === "canceled";
        const reason = billingFailure
          ? "BILLING_FAILURE"
          : (s as any).cancellation_details?.reason
          ? "PORTAL"
          : "OTHER";

        await prisma.subscription.updateMany({
          where: { stripeSubscriptionId: s.id },
          data: {
            canceledAt: s.canceled_at
              ? new Date(s.canceled_at * 1000)
              : new Date(),
            cancelReason: reason as any,
            cancelMessage:
              (s as any).cancellation_details?.comment ??
              (s as any).cancellation_details?.feedback ??
              null,
          },
        });

        const dbSub = await prisma.subscription.findFirst({
          where: { stripeSubscriptionId: s.id },
        });
        if (dbSub) {
          await prisma.pendingPlanChange.deleteMany({
            where: { subscriptionId: dbSub.id },
          });
        }
        break;
      }

      /**
       * Credits on successful subscription invoices (create/cycle/update)
       */
      case "invoice.payment_succeeded": {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId =
          typeof invoice.customer === "string" ? invoice.customer : null;
        const amountPaid = invoice.amount_paid ?? 0;
        const currency = (invoice.currency ?? "usd") as "usd" | "inr";

        const okReason = [
          "subscription_create",
          "subscription_cycle",
          "subscription_update",
        ].includes(invoice.billing_reason ?? "");

        if (customerId && amountPaid > 0 && okReason) {
          const user = await prisma.user.findFirst({
            where: { stripeCustomerId: customerId },
          });
          if (user)
            await addCredits(user.id, minorToCredits(amountPaid, currency));
        }
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId =
          typeof invoice.customer === "string" ? invoice.customer : null;

        // Basil-safe subscription id helper
        const subId = getInvoiceSubscriptionId(invoice);
        if (!customerId || !subId) break;

        // Map to local user
        const user = await prisma.user.findFirst({
          where: { stripeCustomerId: customerId },
        });
        if (!user) break;

        // Re-read subscription -> expected status "past_due"; persist to DB
        const sub = await stripe.subscriptions.retrieve(subId);
        const priceId = sub.items.data[0]?.price?.id;

        if (priceId) {
          const plan = await upsertPlanForPrice(priceId);
          await upsertSubscriptionFromStripe(user.id, sub, plan.id, customerId);
        } else {
          await prisma.subscription.updateMany({
            where: { stripeSubscriptionId: sub.id },
            data: { status: sub.status as any }, // "past_due"
          });
        }

        // Optional policy: after N failures, set cancelAtPeriodEnd, notify user, etc.
        break;
      }

      default:
        // ignore others
        break;
    }

    // mark processed (optional)
    await prisma.stripeEvent.update({
      where: { id: event.id },
      data: { processedAt: new Date(), status: "ok" },
    });
  } catch (err: any) {
    // save error on the event row so backfill can re-attempt
    await prisma.stripeEvent.update({
      where: { id: event.id },
      data: {
        processedAt: new Date(),
        status: "error",
        error: String(err?.message ?? err),
      },
    });
    throw err;
  }
}

// IMPORTANT: import your configured client
import { stripe } from "./stripe.client";
