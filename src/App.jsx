import { useEffect, useState } from 'react';
import nationalDex from '../data/pokedex/national-dex.json';
import englishSetCoverage from '../data/tcgdex/derived/set-coverage.json';
import japaneseSetCoverage from '../data/tcgdex/ja/derived/set-coverage.json';

const STORAGE_KEY = 'pokemon-tracker-owned-v1';
const MIN_RECOMMENDATION_OFFICIAL_CARDS = 50;
const BASE_PATH = import.meta.env.BASE_URL.replace(/\/$/, '');
const HOME_PATH = '/';
const PLANNER_PATH = '/planner';

const POKEMON_LIST = nationalDex;
const POKEMON_BY_SLUG = new Map(POKEMON_LIST.map((pokemon) => [pokemon.slug, pokemon]));
const SETS = [
  ...englishSetCoverage.map((set) => ({ ...set, market: 'English' })),
  ...japaneseSetCoverage.map((set) => ({ ...set, market: 'Japanese' })),
];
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
    window.history.replaceState({}, '', `${BASE_PATH}${normalizedRedirect}`);
    return normalizedRedirect;
  }

  const pathname = window.location.pathname;
  const withoutBase =
    BASE_PATH && pathname.startsWith(BASE_PATH) ? pathname.slice(BASE_PATH.length) : pathname;

  return normalizeRoutePath(withoutBase);
}

function navigateTo(path) {
  if (typeof window === 'undefined') {
    return;
  }

  const target = `${BASE_PATH}${normalizeRoutePath(path)}`;
  if (window.location.pathname === target) {
    return;
  }

  window.history.pushState({}, '', target);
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

function buildEligibleSets(ownedPokemon) {
  const missingPokemon = POKEMON_LIST.filter((pokemon) => !ownedPokemon.has(pokemon.id));
  const missingIds = new Set(missingPokemon.map((pokemon) => pokemon.id));
  const missingNamesById = new Map(missingPokemon.map((pokemon) => [pokemon.id, pokemon.name]));

  const eligibleSets = SETS.map((set) => {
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

      <button type="button" className="toggle-button" onClick={() => onToggle(pokemon.id)}>
        {owned ? 'Mark missing' : 'Mark owned'}
      </button>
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
                <h2>{owned ? 'In your collection' : 'Still missing'}</h2>
                <p className="details-copy">
                  Toggle whether you already own at least one card for this Pokemon.
                </p>
              </div>
            </div>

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

  const recommendations = buildPlannerRecommendations(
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
              {searchResults.map((set) => (
                <SetRecommendationCard key={set.key} set={set} onAdd={addSet} />
              ))}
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
            {recommendations.slice(0, 12).map((set, index) => (
              <SetRecommendationCard key={set.key} set={set} rank={index + 1} onAdd={addSet} />
            ))}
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

function CollectionPage({ ownedPokemon, onToggleOwnedPokemon }) {
  const ownedCount = ownedPokemon.size;
  const totalCount = POKEMON_LIST.length;
  const missingCount = Math.max(totalCount - ownedCount, 0);

  return (
    <>
      <section className="hero">
        <p className="eyebrow">Pokemon Card Collection Tracker</p>
        <h1>Catch the full dex, one card at a time.</h1>
        <p className="hero-copy">
          Track whether you own at least one card for every Pokemon, and browse matching cached sets
          from the local TCGdex cache.
        </p>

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
      </section>

      <section className="pokemon-grid" aria-label="Pokemon collection grid">
        {POKEMON_LIST.map((pokemon) => (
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
  const [ownedPokemon, setOwnedPokemon] = useState(() => readStoredOwnedPokemon());
  const [pathname, setPathname] = useState(() => getPathname());

  useEffect(() => {
    function handlePopstate() {
      setPathname(getPathname());
      window.scrollTo({ top: 0, behavior: 'auto' });
    }

    window.addEventListener('popstate', handlePopstate);
    return () => {
      window.removeEventListener('popstate', handlePopstate);
    };
  }, []);

  useEffect(() => {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify([...ownedPokemon]));
  }, [ownedPokemon]);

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
        </div>

        {showBackButton ? (
          <button type="button" className="nav-link nav-link-secondary" onClick={goBackOrHome}>
            Back
          </button>
        ) : null}
      </nav>

      {pathname === PLANNER_PATH ? (
        <SetPlannerPage ownedPokemon={ownedPokemon} />
      ) : currentPokemon ? (
        <PokemonDetailsPage
          pokemon={currentPokemon}
          owned={ownedPokemon.has(currentPokemon.id)}
          onToggle={toggleOwnedPokemon}
        />
      ) : (
        <CollectionPage ownedPokemon={ownedPokemon} onToggleOwnedPokemon={toggleOwnedPokemon} />
      )}
    </main>
  );
}
