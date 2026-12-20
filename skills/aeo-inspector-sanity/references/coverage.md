# What this review checks

## Snapshot

Use a single, uncompressed UTF-8 `.ndjson` file up to 32 MiB on local storage. A [Sanity dataset export](https://www.sanity.io/docs/content-lake/exporting-data) contains `data.ndjson`. Each nonblank line must be a document with a unique string `_id` and a string `_type`. Blank lines count toward the reported line number. Keep snapshots private. The report includes field names, line numbers, expiry times and conflicting price amounts.

The checker skips [drafts and release versions](https://www.sanity.io/docs/content-lake/drafts-and-versions) by their `drafts.` and `versions.` ID prefixes, IDs beginning with `_` and types beginning with `sanity.`. It walks nested objects and arrays, skipping any branch marked `active: false` or `enabled: false`. It stops at 80 levels of nesting.

Objects qualify when any of these rules holds.

- Their `_type` is `offer`, `promotion`, `promo` or `coupon`.
- They contain a nonempty string `promoCode`.
- They have a `price` field and a nonempty string `offerId` or `sku`.

Field names and type names are case-sensitive. For custom schemas, supply a redacted copy mapped to these fields. Keep stable identifiers and reference targets consistent. Free text, Portable Text prose, rendered pages, linked datasets, computed discounts, currency conversion and custom publishing logic are outside coverage.

## Time windows

Use `--at` with seconds and an explicit zone, such as `2026-12-19T06:00:00-06:00`. The report normalizes that instant to UTC. Start fields are `validFrom`, `startDate` and `startsAt`. End fields are `validThrough`, `endDate`, `endsAt`, `expiresAt` and `expirationDate`.

Bounds are inclusive. A date such as `2026-12-19` covers that full UTC day. For a local campaign, use an explicit timestamp with a UTC offset or `Z`. Fractional seconds may have up to three digits. Null and absent bounds are open. Invalid, expired or future windows exclude the offer and its descendants from current price checks. A nested object inherits no fields from its parent.

## Price comparisons

For each eligible object with `price`, match the first populated identifier in order of `offerId`, `sku`, then `promoCode`. Identifier kind and value must match. So must the three-letter `currency` code (case-insensitive) and the optional `market`, `unit`, `billingPeriod` and `variant` strings. All other strings are trimmed and case-sensitive. Missing qualifiers match other missing qualifiers. Add distinguishing qualifiers when comparing pricing tiers.

Prices must be nonnegative numbers or decimal strings with at most two fractional digits, in major currency units. Use one dataset, a common tax convention and the same pricing basis for all documents.

## Findings

| Code | Editor action |
| --- | --- |
| `stale_reference` | Check where the local Sanity `reference` renders. It targets an expired top-level offer in this export. |
| `price_conflict` | Confirm which amount is current before changing either source. Check whether a missing qualifier explains the difference. |
| `expired_offer` | Verify whether the past end date should remove an offer from the current campaign. |
| `open_promotion` | Confirm that a promotion, promo, coupon or promo code can run indefinitely. |
| `invalid_window` | Correct a malformed, conflicting or reversed date range. |
| `uncompared_price` | Check the price, identifier, currency and qualifiers for unsupported or missing fields. |
| `unsupported_offer` | Map an offer without recognized date or price fields before drawing a conclusion. |

Paths are JSON pointers, with an empty path for the whole document. Line numbers start at 1 and array indices start at 0. References resolve only to expired top-level offers from the same snapshot. Missing targets and reference chains are outside coverage.

Exit code 0 means the review ran. Inspect `status` for `review` or `no_findings`. Exit code 1 means the input or arguments failed validation. Exit code 2 means `no_matching_offers`. Even a successful result covers only the supported fields in that snapshot.
