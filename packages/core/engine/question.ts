import { z } from "zod";

/**
 * What a step may ask a person: whether some texts are right. The page that shows
 * a question knows only this shape, and nothing about the node that asks.
 */
export const question = z.object({
  /** What the person has to decide. The bell and the email show only this. */
  title: z.string(),
  /** The person may change each text before saying yes. */
  texts: z
    .array(
      z.object({
        /** Tells the node which of its items the text belongs to. Not shown. */
        key: z.string(),
        text: z.string(),
        /** What is asked about this text, if it is not the same for all. */
        title: z.string().optional(),
      }),
    )
    .min(1),
});

export type Question = z.infer<typeof question>;
