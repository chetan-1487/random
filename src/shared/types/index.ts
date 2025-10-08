import type { QueueName } from "../../shared/constants/worker";

export type JobListeners = {
  active?: () => void;
  completed?: () => void;
  error?: () => void;
  progress?: () => void;
  waiting?: () => void;
};

export type RepeatEvery = { every: number; limit?: number };

export type Job = {
  queue: QueueName;
  job: string; // BullMQ job name
  data?: Record<string, any>;
  delay?: number; // ms
  repeat?: string | RepeatEvery; // CRON string or { every }
  listeners?: JobListeners;
};

export type JobWithId = Job & { id: string };
