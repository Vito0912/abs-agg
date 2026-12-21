import { z } from 'zod'

export const spotifyMarketSchema = z.string().regex(/^[A-Z]{2}$/)
export const spotifyIdSchema = z.string().regex(/^[A-Za-z0-9]{22}$/)

export const spotifyTokenSchema = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().int().positive()
})

const personSchema = z.object({ name: z.string().trim().min(1) })
const imageSchema = z.object({
  url: z.url(),
  height: z.number().int().positive().nullable().optional(),
  width: z.number().int().positive().nullable().optional()
})
const externalUrlsSchema = z.object({ spotify: z.url().optional() })

function pagingSchema<Item extends z.ZodTypeAny>(itemSchema: Item) {
  return z.object({
    href: z.string().optional(),
    items: z.array(itemSchema),
    limit: z.number().int().nonnegative(),
    next: z.string().nullable().optional(),
    offset: z.number().int().nonnegative(),
    previous: z.string().nullable().optional(),
    total: z.number().int().nonnegative()
  })
}

export const spotifyChapterSchema = z.object({
  id: z.string().min(1),
  name: z.string().trim().min(1),
  chapter_number: z.number().int().nonnegative(),
  duration_ms: z.number().nonnegative(),
  release_date: z.string().optional(),
  release_date_precision: z.enum(['year', 'month', 'day']).optional(),
  external_urls: externalUrlsSchema.optional()
})

export const spotifyChapterPageSchema = pagingSchema(spotifyChapterSchema)

export const spotifyAudiobookSchema = z.object({
  id: spotifyIdSchema,
  type: z.literal('audiobook'),
  name: z.string().trim().min(1),
  description: z.string().optional(),
  html_description: z.string().optional(),
  edition: z.string().optional(),
  authors: z.array(personSchema).default([]),
  narrators: z.array(personSchema).default([]),
  publisher: z.string().optional(),
  languages: z.array(z.string()).default([]),
  images: z.array(imageSchema).default([]),
  external_urls: externalUrlsSchema.optional(),
  total_chapters: z.number().int().nonnegative().optional(),
  chapters: spotifyChapterPageSchema.optional()
})

export const spotifySearchSchema = z.object({
  audiobooks: pagingSchema(spotifyAudiobookSchema).optional()
})
