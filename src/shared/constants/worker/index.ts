export const QUEUE = {
  BILLING_RECONCILE: "billing-reconcile",
  BILLING_BACKFILL: "billing-backfill",
  EMAIL: "email",
  // add more as you grow
} as const;

export type QueueName = (typeof QUEUE)[keyof typeof QUEUE];

// noop listener default
export const noop = () => {};
