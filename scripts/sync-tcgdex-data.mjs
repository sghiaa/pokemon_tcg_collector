import { mkdir, readFile, readdir, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

const DEFAULT_LANGUAGE = 'en';
const POKEAPI_SPECIES_ENDPOINT = 'https://pokeapi.co/api/v2/pokemon-species?limit=2000';
const USER_AGENT = 'pokemon-tracker/0.1.0 (local cache builder)';

const ROOT_DIR = process.cwd();
const DATA_DIR = path.join(ROOT_DIR, 'data');
const POKEDEX_DIR = path.join(DATA_DIR, 'pokedex');

const args = new Set(process.argv.slice(2));
const language = getStringFlag('--lang', DEFAULT_LANGUAGE);
const API_ROOT = `https://api.tcgdex.net/v2/${language}`;
const TCGDEX_DIR = path.join(DATA_DIR, 'tcgdex', language);
const META_DIR = path.join(TCGDEX_DIR, 'meta');
const SETS_DIR = path.join(TCGDEX_DIR, 'sets');
const CARDS_DIR = path.join(TCGDEX_DIR, 'cards');
const DERIVED_DIR = path.join(TCGDEX_DIR, 'derived');

const options = {
  force: args.has('--force'),
  withCards: args.has('--with-cards'),
  deriveOnly: args.has('--derive-only'),
  setStaleDays: getNumericFlag('--set-stale-days', 14),
  cardStaleDays: getNumericFlag('--card-stale-days', 30),
  pokedexStaleDays: getNumericFlag('--pokedex-stale-days', 30),
  requestDelayMs: getNumericFlag('--delay-ms', 120),
};

let requestCount = 0;

async function main() {
  await ensureDirectories();

  const syncStartedAt = new Date().toISOString();
  const previousState = await readJson(path.join(META_DIR, 'sync-state.json'), {});
  const pokedex = await syncPokedex();

  let includedSetsIndex = [];
  let excludedSetsIndex = [];
  const failedSets = [];

  if (options.deriveOnly) {
    includedSetsIndex = (await readJson(path.join(META_DIR, 'sets-index.json'), [])) ?? [];
    excludedSetsIndex = (await readJson(path.join(META_DIR, 'excluded-sets.json'), [])) ?? [];
  } else {
    console.log(`Syncing TCGdex set list for ${language}...`);
    const rawSetsIndex = await fetchJson('/sets');
    const dedupedSetsIndex = dedupeSetsById(rawSetsIndex);
    includedSetsIndex = dedupedSetsIndex.filter(isPackRelevantSet);
    excludedSetsIndex = rawSetsIndex
      .filter((set) => !isPackRelevantSet(set))
      .map((set) => ({
        id: set.id,
        name: set.name,
        reason: classifyExcludedSet(set),
      }));

    await writeJson(path.join(META_DIR, 'sets-index.json'), includedSetsIndex);
    await writeJson(path.join(META_DIR, 'excluded-sets.json'), excludedSetsIndex);
    await pruneExcludedSetFiles(new Set(includedSetsIndex.map((set) => set.id)));
  }

  const localSetMap = await loadLocalJsonMap(SETS_DIR);
  const syncedSetIds = [];

  for (const setBrief of includedSetsIndex) {
    const setFile = path.join(SETS_DIR, `${setBrief.id}.json`);
    const existingSet = localSetMap.get(setBrief.id) ?? null;
    const shouldRefreshSet =
      options.force ||
      !existingSet ||
      (await isFileMissingOrStale(setFile, options.setStaleDays)) ||
      hasSetSummaryChanged(existingSet, setBrief);

    if (shouldRefreshSet && !options.deriveOnly) {
      console.log(`Fetching set ${setBrief.id} (${setBrief.name})`);
      try {
        const setData = await fetchJson(`/sets/${setBrief.id}`);
        await writeJson(setFile, setData);
      } catch (error) {
        if (existingSet) {
          failedSets.push({
            id: setBrief.id,
            name: setBrief.name,
            error: error instanceof Error ? error.message : String(error),
            fallback: 'used cached set file',
          });
        } else {
          failedSets.push({
            id: setBrief.id,
            name: setBrief.name,
            error: error instanceof Error ? error.message : String(error),
            fallback: 'skipped',
          });
          continue;
        }
      }
    }

    syncedSetIds.push(setBrief.id);
  }

  const setDataMap = await loadLocalJsonMap(SETS_DIR, syncedSetIds);
  const setEntries = [...setDataMap.values()].sort(compareByReleaseDateThenId);

  let syncedCardCount = 0;
  let cardDataMap = new Map();

  if (options.withCards && !options.deriveOnly) {
    const cardPlan = buildCardPlan(setEntries);
    cardDataMap = await syncCards(cardPlan);
    syncedCardCount = cardPlan.length;
  } else {
    cardDataMap = await loadLocalJsonMap(CARDS_DIR);
  }

  const derived = buildDerivedIndexes(setEntries, cardDataMap, pokedex);
  await writeJson(path.join(DERIVED_DIR, 'set-coverage.json'), derived.setCoverage);
  await writeJson(path.join(DERIVED_DIR, 'pokemon-to-sets.json'), derived.pokemonToSets);
  await writeJson(path.join(DERIVED_DIR, 'card-name-to-sets.json'), derived.cardNameToSets);
  await writeJson(path.join(META_DIR, 'failed-sets.json'), failedSets);
  await writeJson(path.join(DERIVED_DIR, 'summary.json'), {
    generatedAt: new Date().toISOString(),
    language,
    setsCached: setEntries.length,
    excludedSets: excludedSetsIndex.length,
    failedSets: failedSets.length,
    cardsCached: cardDataMap.size,
    pokemonIndexed: derived.pokemonToSets.length,
    exactNameMappings: derived.cardNameToSets.length,
  });

  const syncState = {
    syncedAt: new Date().toISOString(),
    syncStartedAt,
    language,
    withCards: options.withCards,
    requestCount,
    excludedSets: excludedSetsIndex.length,
    failedSets: failedSets.length,
    setsCached: setEntries.length,
    cardsCached: cardDataMap.size,
    cardsAttemptedThisRun: syncedCardCount,
    options: {
      force: options.force,
      deriveOnly: options.deriveOnly,
      setStaleDays: options.setStaleDays,
      cardStaleDays: options.cardStaleDays,
      pokedexStaleDays: options.pokedexStaleDays,
      requestDelayMs: options.requestDelayMs,
    },
    previousSyncedAt: previousState.syncedAt ?? null,
  };

  await writeJson(path.join(META_DIR, 'sync-state.json'), syncState);

  console.log(
    `Finished. Cached ${setEntries.length} sets and ${cardDataMap.size} cards for ${language} across ${requestCount} API requests.`,
  );
}

function getNumericFlag(flagName, fallback) {
  const match = process.argv.find((arg) => arg.startsWith(`${flagName}=`));
  if (!match) {
    return fallback;
  }

  const value = Number(match.slice(flagName.length + 1));
  return Number.isFinite(value) ? value : fallback;
}

function getStringFlag(flagName, fallback) {
  const match = process.argv.find((arg) => arg.startsWith(`${flagName}=`));
  return match ? match.slice(flagName.length + 1) : fallback;
}

async function ensureDirectories() {
  await Promise.all([
    mkdir(DATA_DIR, { recursive: true }),
    mkdir(POKEDEX_DIR, { recursive: true }),
    mkdir(TCGDEX_DIR, { recursive: true }),
    mkdir(META_DIR, { recursive: true }),
    mkdir(SETS_DIR, { recursive: true }),
    mkdir(CARDS_DIR, { recursive: true }),
    mkdir(DERIVED_DIR, { recursive: true }),
  ]);
}

async function pruneExcludedSetFiles(includedSetIds) {
  let files = [];
  try {
    files = await readdir(SETS_DIR);
  } catch {
    return;
  }

  for (const fileName of files) {
    if (!fileName.endsWith('.json')) {
      continue;
    }

    const setId = fileName.slice(0, -5);
    if (includedSetIds.has(setId)) {
      continue;
    }

    await unlink(path.join(SETS_DIR, fileName)).catch(() => {});
  }
}

async function syncPokedex() {
  const pokedexFile = path.join(POKEDEX_DIR, 'national-dex.json');
  const shouldRefresh =
    options.force || (await isFileMissingOrStale(pokedexFile, options.pokedexStaleDays));

  if (!shouldRefresh) {
    return (await readJson(pokedexFile, [])) ?? [];
  }

  console.log('Syncing national dex snapshot...');
  requestCount += 1;
  const response = await fetch(POKEAPI_SPECIES_ENDPOINT, {
    headers: {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
  });

  if (!response.ok) {
    throw new Error(`PokeAPI request failed: ${response.status} ${response.statusText}`);
  }

  const payload = await response.json();
  const species = (payload.results ?? [])
    .map((entry) => {
      const id = getPokemonIdFromSpeciesUrl(entry.url);
      if (!id) {
        return null;
      }

      return {
        id,
        slug: entry.name,
        name: formatPokemonName(entry.name),
        normalizedName: normalizeName(formatPokemonName(entry.name)),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.id - b.id);

  await writeJson(pokedexFile, species);
  return species;
}

async function syncCards(cardPlan) {
  const localCards = await loadLocalJsonMap(CARDS_DIR);
  const result = new Map(localCards);

  for (const cardBrief of cardPlan) {
    const cardFile = path.join(CARDS_DIR, `${cardBrief.id}.json`);
    const existingCard = result.get(cardBrief.id) ?? null;
    const shouldRefreshCard =
      options.force ||
      !existingCard ||
      (await isFileMissingOrStale(cardFile, options.cardStaleDays));

    if (!shouldRefreshCard) {
      continue;
    }

    console.log(`Fetching card ${cardBrief.id} (${cardBrief.name})`);
    const cardData = await fetchJson(`/cards/${cardBrief.id}`);
    await writeJson(cardFile, cardData);
    result.set(cardBrief.id, cardData);
  }

  return result;
}

function buildCardPlan(setEntries) {
  const seen = new Map();

  for (const setEntry of setEntries) {
    for (const card of setEntry.cards ?? []) {
      if (!seen.has(card.id)) {
        seen.set(card.id, card);
      }
    }
  }

  return [...seen.values()].sort((a, b) => a.id.localeCompare(b.id));
}

function dedupeSetsById(sets) {
  const seen = new Set();
  const result = [];

  for (const set of sets) {
    if (seen.has(set.id)) {
      continue;
    }

    seen.add(set.id);
    result.push(set);
  }

  return result;
}

function buildDerivedIndexes(setEntries, cardDataMap, pokedex) {
  const pokemonToSets = new Map();
  const cardNameToSets = new Map();
  const setCoverage = [];
  const cardsBySetId = buildCardsBySetId(cardDataMap);
  const speciesMatchers = pokedex.map((entry) => ({
    ...entry,
    matchNames: getSpeciesMatchNames(entry),
  }));
  const speciesByName = new Map();
  const speciesById = new Map(pokedex.map((entry) => [entry.id, entry]));

  for (const species of speciesMatchers) {
    for (const matchName of species.matchNames) {
      if (!speciesByName.has(matchName)) {
        speciesByName.set(matchName, species);
      }
    }
  }

  for (const setEntry of setEntries) {
    const uniqueDexIds = new Set();
    const pokemonCards = [];
    const sourceCards = getSetCardsForDerivation(setEntry, cardsBySetId);

    for (const cardBrief of sourceCards) {
      const normalizedName = normalizeName(cardBrief.name);
      const matchedSpecies =
        language === 'en' ? findMatchingSpecies(normalizedName, speciesMatchers, speciesByName) : [];
      const nameEntry = cardNameToSets.get(normalizedName) ?? {
        normalizedName,
        displayName: cardBrief.name,
        sets: [],
      };

      nameEntry.sets.push({
        setId: setEntry.id,
        setName: setEntry.name,
        cardId: cardBrief.id,
        localId: cardBrief.localId,
      });
      cardNameToSets.set(normalizedName, nameEntry);

      for (const species of matchedSpecies) {
        uniqueDexIds.add(species.id);

        const pokemonEntry = pokemonToSets.get(species.id) ?? {
          dexId: species.id,
          speciesName: species.name,
          setIds: new Set(),
          cards: [],
        };

        pokemonEntry.setIds.add(setEntry.id);
        pokemonEntry.cards.push({
          cardId: cardBrief.id,
          cardName: cardBrief.name,
          setId: setEntry.id,
          setName: setEntry.name,
          localId: cardBrief.localId,
          rarity: null,
          pricing: null,
          source: 'name-match',
        });

        pokemonToSets.set(species.id, pokemonEntry);
      }

      const fullCard = cardDataMap.get(cardBrief.id);
      if (!fullCard || fullCard.category !== 'Pokemon' || !Array.isArray(fullCard.dexId)) {
        continue;
      }

      pokemonCards.push({
        id: fullCard.id,
        name: fullCard.name,
        localId: fullCard.localId,
        rarity: fullCard.rarity ?? null,
        dexId: fullCard.dexId,
        pricing: fullCard.pricing ?? null,
      });

      for (const dexId of fullCard.dexId) {
        uniqueDexIds.add(dexId);

        const pokemonEntry = pokemonToSets.get(dexId) ?? {
          dexId,
          speciesName: speciesById.get(dexId)?.name ?? null,
          setIds: new Set(),
          cards: [],
        };

        pokemonEntry.setIds.add(setEntry.id);
        pokemonEntry.cards.push({
          cardId: fullCard.id,
          cardName: fullCard.name,
          setId: setEntry.id,
          setName: setEntry.name,
          localId: fullCard.localId,
          rarity: fullCard.rarity ?? null,
          pricing: fullCard.pricing ?? null,
          source: 'card-cache',
        });

        pokemonToSets.set(dexId, pokemonEntry);
      }
    }

    setCoverage.push({
      id: setEntry.id,
      name: setEntry.name,
      releaseDate: setEntry.releaseDate ?? null,
      serie: setEntry.serie ?? null,
      cardCount: setEntry.cardCount ?? null,
      pokemonCardCount: pokemonCards.length,
      uniquePokemonCount: uniqueDexIds.size,
      uniqueDexIds: [...uniqueDexIds].sort((a, b) => a - b),
      pokemonCards,
    });
  }

  return {
    setCoverage: setCoverage.sort(compareByReleaseDateThenId),
    pokemonToSets: [...pokemonToSets.values()]
      .map((entry) => ({
        dexId: entry.dexId,
        speciesName: entry.speciesName ?? null,
        setIds: [...entry.setIds].sort(),
        setCount: entry.setIds.size,
        cardCount: entry.cards.length,
        cards: entry.cards.sort((a, b) => a.cardId.localeCompare(b.cardId)),
      }))
      .sort((a, b) => a.dexId - b.dexId),
    cardNameToSets: [...cardNameToSets.values()]
      .map((entry) => ({
        normalizedName: entry.normalizedName,
        displayName: entry.displayName,
        setCount: entry.sets.length,
        sets: entry.sets.sort((a, b) => {
          const setCompare = a.setId.localeCompare(b.setId);
          return setCompare !== 0 ? setCompare : String(a.localId).localeCompare(String(b.localId));
        }),
      }))
      .sort((a, b) => a.normalizedName.localeCompare(b.normalizedName)),
  };
}

function buildCardsBySetId(cardDataMap) {
  const result = new Map();

  for (const card of cardDataMap.values()) {
    const setId = card?.set?.id;
    if (!setId) {
      continue;
    }

    const entry = result.get(setId) ?? [];
    entry.push(card);
    result.set(setId, entry);
  }

  return result;
}

function getSetCardsForDerivation(setEntry, cardsBySetId) {
  const detailedCards = cardsBySetId.get(setEntry.id) ?? [];
  if (detailedCards.length > 0) {
    return detailedCards;
  }

  return setEntry.cards ?? [];
}

function getSpeciesMatchNames(species) {
  return [...new Set([normalizeName(species.name), normalizeName(species.slug)])].filter(Boolean);
}

function findMatchingSpecies(cardName, speciesMatchers, speciesByName) {
  const exact = speciesByName.get(cardName);
  if (exact) {
    return [exact];
  }

  const matches = [];

  for (const species of speciesMatchers) {
    if (species.matchNames.some((candidate) => hasWholePhrase(cardName, candidate))) {
      matches.push(species);
    }
  }

  return matches;
}

function hasWholePhrase(text, phrase) {
  return (
    text === phrase ||
    text.startsWith(`${phrase} `) ||
    text.endsWith(` ${phrase}`) ||
    text.includes(` ${phrase} `)
  );
}

function normalizeName(name) {
  return String(name)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/♀/g, ' f ')
    .replace(/♂/g, ' m ')
    .replace(/[.'’:]/g, '')
    .replace(/-/g, ' ')
    .replace(/[^a-zA-Z0-9+\s]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function getPokemonIdFromSpeciesUrl(url) {
  const match = String(url).match(/\/pokemon-species\/(\d+)\/?$/);
  return match ? Number(match[1]) : null;
}

function formatPokemonName(name) {
  return String(name)
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function compareByReleaseDateThenId(left, right) {
  const leftDate = left.releaseDate ?? '';
  const rightDate = right.releaseDate ?? '';
  return leftDate.localeCompare(rightDate) || left.id.localeCompare(right.id);
}

function hasSetSummaryChanged(existingSet, setBrief) {
  const existingCount = existingSet?.cardCount?.official ?? null;
  const newCount = setBrief?.cardCount?.official ?? null;
  const existingTotal = existingSet?.cardCount?.total ?? null;
  const newTotal = setBrief?.cardCount?.total ?? null;
  return existingCount !== newCount || existingTotal !== newTotal || existingSet?.name !== setBrief?.name;
}

async function fetchJson(endpoint) {
  await sleep(options.requestDelayMs);
  requestCount += 1;

  const response = await fetch(`${API_ROOT}${endpoint}`, {
    headers: {
      Accept: 'application/json',
      'User-Agent': USER_AGENT,
    },
  });

  if (!response.ok) {
    throw new Error(`TCGdex request failed for ${endpoint}: ${response.status} ${response.statusText}`);
  }

  return response.json();
}

async function isFileMissingOrStale(filePath, staleDays) {
  try {
    const fileStats = await stat(filePath);
    const staleAfterMs = staleDays * 24 * 60 * 60 * 1000;
    return Date.now() - fileStats.mtimeMs > staleAfterMs;
  } catch {
    return true;
  }
}

async function loadLocalJsonMap(directoryPath, onlyIds = null) {
  const result = new Map();
  const allowedIds = onlyIds ? new Set(onlyIds) : null;

  let files = [];
  try {
    files = await readdir(directoryPath);
  } catch {
    return result;
  }

  for (const fileName of files) {
    if (!fileName.endsWith('.json')) {
      continue;
    }

    const id = fileName.slice(0, -5);
    if (allowedIds && !allowedIds.has(id)) {
      continue;
    }

    const filePath = path.join(directoryPath, fileName);
    const parsed = await readJson(filePath, null);
    if (parsed) {
      result.set(id, parsed);
    }
  }

  return result;
}

async function readJson(filePath, fallback) {
  try {
    const content = await readFile(filePath, 'utf8');
    return JSON.parse(content);
  } catch {
    return fallback;
  }
}

async function writeJson(filePath, value) {
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isPackRelevantSet(set) {
  return classifyExcludedSet(set) === null;
}

function classifyExcludedSet(set) {
  const haystack = `${set.id} ${set.name}`.toLowerCase();
  const logo = `${set.logo ?? ''} ${set.symbol ?? ''}`.toLowerCase();

  if (logo.includes('/tcgp/') || /^(a|b)\d/i.test(set.id) || set.id === 'P-A') {
    return 'Pokemon TCG Pocket';
  }

  if (
    haystack.includes('promo') ||
    haystack.includes('promotional') ||
    haystack.includes('jumbo') ||
    haystack.includes('trainer kit') ||
    haystack.includes('sample') ||
    haystack.includes("mcdonald") ||
    haystack.includes('futsal') ||
    haystack.includes('energy') ||
    haystack.includes('my first battle')
  ) {
    return 'Non-pack product';
  }

  if (['bog', 'si1', 'sp', 'ru1', 'xy0', 'ex5.5'].includes(set.id)) {
    return 'Non-pack product';
  }

  return null;
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
