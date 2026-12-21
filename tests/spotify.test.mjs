import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const { buildSearchQuery, maxQueryLength } = require('../dist/providers/spotify/client.js')
const { mapSpotifyAudiobook } = require('../dist/providers/spotify/mapper.js')
const { providerConfigSchema } = require('../dist/types/config.js')
const { ProviderCooldownError, ProviderRateLimitError } = require('../dist/providers/rateLimit.js')
const SpotifyProvider = require('../dist/providers/spotify/index.js').default

function chapter(id, number, durationMs, extra = {}) {
  return {
    id,
    name: `Chapter ${number}`,
    chapter_number: number,
    duration_ms: durationMs,
    ...extra
  }
}

function audiobook(overrides = {}) {
  return {
    id: '0abcabcdabcdabcdabcd12',
    type: 'audiobook',
    name: 'The Hobbit',
    description: 'Bilbo Baggins is swept into an epic quest.',
    authors: [{ name: 'J. R. R. Tolkien' }],
    narrators: [{ name: 'Andy Serkis' }],
    publisher: 'Recorded Books',
    languages: ['en'],
    images: [
      { url: 'https://i.scdn.co/image/small', height: 64, width: 64 },
      { url: 'https://i.scdn.co/image/large', height: 640, width: 640 }
    ],
    external_urls: { spotify: 'https://open.spotify.com/audiobook/0abcabcdabcdabcdabcd12' },
    total_chapters: 2,
    ...overrides
  }
}

function record(overrides = {}) {
  return {
    audiobook: audiobook(),
    chapters: [
      chapter('ch1', 1, 60000, { release_date: '2020-01-15' }),
      chapter('ch2', 2, 90000, { release_date: '2020-01-15' })
    ],
    completeChapters: true,
    ...overrides
  }
}

function provider() {
  const url = new URL('../src/providers/spotify/config.json', import.meta.url)
  const config = providerConfigSchema.parse(JSON.parse(readFileSync(url, 'utf8')))
  return new SpotifyProvider(config)
}

test('buildSearchQuery joins title and author with a space', () => {
  assert.equal(buildSearchQuery('The Hobbit', 'Tolkien'), 'The Hobbit Tolkien')
  assert.equal(buildSearchQuery('The Hobbit', null), 'The Hobbit')
  assert.equal(buildSearchQuery('  The Hobbit  ', '  Tolkien  '), 'The Hobbit Tolkien')
})

test('buildSearchQuery keeps queries at the maximum length unchanged', () => {
  const title = 'x'.repeat(200)
  const author = 'y'.repeat(49)
  const query = buildSearchQuery(title, author)

  assert.equal([...query].length, maxQueryLength)
  assert.equal(query, `${title} ${author}`)
})

test('buildSearchQuery truncates overlong queries at a word boundary', () => {
  const title = 'x'.repeat(240)
  const author = 'y'.repeat(100)
  const query = buildSearchQuery(title, author)

  assert.ok([...query].length <= maxQueryLength)
  assert.equal(query, title)
})

test('buildSearchQuery truncates single long tokens without a boundary', () => {
  const query = buildSearchQuery('x'.repeat(500), null)

  assert.equal([...query].length, maxQueryLength)
})

test('buildSearchQuery does not split astral characters', () => {
  const query = buildSearchQuery('🎧'.repeat(300), null)

  assert.equal([...query].length, maxQueryLength)
  assert.equal(query.length, maxQueryLength * 2)
  assert.ok(!query.endsWith('\uD83C'))
})

test('mapSpotifyAudiobook maps detail metadata', () => {
  const book = mapSpotifyAudiobook(record())

  assert.equal(book.title, 'The Hobbit')
  assert.equal(book.bookId, '0abcabcdabcdabcdabcd12')
  assert.equal(book.sourceUrl, 'https://open.spotify.com/audiobook/0abcabcdabcdabcdabcd12')
  assert.deepEqual(book.contributors, [
    { name: 'J. R. R. Tolkien', role: 'author' },
    { name: 'Andy Serkis', role: 'narrator' }
  ])
  assert.equal(book.cover, 'https://i.scdn.co/image/large')
  assert.equal(book.publisher, 'Recorded Books')
  assert.equal(book.language, 'en')
  assert.equal(book.publishedDate, '2020-01-15')
  assert.equal(book.durationSeconds, 150)
  assert.equal(book.format, 'audiobook')
  assert.equal(book.quality, 'detail')
})

test('mapSpotifyAudiobook accumulates chapter timings', () => {
  const book = mapSpotifyAudiobook(record())

  assert.equal(book.chapters.length, 2)
  assert.deepEqual(
    book.chapters.map((entry) => [entry.sequence, entry.startSeconds, entry.endSeconds]),
    [
      [1, 0, 60],
      [2, 60, 150]
    ]
  )
})

test('mapSpotifyAudiobook preserves chapter number zero', () => {
  const book = mapSpotifyAudiobook(
    record({ chapters: [chapter('ch0', 0, 60000), chapter('ch1', 1, 60000)] })
  )

  assert.equal(book.chapters[0].sequence, 0)
  assert.equal(book.chapters[1].sequence, 1)
})

test('mapSpotifyAudiobook marks incomplete chapters as summary without duration', () => {
  const book = mapSpotifyAudiobook(record({ completeChapters: false, chapters: [chapter('ch1', 1, 60000)] }))

  assert.equal(book.quality, 'summary')
  assert.equal(book.durationSeconds, undefined)
})

test('mapSpotifyAudiobook selects the largest cover by pixel area', () => {
  const book = mapSpotifyAudiobook(
    record({
      audiobook: audiobook({
        images: [
          { url: 'https://i.scdn.co/image/unknown', height: null, width: null },
          { url: 'https://i.scdn.co/image/medium', height: 300, width: 300 },
          { url: 'https://i.scdn.co/image/wide', height: 200, width: 500 }
        ]
      })
    })
  )

  assert.equal(book.cover, 'https://i.scdn.co/image/wide')
})

test('mapSpotifyAudiobook drops ambiguous languages', () => {
  const book = mapSpotifyAudiobook(record({ audiobook: audiobook({ languages: ['en', 'de'] }) }))

  assert.equal(book.language, undefined)
})

test('mapSpotifyAudiobook detects abridged editions', () => {
  assert.equal(mapSpotifyAudiobook(record({ audiobook: audiobook({ edition: 'Unabridged' }) })).abridged, false)
  assert.equal(mapSpotifyAudiobook(record({ audiobook: audiobook({ edition: 'Abridged' }) })).abridged, true)
  assert.equal(mapSpotifyAudiobook(record({ audiobook: audiobook({ edition: 'Special edition' }) })).abridged, undefined)
})

test('mapSpotifyAudiobook uses the earliest chapter release date', () => {
  const book = mapSpotifyAudiobook(
    record({
      chapters: [
        chapter('ch1', 1, 60000, { release_date: '2021-06-01' }),
        chapter('ch2', 2, 60000, { release_date: '2019-03-01' })
      ]
    })
  )

  assert.equal(book.publishedDate, '2019-03-01')
})

test('loadBook falls back to a search summary when the detail fetch fails', async () => {
  const instance = provider()
  instance.getBookById = async () => {
    throw new Error('Upstream transport error')
  }

  const book = await instance.loadBook(audiobook(), { market: 'US' })

  assert.ok(book)
  assert.equal(book.quality, 'summary')
  assert.equal(book.title, 'The Hobbit')
  assert.equal(book.durationSeconds, undefined)
})

test('loadBook returns null when the audiobook does not exist', async () => {
  const instance = provider()
  instance.getBookById = async () => null

  assert.equal(await instance.loadBook(audiobook(), { market: 'US' }), null)
})

test('loadBook rethrows rate limit errors for provider cooldown', async () => {
  const instance = provider()
  instance.getBookById = async () => {
    throw new ProviderRateLimitError('spotify', 'Spotify API rate limit reached')
  }

  await assert.rejects(() => instance.loadBook(audiobook(), { market: 'US' }), ProviderRateLimitError)
})

test('loadBook rethrows cooldown errors', async () => {
  const instance = provider()
  instance.getBookById = async () => {
    throw new ProviderCooldownError('spotify', 1000)
  }

  await assert.rejects(() => instance.loadBook(audiobook(), { market: 'US' }), ProviderCooldownError)
})
