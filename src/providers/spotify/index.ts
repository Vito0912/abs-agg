import type { BookMetadata, MetadataBundle, MetadataQuery, ParsedParameters } from '../../types'
import { errorAttributes, logger } from '../../telemetry/logger'
import { mapConcurrent } from '../../utils/concurrency'
import { BaseProvider } from '../BaseProvider'
import { ProviderCooldownError, ProviderRateLimitError } from '../rateLimit'
import { fetchAudiobook, searchAudiobooks } from './client'
import { mapSpotifyAudiobook } from './mapper'
import { spotifyIdSchema, spotifyMarketSchema } from './schemas'
import type { SpotifyAudiobook } from './types'

function market(params: ParsedParameters): string {
  return spotifyMarketSchema.parse(String(params.market || 'US').toUpperCase())
}

export default class SpotifyProvider extends BaseProvider {
  override async searchMetadata(query: MetadataQuery, params: ParsedParameters): Promise<MetadataBundle> {
    return super.searchMetadata(query, { ...params, market: market(params) })
  }

  protected async searchBooks(title: string, author: string | null, params: ParsedParameters): Promise<BookMetadata[]> {
    const marketCode = market(params)
    const normalizedParams = { ...params, market: marketCode }
    const limit = Math.min(Math.max(Number(params.limit) || 5, 1), 10)
    const spotifyId = spotifyIdSchema.safeParse(title.trim())

    if (spotifyId.success) {
      const book = await this.getBookById(spotifyId.data, normalizedParams)
      if (book) return [book]
    }

    const audiobooks = await searchAudiobooks(title, author, marketCode, limit)
    const books = await mapConcurrent(audiobooks.slice(0, limit), 3, (audiobook) => {
      return this.loadBook(audiobook, normalizedParams)
    })

    return books.filter((book): book is BookMetadata => book !== null)
  }

  private async loadBook(audiobook: SpotifyAudiobook, params: ParsedParameters): Promise<BookMetadata | null> {
    try {
      return await this.getBookById(audiobook.id, params)
    } catch (error) {
      if (error instanceof ProviderRateLimitError || error instanceof ProviderCooldownError) throw error

      logger.warn('Spotify audiobook detail unavailable, using search summary', {
        provider: this.config.id,
        'spotify.audiobook_id': audiobook.id,
        ...errorAttributes(error)
      })

      return mapSpotifyAudiobook({
        audiobook,
        chapters: audiobook.chapters?.items || [],
        completeChapters: false
      })
    }
  }

  protected async fetchBook(bookId: string, params: ParsedParameters): Promise<BookMetadata | null> {
    const record = await fetchAudiobook(bookId, market(params))

    return record ? mapSpotifyAudiobook(record) : null
  }
}
