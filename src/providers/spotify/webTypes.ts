import type { z } from 'zod'
import type { webAudiobookDetailSchema, webChapterSchema, webSearchAudiobookSchema } from './webSchemas'

export type WebSearchAudiobook = z.infer<typeof webSearchAudiobookSchema>
export type WebAudiobookDetail = z.infer<typeof webAudiobookDetailSchema>
export type WebChapter = z.infer<typeof webChapterSchema>
