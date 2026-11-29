import type { Request } from 'express'

const applicationUserAgent =
  /^(?:[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9][A-Za-z0-9._+-]* \(\+(https:\/\/[^\s()]+)\)|axios\/0\.27\.2)$/

const browserSourceError =
  'Requests must set an application-specific User-Agent, for example: MyLibraryApp/1.2.3 (+https://example.com/my-library-app). ' +
  'Use your application name, version, and project URL. ' +
  'This service requires this format. See RFC 9110 section 10.1.5 for general User-Agent syntax: ' +
  'https://www.rfc-editor.org/rfc/rfc9110.html#section-10.1.5. ' +
  'If your client cannot meet these requirements, please self-host abs-agg.'

function websiteUrl(value: string | undefined): URL | undefined {
  if (!value) return undefined

  try {
    const url = new URL(value)
    if (url.protocol !== 'https:') return undefined
    if (url.username || url.password) return undefined

    return url
  } catch {
    return undefined
  }
}

export function getBrowserSourceError(req: Request): string | undefined {
  if (process.env.REQUIRE_BROWSER_SOURCE !== 'true') return undefined

  const userAgent = (req.get('User-Agent') || '').trim()
  if (/readarr/i.test(userAgent)) {
    return `${browserSourceError} Piracy is indeed illegal, and this service does not welcome clients used for piracy.`
  }

  const match = applicationUserAgent.exec(userAgent)
  if (!match) return browserSourceError

  if (match[1] !== undefined && !websiteUrl(match[1])) return browserSourceError

  return undefined
}
