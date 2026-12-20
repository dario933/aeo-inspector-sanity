# AEO Inspector for Sanity

**Your homepage says $129. Your FAQ still says $89. Which answer will a customer get?**

Check a Sanity content export for conflicting prices, expired offers and links to old promotions. This free agent skill gives editors the exact records to review. It also works as a standalone command without an AI model.

## Run the fictional example

Use Node.js 22 or newer in a local copy of this repository. There are no dependencies to install.

```sh
node skills/aeo-inspector-sanity/scripts/check-offers.mjs skills/aeo-inspector-sanity/assets/demo.ndjson --at 2026-12-19T12:00:00Z
```

The [fictional heating company](skills/aeo-inspector-sanity/assets/demo.ndjson) has four published documents in scope. The report skips a draft and a release version.

| Where to look | What to check |
| --- | --- |
| Line 1, `/hero` | A homepage banner still points to the November campaign on line 3. Confirm whether the banner is displayed. |
| Line 3 | The campaign ended November 30. Decide whether to archive the promotion or replace the reference. |
| Lines 1 and 2, `/offers/0` and `/items/0` | Two prices for the same furnace check in Omaha disagree by $40. Ask the service manager which quote applies. |

## Install as an agent skill

With a [compatible agent](https://www.sanity.io/docs/ai/skills), review the code and install the skill from GitHub.

```sh
npx skills add dario933/aeo-inspector-sanity --skill aeo-inspector-sanity
```

For a manual install, copy the entire [aeo-inspector-sanity folder](skills/aeo-inspector-sanity) into your agent's skills directory. Ask the agent to “Use aeo-inspector-sanity on the bundled demo as of December 19, 2026 at noon UTC. Give me the line numbers, the price difference and the question to ask the client.”

## Review a campaign

Use an authorized, de-identified `data.ndjson` from a [Sanity export](https://www.sanity.io/docs/content-lake/exporting-data). Keep it outside the repository. Substitute its local path and the actual review time for the two values in the demo command.

The checker recognizes structured offers, coupons, promo codes and prices keyed by offer ID or SKU. It compares like currencies and matching markets, units, billing periods and variants. [Check the field rules](skills/aeo-inspector-sanity/references/coverage.md) before interpreting a report, especially if your schema uses custom fields. An exported record alone cannot establish what a visitor sees.

The script reads one local file, prints JSON and makes no network requests or changes. The agent you choose may receive command output, including prices and field names. Run the standalone command locally if that information must remain private.

For a separate review of a public client website, try [AEO Inspector’s free agency assessment](https://aeoinspector.com/for-agencies?utm_source=placement-1961). It never needs your export.

## Verify the checker

```sh
node --test
```

Created by Orion CMD LLC. This independent project is available under the [MIT license](LICENSE).
