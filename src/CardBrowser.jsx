import { useEffect, useState } from 'react';
import { loadCatalog } from './tcgdex';

function CardDetails({ card, set, ownedPokemon }) {
  const ids = card.dexId ?? [];
  return (
    <article className="generation-filter">
      <p className="eyebrow">{set.name} · #{card.localId}</p>
      <h2>{card.name}</h2>
      <p>{[card.rarity, card.stage, card.types?.join(' / '), card.hp && card.hp + ' HP'].filter(Boolean).join(' · ')}</p>
      {ids.map(id => (
        <span key={id} className={`status-pill${ownedPokemon.has(id) ? ' owned' : ''}`}>
          #{id} · {ownedPokemon.has(id) ? 'In collection' : 'Missing'}
        </span>
      ))}
      {!card.category && <p>Full details are not available in this snapshot yet.</p>}
      {card.illustrator && <p>Illustrated by {card.illustrator}</p>}
      {card.effect && <p>{card.effect}</p>}
      {card.abilities?.map((ability, index) => (
        <p key={index}><strong>{ability.name}</strong> {ability.effect}</p>
      ))}
      {card.attacks?.map((attack, index) => (
        <div key={index} className="catalog-attack">
          <strong>{attack.name} {attack.damage}</strong>
          <div>{attack.cost?.join(' · ')}</div>
          {attack.effect}
        </div>
      ))}
    </article>
  );
}

function CatalogResults({ language, set, card, onSelect, query, setQuery, ownedPokemon }) {
  const [entry, setEntry] = useState(null);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    loadCatalog().then(
      result => { if (active) setEntry(result); },
      error => { if (active) setEntry({ error }); },
    );
    return () => { active = false; };
  }, [attempt]);

  if (!entry) return <p role="status">Loading the card catalog…</p>;
  if (entry.error) return (
    <div role="alert">
      <p>Could not load the published card catalog.</p>
      <button className="nav-link" onClick={() => { setEntry(null); setAttempt(attempt + 1); }}>Try again</button>
    </div>
  );

  const items = card ? [] : set ? set.cards : entry[language];
  const search = query.trim().toLowerCase();
  const matches = items.filter(item => `${item.name} ${item.id} ${item.localId ?? ''}`.toLowerCase().includes(search));
  const label = set ? 'cards' : 'sets';
  return (
    <>
      <p className="hero-note">
        {entry.updated ? 'Catalog checked ' + new Date(entry.updated).toLocaleString() : 'Bundled catalog'}
      </p>
      {card ? <CardDetails set={set} card={card} ownedPokemon={ownedPokemon} /> : (
        <>
          <input className="catalog-search" aria-label={`Search ${label}`}
            placeholder={`Search ${label} by name or number`} value={query}
            onChange={event => setQuery(event.target.value)} />
          <p role="status">
            {set && !items.length ? 'No card list is available for this set yet.' : `${matches.length} of ${items.length} ${label}`}
          </p>
          <div className="catalog-list">
            {matches.map(item => (
              <button className="set-row" key={item.id} onClick={() => onSelect(item)}>
                <strong>{item.name}</strong>
                <span>{set ? '#' + item.localId : [item.id, item.cardCount?.total != null && item.cardCount.total + ' cards'].filter(Boolean).join(' · ')}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </>
  );
}

export default function CardBrowser({ ownedPokemon }) {
  const [language, setLanguage] = useState('en');
  const [set, selectSet] = useState(null);
  const [card, selectCard] = useState(null);
  const [setQuery, changeSetQuery] = useState('');
  const [cardQuery, changeCardQuery] = useState('');

  return (
    <section className="hero catalog">
      <p className="eyebrow">Card browser</p>
      <h1>{card?.name ?? set?.name ?? 'Browse sets'}</h1>
      <p className="hero-copy">
        Data from <a href="https://tcgdex.dev/">TCGdex</a> · <a href={import.meta.env.BASE_URL + 'TCGdex-LICENSE.txt'}>MIT license</a>.
        {' '}This site uses a shared catalog. Some card details are still being added.
      </p>
      <div className="generation-filter-buttons">
        {set ? (
          <>
            <button className="nav-link" onClick={() => { selectSet(null); selectCard(null); }}>All sets</button>
            {card && <button className="nav-link" onClick={() => selectCard(null)}>Back to {set.name}</button>}
          </>
        ) : ['en', 'ja'].map(lang => (
          <button key={lang} aria-pressed={language === lang}
            className={`nav-link${language === lang ? ' active' : ''}`}
            onClick={() => { setLanguage(lang); changeSetQuery(''); }}>
            {lang === 'en' ? 'English' : 'Japanese'}
          </button>
        ))}
      </div>
      <CatalogResults
        language={language} set={set} card={card} ownedPokemon={ownedPokemon}
        query={set ? cardQuery : setQuery} setQuery={set ? changeCardQuery : changeSetQuery}
        onSelect={item => {
          if (set) selectCard(item);
          else { changeCardQuery(''); selectSet(item); }
          window.scrollTo(0, 0);
        }} />
    </section>
  );
}
