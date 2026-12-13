
import Redis from "ioredis";

export const redisOptions = {
  host: process.env.REDIS_HOST ?? "127.0.0.1",
  port: Number(process.env.REDIS_PORT ?? 6380),
};

export const redis = new Redis({
  ...redisOptions,
  maxRetriesPerRequest: 1,
});

redis.on("error", (error) => {
  console.error("Redis connection error:", error.message);
});
