import { z } from "zod";

export const createDeploymentSchema = z
  .object({
    targetId: z.string().uuid(),

    imageTag: z.enum([
      "deployguard-demo:v1",
      "deployguard-demo:v2",
      "deployguard-demo:v3",
    ]),
  })
  .strict();