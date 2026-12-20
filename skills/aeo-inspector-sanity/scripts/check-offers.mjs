// Read one Sanity data.ndjson snapshot. All comparisons use the requested instant.
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const START = ['validFrom', 'startDate', 'startsAt']
const END = ['validThrough', 'endDate', 'endsAt', 'expiresAt', 'expirationDate']
const TYPES = new Set(['offer', 'promotion', 'promo', 'coupon'])
const MAX_BYTES = 32 * 1024 * 1024
const USAGE = 'Usage: node check-offers.mjs data.ndjson --at 2026-12-19T12:00:00Z'

class InputError extends Error {}

// Dates span the full UTC day. Reject impossible dates and ambiguous local times.
function instant(value, end = false, requireTime = false) {
  if (typeof value !== 'string') return NaN
  const match = /^(\d{4}-\d\d-\d\d)(?:T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3})?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d))?$/.exec(value)
  if (!match || (requireTime && value.length === 10)) return NaN
  const day = Date.parse(match[1])
  if (!Number.isFinite(day) || new Date(day).toISOString().slice(0, 10) !== match[1]) return NaN
  return value.length === 10 ? day + (end ? 86_399_999 : 0) : Date.parse(value)
}

function bound(node, keys, end) {
  const fields = keys.filter(key => Object.hasOwn(node, key) && node[key] !== null)
  if (!fields.length) return end ? Infinity : -Infinity
  const times = fields.map(key => instant(node[key], end))
  return times.every(time => time === times[0]) ? times[0] : NaN
}

function money(value) {
  if (typeof value === 'string' && !/^\d+(?:\.\d{1,2})?$/.test(value)) return null
  if (typeof value !== 'number' && typeof value !== 'string') return null
  const amount = Number(value)
  const cents = Math.round(amount * 100)
  return Number.isSafeInteger(cents) && cents >= 0 && cents / 100 === amount ? amount : null
}

function keyText(value) {
  return typeof value === 'string' ? value.trim() : ''
}

function comparisonKey(node) {
  const id = ['offerId', 'sku', 'promoCode'].find(k => keyText(node[k]))
  const scope = ['market', 'unit', 'billingPeriod', 'variant']
  const currency = keyText(node.currency).toUpperCase()
  if (!id || !/^[A-Z]{3}$/.test(currency) ||
      scope.some(k => node[k] != null && !keyText(node[k]))) return null
  return JSON.stringify([id, keyText(node[id]), currency, ...scope.map(k => keyText(node[k]))])
}

export function audit(text, at) {
  const now = instant(at, false, true)
  if (!Number.isFinite(now)) throw new InputError('Supply a valid --at timestamp with seconds and Z or a UTC offset.')
  const counts = { documents: 0, skipped: 0, offers: 0, comparablePrices: 0 }
  const seen = new Set()
  const expired = new Map()
  const references = []
  const groups = new Map()
  const findings = []

  function inspect(node, location, docId) {
    counts.offers++
    const start = bound(node, START, false)
    const end = bound(node, END, true)
    if (Number.isNaN(start) || Number.isNaN(end) || start > end) {
      findings.push({ code: 'invalid_window', ...location })
      return false
    }
    if (now > end) {
      findings.push({ code: 'expired_offer', ...location, end: new Date(end).toISOString() })
      if (location.path === '') expired.set(docId, location.line)
      return false
    }
    const promotion = ['promotion', 'promo', 'coupon'].includes(node._type) || keyText(node.promoCode)
    if (promotion && end === Infinity) findings.push({ code: 'open_promotion', ...location })
    if (!promotion && start === -Infinity && end === Infinity && !Object.hasOwn(node, 'price')) {
      findings.push({ code: 'unsupported_offer', ...location })
    }
    if (now < start) return false
    if (Object.hasOwn(node, 'price')) {
      const key = comparisonKey(node)
      const price = money(node.price)
      if (!key || price === null) {
        findings.push({ code: 'uncompared_price', ...location })
      } else {
        counts.comparablePrices++
        if (!groups.has(key)) groups.set(key, [])
        groups.get(key).push({ ...location, price })
      }
    }
    return true
  }

  function visit(node, line, path, docId, depth) {
    if (!node || typeof node !== 'object') return
    if (depth > 80) throw new InputError('Too many nested fields on line ' + line + '.')
    if (node.active === false || node.enabled === false) return
    if (node._type === 'reference' && typeof node._ref === 'string') {
      references.push({ target: node._ref, line, path })
      return
    }
    if (TYPES.has(node._type) || keyText(node.promoCode) ||
        (Object.hasOwn(node, 'price') && (keyText(node.sku) || keyText(node.offerId)))) {
      if (!inspect(node, { line, path }, docId)) return
    }
    for (const [key, child] of Object.entries(node)) {
      if (child && typeof child === 'object') {
        const field = key.replaceAll('~', '~0').replaceAll('/', '~1')
        visit(child, line, path + '/' + field, docId, depth + 1)
      }
    }
  }

  for (const [index, row] of text.replace(/^\uFEFF/, '').split(/\r?\n/).entries()) {
    if (!row.trim()) continue
    const line = index + 1
    let doc
    try { doc = JSON.parse(row) } catch {
      throw new InputError('Invalid NDJSON on line ' + line + '.')
    }
    if (!keyText(doc?._id) || !keyText(doc?._type) || seen.has(doc._id)) {
      throw new InputError('Expected a unique Sanity _id and a document _type on line ' + line + '.')
    }
    seen.add(doc._id)
    if (/^(drafts\.|versions\.|_)/.test(doc._id) || doc._type.startsWith('sanity.')) {
      counts.skipped++
      continue
    }
    counts.documents++
    visit(doc, line, '', doc._id, 0)
  }
  if (!seen.size) throw new InputError('The export contains no documents.')
  for (const { target, line, path } of references) {
    if (expired.has(target)) findings.push({ code: 'stale_reference', line, path, offerLine: expired.get(target) })
  }
  for (const [key, locations] of groups) {
    if (new Set(locations.map(item => item.price)).size > 1) {
      findings.push({ code: 'price_conflict', currency: JSON.parse(key)[2], locations })
    }
  }
  return {
    asOf: new Date(now).toISOString(),
    status: counts.offers === 0 ? 'no_matching_offers' : findings.length ? 'review' : 'no_findings',
    counts, findings
  }
}

function main(args) {
  if (args.length === 1 && args[0] === '--help') return console.log(USAGE)
  const [file, flag, at] = args
  if (args.length !== 3 || flag !== '--at' || !/\.ndjson$/i.test(file) || /^[\\/]{2}|^[a-z]+:\/\//i.test(file)) {
    throw new InputError(USAGE)
  }
  const info = lstatSync(file)
  if (!info.isFile() || info.size > MAX_BYTES) throw new InputError('Use a local regular .ndjson file up to 32 MiB.')
  const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(file))
  const report = audit(text, at)
  console.log(JSON.stringify(report, null, 2))
  if (!report.counts.offers) process.exitCode = 2
}

if (process.argv[1] && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  try { main(process.argv.slice(2)) } catch (error) {
    console.error(error instanceof InputError ? error.message : 'Cannot read the local UTF-8 export. Check the file and permissions.')
    process.exitCode = 1
  }
}
