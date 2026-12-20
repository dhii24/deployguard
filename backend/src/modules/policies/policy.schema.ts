import { z } from "zod";

export const createPolicySchema = z
  .object({
    targetId: z.string().uuid(),

    strategy: z.enum([
      "CANARY",
      "BLUE_GREEN",
    ]),

    trafficStages: z
      .array(
        z.number().int().min(1).max(100)
      )
      .min(1)
      .max(10),

    maxErrorRate: z
      .number()
      .min(0)
      .max(100),

    maxLatencyMs: z
      .number()
      .int()
      .min(1)
      .max(60_000),

    evaluationSeconds: z
      .number()
      .int()
      .min(10)
      .max(3600),
  })
  .strict()
  .superRefine((policy, context) => {
    const stages = policy.trafficStages;

    if (stages.at(-1) !== 100) {
      context.addIssue({
        code: "custom",
        path: ["trafficStages"],
        message: "Final traffic stage must be 100%",
      });
    }

    for (let i = 1; i < stages.length; i++) {
      if (stages[i]! <= stages[i - 1]!) {
        context.addIssue({
          code: "custom",
          path: ["trafficStages", i],
          message:
            "Traffic stages must be strictly increasing",
        });
      }
    }

    if (
      policy.strategy === "BLUE_GREEN" &&
      (stages.length !== 1 || stages[0] !== 100)
    ) {
      context.addIssue({
        code: "custom",
        path: ["trafficStages"],
        message:
          "Blue-green deployment requires [100]",
      });
    }

    if (
      policy.strategy === "CANARY" &&
      stages.length < 2
    ) {
      context.addIssue({
        code: "custom",
        path: ["trafficStages"],
        message:
          "Canary deployment requires at least two stages",
      });
    }
  });