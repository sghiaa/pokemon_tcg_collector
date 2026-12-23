import CardBrowser from './CardBrowser';
import ProfileDialog from './ProfileDialog';
import { decodeProfile, PROFILE_HASH } from './profile';
import { useEffect, useRef, useState } from 'react';
import nationalDex from '../data/pokedex/national-dex.json';
import SETS from '../data/catalog-coverage.json';

const STORAGE_KEY = 'pokemon-tracker-owned-v1';
const MIN_RECOMMENDATION_OFFICIAL_CARDS = 50;
const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, '');
const HOME_PATH = '/';
const CARDS_PATH = '/cards';
const PLANNER_PATH = '/planner';
const FULL_ART_RARITY_FILTER = 'Illustration+Rare|Special+Illustration+Rare|Ultra+Rare';
const EX_RARITY_FILTER =
  'Secret+Rare|Double+Rare|Shiny+Holo+Rare|Shiny+Rare|Hyper+Rare|Rainbow+Rare|Rare+BREAK|Prism+Rare|Shiny+Ultra+Rare|Amazing+Rare|Mega+Hyper+Rare|Mega+Attack+Rare|Black+White+Rare';
const COMMON_RARITY_FILTER = 'Common|Uncommon|Rare';
const TCGPLAYER_SEARCH_BASE =
  'https://www.tcgplayer.com/search/pokemon/product?productLineName=pokemon&page=1&view=grid&CardType=Pokemon';
const GENERATIONS = [
  { id: 1, label: 'Gen 1', start: 1, end: 151 },
  { id: 2, label: 'Gen 2', start: 152, end: 251 },
  { id: 3, label: 'Gen 3', start: 252, end: 386 },
  { id: 4, label: 'Gen 4', start: 387, end: 493 },
  { id: 5, label: 'Gen 5', start: 494, end: 649 },
  { id: 6, label: 'Gen 6', start: 650, end: 721 },
  { id: 7, label: 'Gen 7', start: 722, end: 809 },
  { id: 8, label: 'Gen 8', start: 810, end: 905 },
  { id: 9, label: 'Gen 9', start: 906, end: 1025 },
];

const POKEMON_LIST = nationalDex;
const POKEMON_BY_ID = new Map(POKEMON_LIST.map((pokemon) => [pokemon.id, pokemon]));
const POKEMON_BY_SLUG = new Map(POKEMON_LIST.map((pokemon) => [pokemon.slug, pokemon]));
const SETS_BY_POKEMON_ID = buildSetsByPokemonId(SETS);

function buildSetsByPokemonId(sets) {
  const lookup = new Map();

  for (const set of sets) {
    for (const dexId of set.uniqueDexIds ?? []) {
      const entry = lookup.get(dexId) ?? [];
      entry.push({
        id: set.id,
        name: set.name,
        market: set.market,
        releaseDate: set.releaseDate ?? null,
        serieName: set.serie?.name ?? null,
        officialCardCount: set.cardCount?.official ?? null,
        uniquePokemonCount: set.uniquePokemonCount ?? 0,
      });
      lookup.set(dexId, entry);
    }
  }

  for (const setsForPokemon of lookup.values()) {
    setsForPokemon.sort((left, right) => {
      const dateCompare = (right.releaseDate ?? '').localeCompare(left.releaseDate ?? '');
      return dateCompare || left.name.localeCompare(right.name) || left.id.localeCompare(right.id);
    });
  }

  return lookup;
}

function getGenerationForPokemonId(id) {
  return GENERATIONS.find((generation) => id >= generation.start && id <= generation.end) ?? null;
}

function readStoredOwnedPokemon() {
  if (typeof window === 'undefined') {
    return new Set();
  }

  try {
    const stored = window.localStorage.getItem(STORAGE_KEY);
    if (!stored) {
      return new Set();
    }

    const parsed = JSON.parse(stored);
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch {
    return new Set();
  }
}

function getArtworkUrl(id) {
  return `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`;
}

function getPathname() {
  if (typeof window === 'undefined') {
    return HOME_PATH;
  }

  const url = new URL(window.location.href);
  const redirectedRoute = url.searchParams.get('p');
  if (redirectedRoute) {
    const normalizedRedirect = normalizeRoutePath(redirectedRoute);
    url.searchParams.delete('p');
    url.pathname = BASE_PATH + normalizedRedirect;
    window.history.replaceState({}, '', url.href);
    return normalizedRedirect;
  }

  const pathname = window.location.pathname;
  const withoutBase =
    BASE_PATH && pathname.startsWith(BASE_PATH) ? pathname.slice(BASE_PATH.length) : pathname;

  return normalizeRoutePath(withoutBase);
}

function readRoute() {
  const pathname = getPathname();
  const hash = window.location.hash;
  const sharing = hash.startsWith(PROFILE_HASH);
  const profile = sharing ? decodeProfile(hash.slice(PROFILE_HASH.length)) : null;
  return { pathname, profile, sharing };
}

function navigateTo(path, hash = window.location.hash) {
  if (typeof window === 'undefined') {
    return;
  }

  const target = `${BASE_PATH}${normalizeRoutePath(path)}`;
  if (window.location.pathname === target && window.location.hash === hash) {
    return;
  }

  window.history.pushState({}, '', target + hash);
  window.scrollTo({ top: 0, behavior: 'auto' });
  window.dispatchEvent(new PopStateEvent('popstate'));
}

function goBackOrHome() {
  if (typeof window === 'undefined') {
    return;
  }

  if (window.history.length > 1) {
    window.history.back();
    return;
  }

  navigateTo(HOME_PATH);
}

function getPokemonPath(pokemon) {
  return `/${pokemon.slug}`;
}

function normalizeRoutePath(path) {
  const normalized = String(path || '')
    .replace(/\/+$/, '')
    .replace(/^$/, HOME_PATH);
  return normalized.startsWith('/') ? normalized : `/${normalized}`;
}

function formatReleaseDate(value) {
  if (!value) {
    return 'Release date unknown';
  }

  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(new Date(`${value}T00:00:00`));
}

function formatPercent(value) {
  return `${Math.round(value * 100)}%`;
}

function normalizeSearchValue(value) {
  return value.trim().toLowerCase();
}

function buildTcgplayerSearchLink(pokemonName, rarityFilter) {
  const query = encodeURIComponent(pokemonName).replace(/%20/g, '+');
  return `${TCGPLAYER_SEARCH_BASE}&RarityName=${rarityFilter}&q=${query}`;
}

function escapeCsvValue(value) {
  const stringValue = String(value ?? '');
  if (!/[",\n]/.test(stringValue)) {
    return stringValue;
  }

  return `"${stringValue.replace(/"/g, '""')}"`;
}

function downloadPokemonCsv(pokemonList, filenamePrefix, includeShoppingLinks = false) {
  if (typeof window === 'undefined' || pokemonList.length === 0) {
    return;
  }

  const headers = ['dex_number', 'pokemon_name', 'slug'];
  const rows = pokemonList.map((pokemon) => {
    const baseRow = [pokemon.id, pokemon.name, pokemon.slug];
    return includeShoppingLinks
      ? [
          ...baseRow,
          buildTcgplayerSearchLink(pokemon.name, FULL_ART_RARITY_FILTER),
          buildTcgplayerSearchLink(pokemon.name, EX_RARITY_FILTER),
          buildTcgplayerSearchLink(pokemon.name, COMMON_RARITY_FILTER),
        ]
      : baseRow;
  });

  if (includeShoppingLinks) {
    headers.push('full_art', 'ex', 'basic');
  }

  const csv = [headers, ...rows]
    .map((row) => row.map((value) => escapeCsvValue(value)).join(','))
    .join('\n');

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const objectUrl = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  const timestamp = new Date().toISOString().slice(0, 10);

  link.href = objectUrl;
  link.download = `${filenamePrefix}-${timestamp}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  window.URL.revokeObjectURL(objectUrl);
}

function parseCsvLine(line) {
  const values = [];
  let current = '';
  let inQuotes = false;

  for (let index = 0; index < line.length; index += 1) {
    const character = line[index];

    if (character === '"') {
      if (inQuotes && line[index + 1] === '"') {
        current += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (character === ',' && !inQuotes) {
      values.push(current);
      current = '';
      continue;
    }

    current += character;
  }

  values.push(current);
  return values;
}

function parseOwnedPokemonCsv(csvText) {
  const trimmedText = String(csvText ?? '').trim();
  if (!trimmedText) {
    throw new Error('The selected CSV file is empty.');
  }

  const [headerLine, ...rowLines] = trimmedText.split(/\r?\n/).filter((line) => line.trim().length > 0);
  const headers = parseCsvLine(headerLine).map((header) => header.trim());
  const dexNumberIndex = headers.indexOf('dex_number');
  const slugIndex = headers.indexOf('slug');

  if (dexNumberIndex === -1 && slugIndex === -1) {
    throw new Error('CSV must include a dex_number or slug column from the export format.');
  }

  const ownedIds = new Set();

  for (const rowLine of rowLines) {
    const columns = parseCsvLine(rowLine);
    const dexNumberValue = dexNumberIndex >= 0 ? columns[dexNumberIndex]?.trim() : '';
    const slugValue = slugIndex >= 0 ? columns[slugIndex]?.trim() : '';

    let pokemon = null;

    if (dexNumberValue) {
      const dexNumber = Number(dexNumberValue);
      pokemon = Number.isInteger(dexNumber) ? POKEMON_BY_ID.get(dexNumber) ?? null : null;
    }

    if (!pokemon && slugValue) {
      pokemon = POKEMON_BY_SLUG.get(slugValue) ?? null;
    }

    if (!pokemon) {
      throw new Error(`Could not match Pokemon from row: ${rowLine}`);
    }

    ownedIds.add(pokemon.id);
  }

  return ownedIds;
}

function buildEligibleSets(ownedPokemon) {
  const missingPokemon = POKEMON_LIST.filter((pokemon) => !ownedPokemon.has(pokemon.id));
  const missingIds = new Set(missingPokemon.map((pokemon) => pokemon.id));
  const missingNamesById = new Map(missingPokemon.map((pokemon) => [pokemon.id, pokemon.name]));

  const eligibleSets = SETS.filter(set => !set.incomplete).map((set) => {
    const coveredMissingIds = (set.uniqueDexIds ?? []).filter((dexId) => missingIds.has(dexId));
    const uniquePokemonCount = set.uniquePokemonCount || 1;
    const missingCoveredCount = coveredMissingIds.length;
    const efficiency = missingCoveredCount / uniquePokemonCount;

    return {
      id: set.id,
      key: `${set.market}:${set.id}`,
      name: set.name,
      market: set.market,
      releaseDate: set.releaseDate ?? null,
      serieName: set.serie?.name ?? null,
      officialCardCount: set.cardCount?.official ?? null,
      uniquePokemonCount,
      coveredMissingIds,
      missingCoveredCount,
      efficiency,
      missingPokemonNames: coveredMissingIds
        .map((dexId) => missingNamesById.get(dexId))
        .filter(Boolean)
        .slice(0, 8),
    };
  })
    .filter(
      (set) =>
        set.missingCoveredCount > 0 &&
        (set.officialCardCount ?? 0) >= MIN_RECOMMENDATION_OFFICIAL_CARDS,
    )
    .sort((left, right) => {
      if (right.efficiency !== left.efficiency) {
        return right.efficiency - left.efficiency;
      }

      if (right.missingCoveredCount !== left.missingCoveredCount) {
        return right.missingCoveredCount - left.missingCoveredCount;
      }

      if ((left.officialCardCount ?? Infinity) !== (right.officialCardCount ?? Infinity)) {
        return (left.officialCardCount ?? Infinity) - (right.officialCardCount ?? Infinity);
      }

      return (right.releaseDate ?? '').localeCompare(left.releaseDate ?? '');
    });

  return { missingPokemon, missingNamesById, eligibleSets };
}

function buildPlannerRecommendations(eligibleSets, selectedSetKeys, coveredByPlanner, missingNamesById) {
  return eligibleSets
    .filter((set) => !selectedSetKeys.includes(set.key))
    .map((set) => {
      const newlyCoveredIds = set.coveredMissingIds.filter((dexId) => !coveredByPlanner.has(dexId));
      const plannerEfficiency = newlyCoveredIds.length / (set.uniquePokemonCount || 1);

      return {
        ...set,
        newlyCoveredIds,
        newlyCoveredCount: newlyCoveredIds.length,
        plannerEfficiency,
        newlyCoveredNames: newlyCoveredIds
          .map((dexId) => missingNamesById.get(dexId))
          .filter(Boolean)
          .slice(0, 8),
      };
    })
    .filter((set) => set.newlyCoveredCount > 0)
    .sort((left, right) => {
      if (right.newlyCoveredCount !== left.newlyCoveredCount) {
        return right.newlyCoveredCount - left.newlyCoveredCount;
      }

      if (right.plannerEfficiency !== left.plannerEfficiency) {
        return right.plannerEfficiency - left.plannerEfficiency;
      }

      if ((left.officialCardCount ?? Infinity) !== (right.officialCardCount ?? Infinity)) {
        return (left.officialCardCount ?? Infinity) - (right.officialCardCount ?? Infinity);
      }

      return (right.releaseDate ?? '').localeCompare(left.releaseDate ?? '');
    });
}

function PokemonCard({ pokemon, owned, setCount, onToggle }) {
  return (
    <article className={`pokemon-card${owned ? ' owned' : ''}`}>
      <button
        type="button"
        className="card-surface"
        onClick={() => navigateTo(getPokemonPath(pokemon))}
      >
        <div className="card-header">
          <span className="dex-number">#{pokemon.id}</span>
          <span className={`status-pill${owned ? ' owned' : ''}`}>
            {owned ? 'In collection' : 'Missing'}
          </span>
        </div>

        <img
          className="pokemon-image"
          src={getArtworkUrl(pokemon.id)}
          alt={pokemon.name}
          loading="lazy"
        />

        <h2>{pokemon.name}</h2>
        <p className="set-count">{setCount} cached set{setCount === 1 ? '' : 's'}</p>
      </button>

      {onToggle && (
        <button type="button" className="toggle-button" onClick={() => onToggle(pokemon.id)}>
          {owned ? 'Mark missing' : 'Mark owned'}
        </button>
      )}
    </article>
  );
}

function PokemonDetailsPage({ pokemon, owned, onToggle }) {
  const sets = SETS_BY_POKEMON_ID.get(pokemon.id) ?? [];

  return (
    <section className="pokemon-layout" aria-label={`${pokemon.name} details`}>
      <aside className="pokemon-sidebar">
        <div className="pokemon-sidebar-inner">
          <div className="pokemon-hero pokemon-hero-sidebar">
            <div className="pokemon-hero-art pokemon-hero-art-sidebar">
              <img src={getArtworkUrl(pokemon.id)} alt={pokemon.name} className="pokemon-hero-image" />
            </div>

            <div className="pokemon-hero-copy">
              <p className="eyebrow">Pokemon Details</p>
              <h1>
                #{pokemon.id} {pokemon.name}
              </h1>
              <p className="hero-copy">
                {sets.length > 0
                  ? `${pokemon.name} appears in ${sets.length} cached set${sets.length === 1 ? '' : 's'}.`
                  : `No cached set matches were found for ${pokemon.name}.`}
              </p>
            </div>
          </div>

          <div className="details-panel pokemon-status-panel">
            <div className="details-header">
              <div>
                <p className="details-kicker">Collection Status</p>
                <h2>{owned ? 'In collection' : 'Still missing'}</h2>
                {onToggle && (
                  <p className="details-copy">
                    Toggle whether you already own at least one card for this Pokemon.
                  </p>
                )}
              </div>
            </div>

            {onToggle && (
              <div className="details-actions">
                <button
                  type="button"
                  className="toggle-button details-toggle"
                  onClick={() => onToggle(pokemon.id)}
                >
                  {owned ? 'Mark missing' : 'Mark owned'}
                </button>
                <span className={`status-pill details-status${owned ? ' owned' : ''}`}>
                  {owned ? 'In collection' : 'Still missing'}
                </span>
              </div>
            )}
          </div>
        </div>
      </aside>

      <section className="pokemon-sets-column">
        <div className="details-panel details-panel-scroll" aria-label={`${pokemon.name} set details`}>
          <div className="section-header section-header-tight">
            <div>
              <p className="details-kicker">Set List</p>
              <h2>Matching sets</h2>
            </div>
          </div>

          <div className="details-list">
            {sets.map((set) => (
              <article key={`${pokemon.id}-${set.market}-${set.id}`} className="set-row">
                <div>
                  <p className="set-serie">{set.serieName ?? 'Unknown series'}</p>
                  <h3>{set.name}</h3>
                  <p className="set-meta">
                    {formatReleaseDate(set.releaseDate)} · {set.officialCardCount ?? '?'} official cards
                  </p>
                  <p className="set-market">{set.market}</p>
                </div>
                <div className="set-side">
                  <span className="set-id">{set.id}</span>
                  <span className="set-coverage">{set.uniquePokemonCount} Pokemon in cache</span>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>
    </section>
  );
}

function SetPlannerPage({ ownedPokemon }) {
  const { missingPokemon, missingNamesById, eligibleSets } = buildEligibleSets(ownedPokemon);
  const [query, setQuery] = useState('');
  const [selectedSetKeys, setSelectedSetKeys] = useState([]);
  const [showJapaneseOnly, setShowJapaneseOnly] = useState(false);

  const setByKey = new Map(eligibleSets.map((set) => [set.key, set]));
  const selectedSets = selectedSetKeys.map((key) => setByKey.get(key)).filter(Boolean);

  const coveredByPlanner = new Set();
  for (const set of selectedSets) {
    for (const dexId of set.coveredMissingIds) {
      coveredByPlanner.add(dexId);
    }
  }

  const remainingMissingCount = Math.max(missingPokemon.length - coveredByPlanner.size, 0);
  const totalOfficialCards = selectedSets.reduce(
    (sum, set) => sum + (set.officialCardCount ?? 0),
    0,
  );

  const filteredEligibleSets = showJapaneseOnly
    ? eligibleSets.filter((set) => set.market === 'Japanese')
    : eligibleSets;

  const recommendations = buildPlannerRecommendations(
    filteredEligibleSets,
    selectedSetKeys,
    coveredByPlanner,
    missingNamesById,
  );

  const allRecommendations = buildPlannerRecommendations(
    eligibleSets,
    selectedSetKeys,
    coveredByPlanner,
    missingNamesById,
  );

  const searchResults = recommendations
    .filter((set) => {
      const haystack = normalizeSearchValue(
        `${set.name} ${set.id} ${set.market} ${set.serieName ?? ''}`,
      );
      const search = normalizeSearchValue(query);
      return !search || haystack.includes(search);
    })
    .slice(0, 12);

  const coveredNames = [...coveredByPlanner]
    .map((dexId) => missingNamesById.get(dexId))
    .filter(Boolean)
    .slice(0, 20);

  function addSet(set) {
    setSelectedSetKeys((current) => (current.includes(set.key) ? current : [...current, set.key]));
    setQuery('');
  }

  function removeSet(setKey) {
    setSelectedSetKeys((current) => current.filter((key) => key !== setKey));
  }

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Set Planner</p>
        <h1>Stack sets and watch coverage grow.</h1>
        <p className="hero-copy">
          Start from the top recommendations, add sets with the plus button or the search box, and
          the next-best options update around what you have already chosen.
        </p>

        <div className="summary-grid">
          <div className="summary-card">
            <span className="summary-label">Selected Sets</span>
            <strong>{selectedSets.length}</strong>
          </div>
          <div className="summary-card">
            <span className="summary-label">New Pokemon Covered</span>
            <strong>{coveredByPlanner.size}</strong>
          </div>
          <div className="summary-card">
            <span className="summary-label">Still Uncovered</span>
            <strong>{remainingMissingCount}</strong>
          </div>
        </div>

        <p className="hero-note">
          Minimum set size: {MIN_RECOMMENDATION_OFFICIAL_CARDS} official cards. Total selected card
          count: {totalOfficialCards}.
        </p>
      </section>

      <section className="planner-panel" aria-label="Set planner workspace">
        <div className="planner-toolbar">
          <label className="planner-search planner-search-wide">
            <span className="planner-label">Search and add sets</span>
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by set name, id, market, or series"
            />
          </label>

          <label className="planner-market-toggle">
            <input
              type="checkbox"
              checked={showJapaneseOnly}
              onChange={(event) => setShowJapaneseOnly(event.target.checked)}
            />
            <span>Japanese sets only</span>
          </label>
        </div>

        <div className="planner-selected">
          {selectedSets.map((set) => (
            <article key={set.key} className="planner-chip">
              <div>
                <strong>{set.name}</strong>
                <p>
                  {set.market} · {set.id} · {set.missingCoveredCount} total possible new Pokemon
                </p>
              </div>
              <button type="button" className="details-close" onClick={() => removeSet(set.key)}>
                Remove
              </button>
            </article>
          ))}

          {selectedSets.length === 0 ? (
            <p className="empty-message">
              No sets selected yet. Add one from the recommendation list or the search results.
            </p>
          ) : null}
        </div>

        {selectedSets.length > 0 ? (
          <div className="planner-coverage">
            <p className="planner-label">Covered missing Pokemon</p>
            <p className="recommendation-missing">
              {coveredNames.join(', ')}
              {coveredByPlanner.size > coveredNames.length ? ', ...' : ''}
            </p>
          </div>
        ) : null}

        {query ? (
          <div className="planner-subsection">
            <div className="section-header">
              <div>
                <p className="details-kicker">Search Results</p>
                <h2>Add a matching set</h2>
              </div>
            </div>

            <div className="recommendation-list">
              {searchResults.length > 0 ? (
                searchResults.map((set) => (
                  <SetRecommendationCard key={set.key} set={set} onAdd={addSet} />
                ))
              ) : (
                <p className="empty-message">
                  No matching {showJapaneseOnly ? 'Japanese ' : ''}sets found for that search.
                </p>
              )}
            </div>
          </div>
        ) : null}

        <div className="planner-subsection">
          <div className="section-header">
            <div>
              <p className="details-kicker">Top Sets</p>
              <h2>Best next adds for your current planner</h2>
              <p className="details-copy">
                These refresh every time you add a set, so the list always reflects what still
                covers new Pokemon.
              </p>
            </div>
          </div>

          <div className="recommendation-list">
            {recommendations.length > 0 ? (
              recommendations.slice(0, 12).map((set, index) => (
                <SetRecommendationCard key={set.key} set={set} rank={index + 1} onAdd={addSet} />
              ))
            ) : (
              <p className="empty-message">
                {showJapaneseOnly && allRecommendations.length > 0
                  ? 'No Japanese sets currently cover any of your missing Pokemon.'
                  : 'No matching sets are available right now.'}
              </p>
            )}
          </div>
        </div>
      </section>
    </>
  );
}

function SetRecommendationCard({ set, rank, onAdd }) {
  return (
    <article className="recommendation-row">
      <div className="recommendation-rank">{rank ? `#${rank}` : '+'}</div>
      <div className="recommendation-main">
        <p className="set-serie">{set.serieName ?? 'Unknown series'}</p>
        <h3>{set.name}</h3>
        <p className="set-meta">
          {formatReleaseDate(set.releaseDate)} · {set.officialCardCount ?? '?'} official cards
        </p>
        <p className="set-market">{set.market}</p>
        <p className="recommendation-missing">
          New hits now: {set.newlyCoveredNames?.join(', ') ?? set.missingPokemonNames.join(', ')}
          {(set.newlyCoveredCount ?? set.missingCoveredCount) >
          (set.newlyCoveredNames?.length ?? set.missingPokemonNames.length)
            ? ', ...'
            : ''}
        </p>
      </div>
      <div className="recommendation-stats">
        <span className="recommendation-score">
          {formatPercent(set.plannerEfficiency ?? set.efficiency)}
        </span>
        <span className="recommendation-label">of this set would be newly useful</span>
        <span className="recommendation-efficiency">
          {set.newlyCoveredCount ?? set.missingCoveredCount} new Pokemon covered
        </span>
        <button type="button" className="add-set-button" onClick={() => onAdd(set)} aria-label={`Add ${set.name}`}>
          +
        </button>
      </div>
    </article>
  );
}

function CollectionPage({
  ownedPokemon,
  importMessage,
  onImportOwnedPokemon,
  onToggleOwnedPokemon,
}) {
  const [selectedGenerationIds, setSelectedGenerationIds] = useState(
    () => new Set(GENERATIONS.map((generation) => generation.id)),
  );
  const shared = !onToggleOwnedPokemon;
  const [statusFilter, setStatusFilter] = useState('All');
  const importInputRef = useRef(null);

  const filteredPokemon = POKEMON_LIST.filter((pokemon) => {
    const generation = getGenerationForPokemonId(pokemon.id);
    return generation ? selectedGenerationIds.has(generation.id) : true;
  });
  const ownedCount = filteredPokemon.filter((pokemon) => ownedPokemon.has(pokemon.id)).length;
  const totalCount = filteredPokemon.length;
  const missingCount = Math.max(totalCount - ownedCount, 0);
  const missingPokemon = filteredPokemon.filter((pokemon) => !ownedPokemon.has(pokemon.id));

  const visiblePokemon = statusFilter === 'Missing'
    ? missingPokemon
    : statusFilter === 'Owned'
      ? filteredPokemon.filter((pokemon) => ownedPokemon.has(pokemon.id))
      : filteredPokemon;

  function toggleGeneration(generationId) {
    setSelectedGenerationIds((current) => {
      const next = new Set(current);

      if (next.has(generationId)) {
        next.delete(generationId);
      } else {
        next.add(generationId);
      }

      return next;
    });
  }

  async function handleImportChange(event) {
    const file = event.target.files?.[0];
    if (!file) {
      return;
    }

    try {
      const csvText = await file.text();
      const nextOwnedPokemon = parseOwnedPokemonCsv(csvText);
      onImportOwnedPokemon(nextOwnedPokemon);
    } catch (error) {
      onImportOwnedPokemon(null, error);
    } finally {
      event.target.value = '';
    }
  }

  return (
    <>
      <section className="hero">
        <div className="hero-actions">
          {!shared && (
            <>
              <input
                ref={importInputRef}
                type="file"
                accept=".csv,text/csv"
                className="file-input-hidden"
                onChange={handleImportChange}
              />
              <button
                type="button"
                className="nav-link"
                onClick={() => importInputRef.current?.click()}
              >
                Import Collection CSV
              </button>
            </>
          )}
          <button
            type="button"
            className="nav-link nav-link-secondary"
            onClick={() =>
              downloadPokemonCsv(
                POKEMON_LIST.filter((pokemon) => ownedPokemon.has(pokemon.id)),
                'pokemon-collection',
              )
            }
            disabled={ownedPokemon.size === 0}
          >
            Export Collection
          </button>
          <button
            type="button"
            className="nav-link nav-link-secondary"
            onClick={() =>
              downloadPokemonCsv(
                missingPokemon,
                'missing-pokemon-tcgplayer-links',
                true,
              )
            }
            disabled={missingPokemon.length === 0}
          >
            Export Missing
          </button>
        </div>

        <p className="eyebrow">Pokemon Card Collection Tracker</p>
        {shared ? (
          <>
            <h1>Shared collection</h1>
            <p className="hero-copy">
              Looking for a gift? Select Missing to see which Pokemon this collector still needs.
            </p>
          </>
        ) : (
          <>
            <h1>Catch the full dex, one card at a time.</h1>
            <p className="hero-copy">
              Track whether you own at least one card for every Pokemon, and browse matching cached sets
              from the local TCGdex cache.
            </p>
          </>
        )}

        <div className="generation-filter" aria-label="Filter collection by generation">
          <div className="generation-filter-copy">
            <span className="summary-label generation-filter-label">Generations</span>
            <p className="generation-filter-note">
              Toggle regions on or off to focus the tracker totals and card grid.
            </p>
          </div>
          <div className="generation-filter-buttons">
            {GENERATIONS.map((generation) => {
              const isSelected = selectedGenerationIds.has(generation.id);
              return (
                <button
                  key={generation.id}
                  type="button"
                  className={`generation-button${isSelected ? ' selected' : ''}`}
                  onClick={() => toggleGeneration(generation.id)}
                  aria-pressed={isSelected}
                >
                  <span>{generation.label}</span>
                  <small>
                    #{generation.start}-#{generation.end}
                  </small>
                </button>
              );
            })}
          </div>
        </div>

        <div className="summary-grid">
          <div className="summary-card">
            <span className="summary-label">Owned</span>
            <strong>{ownedCount}</strong>
          </div>
          <div className="summary-card">
            <span className="summary-label">Missing</span>
            <strong>{missingCount}</strong>
          </div>
          <div className="summary-card">
            <span className="summary-label">National Dex</span>
            <strong>{totalCount}</strong>
          </div>
        </div>

        <p className="hero-note">
          Cached locally: {SETS.length} combined sets and {POKEMON_LIST.length} national dex entries.
        </p>
        {shared && (
          <div className="generation-filter-buttons" role="group" aria-label="Filter by collection status">
            {['All', 'Owned', 'Missing'].map((status) => (
              <button
                key={status}
                type="button"
                className={`nav-link${statusFilter === status ? ' active' : ''}`}
                aria-pressed={statusFilter === status}
                onClick={() => setStatusFilter(status)}
              >
                {status}
              </button>
            ))}
          </div>
        )}
        <p className="hero-note">
          Showing {visiblePokemon.length} Pokemon from {selectedGenerationIds.size} selected generation
          {selectedGenerationIds.size === 1 ? '' : 's'}.
        </p>
        <p className="hero-note">
          Export Collection gives you a clean owned-Pokemon sheet you can edit and re-import later.
        </p>
        <p className="hero-note">
          Export Missing includes every currently missing Pokemon plus TCGplayer links for full art,
          other chase rarities, and basic printings.
        </p>
        {!shared && (
          <>
            <p className="hero-note">
              Import Collection CSV replaces your current tracker state with the Pokemon listed in the collection CSV.
            </p>
            {importMessage ? (
              <p className={`state-message${importMessage.type === 'error' ? ' error' : ''}`}>
                {importMessage.text}
              </p>
            ) : null}
          </>
        )}
      </section>

      <section className="pokemon-grid" aria-label="Pokemon collection grid">
        {visiblePokemon.length === 0 && (
          <p>{selectedGenerationIds.size === 0
            ? 'Select a generation to see Pokemon.'
            : `No ${statusFilter.toLowerCase()} Pokemon in the selected generations.`}</p>
        )}
        {visiblePokemon.map((pokemon) => (
          <PokemonCard
            key={pokemon.id}
            pokemon={pokemon}
            owned={ownedPokemon.has(pokemon.id)}
            setCount={(SETS_BY_POKEMON_ID.get(pokemon.id) ?? []).length}
            onToggle={onToggleOwnedPokemon}
          />
        ))}
      </section>
    </>
  );
}

export default function App() {
  const [localPokemon, setOwnedPokemon] = useState(() => readStoredOwnedPokemon());
  const [{ pathname, profile, sharing }, setRoute] = useState(readRoute);
  const ownedPokemon = profile ?? localPokemon;
  const savedPokemon = useRef(localPokemon);
  const [importMessage, setImportMessage] = useState(null);

  useEffect(() => {
    function handlePopstate() {
      setRoute(readRoute());
      window.scrollTo({ top: 0, behavior: 'auto' });
    }

    window.addEventListener('popstate', handlePopstate);
    window.addEventListener('hashchange', handlePopstate);
    return () => {
      window.removeEventListener('hashchange', handlePopstate);
      window.removeEventListener('popstate', handlePopstate);
    };
  }, []);

  useEffect(() => {
    if (savedPokemon.current === localPokemon) return;
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...localPokemon]));
    savedPokemon.current = localPokemon;
  }, [localPokemon]);

  function toggleOwnedPokemon(id) {
    setOwnedPokemon((current) => {
      const next = new Set(current);

      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }

      return next;
    });
  }

  function importOwnedPokemon(nextOwnedPokemon, error) {
    if (error || !nextOwnedPokemon) {
      setImportMessage({
        type: 'error',
        text: error instanceof Error ? error.message : 'Import failed.',
      });
      return;
    }

    setOwnedPokemon(nextOwnedPokemon);
    setImportMessage({
      type: 'success',
      text: `Imported ${nextOwnedPokemon.size} owned Pokemon from the sheet.`,
    });
  }

  const currentPokemonSlug = pathname.startsWith('/') ? pathname.slice(1) : pathname;
  const currentPokemon =
    pathname !== HOME_PATH && pathname !== PLANNER_PATH ? POKEMON_BY_SLUG.get(currentPokemonSlug) : null;
  const showBackButton = Boolean(currentPokemon);

  return (
    <main className="app-shell">
      <nav className="page-nav" aria-label="Primary pages">
        <div className="page-nav-links">
          <button
            type="button"
            className={`nav-link${pathname === HOME_PATH ? ' active' : ''}`}
            onClick={() => navigateTo(HOME_PATH)}
          >
            Collection
          </button>
          <button
            type="button"
            className={`nav-link${pathname === PLANNER_PATH ? ' active' : ''}`}
            onClick={() => navigateTo(PLANNER_PATH)}
          >
            Set Planner
          </button>
          <button
            type="button"
            className={`nav-link${pathname === CARDS_PATH ? ' active' : ''}`}
            onClick={() => navigateTo(CARDS_PATH)}
          >
            Card Browser
          </button>
        </div>

        {!sharing && (
          <ProfileDialog owned={localPokemon} onView={code => navigateTo(HOME_PATH, PROFILE_HASH + code)} />
        )}
        {showBackButton ? (
          <button type="button" className="nav-link nav-link-secondary" onClick={goBackOrHome}>
            Back
          </button>
        ) : null}
      </nav>

      {sharing && (
        <div className="profile-row profile-banner">
          <strong>{profile ? 'Shared profile · Read only' : 'Invalid profile link. Ask for a new link.'}</strong>
          <button className="nav-link" onClick={() => navigateTo(HOME_PATH, '')}>My collection</button>
        </div>
      )}

      {sharing && !profile ? null : pathname === CARDS_PATH ? (
        <CardBrowser ownedPokemon={ownedPokemon} />
      ) : pathname === PLANNER_PATH ? (
        <SetPlannerPage key={window.location.hash} ownedPokemon={ownedPokemon} />
      ) : currentPokemon ? (
        <PokemonDetailsPage
          pokemon={currentPokemon}
          owned={ownedPokemon.has(currentPokemon.id)}
          onToggle={sharing ? null : toggleOwnedPokemon}
        />
      ) : (
        <CollectionPage
          key={window.location.hash}
          ownedPokemon={ownedPokemon}
          importMessage={importMessage}
          onImportOwnedPokemon={sharing ? null : importOwnedPokemon}
          onToggleOwnedPokemon={sharing ? null : toggleOwnedPokemon}
        />
      )}
    </main>
  );
}
