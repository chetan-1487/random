import { Queue } from "bullmq";
import { getBullConnection } from "./bull-redis.js";
import { noop, QUEUE } from "../constants/worker";
import { Job, JobListeners, JobWithId } from "../types";

const jobEventListeners: Record<string, JobListeners> = {};
const queues: Partial<Record<keyof typeof QUEUE, Queue>> = {};

// Call once at bootstrap (e.g., in server.ts)
export async function initQueues() {
  let connection: any;
  try {
    connection = await getBullConnection();
  } catch (e) {
    console.error("Failed to init Bull/Redis:", e);
    process.exit(1);
  }

  for (const q of Object.values(QUEUE)) {
    const queue = new Queue(q, {
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: true,
        removeOnFail: 1000,
      },
      connection,
    });

    queue.on("error" as any, (error: any) => {
      console.error(`[${q}] queue error`, error);
    });

    queues[q as keyof typeof QUEUE] = queue;
  }
}

export async function addJob(job: Job) {
  const { delay, listeners, repeat } = job;
  const opts: Record<string, any> = {};

  if (delay) {
    if (typeof delay !== "number")
      throw new Error("delay must be a number (ms)");
    opts.delay = delay;
  } else if (repeat) {
    if (typeof repeat === "string") {
      opts.repeat = { pattern: repeat };
    } else {
      opts.repeat = {
        every: repeat.every,
        ...(repeat.limit && { limit: repeat.limit }),
      };
    }
  }

  const { id } = await addJobToQueue(job, opts);
  if (listeners) registerJobListener({ id, ...job });
}

async function addJobToQueue(job: Job, options: Record<string, any> = {}) {
  const q = queues[job.queue as keyof typeof QUEUE];
  if (!q) throw new Error(`Queue ${job.queue} not initialized`);
  const j = await q.add(job.job, job.data ?? {}, options);
  if (!j.id) throw new Error("Job ID undefined");
  return { id: j.id as string };
}

function registerJobListener(job: JobWithId) {
  jobEventListeners[job.id] = job.listeners ?? {};
}

function getJobListener(id: string): JobListeners {
  return (
    jobEventListeners[id] || {
      active: noop,
      completed: noop,
      error: noop,
      progress: noop,
      waiting: noop,
    }
  );
}

// Optional: remove a repeatable job by name
export async function removeRepeatableJob(queueName: string, jobName: string) {
  const q = queues[queueName as keyof typeof QUEUE];
  if (!q) {
    console.log(`Queue ${queueName} not initialized`);
    return;
  }
  const jobs = await q.getRepeatableJobs();
  for (const job of jobs) {
    if (job.name === jobName) {
      await q.removeJobScheduler(job.key);
      console.log(`Removed repeatable job "${jobName}" from "${queueName}"`);
      return;
    }
  }
  console.log(`Job "${jobName}" not found in repeatable jobs`);
}

// (Optional) attach listeners to queue-level events if you want detailed hooks
