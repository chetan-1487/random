import { QUEUE, type QueueName } from "../../shared/constants/worker";
import billingBackfill from "./billing.backfill.js";
import billingReconcile from "./billing.reconcile.js";

type Handler = (job: any) => Promise<void>;
type HandlerMap = Record<QueueName, Handler>;

const QUEUE_JOB_HANDLERS: HandlerMap = {
  [QUEUE.BILLING_RECONCILE]: billingReconcile,
  [QUEUE.BILLING_BACKFILL]: billingBackfill,
  [QUEUE.EMAIL]: async () => {
    /* implement email later */
  },
};

export default QUEUE_JOB_HANDLERS;
