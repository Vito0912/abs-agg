import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const require = createRequire(import.meta.url)
const {
  extractBundleOperationHashes,
  extractChunkFileNames,
  extractWebPlayerBundlePath,
  spotifyIdFromUri,
  spotifyUriFromId
} = require('../dist/providers/spotify/webClient.js')
const { mapWebAudiobook, mapWebSearchSummary } = require('../dist/providers/spotify/webMapper.js')
const { embedTokenSchema } = require('../dist/providers/spotify/webSchemas.js')
const { providerConfigSchema } = require('../dist/types/config.js')
const { ProviderCooldownError, ProviderRateLimitError } = require('../dist/providers/rateLimit.js')
const SpotifyProvider = require('../dist/providers/spotify/index.js').default

function provider() {
  const url = new URL('../src/providers/spotify/config.json', import.meta.url)
  const config = providerConfigSchema.parse(JSON.parse(readFileSync(url, 'utf8')))
  return new SpotifyProvider(config)
}

function webChapter(id, name, durationMs) {
  return {
    __typename: 'Chapter',
    id,
    uri: `spotify:episode:${id}`,
    name,
    duration: { totalMilliseconds: durationMs }
  }
}

function webDetail(overrides = {}) {
  return {
    __typename: 'Audiobook',
    uri: 'spotify:show:3rVaDkVwju50WVWAFyE4sj',
    name: 'Der Herr der Ringe',
    description: 'Neun Gefährten machen sich auf.',
    authorsV2: [{ name: 'J.R.R. Tolkien' }],
    narrators: [{ name: 'Achim Höppner' }],
    publisher: { name: 'Hörverlag' },
    coverArt: {
      sources: [
        { url: 'https://i.scdn.co/image/small', height: 64, width: 64 },
        { url: 'https://i.scdn.co/image/large', height: 640, width: 640 }
      ]
    },
    publishDate: { isoString: '2006-09-15T00:00:00Z' },
    duration: { totalMilliseconds: 82523000 },
    ...overrides
  }
}

function webRecord(overrides = {}) {
  return {
    metadata: webDetail(),
    chapters: [webChapter('ep1aaaaaaaaaaaaaaaaaaa1', 'Track 1', 60000), webChapter('ep2aaaaaaaaaaaaaaaaaaa2', 'Track 2', 90000)],
    completeChapters: true,
    ...overrides
  }
}

function webSearchItem(overrides = {}) {
  return {
    __typename: 'Audiobook',
    uri: 'spotify:show:3rVaDkVwju50WVWAFyE4sj',
    name: 'Der Herr der Ringe',
    description: 'Neun Gefährten machen sich auf.',
    authorsV2: [{ name: 'J.R.R. Tolkien' }],
    coverArt: { sources: [{ url: 'https://i.scdn.co/image/mid', height: 300, width: 300 }] },
    publishDate: { isoString: '2006-09-15T00:00:00Z' },
    audiobookDuration: { totalMilliseconds: 82523000 },
    ...overrides
  }
}

test('extractWebPlayerBundlePath finds the main bundle among decoys', () => {
  const html = [
    '<link rel="manifest" href="https://open.spotifycdn.com/cdn/generated/manifest-web-player.1609946b.json"/>',
    '<script src="https://open.spotifycdn.com/cdn/build/web-player/web-player.c46c3d13.js"></script>',
    '<script src="https://open.spotifycdn.com/cdn/build/web-player/vendor~web-player.87c93591.js"></script>',
    '<script src="https://open.spotifycdn.com/cdn/build/web-player/encore~web-player.ab7c48f8.js"></script>'
  ].join('')

  assert.equal(extractWebPlayerBundlePath(html), 'web-player.c46c3d13.js')
})

test('extractWebPlayerBundlePath returns undefined without a bundle reference', () => {
  assert.equal(extractWebPlayerBundlePath('<html>no scripts</html>'), undefined)
})

test('extractChunkFileNames resolves webpack chunk ids to file names', () => {
  const runtime = [
    '.u=e=>""+(({4406:"xpui-routes-search",4563:"xpui-routes-show",1872:"xpui-routes-playlist"})[e]||e)+"."+',
    '{1169:"e7c238a9",1872:"aaaa1111",4406:"a31b96aa",4563:"c0761a39"}[e]+".js"'
  ].join('')

  assert.deepEqual(extractChunkFileNames(runtime), ['xpui-routes-search.a31b96aa.js', 'xpui-routes-show.c0761a39.js'])
})

test('extractChunkFileNames ignores unrelated digits near chunk ids', () => {
  const runtime = '.u=e=>""+(({4406:"xpui-routes-search"})[e]||e)+"."+{14406:"deadbeef",4406:"a31b96aa"}[e]+".js"'

  assert.deepEqual(extractChunkFileNames(runtime), ['xpui-routes-search.a31b96aa.js'])
})

test('extractChunkFileNames returns empty without a webpack runtime', () => {
  assert.deepEqual(extractChunkFileNames('no runtime here'), [])
})

test('extractBundleOperationHashes finds persisted query documents', () => {
  const bundle = [
    'let sT=new P.l("searchDesktop","query","dd4baf2c2759133c5422531bda654eadd8363589991778e0496abb8b9d9a40bc",null);',
    'let sq=new P.l("searchAudiobooks","query","746e53ae535715e82f62e7c9d45a40b7eba3f42e458d9b50b839c5b177e079af",null);',
    'let m=new i.l("queryShowMetadataV2","query","7bf63b90dd8f0390e0973bf9ad40ee340732153ee45d942d251183aaa35d4714",null);',
    'let c=new i.l("queryBookChapters","query","8f342d1c624755901657fa65cbb80dd3bacbcca2f6d802f570ae3269d59a403e",null);',
    'let x=new i.l("addConcertToLibrary","mutation","c4670bb9503f201cff5a61ee426a0aa93cac0eaa1c1b9b8c66d53e058f270f7c",null);'
  ].join('')

  const found = extractBundleOperationHashes(bundle)

  assert.equal(found.searchAudiobooks, '746e53ae535715e82f62e7c9d45a40b7eba3f42e458d9b50b839c5b177e079af')
  assert.equal(found.queryShowMetadataV2, '7bf63b90dd8f0390e0973bf9ad40ee340732153ee45d942d251183aaa35d4714')
  assert.equal(found.queryBookChapters, '8f342d1c624755901657fa65cbb80dd3bacbcca2f6d802f570ae3269d59a403e')
})

test('extractBundleOperationHashes ignores mutations and unrelated hex strings', () => {
  const bundle = 'let x=new i.l("searchAudiobooks","mutation","aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",null);'

  assert.equal(extractBundleOperationHashes(bundle).searchAudiobooks, undefined)
})

test('spotify uri and id conversions roundtrip', () => {
  const id = '3rVaDkVwju50WVWAFyE4sj'
  assert.equal(spotifyUriFromId(id), `spotify:show:${id}`)
  assert.equal(spotifyIdFromUri(`spotify:show:${id}`), id)
  assert.equal(spotifyIdFromUri('spotify:episode:3rVaDkVwju50WVWAFyE4sj'), undefined)
  assert.equal(spotifyIdFromUri('not a uri'), undefined)
})

test('embedTokenSchema parses the embed page session', () => {
  const nextData = {
    props: {
      pageProps: {
        state: {
          settings: {
            session: { accessToken: 'token123', accessTokenExpirationTimestampMs: 1797818948702, isAnonymous: true }
          }
        }
      }
    }
  }

  const session = embedTokenSchema.parse(nextData).props.pageProps.state.settings.session
  assert.equal(session.accessToken, 'token123')
  assert.equal(session.accessTokenExpirationTimestampMs, 1797818948702)
})

test('mapWebAudiobook maps detail records with narrators and accumulated chapter timings', () => {
  const book = mapWebAudiobook(webRecord())

  assert.equal(book.bookId, '3rVaDkVwju50WVWAFyE4sj')
  assert.equal(book.title, 'Der Herr der Ringe')
  assert.equal(book.quality, 'detail')
  assert.equal(book.publisher, 'Hörverlag')
  assert.equal(book.publishedDate, '2006-09-15')
  assert.equal(book.cover, 'https://i.scdn.co/image/large')
  assert.equal(book.sourceUrl, 'https://open.spotify.com/show/3rVaDkVwju50WVWAFyE4sj')

  const authors = book.contributors.filter((c) => c.role === 'author').map((c) => c.name)
  const narrators = book.contributors.filter((c) => c.role === 'narrator').map((c) => c.name)
  assert.deepEqual(authors, ['J.R.R. Tolkien'])
  assert.deepEqual(narrators, ['Achim Höppner'])

  assert.equal(book.chapters.length, 2)
  assert.deepEqual(book.chapters[0], {
    id: 'ep1aaaaaaaaaaaaaaaaaaa1',
    title: 'Track 1',
    sequence: 1,
    startSeconds: 0,
    endSeconds: 60,
    timeline: 'book',
    sourceUrl: 'https://open.spotify.com/episode/ep1aaaaaaaaaaaaaaaaaaa1'
  })
  assert.equal(book.chapters[1].startSeconds, 60)
  assert.equal(book.chapters[1].endSeconds, 150)
  assert.equal(book.durationSeconds, 150)
})

test('mapWebAudiobook picks the cover with the largest pixel area', () => {
  const book = mapWebAudiobook(
    webRecord({
      metadata: webDetail({
        coverArt: {
          sources: [
            { url: 'https://i.scdn.co/image/tall', height: 640, width: 320 },
            { url: 'https://i.scdn.co/image/wide', height: 200, width: 500 },
            { url: 'https://i.scdn.co/image/huge', height: 1000, width: 1000 }
          ]
        }
      })
    })
  )

  assert.equal(book.cover, 'https://i.scdn.co/image/huge')
})

test('mapWebAudiobook falls back to the audiobook duration when chapters are incomplete', () => {
  const book = mapWebAudiobook(webRecord({ chapters: [webChapter('ep1aaaaaaaaaaaaaaaaaaa1', 'Track 1', 60000)], completeChapters: false }))

  assert.equal(book.quality, 'summary')
  assert.equal(book.durationSeconds, 82523)
})

test('mapWebAudiobook omits optional data that the web API does not expose', () => {
  const book = mapWebAudiobook(webRecord())

  assert.equal(book.language, undefined)
  assert.equal(book.abridged, undefined)
})

test('mapWebSearchSummary maps search items without narrator or publisher data', () => {
  const book = mapWebSearchSummary(webSearchItem())

  assert.equal(book.quality, 'summary')
  assert.equal(book.title, 'Der Herr der Ringe')
  assert.equal(book.durationSeconds, 82523)
  assert.equal(book.publisher, undefined)
  assert.equal(book.contributors.filter((c) => c.role === 'narrator').length, 0)
  assert.deepEqual(book.chapters, [])
  assert.equal(book.publishedDate, '2006-09-15')
})

test('loadWebBook falls back to a search summary when the detail fetch fails', async () => {
  const instance = provider()
  instance.getBookById = async () => {
    throw new Error('Upstream transport error')
  }

  const book = await instance.loadWebBook(webSearchItem(), {})

  assert.ok(book)
  assert.equal(book.quality, 'summary')
  assert.equal(book.title, 'Der Herr der Ringe')
  assert.equal(book.durationSeconds, 82523)
})

test('loadWebBook falls back to a search summary for purchase-restricted audiobooks', async () => {
  const instance = provider()
  instance.getBookById = async () => null

  const book = await instance.loadWebBook(webSearchItem(), {})

  assert.ok(book)
  assert.equal(book.quality, 'summary')
})

test('loadWebBook returns a detail book when the lookup succeeds', async () => {
  const instance = provider()
  const detail = mapWebAudiobook(webRecord())
  instance.getBookById = async () => detail

  const book = await instance.loadWebBook(webSearchItem(), {})

  assert.equal(book.quality, 'detail')
  assert.equal(book.publisher, 'Hörverlag')
})

test('loadWebBook rethrows rate limit errors for provider cooldown', async () => {
  const instance = provider()
  instance.getBookById = async () => {
    throw new ProviderRateLimitError('spotify', 'Spotify web rate limit reached')
  }

  await assert.rejects(() => instance.loadWebBook(webSearchItem(), {}), ProviderRateLimitError)
})

test('loadWebBook rethrows cooldown errors', async () => {
  const instance = provider()
  instance.getBookById = async () => {
    throw new ProviderCooldownError('spotify', 1000)
  }

  await assert.rejects(() => instance.loadWebBook(webSearchItem(), {}), ProviderCooldownError)
})
