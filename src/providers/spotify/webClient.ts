import { httpClient, UpstreamError } from '../../utils/httpClient'
import { logger, errorAttributes } from '../../telemetry/logger'
import { ProviderRateLimitError } from '../rateLimit'
import { buildSearchQuery } from './client'
import type { WebAudiobookDetail, WebChapter, WebSearchAudiobook } from './webTypes'
import {
  embedTokenSchema,
  webAudiobookDetailSchema,
  webChapterPageSchema,
  webChapterSchema,
  webSearchAudiobookSchema
} from './webSchemas'
import { z } from 'zod'

const pathfinderUrl = 'https://api-partner.spotify.com/pathfinder/v1/query'
const spotifyWebBase = 'https://open.spotify.com'
const webPlayerCdnBase = 'https://open.spotifycdn.com/cdn/build/web-player'
const browserUserAgent = 'Mozilla/5.0 (X11; Linux x86_64; rv:128.0) Gecko/20100101 Firefox/128.0'
const tokenExpiryMarginMs = 60_000
const chapterPageLimit = 50
const maxChapterPages = 40

type OperationName = 'searchAudiobooks' | 'queryShowMetadataV2' | 'queryBookChapters'
const wantedOperations: OperationName[] = ['searchAudiobooks', 'queryShowMetadataV2', 'queryBookChapters']

// captured from the web player build of 2026-12-21; refreshed automatically
// from Spotify's own bundles once they go stale
const bootstrapHashes: Record<OperationName, string> = {
  searchAudiobooks: '746e53ae535715e82f62e7c9d45a40b7eba3f42e458d9b50b839c5b177e079af',
  queryShowMetadataV2: '7bf63b90dd8f0390e0973bf9ad40ee340732153ee45d942d251183aaa35d4714',
  queryBookChapters: '8f342d1c624755901657fa65cbb80dd3bacbcca2f6d802f570ae3269d59a403e'
}

// long-lived Spotify shows whose embed pages hand out anonymous tokens
const embedSources = [
  { kind: 'show', id: '4rOoJ6Egrf8K2IrywzwOMk' },
  { kind: 'show', id: '5wMPFS9B5V7gg6hZ3UZ7hf' },
  { kind: 'show', id: '10tnc07shz36U3kzituH2w' }
]

let accessToken: { value: string; expiresAt: number } | undefined
let pendingToken: Promise<string> | undefined
let operationHashes: Record<OperationName, string> = { ...bootstrapHashes }
let pendingHashRefresh: Promise<void> | undefined

function webHeaders(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'User-Agent': browserUserAgent,
    Accept: 'application/json',
    'app-platform': 'WebPlayer',
    ...extra
  }
}

async function webAccessToken(): Promise<string> {
  if (accessToken && accessToken.expiresAt > Date.now()) return accessToken.value

  pendingToken ??= requestWebToken().finally(() => {
    pendingToken = undefined
  })
  return pendingToken
}

async function requestWebToken(): Promise<string> {
  let lastError: unknown

  for (const source of embedSources) {
    try {
      const html = await fetchWebText(`${spotifyWebBase}/embed/${source.kind}/${source.id}`)
      const match = html.match(/<script id="__NEXT_DATA__" type="application\/json">(.*?)<\/script>/s)
      if (!match) throw new Error('embed page contains no __NEXT_DATA__')

      const session = embedTokenSchema.parse(JSON.parse(match[1])).props.pageProps.state.settings.session
      accessToken = {
        value: session.accessToken,
        expiresAt: session.accessTokenExpirationTimestampMs - tokenExpiryMarginMs
      }

      return session.accessToken
    } catch (error) {
      lastError = error
      logger.info('Spotify embed token source failed', {
        provider: 'spotify',
        'spotify.embed_source': `${source.kind}/${source.id}`,
        ...errorAttributes(error)
      })
    }
  }

  const converted = toSpotifyError(lastError)
  if (converted instanceof ProviderRateLimitError) throw converted

  throw new Error('Could not acquire anonymous Spotify web token', { cause: lastError })
}

async function fetchWebText(url: string): Promise<string> {
  try {
    const response = await httpClient.get<string>(url, {
      headers: webHeaders({ Accept: 'text/html,application/xhtml+xml,application/javascript' }),
      responseType: 'text'
    })
    if (response.status !== 200 || typeof response.data !== 'string') {
      throw new Error(`Spotify web resource returned HTTP ${response.status}`)
    }

    return response.data
  } catch (error) {
    throw toSpotifyError(error)
  }
}

function toSpotifyError(error: unknown): unknown {
  if (error instanceof UpstreamError && error.status === 429) {
    return new ProviderRateLimitError('spotify', 'Spotify web rate limit reached', error.retryAfterMs)
  }

  return error
}

export function extractBundleOperationHashes(bundleSource: string): Partial<Record<OperationName, string>> {
  const found: Partial<Record<OperationName, string>> = {}

  for (const operation of wantedOperations) {
    const match = bundleSource.match(new RegExp(`"${operation}","query","([a-f0-9]{64})"`))
    if (match) found[operation] = match[1]
  }

  return found
}

export function extractWebPlayerBundlePath(shellHtml: string): string | undefined {
  return shellHtml.match(/build\/web-player\/(web-player\.[a-f0-9]+\.js)/)?.[1]
}

export function extractChunkFileNames(bundleSource: string): string[] {
  const runtimeIndex = bundleSource.indexOf('.u=e=>')
  if (runtimeIndex < 0) return []
  const runtime = bundleSource.slice(runtimeIndex, runtimeIndex + 20000)

  const names: string[] = []
  for (const wanted of ['xpui-routes-search', 'xpui-routes-show']) {
    const idMatch = runtime.match(new RegExp(`(\\d+):"${wanted}"`))
    if (!idMatch) continue

    const hashMatch = runtime.match(new RegExp(`(?:^|[,{])${idMatch[1]}:"([a-f0-9]{6,10})"`))
    if (hashMatch) names.push(`${wanted}.${hashMatch[1]}.js`)
  }

  return names
}

async function refreshOperationHashes(): Promise<void> {
  pendingHashRefresh ??= extractOperationHashes()
    .catch((error) => {
      logger.warn('Spotify web operation hash refresh failed', {
        provider: 'spotify',
        ...errorAttributes(error)
      })
    })
    .finally(() => {
      pendingHashRefresh = undefined
    })

  return pendingHashRefresh
}

async function extractOperationHashes(): Promise<void> {
  const found: Partial<Record<OperationName, string>> = {}
  const shellHtml = await fetchWebText(`${spotifyWebBase}/show/${embedSources[1].id}`)
  const bundlePath = extractWebPlayerBundlePath(shellHtml)
  if (!bundlePath) throw new Error('web player bundle path not found in shell page')

  const mainBundle = await fetchWebText(`${webPlayerCdnBase}/${bundlePath}`)
  Object.assign(found, extractBundleOperationHashes(mainBundle))

  for (const chunkName of extractChunkFileNames(mainBundle)) {
    if (wantedOperations.every((operation) => found[operation])) break
    const chunkSource = await fetchWebText(`${webPlayerCdnBase}/${chunkName}`)
    Object.assign(found, extractBundleOperationHashes(chunkSource))
  }

  const missing = wantedOperations.filter((operation) => !found[operation])
  if (missing.length) throw new Error(`operations missing from web player bundles: ${missing.join(', ')}`)

  operationHashes = { ...operationHashes, ...found }
  logger.info('Spotify web operation hashes refreshed', { provider: 'spotify' })
}

function isStaleHashError(errors: unknown): boolean {
  return JSON.stringify(errors).includes('PersistedQueryNotFound')
}

async function graphqlRequest(
  operation: OperationName,
  variables: Record<string, unknown>,
  retryStaleHash = true,
  retryUnauthorized = true
): Promise<unknown> {
  const token = await webAccessToken()

  try {
    const response = await httpClient.get(pathfinderUrl, {
      params: {
        operationName: operation,
        variables: JSON.stringify(variables),
        extensions: JSON.stringify({
          persistedQuery: { version: 1, sha256Hash: operationHashes[operation] }
        })
      },
      headers: webHeaders({ Authorization: `Bearer ${token}` }),
      retry: false
    })
    if (response.status !== 200) throw new Error(`Spotify web API returned HTTP ${response.status}`)

    const envelope = response.data as { data?: unknown; errors?: unknown }
    if (envelope.errors) {
      if (retryStaleHash && isStaleHashError(envelope.errors)) {
        await refreshOperationHashes()
        return graphqlRequest(operation, variables, false, retryUnauthorized)
      }
      throw new Error(
        `Spotify web API returned errors for ${operation}: ${JSON.stringify(envelope.errors).slice(0, 300)}`
      )
    }

    return envelope.data
  } catch (error) {
    if (error instanceof UpstreamError && error.status === 401 && retryUnauthorized) {
      if (accessToken?.value === token) accessToken = undefined
      return graphqlRequest(operation, variables, retryStaleHash, false)
    }
    throw toSpotifyError(error)
  }
}

export function spotifyUriFromId(id: string): string {
  return `spotify:show:${id}`
}

export function spotifyIdFromUri(uri: string): string | undefined {
  return uri.match(/^spotify:show:([A-Za-z0-9]{22})$/)?.[1]
}

const searchResponseSchema = z.object({
  searchV2: z.object({
    audiobooks: z.object({
      items: z.array(z.object({ data: z.looseObject({ __typename: z.string() }) }))
    })
  })
})

export async function searchWebAudiobooks(
  title: string,
  author: string | null,
  limit: number
): Promise<WebSearchAudiobook[]> {
  const query = buildSearchQuery(title, author)
  if (!query) return []

  // Spotify's search composition depends on the requested page size: small
  // limits silently drop purchase-restricted audiobooks, so always fetch a
  // full page and slice client-side
  const data = await graphqlRequest('searchAudiobooks', { searchTerm: query, offset: 0, limit: Math.max(limit, 20) })
  const parsed = searchResponseSchema.safeParse(data)
  if (!parsed.success) throw new Error('Unexpected Spotify web search response shape')

  const audiobooks: WebSearchAudiobook[] = []
  for (const item of parsed.data.searchV2.audiobooks.items) {
    if (item.data.__typename !== 'Audiobook') continue
    const audiobook = webSearchAudiobookSchema.safeParse(item.data)
    if (audiobook.success) audiobooks.push(audiobook.data)
  }

  return audiobooks.slice(0, limit)
}

const metadataEnvelopeSchema = z.object({
  podcastUnionV2: z.looseObject({ __typename: z.string() }).nullable()
})

const chaptersEnvelopeSchema = z.object({
  podcastUnionV2: z.looseObject({ __typename: z.string() }).nullable()
})

export interface WebAudiobookRecord {
  metadata: WebAudiobookDetail
  chapters: WebChapter[]
  completeChapters: boolean
}

export async function fetchWebAudiobook(id: string): Promise<WebAudiobookRecord | 'restricted' | null> {
  const uri = spotifyUriFromId(id)

  const metadataData = await graphqlRequest('queryShowMetadataV2', { uri })
  const metadataEnvelope = metadataEnvelopeSchema.safeParse(metadataData)
  if (!metadataEnvelope.success) throw new Error('Unexpected Spotify web metadata response shape')

  const union = metadataEnvelope.data.podcastUnionV2
  if (!union) return null
  if (union.__typename === 'RestrictedContent') return 'restricted'
  if (union.__typename !== 'Audiobook') return null

  const metadata = webAudiobookDetailSchema.parse(union)
  const chapters = await fetchWebChapters(uri)

  return {
    metadata,
    chapters: chapters.items,
    completeChapters: chapters.complete
  }
}

async function fetchWebChapters(uri: string): Promise<{ items: WebChapter[]; complete: boolean }> {
  const items: WebChapter[] = []
  const seen = new Set<string>()
  let totalCount: number | undefined
  let offset = 0
  let complete = false

  for (let page = 0; page < maxChapterPages; page++) {
    const data = await graphqlRequest('queryBookChapters', { uri, offset, limit: chapterPageLimit })
    const envelope = chaptersEnvelopeSchema.safeParse(data)
    if (!envelope.success) throw new Error('Unexpected Spotify web chapters response shape')

    const union = envelope.data.podcastUnionV2
    if (!union || union.__typename !== 'Audiobook') break

    const pageResult = webChapterPageSchema.safeParse(union.chaptersV2)
    if (!pageResult.success) throw new Error('Unexpected Spotify web chapter page shape')

    totalCount = pageResult.data.totalCount
    let newItems = 0

    for (const entry of pageResult.data.items) {
      if (entry.entity.data.__typename !== 'Chapter') continue
      const chapter = webChapterSchema.safeParse(entry.entity.data)
      if (!chapter.success || seen.has(chapter.data.id)) continue

      seen.add(chapter.data.id)
      items.push(chapter.data)
      newItems++
    }

    offset += chapterPageLimit
    if (items.length >= totalCount || pageResult.data.items.length === 0) {
      complete = items.length >= totalCount
      break
    }
    if (newItems === 0) break
  }

  if (totalCount !== undefined && items.length >= totalCount) complete = true

  return { items, complete }
}
