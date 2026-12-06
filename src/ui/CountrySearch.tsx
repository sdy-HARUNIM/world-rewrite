import { useEffect, useMemo, useRef, useState } from 'react';
import { searchCountries } from '../map/selection';
import type { Country, CountryId } from '../world/schema';

export function CountrySearch({ countries, select }: { countries: Country[]; select: (id: CountryId) => void }) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    function leave(event: Event) {
      if (event.target instanceof Node && !container.current?.contains(event.target)) setOpen(false);
    }
    document.addEventListener('pointerdown', leave);
    document.addEventListener('focusin', leave);
    return () => {
      document.removeEventListener('pointerdown', leave);
      document.removeEventListener('focusin', leave);
    };
  }, [open]);
  const results = useMemo(() => searchCountries(countries, query), [countries, query]);
  function choose(id: CountryId) {
    select(id);
    setQuery('');
    setOpen(false);
    field.current?.blur();
  }
  return <div ref={container} className="search" onKeyDown={e => {
    if (e.key === 'Escape') { field.current?.focus(); setOpen(false); }
  }}>
    <label className="search-field"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.6"><circle cx="10" cy="10" r="6" /><path d="m15 15 5 5" /></svg>
      <input type="search" ref={field} aria-label="국가 검색" placeholder="국가 검색" value={query}
        autoComplete="off" onFocus={() => setOpen(true)} onClick={() => setOpen(true)}
        onChange={e => { setQuery(e.target.value); setOpen(true); }}
        onKeyDown={e => { if (!e.nativeEvent.isComposing && e.key === 'Enter' && open && results[0]) choose(results[0].id); }} />
    </label>
    {open && <div className="search-results" aria-label="국가 검색 결과">
      {results.length ? results.map(c => <button key={c.id} type="button" onClick={() => choose(c.id)}>
        <strong>{c.currentName}</strong><small>{c.baseName}</small></button>) : <p role="status">검색 결과가 없습니다.</p>}
    </div>}
  </div>;
}
