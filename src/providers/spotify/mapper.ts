import type { BookMetadata, Contributor } from '../../types'
import { normalizeBookMetadata } from '../../utils/helpers'
import type { SpotifyAudiobookRecord, SpotifyChapter } from './types'

function contributors(record: SpotifyAudiobookRecord): Contributor[] {
  return [
    ...record.audiobook.authors.map((author) => ({ name: author.name, role: 'author' as const })),
    ...record.audiobook.narrators.map((narrator) => ({ name: narrator.name, role: 'narrator' as const }))
  ]
}

function cover(record: SpotifyAudiobookRecord): string | undefined {
  return [...record.audiobook.images].sort(
    (left, right) => (right.width || 0) * (right.height || 0) - (left.width || 0) * (left.height || 0)
  )[0]?.url
}

function chapters(record: SpotifyAudiobookRecord): NonNullable<BookMetadata['chapters']> {
  let startSeconds = 0

  return record.chapters.map((chapter) => {
    const endSeconds = startSeconds + chapter.duration_ms / 1000
    const result = {
      id: chapter.id,
      title: chapter.name,
      sequence: chapter.chapter_number,
      startSeconds,
      endSeconds,
      timeline: 'book' as const,
      sourceUrl: chapter.external_urls?.spotify
    }
    startSeconds = endSeconds

    return result
  })
}

function publishedDate(chapters: SpotifyChapter[]): string | undefined {
  return chapters
    .map((chapter) => chapter.release_date)
    .filter((date): date is string => Boolean(date))
    .sort()[0]
}

function abridged(edition: string | undefined): boolean | undefined {
  if (!edition) return undefined
  if (/unabridged/i.test(edition)) return false
  if (/abridged/i.test(edition)) return true

  return undefined
}

export function mapSpotifyAudiobook(record: SpotifyAudiobookRecord): BookMetadata {
  const chapterData = chapters(record)
  const durationSeconds = record.completeChapters ? chapterData.at(-1)?.endSeconds : undefined
  const published = publishedDate(record.chapters)

  return normalizeBookMetadata({
    bookId: record.audiobook.id,
    sourceUrl: record.audiobook.external_urls?.spotify,
    title: record.audiobook.name,
    description: record.audiobook.description || record.audiobook.html_description,
    contributors: contributors(record),
    publisher: record.audiobook.publisher,
    cover: cover(record),
    publishedDate: published,
    language: record.audiobook.languages.length === 1 ? record.audiobook.languages[0] : undefined,
    durationSeconds,
    chapters: chapterData,
    format: 'audiobook',
    abridged: abridged(record.audiobook.edition),
    quality: record.completeChapters ? 'detail' : 'summary'
  })
}
