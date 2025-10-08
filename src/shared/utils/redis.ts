import { Redis, Cluster } from "ioredis";

let redisInstance: Redis | Cluster | null = null;
let redisPublisher: Redis | Cluster | null = null;
let redisSubscriber: Redis | Cluster | null = null;

/**
 * Returns a general Redis client for standard operations (GET, SET, etc.)
 */
export async function getRedisClient(): Promise<Redis | Cluster | null> {
  if (redisInstance === null) {
    try {
      const redisConnectionString = process.env.REDIS_CONNECTION_STRING;
      if (!redisConnectionString) {
        throw new Error("REDIS_CONNECTION_STRING is not defined.");
      }

      if (process.env.USE_REDIS_CLUSTER === "true") {
        redisInstance = new Cluster([redisConnectionString]);
      } else {
        redisInstance = new Redis(redisConnectionString, {
          maxRetriesPerRequest: null,
        });
      }
    } catch (exception) {
      console.log("Failed to create Redis client:", exception);
      redisInstance = null;
    }
  }

  return redisInstance;
}

export async function getRedisPublisher(): Promise<Redis | Cluster | null> {
  if (!redisPublisher) {
    const client = await getRedisClient();
    if (!client) return null;
    redisPublisher = client.duplicate(); // ✅ Use `duplicate()` to avoid blocking main client
  }
  return redisPublisher;
}

/**
 * Returns a Redis instance for subscribing to Pub/Sub channels.
 */
export async function getRedisSubscriber(): Promise<Redis | Cluster | null> {
  if (!redisSubscriber) {
    const client = await getRedisClient();
    if (!client) return null;
    redisSubscriber = client.duplicate();
    redisSubscriber.setMaxListeners(50); // ✅ Prevents memory leak warnings
  }
  return redisSubscriber;
}

/**
 * Get data from Redis
 */
export const getDataFromRedis = async (key: string): Promise<any> => {
  const redisClient = await getRedisClient();
  const data = await redisClient?.get(key);
  return data ? JSON.parse(data) : null;
};

/**
 * Set data in Redis with optional expiry time
 */
export const setDataInRedis = async (
  key: string,
  value: string,
  timeInSeconds = 0
): Promise<void> => {
  const redisClient = await getRedisClient();
  if (!redisClient) return;

  if (timeInSeconds === 0) {
    await redisClient.set(key, value);
  } else {
    await redisClient.set(key, value, "EX", timeInSeconds);
  }
};
