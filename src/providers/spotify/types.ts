import type { z } from 'zod'
import type { spotifyAudiobookSchema, spotifyChapterPageSchema, spotifyChapterSchema } from './schemas'

export type SpotifyAudiobook = z.infer<typeof spotifyAudiobookSchema>
export type SpotifyChapter = z.infer<typeof spotifyChapterSchema>
export type SpotifyChapterPage = z.infer<typeof spotifyChapterPageSchema>

export interface SpotifyAudiobookRecord {
  audiobook: SpotifyAudiobook
  chapters: SpotifyChapter[]
  completeChapters: boolean
}
