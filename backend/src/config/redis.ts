import { Redis } from "ioredis";
import { redisOptions } from "./redis.options.js";

export const redis = new Redis({
  ...redisOptions,
  maxRetriesPerRequest: 1,
  enableOfflineQueue: false,
  connectTimeout: 5000,
});

redis.on("error", (error) => {
  console.error("Redis connection error:", error.message);
});