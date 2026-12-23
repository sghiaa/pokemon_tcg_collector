import assert from 'node:assert/strict';
import test from 'node:test';
import { refresh, coverage } from '../scripts/catalog.mjs';

function fixture() {
  const makeSet = id => ({
    id, name: id, cardCount: { total: 1 },
    cards: [{ id: id + '-1', name: 'Pikachu', category: 'Pokemon', dexId: [25] }],
  });
  return { en: [makeSet('base1')], ja: [makeSet('SV8')], retry: {} };
}

test('only checks two indexes when complete, preserving previously listed sets', async () => {
  const initial = fixture();
  const calls = [];
  const next = await refresh(initial, async path => {
    calls.push(path);
    return initial[path.slice(0, 2)];
  }, 123);
  assert.deepEqual(calls, ['en/sets', 'ja/sets']);
  assert.deepEqual(next, { ...initial, updated: 123 });
});

test('changed sets reuse details, fetch only new cards and provide planner coverage', async () => {
  const initial = fixture();
  const changed = { ...initial.en[0], cardCount: { total: 2 },
    cards: [{ id: 'base1-1', name: 'Pikachu' }, { id: 'base1-2', name: 'Charizard' }] };
  const next = await refresh(initial, async (path, query) => {
    if (path === 'en/sets') return [changed];
    if (path === 'en/sets/base1') return changed;
    if (path === 'ja/sets') return initial.ja;
    assert.equal(path, 'graphql');
    assert.match(query, /base1-2/);
    assert.doesNotMatch(query, /base1-1/);
    return { data: { c0: { id: 'base1-2', category: 'Pokemon', dexId: [6], attacks: [{ damage: '100' }] } } };
  });
  assert.deepEqual(coverage(next, [])[0].uniqueDexIds, [6, 25]);
  assert.equal(next.en[0].cards[1].attacks[0].damage, '100');
  assert.equal(initial.en[0].cards.length, 1);
});

test('a failed request stops the run without modifying the previous snapshot', async () => {
  const initial = fixture();
  delete initial.en[0].cards[0].category;
  initial.en[0].cards[0].queued = true;
  const before = structuredClone(initial);
  await assert.rejects(refresh(initial, async path => {
    if (path === 'graphql') throw new Error('429');
    return initial[path.slice(0, 2)];
  }), /429/);
  assert.deepEqual(initial, before);
});

const DAY = 86400000;

function release(id, total, releaseDate) {
  return {
    id, name: id, releaseDate, cardCount: { total },
    cards: Array.from({ length: total }, (_, i) => ({ id: id + '-' + i, name: 'Card' })),
  };
}

function api(sets) {
  const calls = [];
  async function request(path, query) {
    calls.push(path);
    const [lang, resource, id] = path.split('/');
    if (resource === 'sets') return id ? sets[lang].find(set => set.id === id) : sets[lang];
    if (path === 'graphql') {
      const matches = [...query.matchAll(/(c\d+):card\(id:"([^"]+)"/g)];
      assert.ok(matches.length > 0 && matches.length <= 10);
      return { data: Object.fromEntries(matches.map(([, key, id]) => [key, { id, category: 'Trainer' }])) };
    }
    return { id, category: 'Trainer' };
  }
  return { calls, request };
}

test('both 200-card releases finish in one daily run without starting the historical import', async () => {
  const initial = fixture();
  initial.en.push(release('old', 1000, '2001-01-01'));
  const { calls, request } = api({
    en: [...initial.en, release('newEn', 200, '2026-01-01')],
    ja: [...initial.ja, release('newJa', 200, '2026-01-02')],
  });
  const next = await refresh(initial, request);
  assert.equal(calls.length, 224);
  assert.ok(next.en[0].cards.every(card => card.category));
  assert.ok(next.ja[0].cards.every(card => card.category));
  assert.ok(next.en.find(s => s.id === 'old').cards.every(card => !card.category));
  calls.length = 0;
  await refresh(next, request, next.updated + DAY);
  assert.deepEqual(calls, ['en/sets', 'ja/sets']);
});

test('a newer Japanese release gets priority over an English backlog and resumes next day', async () => {
  const initial = fixture();
  initial.importStarted = true;
  initial.en.push(release('old', 1000, '2001-01-01'));
  const { calls, request } = api({ en: initial.en, ja: [release('big', 650, '2026-01-01')] });
  const next = await refresh(initial, request);
  assert.equal(calls.length, 600);
  assert.equal(next.ja[0].cards.filter(card => card.category).length, 597);
  assert.ok(!calls.includes('graphql'));
  calls.length = 0;
  const later = await refresh(next, request, next.updated + DAY);
  assert.equal(calls.length, 2 + 53 + 100);
  assert.ok(later.ja[0].cards.every(card => card.category));
  assert.ok(later.en[0].cards.every(card => card.category));
});

test('manual import bypasses the daily guard and fills a full English backlog', async () => {
  const initial = fixture();
  initial.updated = Date.now();
  initial.en.push(release('old', 18664, '2001-01-01'));
  const { calls, request } = api(initial);
  const next = await refresh(initial, request, initial.updated, { initial: true });
  assert.equal(calls.length, 1869);
  assert.ok(next.en[0].cards.every(card => card.category));
});

test('manual import stops at the ceiling and daily maintenance resumes it', async () => {
  const initial = fixture();
  initial.ja.push(release('large', 4000, '2020-01-01'));
  const { calls, request } = api(initial);
  const next = await refresh(initial, request, Date.now(), { initial: true });
  assert.equal(calls.length, 4000);
  calls.length = 0;
  const later = await refresh(next, request, next.updated + DAY);
  assert.equal(calls.length, 4);
  assert.ok(later.ja[0].cards.every(card => card.category));
});

test('unavailable Japanese cards are retried later, with encoded IDs', async () => {
  const initial = fixture();
  initial.ja[0].cards = [{ id: 'SM1+-1', name: 'Card', queued: true }];
  const calls = [];
  const request = async path => {
    calls.push(path);
    return path.includes('/cards/') ? null : initial[path.slice(0, 2)];
  };
  const first = await refresh(initial, request, 1000);
  await refresh(first, request, 1000 + 86400000);
  assert.deepEqual(calls.filter(path => path.includes('/cards/')), ['ja/cards/SM1%2B-1']);
});

test('rerunning a completed job on the same day makes no calls', async () => {
  const saved = { ...fixture(), updated: Date.now() };
  assert.equal(await refresh(saved, () => assert.fail('unexpected request')), saved);
});
