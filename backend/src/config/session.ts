
import session from "express-session";
import { RedisStore } from "connect-redis";
import { createClient } from "redis";
import { redisOptions } from "./redis.options.js";

const secret = process.env.SESSION_SECRET;

if (!secret) {
  throw new Error("SESSION_SECRET is required");
}

export const sessionRedis = createClient({
  socket: {
    host: redisOptions.host,
    port: redisOptions.port,
  },
});

sessionRedis.on("error", (error) => {
  console.error("Session Redis error:", error.message);
});

export const sessionMiddleware = session({
  store: new RedisStore({
    client: sessionRedis,
    prefix: "deployguard:session:",
  }),

  name: "deployguard.sid",
  secret,
  resave: false,
  saveUninitialized: false,

  cookie: {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    maxAge: 24 * 60 * 60 * 1000,
  },
});
