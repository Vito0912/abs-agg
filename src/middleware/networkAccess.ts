import type { Request } from 'express'
import { BlockList, isIP } from 'node:net'

const blockedIps = readAddressList('BLOCKED_IPS')
const trustedProxies = readAddressList('TRUSTED_PROXIES')

function readAddressList(name: string): BlockList {
  const list = new BlockList()
  const entries = (process.env[name] || '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)

  for (const entry of entries) {
    const [address, prefix, ...extraParts] = entry.split('/')
    const version = isIP(address)
    if (version === 0 || extraParts.length > 0) {
      throw new Error(`Invalid ${name}: expected IP addresses or CIDR ranges`)
    }

    const family = version === 4 ? 'ipv4' : 'ipv6'
    if (prefix === undefined) {
      list.addAddress(address, family)
      continue
    }

    const prefixLength = Number(prefix)
    const maximumPrefixLength = version === 4 ? 32 : 128
    if (!/^\d+$/.test(prefix) || !Number.isInteger(prefixLength) || prefixLength > maximumPrefixLength) {
      throw new Error(`Invalid ${name}: invalid CIDR prefix length`)
    }

    list.addSubnet(address, prefixLength, family)
  }

  return list
}

function matchesAddress(list: BlockList, address: string): boolean {
  const version = isIP(address)
  if (version === 0) return false

  return list.check(address, version === 4 ? 'ipv4' : 'ipv6')
}

export function isTrustedProxy(address: string): boolean {
  return matchesAddress(trustedProxies, address)
}

export function getNetworkAccessError(req: Request): string | undefined {
  const clientIp = req.ip || req.socket.remoteAddress
  if (!clientIp || !matchesAddress(blockedIps, clientIp)) return undefined

  return 'This client IP address is blocked by this service. Please self-host abs-agg.'
}
