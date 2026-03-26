import { z } from "zod";

export const createTransactionSchema = z.object({
  amount: z.number().positive(),
  currency: z.string().length(3).toUpperCase(),
  reference: z.string().min(1),
});

export const sleep = (ms: number) =>
  new Promise((resolve) => setTimeout(resolve, ms));