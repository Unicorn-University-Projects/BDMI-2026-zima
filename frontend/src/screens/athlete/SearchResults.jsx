import React, { useEffect, useState } from 'react';

import AthleteTopBar from '../../components/athlete/AthleteTopBar';
import NoFreeSportsGround from '../../components/search/NoFreeSportsGround';
import ResultsToolbar from '../../components/search/ResultsToolbar';
import SearchCard from '../../components/search/SearchCard';
import SportsGroundResultCard from '../../components/search/SportsGroundResultCard';

import CurrentUserProvider from '../../providers/CurrentUserProvider';
import SearchProvider, { useSearch } from '../../providers/SearchProvider';

import '../../styles/search.css';

// Výsledky vyhledávání a prázdný stav (BUC-01, obrazovky 1.2 a 1.2-A1).
function SearchResultsContent() {
  const { criteria, result, loading, error, search, setSort, pickDate } = useSearch();
  const { sport, lokalita, datum, sort } = criteria;

  // Rozpracované změny uložíme do URL až po odeslání formuláře.
  const [form, setForm] = useState(criteria);
  const [editField, setEditField] = useState('');

  useEffect(() => {
    setForm({ sport, lokalita, datum, sort });
    setEditField('');
  }, [sport, lokalita, datum, sort]);

  // Pole dostane fokus až po zobrazení formuláře.
  useEffect(() => {
    if (editField) document.getElementById(editField)?.focus();
  }, [editField]);

  function handleSearch(values) {
    setEditField('');
    search(values);
  }

  const showEmptySearch = !loading && !error && result?.total === 0 && !editField;

  return (
    <div className={showEmptySearch ? 'search-page search-page--empty' : 'search-page'}>
      <AthleteTopBar active="hledat" />

      <div className="search-content">
        {showEmptySearch ? (
          <NoFreeSportsGround
            sport={sport}
            datum={datum}
            lokalita={lokalita}
            nextFreeDate={result.nextFreeDate}
            onPickDate={pickDate}
            onEditSearch={() => setEditField('search-sport')}
            onEditLocation={() => setEditField('search-lokalita')}
          />
        ) : (
          <>
            <h1 className="search-title">
              {editField ? 'Uprav hledání' : 'Najdi volné sportoviště'}
            </h1>

            <SearchCard
              values={form}
              onChange={setForm}
              onSubmit={handleSearch}
              disabled={loading}
            />
          </>
        )}

        {loading && <p className="search-message">Hledám volná sportoviště…</p>}

        {!loading && error && (
          <p className="search-message">
            <span className="search-error" role="alert">{error}</span>
          </p>
        )}

        {!loading && !error && !result && (
          <p className="search-message">Vyber sport a zadej lokalitu.</p>
        )}

        {!loading && !error && result && result.total > 0 && (
          <>
            <ResultsToolbar
              total={result.total}
              sort={sort}
              onSortChange={setSort}
            />

            <ul className="search-results">
              {result.itemList.map(item => (
                <SportsGroundResultCard key={item.id} item={item} date={datum} />
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}

export default function SearchResults() {
  return (
    <CurrentUserProvider>
      <SearchProvider>
        <SearchResultsContent />
      </SearchProvider>
    </CurrentUserProvider>
  );
}