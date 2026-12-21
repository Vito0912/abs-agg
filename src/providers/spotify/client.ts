import { Buffer } from 'node:buffer'
import { httpClient, UpstreamError } from '../../utils/httpClient'
import { ProviderRateLimitError } from '../rateLimit'
import {
  spotifyAudiobookSchema,
  spotifyChapterPageSchema,
  spotifyIdSchema,
  spotifySearchSchema,
  spotifyTokenSchema
} from './schemas'
import type { SpotifyAudiobook, SpotifyAudiobookRecord, SpotifyChapter, SpotifyChapterPage } from './types'

const spotifyApiUrl = 'https://api.spotify.com/v1'
const spotifyTokenUrl = 'https://accounts.spotify.com/api/token'
const tokenExpiryMarginMs = 60_000
const chapterPageLimit = 50
export const maxQueryLength = 250

let accessToken: { value: string; expiresAt: number } | undefined
let pendingToken: Promise<string> | undefined

async function spotifyAccessToken(): Promise<string> {
  if (accessToken && accessToken.expiresAt > Date.now()) return accessToken.value

  pendingToken ??= requestAccessToken().finally(() => {
    pendingToken = undefined
  })
  return pendingToken
}

async function requestAccessToken(): Promise<string> {
  const clientId = process.env.SPOTIFY_CLIENT_ID
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET
  if (!clientId || !clientSecret) throw new Error('Missing Spotify API credentials')

  try {
    const response = await httpClient.post(spotifyTokenUrl, new URLSearchParams({ grant_type: 'client_credentials' }), {
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded'
      },
      retry: false
    })
    if (response.status !== 200) throw new Error(`Spotify token request returned HTTP ${response.status}`)

    const token = spotifyTokenSchema.parse(response.data)
    accessToken = {
      value: token.access_token,
      expiresAt: Date.now() + Math.max(0, token.expires_in * 1000 - tokenExpiryMarginMs)
    }

    return token.access_token
  } catch (error) {
    throw toSpotifyError(error)
  }
}

function toSpotifyError(error: unknown): unknown {
  if (error instanceof UpstreamError && error.status === 429) {
    return new ProviderRateLimitError('spotify', 'Spotify API rate limit reached', error.retryAfterMs)
  }

  return error
}

async function spotifyGet(
  path: string,
  params: Record<string, string | number>,
  retryUnauthorized = true
): Promise<unknown | null> {
  const token = await spotifyAccessToken()

  try {
    const response = await httpClient.get(`${spotifyApiUrl}${path}`, {
      params,
      headers: { Authorization: `Bearer ${token}` }
    })
    if (response.status === 404) return null
    if (response.status !== 200) throw new Error(`Spotify API returned HTTP ${response.status}`)

    return response.data
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 401 && retryUnauthorized) {
      if (accessToken?.value === token) accessToken = undefined
      return spotifyGet(path, params, false)
    }
    throw toSpotifyError(error)
  }
}

export function buildSearchQuery(title: string, author: string | null): string {
  const query = [title.trim(), author?.trim()].filter(Boolean).join(' ')
  const characters = [...query]
  if (characters.length <= maxQueryLength) return query

  const truncated = characters.slice(0, maxQueryLength).join('').trimEnd()
  const boundary = truncated.lastIndexOf(' ')

  return boundary > 0 ? truncated.slice(0, boundary) : truncated
}

export async function searchAudiobooks(
  title: string,
  author: string | null,
  market: string,
  limit: number
): Promise<SpotifyAudiobook[]> {
  const query = buildSearchQuery(title, author)
  if (!query) return []

  const data = await spotifyGet('/search', { q: query, type: 'audiobook', market, limit })
  if (!data) return []

  return spotifySearchSchema.parse(data).audiobooks?.items.slice(0, limit) || []
}

export async function fetchAudiobook(id: string, market: string): Promise<SpotifyAudiobookRecord | null> {
  spotifyIdSchema.parse(id)
  const data = await spotifyGet(`/audiobooks/${encodeURIComponent(id)}`, { market })
  if (!data) return null

  const audiobook = spotifyAudiobookSchema.parse(data)
  let page: SpotifyChapterPage | null | undefined = audiobook.chapters
  let chapters: SpotifyChapter[] = []

  if (page?.offset === 0) {
    chapters = [...page.items]
  } else {
    page = await fetchChapterPage(id, market, 0)
    chapters = page?.items || []
  }

  while (page && chapters.length < page.total && page.next) {
    const nextPage = await fetchChapterPage(id, market, page.offset + page.limit)
    if (!nextPage) break

    chapters.push(...nextPage.items)
    page = nextPage
  }

  const uniqueChapters = [...new Map(chapters.map((chapter) => [chapter.id, chapter])).values()]
  const expectedChapters = page?.total ?? audiobook.total_chapters ?? uniqueChapters.length

  return {
    audiobook,
    chapters: uniqueChapters,
    completeChapters: uniqueChapters.length >= expectedChapters
  }
}

async function fetchChapterPage(id: string, market: string, offset: number): Promise<SpotifyChapterPage | null> {
  const data = await spotifyGet(`/audiobooks/${encodeURIComponent(id)}/chapters`, {
    market,
    limit: chapterPageLimit,
    offset
  })

  return data ? spotifyChapterPageSchema.parse(data) : null
}
