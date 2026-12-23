import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { cardDetails, coverage, createClient, languages, mergeSet, refresh } from './catalog.mjs';

const file = 'public/catalog/v1.json';
const read = async path => JSON.parse(await readFile(path, 'utf8'));

async function seed() {
  const catalog = { retry: {}, updated: null };
  for (const lang of languages) {
    const dir = lang === 'en' ? 'data/tcgdex' : 'data/tcgdex/ja';
    const summaries = await read(dir + '/derived/set-coverage.json');
    catalog[lang] = [];
    for (const summary of summaries) {
      const set = mergeSet(await read(`${dir}/sets/${summary.id}.json`));
      if (lang === 'ja') {
        await Promise.all(set.cards.map(async card => {
          const detail = await read(`${dir}/cards/${card.id}.json`);
          Object.assign(card, cardDetails(detail));
        }));
      }
      catalog[lang].push(set);
    }
  }
  return catalog;
}

await mkdir('public/catalog', { recursive: true });
let catalog;
try {
  catalog = await read(file);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  catalog = await seed();
}
for (const lang of languages) {
  if (!catalog[lang]?.length) throw new Error('Missing catalog for ' + lang);
}
if (process.argv.includes('--refresh')) {
  const initial = process.argv.includes('--initial');
  catalog = await refresh(catalog, createClient(), Date.now(), { initial });
}
const sets = coverage(catalog, await read('data/pokedex/national-dex.json'));
await writeFile(file + '.tmp', JSON.stringify(catalog));
await rename(file + '.tmp', file);
await writeFile('data/catalog-coverage.json', JSON.stringify(sets));
for (const lang of languages) {
  const cards = catalog[lang].flatMap(set => set.cards);
  console.log(lang, catalog[lang].length, 'sets,', cards.filter(c => c.category).length, 'detailed cards of', cards.length);
}
