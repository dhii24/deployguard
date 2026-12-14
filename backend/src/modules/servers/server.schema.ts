import { z } from "zod";
import { isIP } from "node:net";

export const createServerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  ipAddress: z.string()
    .refine((value) => isIP(value) !== 0, {
      message: "Invalid IP address",
    })
    .optional(),
});