# Local data cache

This directory stores cached API data and derived indexes for the collection tracker.

## Commands

`npm run sync:tcgdex`

- Fetches the English TCGdex set list and full set contents into `data/tcgdex/en/sets/`
- Stores sync metadata in `data/tcgdex/en/meta/`
- Rebuilds local derived indexes in `data/tcgdex/en/derived/`

`npm run sync:tcgdex:cards`

- Does everything above for English
- Also fetches full card records into `data/tcgdex/en/cards/`
- Enables accurate `dexId`-based Pokemon coverage and includes pricing data when available

`npm run sync:tcgdex:ja`

- Fetches Japanese pack-relevant sets into `data/tcgdex/ja/sets/`
- Fetches Japanese full card records into `data/tcgdex/ja/cards/`
- Rebuilds Japanese derived indexes in `data/tcgdex/ja/derived/`
- This is the dataset the app currently uses for set recommendations

## Layout

- `data/pokedex/national-dex.json`: shared national dex snapshot used for ownership tracking
- `data/tcgdex/en/...`: English cache, metadata, and derived indexes
- `data/tcgdex/ja/...`: Japanese cache, metadata, and derived indexes
