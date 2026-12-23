import { hasSetSummaryChanged, isPackRelevantSet, findMatchingSpecies, getSpeciesMatchNames, normalizeName } from './catalog-helpers.mjs';

export const languages = ['en', 'ja'];
// Tracker safeguards, not limits published by TCGdex.
const DAILY_LIMIT = 600;
const IMPORT_LIMIT = 4000;

export function cardDetails(card) {
  const { category, dexId, hp, types, stage, rarity, illustrator, attacks, abilities, effect } = card;
  return { category, dexId, hp, types, stage, rarity, illustrator, attacks, abilities, effect };
}

export function mergeSet(set, previous) {
  const existing = new Map(previous?.cards.map(card => [card.id, card]));
  const { id, name, serie, releaseDate, cardCount } = set;
  const cards = set.cards.map(({ id, name, localId }) => ({
    ...existing.get(id), id, name, localId,
  }));
  return { id, name, serie, releaseDate, cardCount, cards };
}

export function coverage(catalog, dex) {
  const species = dex.map(entry => ({ ...entry, matchNames: getSpeciesMatchNames(entry) }));
  const byName = new Map(species.flatMap(p => p.matchNames.map(name => [name, p])));
  return languages.flatMap(lang => catalog[lang].map(({ cards, ...set }) => {
    const ids = new Set();
    for (const card of cards) {
      if (card.dexId?.length) {
        for (const id of card.dexId) ids.add(id);
      } else if (lang === 'en' && (!card.category || card.category === 'Pokemon')) {
        for (const p of findMatchingSpecies(normalizeName(card.name), species, byName)) ids.add(p.id);
      }
    }
    // Japanese names cannot use the English fallback. Keep incomplete sets out of rankings.
    const incomplete = lang === 'ja' && cards.some(card => !card.category);
    return { ...set, incomplete, market: lang === 'en' ? 'English' : 'Japanese',
      uniqueDexIds: [...ids].sort((a, b) => a - b), uniquePokemonCount: ids.size };
  }));
}

export function createClient() {
  return async (endpoint, query) => {
    await new Promise(resolve => setTimeout(resolve, 2000));
    const response = await fetch('https://api.tcgdex.net/v2/' + endpoint, {
      signal: AbortSignal.timeout(30000),
      headers: {
        Accept: 'application/json',
        'User-Agent': 'pokemon-tracker/1.0 (github.com/sghiaa/pokemon_tcg_collector)',
        ...(query && { 'Content-Type': 'application/json' }),
      },
      ...(query && { method: 'POST', body: JSON.stringify({ query }) }),
    });
    if (response.status === 404 && !query) return null;
    if (!response.ok) throw new Error(`TCGdex ${endpoint} returned ${response.status}`);
    return response.json();
  };
}

const WEEK = 7 * 86400000;
const validBrief = item => typeof item?.id === 'string' && item.id && typeof item.name === 'string';

function pendingSets(catalog, lang, list, now) {
  if (!Array.isArray(list) || !list.length || !list.every(s => validBrief(s) && s.cardCount)) {
    throw new Error('Invalid set index for ' + lang);
  }
  const sets = new Map(catalog[lang].map(set => [set.id, set]));
  const pending = list.filter(brief => {
    const old = sets.get(brief.id);
    return isPackRelevantSet(brief) && !(catalog.retry[lang + '/' + brief.id] > now)
      && (!old || hasSetSummaryChanged(old, brief) || !old.cards.length);
  });
  return pending.reverse().map(brief => ({ lang, brief, previous: sets.get(brief.id) }));
}

async function updateSet(catalog, { lang, brief, previous }, request, now) {
  const key = lang + '/' + brief.id;
  const set = await request(lang + '/sets/' + encodeURIComponent(brief.id));
  if (!set || !set.cards?.length || (previous && set.cards.length < previous.cards.length)) {
    // Some upstream entries have a count but no usable list. Avoid polling those daily.
    catalog.retry[key] = now + 4 * WEEK;
    return;
  }
  if (set.id !== brief.id || !validBrief(set) || !set.cardCount || !set.cards.every(validBrief)) {
    throw new Error('Invalid set ' + key);
  }
  const merged = mergeSet(set, previous);
  const known = new Set(previous?.cards.map(card => card.id));
  for (const card of merged.cards) {
    if (!known.has(card.id)) card.queued = true;
  }
  if (previous) Object.assign(previous, merged);
  else catalog[lang].push(merged);
  delete catalog.retry[key];
}

async function updateCards(batch, lang, request, now) {
  let data;
  if (lang === 'en') {
    const fields = 'id category dexId hp types stage rarity illustrator attacks{name cost damage effect} abilities{name effect} effect';
    const query = batch.map((card, index) => `c${index}:card(id:${JSON.stringify(card.id)}){${fields}}`).join('\n');
    const result = await request('graphql', '{' + query + '}');
    if (!result.data || result.errors?.some(error => !error.path)) throw new Error('Invalid card batch');
    data = result.data;
  } else {
    data = { c0: await request('ja/cards/' + encodeURIComponent(batch[0].id)) };
  }
  batch.forEach((card, index) => {
    const detail = data['c' + index];
    if (detail?.id === card.id && detail.category) {
      Object.assign(card, cardDetails(detail));
      delete card.retryAt;
      delete card.queued;
    } else {
      card.retryAt = now + WEEK;
    }
  });
}

function newestFirst(a, b) {
  return (b.releaseDate ?? '').localeCompare(a.releaseDate ?? '');
}

export async function refresh(previous, request, now = Date.now(), { initial = false } = {}) {
  if (!initial && previous.updated && now - previous.updated < 20 * 3600000) return previous;
  const catalog = structuredClone(previous);
  const limit = initial ? IMPORT_LIMIT : DAILY_LIMIT;
  // Reserve time for building and publishing on the same runner.
  const deadline = Date.now() + 4 * 3600000;
  let count = 0;
  const available = () => count < limit && Date.now() < deadline;
  async function send(...args) {
    if (++count > limit) throw new Error('TCGdex request ceiling exceeded');
    return request(...args);
  }

  const pending = [];
  for (const lang of languages) {
    pending.push(...pendingSets(catalog, lang, await send(lang + '/sets'), now));
  }
  // Discover new releases before revisiting changes to older sets in either market.
  pending.sort((a, b) => Number(!!a.previous) - Number(!!b.previous));
  for (const item of pending) {
    if (!available()) break;
    await updateSet(catalog, item, send, now);
  }

  // Only the manual import opts the historical seed into daily backfill.
  if (initial) catalog.importStarted = true;
  const queue = [];
  for (const lang of languages) {
    catalog[lang].sort(newestFirst);
    for (const set of catalog[lang]) {
      const missing = set.cards.filter(card => !card.category && !(card.retryAt > now)
        && (card.queued || catalog.importStarted));
      if (missing.length) queue.push({ lang, releaseDate: set.releaseDate, missing });
    }
  }

  for (const { lang, missing } of queue.sort(newestFirst)) {
    const size = lang === 'en' ? 10 : 1;
    for (let i = 0; i < missing.length && available(); i += size) {
      await updateCards(missing.slice(i, i + size), lang, send, now);
    }
    if (!available()) break;
  }
  catalog.updated = now;
  return catalog;
}
