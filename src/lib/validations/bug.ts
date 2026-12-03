import { z } from "zod";

export const createBugSchema = z.object({
  title: z.string().min(1, "Title is required").max(200),
  description: z.string().default(""),
  spaceId: z.string().optional().nullable(),
  productId: z.string().optional(),
  environment: z.enum(["BETA", "PRODUCTION"]).default("BETA"),
  severity: z.enum(["CRITICAL", "MAJOR", "MINOR"]).default("MAJOR"),
  status: z.enum(["NEW", "IN_PROGRESS", "RESOLVED"]).default("NEW"),
  stepsToReproduce: z.string().optional(),
  rootCause: z.string().optional(),
  solution: z.string().optional(),
  expectedSolveDate: z.string().optional(),
  assigneeId: z.string().optional().nullable(),
});

export const updateBugSchema = createBugSchema.partial();

export type CreateBugInput = z.infer<typeof createBugSchema>;
export type UpdateBugInput = z.infer<typeof updateBugSchema>;
