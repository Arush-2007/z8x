import { z } from "zod";

/**
 * What a step may ask a person: whether some texts are right. The page that shows
 * a question knows only this shape, and nothing about the node that asks.
 */
export const question = z.object({
  /** What the person has to decide. */
  title: z.string(),
  /** The person may change each text before saying yes. */
  texts: z
    .array(
      z.object({
        /** Tells the node which of its items the text belongs to. Not shown. */
        key: z.string(),
        text: z.string(),
      }),
    )
    .min(1),
});

export type Question = z.infer<typeof question>;
