import { z } from 'zod'

const millisSchema = z.object({ totalMilliseconds: z.number().nonnegative() })

const personSchema = z.object({ name: z.string().trim().min(1) })

const imageSchema = z.object({
  url: z.url(),
  height: z.number().int().positive().nullable().optional(),
  width: z.number().int().positive().nullable().optional()
})

const publishDateSchema = z.object({ isoString: z.string().min(4) })

const audiobookFields = {
  uri: z.string().regex(/^spotify:show:[A-Za-z0-9]{22}$/),
  name: z.string().trim().min(1),
  description: z.string().optional(),
  htmlDescription: z.string().optional(),
  authorsV2: z.array(personSchema).default([]),
  coverArt: z.object({ sources: z.array(imageSchema).default([]) }).optional(),
  publishDate: publishDateSchema.nullable().optional()
}

export const webSearchAudiobookSchema = z.object({
  __typename: z.literal('Audiobook'),
  ...audiobookFields,
  audiobookDuration: millisSchema.nullable().optional()
})

export const webAudiobookDetailSchema = z.object({
  __typename: z.literal('Audiobook'),
  ...audiobookFields,
  duration: millisSchema.nullable().optional(),
  narrators: z.array(personSchema).default([]),
  publisher: z
    .object({ name: z.string().trim().min(1) })
    .nullable()
    .optional()
})

export const webSearchResponseSchema = z.object({
  data: z.object({
    searchV2: z.object({
      audiobooks: z.object({
        items: z.array(
          z.object({
            data: z.object({ __typename: z.string() }).loose()
          })
        )
      })
    })
  })
})

export const webChapterSchema = z.object({
  __typename: z.literal('Chapter'),
  id: z.string().min(1),
  uri: z.string().min(1),
  name: z.string().trim().min(1),
  duration: millisSchema
})

export const webChaptersResponseSchema = z.object({
  data: z.object({
    podcastUnionV2: z.object({ __typename: z.string() }).loose()
  })
})

export const webChapterPageSchema = z.object({
  totalCount: z.number().int().nonnegative(),
  items: z.array(
    z.object({
      entity: z.object({
        data: z.object({ __typename: z.string() }).loose()
      })
    })
  )
})

export const embedTokenSchema = z.object({
  props: z.object({
    pageProps: z.object({
      state: z.object({
        settings: z.object({
          session: z.object({
            accessToken: z.string().min(1),
            accessTokenExpirationTimestampMs: z.number()
          })
        })
      })
    })
  })
})
