import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { audit } from '../skills/aeo-inspector-sanity/scripts/check-offers.mjs'

const AT = '2026-12-19T12:00:00Z'
const rows = (...items) => items.map((item, i) => JSON.stringify({ _id: 'doc' + i, _type: 'offer', ...item })).join('\n')
const codes = (...items) => audit(rows(...items), AT).findings.map(item => item.code)
const offer = { sku: 'same-item', price: '119.10', currency: 'USD' }
const skill = new URL('../skills/aeo-inspector-sanity/', import.meta.url)
const cli = (...args) => spawnSync(process.execPath, [fileURLToPath(new URL('scripts/check-offers.mjs', skill)), ...args],
  { cwd: fileURLToPath(skill), encoding: 'utf8' })

test('standalone demo identifies the exact conflict, stale banner and expired promotion', () => {
  const result = cli('assets/demo.ndjson', '--at', AT)
  assert.equal(result.status, 0, result.stderr)
  const { status, counts, findings } = JSON.parse(result.stdout)
  assert.equal(status, 'review')
  assert.deepEqual(counts, { documents: 4, skipped: 2, offers: 4, comparablePrices: 2 })
  assert.deepEqual(findings, [
    { code: 'expired_offer', line: 3, path: '', end: '2026-11-30T23:59:59.999Z' },
    { code: 'stale_reference', line: 1, path: '/hero', offerLine: 3 },
    { code: 'price_conflict', currency: 'USD', locations: [
      { line: 1, path: '/offers/0', price: 129 }, { line: 2, path: '/items/0', price: 89 }
    ] }
  ])
})

test('uses inclusive end dates, offsets and instants', () => {
  assert.deepEqual(codes({ endDate: '2026-12-19' }, { expiresAt: '2026-12-19T07:00:00-05:00' }), [])
  assert.deepEqual(codes({ endsAt: '2026-12-19T11:59:59.999Z' }), ['expired_offer'])
  assert.deepEqual(codes({ validThrough: '2026-12-19' }, { startDate: '2026-12-19' }), [])
})

test('ambiguous dates, impossible dates, reversed ranges and inconsistent aliases require review', () => {
  for (const item of [{ endDate: '2026-12-15T22:00:00' }, { validFrom: '2026-02-29' },
    { startsAt: '2027-01-01', endsAt: '2026-12-30' }, { expiresAt: '2026-06-01', validThrough: '2026-07-01' }]) {
    assert.deepEqual(codes(item), ['invalid_window'])
  }
  assert.deepEqual(codes({ validThrough: '2028-02-29', endDate: '2028-02-29' }), [])
})

test('separates markets, billing periods, units, variants, currencies, identifier kinds and IDs', () => {
  const different = { ...offer, price: 130 }
  for (const scope of [{ currency: 'EUR' }, { unit: 'foot' }, { billingPeriod: 'annual' }, { market: 'Illinois' },
    { sku: 'Same-Item' }, { variant: 'XL' }, { offerId: 'same-item' }]) {
    assert.deepEqual(codes(offer, { ...different, ...scope }), [])
  }
  assert.deepEqual(codes(offer, { ...offer, price: 119.1, currency: 'usd' }), [])
  assert.deepEqual(codes(offer, { ...different, currency: 'usd' }), ['price_conflict'])
})

test('skips draft, version, internal and inactive content and future offers in current price comparison', () => {
  const other = { ...offer, price: 129 }
  const report = audit(rows(offer, { ...other, _id: 'drafts.pricing' }, { ...other, _id: 'versions.sale.pricing' },
    { ...other, _id: '_.releases.sale' }, { ...other, _type: 'sanity.fileAsset' }, { ...other, active: false },
    { _type: 'page', enabled: false, offers: [other] }, { ...other, startDate: '2026-12-20' }), AT)
  assert.deepEqual(report.counts, { documents: 4, skipped: 4, offers: 2, comparablePrices: 1 })
  assert.equal(report.status, 'no_findings')
  assert.deepEqual(codes(offer, { ...other, endDate: '2026-12-11' }), ['expired_offer'])
})

test('never guesses a currency, ID, monetary value or market', () => {
  for (const substitute of [{ sku: null }, { currency: '' }, { price: null }, { price: 10.001 }, { price: '0.0USD' },
    { price: '1e4' }, { price: -1 }, { market: { _type: 'reference', _ref: 'city' } }]) {
    assert.deepEqual(codes({ ...offer, ...substitute }), ['uncompared_price'])
  }
  assert.deepEqual(codes({ ...offer, price: 0 }, offer), ['price_conflict'])
})

test('reports open promotions and unknown schema coverage instead of implying a clean audit', () => {
  assert.deepEqual(codes({ _type: 'coupon' }, { _type: 'special', promoCode: 'WINTER' }), ['open_promotion', 'open_promotion'])
  assert.deepEqual(codes({ customAmount: '10' }), ['unsupported_offer'])
  assert.equal(audit(rows({ _type: 'landingPage', title: 'Sale ends today' }), AT).status, 'no_matching_offers')
})

test('rejects malformed or duplicate records, invalid cutoff and blank input without echoing values', () => {
  assert.throws(() => audit(rows(offer) + '\nprivate data', AT), /^Error: Invalid NDJSON on line 2\.$/)
  assert.throws(() => audit(rows(offer, { ...offer, _id: 'doc0' }), AT), /unique Sanity/)
  assert.throws(() => audit('null', AT), /_type/)
  assert.throws(() => audit('  \n', AT), /no documents/)
  assert.throws(() => audit(rows(offer), '2026-12-19'), /--at/)
})

test('handles BOM, blank rows, escaped field names, linked documents and CRLF without leaking body text', () => {
  const ndjson = rows({ _id: 'deal', endDate: '2025-01-01' }, { _type: 'page', body: 'PRIVATE!',
    'hero~/deal': { _type: 'reference', _ref: 'deal' }, external: { _type: 'crossDatasetReference', _ref: 'deal' } })
  const result = audit('\uFEFF\r\n' + ndjson.replaceAll('\n', '\r\n'), AT)
  assert.equal(result.findings.length, 2)
  assert.deepEqual(result.findings[1], { code: 'stale_reference', line: 3, path: '/hero~0~1deal', offerLine: 2 })
  assert.ok(!JSON.stringify(result).includes('PRIVATE!'))
})

test('CLI fails closed on a URL, a missing file, an archive or an invalid cutoff', () => {
  for (const file of ['https://example.invalid/sample.ndjson', 'secret-export.ndjson', 'snapshot.tar.gz']) {
    const result = cli(file, '--at', AT)
    assert.equal(result.status, 1)
    assert.equal(result.stdout, '')
    assert.ok(!result.stderr.includes(file))
  }
  assert.equal(cli('assets/demo.ndjson', '--at', 'bad').status, 1)
})
