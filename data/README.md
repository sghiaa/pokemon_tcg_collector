# Tracker catalog

The Pages workflow checks TCGdex daily at 05:37 UTC. It restores the last
published `catalog/v1.json` from Pages before each build. A first deployment
uses the checked-in English sets in `data/tcgdex/sets` and Japanese sets and
cards in `data/tcgdex/ja`. Pushes and ordinary manual deployments reuse the
snapshot without contacting TCGdex. A failed refresh stops deployment.

## Daily maintenance and new releases

The scheduled job runs `npm run catalog:refresh`. It checks the two set
indexes, then fetches new or changed pack lists. It processes missing card
details newest release first across both languages. English queries fetch
up to ten cards per GraphQL request. Japanese cards use individual REST
requests. Once caught up, an unchanged day with no retries uses two requests.

The tracker sends requests sequentially, waiting two seconds before each.
The daily job stops at 600 requests. Both modes stop after four hours.
On reaching a limit the job publishes progress and the next daily run
continues from the snapshot. Service errors stop the job without publishing.
Unavailable entries have a retry cooldown. Individual corrections with
unchanged set metadata are not tracked. The catalog omits prices and images.

## Initial historical import

The checked-in English seed contains card names but lacks detailed records.
After confirming bulk usage with TCGdex, open **Actions → Deploy to GitHub
Pages → Run workflow**, choose main and enable **Run the throttled initial
TCGdex import before publishing**. This option defaults to off. The equivalent
local command is `npm run catalog:refresh -- --initial`.

The initial import uses the same two-second delay with a 4,000-request
ceiling. It also enables daily completion of any remaining historical details
in the published snapshot. The ceilings are project safeguards, not provider
quotas. Re-running skips previously saved card details.

Both `npm run dev` and `npm run build` use local files only. They generate
`public/catalog/v1.json` if absent and derive `data/catalog-coverage.json` for
the collection and set planner. The site uses only the derived coverage.
The full catalog is published for the next workflow run. Git ignores both files.
Run `node --test test/*.test.js` to exercise the sync offline.

The older `sync:tcgdex*` commands are standalone bulk import tools and are
not part of the daily workflow. They use language-specific directories,
including `data/tcgdex/en`, unlike the original English snapshot.

Database © 2021 TCGdex. See [MIT license](../public/TCGdex-LICENSE.txt).
