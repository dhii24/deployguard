import { randomBytes, createHash } from "node:crypto";

export function generateAgentToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashAgentToken(token: string): string {
  return createHash("sha256")
    .update(token)
    .digest("hex");
}