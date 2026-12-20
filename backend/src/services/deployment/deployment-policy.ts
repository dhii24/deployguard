import { z } from "zod";

export const deploymentPolicySchema = z
  .object({
    policyId: z.string().uuid(),

    version: z.number().int().positive(),

    strategy: z.enum([
      "CANARY",
      "BLUE_GREEN",
    ]),

    trafficStages: z
      .array(
        z.number().int().min(1).max(100)
      )
      .min(1),

    maxErrorRate: z.number().min(0).max(100),

    maxLatencyMs: z.number().int().positive(),

    evaluationSeconds: z.number().int().positive(),
  })
  .superRefine((policy, context) => {
    const stages = policy.trafficStages;

    if (stages.at(-1) !== 100) {
      context.addIssue({
        code: "custom",
        message: "Final traffic stage must be 100%",
      });
    }

    for (let i = 1; i < stages.length; i++) {
      if (stages[i]! <= stages[i - 1]!) {
        context.addIssue({
          code: "custom",
          message: "Traffic stages must be increasing",
        });
      }
    }

    if (
      policy.strategy === "BLUE_GREEN" &&
      stages.length !== 1
    ) {
      context.addIssue({
        code: "custom",
        message: "Blue-green must use a single 100% stage",
      });
    }
  });

export type DeploymentPolicySnapshot =
  z.infer<typeof deploymentPolicySchema>;