import { Job } from "bullmq";
import { stripe } from "../../modules/billing/stripe.client.js";
import { prisma } from "../../prisma.js";
import {
  upsertPlanForPrice,
  upsertSubscriptionFromStripe,
} from "../../modules/billing/billing.service.js";

// Minimal example: reconcile all users' subscriptions
export default async function billingReconcile(job: Job) {
  const lookbackDays = Number(job.data?.lookbackDays ?? 7);

  const users = await prisma.user.findMany({
    where: { NOT: { stripeCustomerId: null } },
    select: { id: true, stripeCustomerId: true },
  });

  for (const u of users) {
    const customerId = u.stripeCustomerId!;
    let starting_after: string | undefined;

    for (;;) {
      const subs = await stripe.subscriptions.list({
        customer: customerId,
        limit: 100,
        status: "all",
        ...(starting_after ? { starting_after } : {}),
        expand: ["data.items.data.price", "data.items.data.price.product"],
      });

      for (const s of subs.data) {
        const priceId = s.items.data[0]?.price?.id;
        if (!priceId) continue;
        const plan = await upsertPlanForPrice(priceId);
        await upsertSubscriptionFromStripe(u.id, s, plan.id, customerId);
      }

      if (!subs.has_more) break;
      starting_after = subs.data[subs.data.length - 1]?.id;
    }
  }
}
