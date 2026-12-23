export function getSpeciesMatchNames(species) {
  return [...new Set([normalizeName(species.name), normalizeName(species.slug)])].filter(Boolean);
}

export function findMatchingSpecies(cardName, speciesMatchers, speciesByName) {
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

export function normalizeName(name) {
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

export function hasSetSummaryChanged(existingSet, setBrief) {
  const existingCount = existingSet?.cardCount?.official ?? null;
  const newCount = setBrief?.cardCount?.official ?? null;
  const existingTotal = existingSet?.cardCount?.total ?? null;
  const newTotal = setBrief?.cardCount?.total ?? null;
  return existingCount !== newCount || existingTotal !== newTotal || existingSet?.name !== setBrief?.name;
}

export function isPackRelevantSet(set) {
  return classifyExcludedSet(set) === null;
}

export function classifyExcludedSet(set) {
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
