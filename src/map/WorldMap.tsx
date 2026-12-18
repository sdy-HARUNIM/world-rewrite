import { memo, useContext, useId, useMemo, type Ref } from 'react';
import { WarContext } from '../app/WarContext';
import type { WorldState } from '../world/schema';
import anchors from '../data/map/markers.json';
import { territoryColors } from './colors';
import { home, transform, type Camera } from './camera';
import { displayedCountry, emptySelection, type Selection } from './selection';
import { gridPath, height, projectLocation, width, type ProjectedUnit } from './projection';

interface MapData { units: ProjectedUnit[]; world: WorldState }
// Control changes only affect the hatch layer. Preserve land and selection paths
// unless their geometry, displayed country or palette actually changed.
function sameLand(previous: MapData, next: MapData) {
  if (previous.units !== next.units) return false;
  const a = previous.world, b = next.world;
  return a === b || (a.countries === b.countries && a.territories.length === b.territories.length &&
    a.territories.every((t, i) => {
      const other = b.territories[i]!;
      return t === other || (t.id === other.id && t.geometryId === other.geometryId &&
        displayedCountry(t) === displayedCountry(other));
    }));
}

const Land = memo(function Land({ units, world }: MapData) {
  const fills = territoryColors(world);
  return <g className="map-land" fillRule="evenodd" strokeLinejoin="round">
    {units.map(({ id, d }) => {
      const fill = fills.get(id);
      if (!fill) throw new Error('Missing territory for ' + id);
      return <path key={id} data-unit={id} d={d} fill={fill} vectorEffect="non-scaling-stroke" />;
    })}
  </g>;
}, sameLand);

type Paths = ReadonlyMap<string, string>;

const Occupations = memo(function Occupations({ world, paths, scale }: {
  world: WorldState; paths: Paths; scale: number;
}) {
  const war = useContext(WarContext);
  const prefix = useId();
  const occupations = war?.mode === 'enabled' ? war.wars.flatMap(record => record.occupations) : [];
  if (!occupations.length) return null;
  const controllers = new Set(occupations.map(o => o.controllerId));
  const geometry = new Map(world.territories.map(t => [t.id, t.geometryId]));
  return <g className="map-occupations" pointerEvents="none" fillRule="evenodd">
    <defs>{world.countries.filter(c => controllers.has(c.id)).map(c =>
      <pattern key={c.id} id={prefix + c.id} patternUnits="userSpaceOnUse" width="6" height="6"
        patternTransform={`rotate(45) scale(${1 / scale})`}>
        <rect x="1" width="3" height="6" fill={c.color} />
      </pattern>)}</defs>
    {occupations.map(({ territoryId, controllerId }) =>
      <path key={territoryId} data-occupation={territoryId} data-controller={controllerId}
        d={paths.get(geometry.get(territoryId)!)} fill={`url(#${prefix}${controllerId})`} />)}
  </g>;
});

const Highlights = memo(function Highlights({ paths, world, selection }: {
  paths: Paths; world: WorldState; selection: Selection;
}) {
  const selected = world.territories.find(t => t.id === selection.selectedTerritoryId);
  const related = selection.selectedCountryId === null ? [] : world.territories.filter(t =>
    t !== selected && displayedCountry(t) === selection.selectedCountryId);
  return <g className="highlights" pointerEvents="none" fill="none" strokeLinejoin="round">
    {related.map(t => <path key={t.id} data-highlight="country" d={paths.get(t.geometryId)}
      stroke="white" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />)}
    {selected && <path data-highlight="territory" d={paths.get(selected.geometryId)}
      stroke="#ffd66e" strokeWidth="2" vectorEffect="non-scaling-stroke" />}
  </g>;
});

const markers = anchors.map(a => ({ ...a, position: projectLocation(a.longitude, a.latitude) }));
const Markers = memo(function Markers({ scale }: { scale: number }) {
  return <g className="map-markers">{markers.map(m => <g key={m.countryId}
    data-marker={m.countryId} data-geometry={m.geometryId} transform={'translate(' + m.position.join(' ') + ')'}>
    <circle className="marker-hit" r={11 / scale} fill="transparent" />
    <circle r={2.25 / scale} fill="#23333a" stroke="#f4f2df" strokeWidth="1" vectorEffect="non-scaling-stroke" />
  </g>)}</g>;
});

interface Props extends MapData {
  selection?: Selection; camera?: Camera; screenScale?: number; svgRef?: Ref<SVGSVGElement>;
}

export function WorldMap({ units, world, selection = emptySelection, camera = home, screenScale = 1, svgRef }: Props) {
  const paths = useMemo(() => new Map(units.map(u => [u.id, u.d])), [units]);
  return <svg ref={svgRef} className="world-map" viewBox={'0 0 ' + width + ' ' + height}
    preserveAspectRatio="xMidYMid meet" role="img" aria-labelledby="map-title map-description">
    <title id="map-title">전 세계 지리 구획</title>
    <desc id="map-description">일반 영토는 소유국 색상, 혼합·분쟁 지역은 대표색 또는 중립색입니다. 빗금은 점령국 색상입니다. 흰 선은 선택 국가의 표시 구획, 금색 선은 직접 선택한 영토입니다. 국가 검색으로도 선택할 수 있습니다.</desc>
    <g className="camera-layer" transform={transform(camera)}>
      <path className="map-grid" d={gridPath} />
      <Land units={units} world={world} />
      <Occupations world={world} paths={paths} scale={screenScale * camera.k} />
      <Highlights paths={paths} world={world} selection={selection} />
      <Markers scale={screenScale * camera.k} />
    </g>
  </svg>;
}
