import http from "http";
import app from "./app.js";
import { env } from "./env.js";
import { logger } from "./logger.js";
import { closePrisma } from "./prisma.js";
import { addJob, initQueues } from "./shared/services/queue.js";
import { QUEUE } from "./shared/constants/worker";

const server = http.createServer(app);

await initQueues().catch((e) => {
  logger.error("Failed to init queues", e);
  console.log(e);
  process.exit(1);
});

await addJob({
  queue: QUEUE.BILLING_RECONCILE,
  job: "billing:reconcile:daily",
  data: { lookbackDays: 7 },
  repeat: "30 2 * * *",
});

await addJob({
  queue: QUEUE.BILLING_BACKFILL,
  job: "billing:backfill:daily",
  data: { lookbackDays: 7 },
  repeat: "30 2 * * *",
});

const PORT = parseInt(env.PORT, 10);
server.listen(PORT, () => {
  logger.info(`API listening on :${PORT}`);
});

const shutdown = async (sig: string) => {
  logger.info({ sig }, "shutting down");
  server.close(async () => {
    await closePrisma();
    process.exit(0);
  });
};
["SIGTERM", "SIGINT"].forEach((s) =>
  process.on(s as NodeJS.Signals, () => shutdown(s))
);
