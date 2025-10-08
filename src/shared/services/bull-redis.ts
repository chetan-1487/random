import { env } from "../../env.js";

// BullMQ accepts ioredis options; passing url is simplest.
export async function getBullConnection() {
  if (!env.REDIS_CONNECTION_STRING) {
    throw new Error("REDIS_CONNECTION_STRING missing");
  }
  return { url: env.REDIS_CONNECTION_STRING };
}
