import { z } from "zod";

export const openingQuantitySchema = z.preprocess(
  value => typeof value === "string" && value.trim() !== "" ? Number(value) : value,
  z.number().finite().min(0)
);
