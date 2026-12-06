import { useEffect, useMemo, useState } from 'react';
import type { CountryId, WorldState } from '../world/schema';
import { loadWorld } from '../map/loadWorld';
import type { ProjectedUnit } from '../map/projection';
import { WorldMap } from '../map/WorldMap';
import { countryOnly, displayedCountry, emptySelection, selectTerritory, type Selection } from '../map/selection';
import { useMapCamera } from '../map/useMapCamera';
import { CountrySearch } from './CountrySearch';
import { SelectionPanel, type PanelMode } from './SelectionPanel';

interface AtlasProps { world: WorldState; units: ProjectedUnit[] }
function InteractiveAtlas({ world, units }: AtlasProps) {
  const [selection, setSelection] = useState(emptySelection);
  const [mode, setMode] = useState<PanelMode>('closed');
  const byGeometry = useMemo(() => new Map(world.territories.map(t => [t.geometryId, t])), [world]);
  function choose(next: Selection) {
    setSelection(next);
    setMode(next.selectedCountryId || next.selectedTerritoryId ? 'open' : 'closed');
  }
  const { camera, svgRef, screenScale, zoom, reset } = useMapCamera((target, point) => {
    const layers = document.elementsFromPoint(point.x, point.y);
    const land = layers.find(el => el.hasAttribute('data-unit'));
    const territory = byGeometry.get(land?.getAttribute('data-unit') ?? '');
    if (target.closest('[data-marker]')) {
      // Prefer the nearest anchor when hit areas overlap. Preserve a direct tap on
      // neighbouring land outside the visible marker's central five CSS pixels.
      const markers = new Set(layers.map(el => el.closest('[data-marker]')).filter(el => el !== null));
      const hits = [...markers].map(el => {
        const rect = el.getBoundingClientRect();
        return { el, distance: Math.hypot(point.x - rect.x - rect.width / 2, point.y - rect.y - rect.height / 2) };
      }).sort((a, b) => a.distance - b.distance);
      const hit = hits[0];
      const markerId = hit?.el.getAttribute('data-marker') as CountryId | null;
      if (hit && markerId && (!territory || displayedCountry(territory) === markerId || hit.distance <= 5)) {
        const associated = byGeometry.get(hit.el.getAttribute('data-geometry') ?? '');
        choose(associated && displayedCountry(associated) === markerId ? selectTerritory(associated) : countryOnly(markerId));
        return;
      }
    }
    choose(territory ? selectTerritory(territory) : emptySelection);
  });
  const selected = !!(selection.selectedCountryId || selection.selectedTerritoryId);
  return <>
    <div className="atlas-heading"><h2>세계 지도</h2><CountrySearch countries={world.countries} select={id => choose(countryOnly(id))} /></div>
    <div className={'atlas-body panel-' + mode}>
      <div className="map-sheet">
        <WorldMap units={units} world={world} selection={selection} camera={camera} screenScale={screenScale} svgRef={svgRef} />
        <div className="camera-controls" aria-label="지도 배율">
          <button type="button" aria-label="축소" disabled={camera.k <= 1} onClick={() => zoom(1 / 1.5)}>−</button>
          <output aria-label="현재 배율">{Number(camera.k.toFixed(1))}×</output>
          <button type="button" aria-label="확대" disabled={camera.k >= 8} onClick={() => zoom(1.5)}>+</button>
          <button type="button" onClick={reset}>전체 보기</button>
        </div>
        {selected && mode === 'closed' && <button className="reopen" type="button" onClick={() => setMode('open')}>선택 정보 열기</button>}
      </div>
      <SelectionPanel world={world} selection={selection} mode={mode} setMode={setMode} clear={() => choose(emptySelection)} />
    </div>
  </>;
}

export function MapPanel({ world }: { world: WorldState }) {
  const [units, setUnits] = useState<ProjectedUnit[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let mounted = true;
    loadWorld().then(result => { if (mounted) setUnits(result); }).catch((error: unknown) => {
      if (mounted) { console.error(error); setFailed(true); }
    });
    return () => { mounted = false; };
  }, []);

  return <section className="atlas" aria-label="세계 지도">
    {units ? <InteractiveAtlas units={units} world={world} /> :
      <p role="status">{failed ? '지도 로딩에 실패했습니다. 페이지를 새로고침해 주세요.' : '지도를 불러오는 중…'}</p>}
    <footer className="atlas-source"><span>1:50m · 정거원통도법</span>
      <a href="https://www.naturalearthdata.com/downloads/50m-cultural-vectors/">Natural Earth 5.1.1</a>
      <a href="https://www.naturalearthdata.com/about/terms-of-use/">이용 조건</a></footer>
  </section>;
}
