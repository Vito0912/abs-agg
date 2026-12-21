import type { BookMetadata, Contributor } from '../../types'
import { normalizeBookMetadata } from '../../utils/helpers'
import type { WebAudiobookRecord } from './webClient'
import { spotifyIdFromUri } from './webClient'
import type { WebChapter, WebSearchAudiobook } from './webTypes'

type CoverArt = { sources?: { url: string; width?: number | null; height?: number | null }[] } | undefined

function cover(coverArt: CoverArt): string | undefined {
  return [...(coverArt?.sources || [])].sort(
    (left, right) => (right.width || 0) * (right.height || 0) - (left.width || 0) * (left.height || 0)
  )[0]?.url
}

function authorContributors(authors: { name: string }[]): Contributor[] {
  return authors.map((author) => ({ name: author.name, role: 'author' as const }))
}

function chapters(records: WebChapter[]): NonNullable<BookMetadata['chapters']> {
  let startSeconds = 0

  return records.map((chapter, index) => {
    const endSeconds = startSeconds + chapter.duration.totalMilliseconds / 1000
    const result = {
      id: chapter.id,
      title: chapter.name,
      sequence: index + 1,
      startSeconds,
      endSeconds,
      timeline: 'book' as const,
      sourceUrl: `https://open.spotify.com/episode/${chapter.id}`
    }
    startSeconds = endSeconds

    return result
  })
}

function publishedDate(publishDate: { isoString: string } | null | undefined): string | undefined {
  return publishDate?.isoString.slice(0, 10) || undefined
}

export function mapWebAudiobook(record: WebAudiobookRecord): BookMetadata {
  const metadata = record.metadata
  const bookId = spotifyIdFromUri(metadata.uri)
  const chapterData = chapters(record.chapters)
  const totalSeconds = metadata.duration ? metadata.duration.totalMilliseconds / 1000 : undefined
  const durationSeconds = record.completeChapters ? chapterData.at(-1)?.endSeconds : totalSeconds
  const contributors: Contributor[] = [
    ...authorContributors(metadata.authorsV2),
    ...metadata.narrators.map((narrator) => ({ name: narrator.name, role: 'narrator' as const }))
  ]

  return normalizeBookMetadata({
    bookId,
    sourceUrl: bookId ? `https://open.spotify.com/show/${bookId}` : undefined,
    title: metadata.name,
    description: metadata.description || metadata.htmlDescription,
    contributors,
    publisher: metadata.publisher?.name,
    cover: cover(metadata.coverArt),
    publishedDate: publishedDate(metadata.publishDate),
    durationSeconds,
    chapters: chapterData,
    format: 'audiobook',
    quality: record.completeChapters ? 'detail' : 'summary'
  })
}

export function mapWebSearchSummary(audiobook: WebSearchAudiobook): BookMetadata {
  const bookId = spotifyIdFromUri(audiobook.uri)

  return normalizeBookMetadata({
    bookId,
    sourceUrl: bookId ? `https://open.spotify.com/show/${bookId}` : undefined,
    title: audiobook.name,
    description: audiobook.description || audiobook.htmlDescription,
    contributors: authorContributors(audiobook.authorsV2),
    cover: cover(audiobook.coverArt),
    publishedDate: publishedDate(audiobook.publishDate),
    durationSeconds: audiobook.audiobookDuration ? audiobook.audiobookDuration.totalMilliseconds / 1000 : undefined,
    chapters: [],
    format: 'audiobook',
    quality: 'summary'
  })
}
