import { Worker } from "bullmq";
import { QUEUE, type QueueName } from "../shared/constants/worker";
import QUEUE_JOB_HANDLERS from "./job-handlers";
import { getBullConnection } from "../shared/services/bull-redis.js";

export async function init(forTest = false) {
  const workerQueue = process.env.WORKER_QUEUE as QueueName | undefined;
  let connection;
  try {
    connection = await getBullConnection();
  } catch (error) {
    console.error("Failed to create Bull/Redis connection:", error);
    process.exit(1);
  }

  if (workerQueue) {
    if (!Object.values(QUEUE).includes(workerQueue)) {
      console.error(`Passed Queue "${workerQueue}" is not a valid queue.`);
      if (!forTest) process.exit(1);
      return;
    }
    createWorker(workerQueue, connection);
  } else {
    // register all queues
    for (const q of Object.values(QUEUE)) {
      console.log(`Registering worker for "${q}"`);
      createWorker(q as QueueName, connection);
    }
  }
}

function createWorker(queue: QueueName, connection: any) {
  const handler = QUEUE_JOB_HANDLERS[queue];
  const worker = new Worker(
    queue,
    async (job) => {
      try {
        if (handler) await handler(job);
      } catch (error) {
        console.error(`Error processing job in "${queue}":`, error);
      }
    },
    { connection }
  );

  worker.on("error", (err) => {
    console.error(`Worker error on "${queue}":`, err);
  });
}

// // allow running standalone: `npm run worker`
// if (import.meta.url === `file://${process.argv[1]}`) {
//   init().catch((e) => {
//     console.error(e);
//     process.exit(1);
//   });
// }

init();
