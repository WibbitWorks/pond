import { z } from 'zod'

/** What an admin sees about newer Pond releases (docs/ship-design.md, "Update notice"). */
export const updateStatusSchema = z.object({
  /** False when the household turned the daily check off. */
  enabled: z.boolean(),
  /** The version running now. */
  current: z.string(),
  /** The newest release GitHub reported, or null if none was heard of. */
  latest: z.string().nullable(),
  available: z.boolean(),
  /** Built by Pond from the version number, never taken from GitHub's answer. */
  notesUrl: z.string().nullable(),
})
export type UpdateStatus = z.infer<typeof updateStatusSchema>
