// prisma/seed.ts
import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import Stripe from "stripe";

const prisma = new PrismaClient();
const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {}); // use your default API version

type Tier = "basic" | "pro" | "business";
type Interval = "month" | "year";
type Currency = "usd" | "inr";

function envPrice(key: Tier, interval: Interval, currency: Currency) {
  const envKey = `STRIPE_PRICE_${key.toUpperCase()}_${
    interval === "month" ? "MONTHLY" : "YEARLY"
  }_${currency.toUpperCase()}`;
  return process.env[envKey];
}

async function upsertOne(key: Tier, interval: Interval, currency: Currency) {
  const priceId = envPrice(key, interval, currency);
  if (!priceId) return;

  const price = await stripe.prices.retrieve(priceId);
  const amountMinor = price.unit_amount ?? 0;

  // 1) upsert by priceId (the identity)
  const plan = await prisma.plan.upsert({
    where: { stripePriceId: price.id },
    update: { key, interval, currency, amountMinor, active: true },
    create: {
      key,
      interval,
      currency,
      amountMinor,
      stripePriceId: price.id,
      active: true,
    },
  });

  // 2) deactivate any older rows for the same trio
  await prisma.plan.updateMany({
    where: { key, interval, currency, NOT: { id: plan.id } },
    data: { active: false },
  });
}

async function main() {
  const tiers: Tier[] = ["basic", "pro", "business"];
  const intervals: Interval[] = ["month", "year"];
  const currencies: Currency[] = ["usd", "inr"]; // drop "inr" here if you don't use it

  for (const key of tiers) {
    for (const interval of intervals) {
      for (const currency of currencies) {
        await upsertOne(key, interval, currency);
      }
    }
  }
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (e) => {
    console.error(e);
    await prisma.$disconnect();
    process.exit(1);
  });
