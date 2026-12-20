import { z } from "zod";

export const createTargetSchema = z.object({
  projectId: z.string().uuid(),

  serverId: z.string().uuid(),

  environment: z.enum([
    "DEVELOPMENT",
    "STAGING",
    "PRODUCTION",
  ]),
}).strict();