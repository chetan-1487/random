// src/workers/job-handlers/billing.backfill.ts
import { Job } from "bullmq";
import Stripe from "stripe";
import { stripe } from "../../modules/billing/stripe.client.js";
import { processStripeEvent } from "../../modules/billing/stripe.processor.js";
import { getDataFromRedis, setDataInRedis } from "../../shared/utils/redis.js";

const CURSOR_KEY = "stripe:last_event_cursor"; // store UNIX seconds

export default async function billingBackfill(job: Job) {
  console.log("Starting billing backfill job", job.id);
  const lookbackHours = Number(
    process.env.STRIPE_BACKFILL_LOOKBACK_HOURS ?? 24
  );
  const now = Math.floor(Date.now() / 1000);

  const saved = await getDataFromRedis(CURSOR_KEY);
  const since = saved ? Number(saved) : now - lookbackHours * 3600;

  // small overlap (5 min) to be safe if clocks drifted or previous run crashed
  const sinceWithOverlap = Math.max(since - 300, 0);

  let starting_after: string | undefined;
  let newestSeen = since;

  for (;;) {
    const page = await stripe.events.list({
      limit: 100,
      created: { gte: sinceWithOverlap },
      ...(starting_after ? { starting_after } : {}),
    });
    for (const ev of page.data) {
      try {
        await processStripeEvent(ev as Stripe.Event);
      } catch {
        // swallow; it’s recorded on the stripeEvent row; next run will try again
      }
      if (typeof ev.created === "number") {
        newestSeen = Math.max(newestSeen, ev.created);
      }
    }
    if (!page.has_more) break;
    starting_after = page.data[page.data.length - 1]!.id;
  }

  // move cursor forward
  await setDataInRedis(CURSOR_KEY, String(newestSeen));
}
