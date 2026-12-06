import type { WorldState } from '../world/schema';
import { territoryColors } from './colors';
import { gridPath, height, width, type ProjectedUnit } from './projection';

export function WorldMap({ units, world }: { units: ProjectedUnit[]; world: WorldState }) {
  const fills = territoryColors(world);
  return (
    <svg className="world-map" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet"
      role="img" aria-labelledby="map-title map-description">
      <title id="map-title">전 세계 지리 구획</title>
      <desc id="map-description">남극을 포함한 세계의 육지와 바다. 일반 영토는 현재 소유국 색상으로 표시합니다. 일부 혼합·분쟁 지역은 대표 국가 색상이나 중립색으로 표시하며 법적 귀속은 별도로 기록합니다.</desc>
      <path className="map-grid" d={gridPath} />
      <g className="map-land" fillRule="evenodd" strokeLinejoin="round">
        {units.map(({ id, d }) => {
          const fill = fills.get(id);
          if (!fill) throw new Error(`Missing territory for ${id}`);
          return <path key={id} data-unit={id} d={d} fill={fill} vectorEffect="non-scaling-stroke" />;
        })}
      </g>
    </svg>
  );
}
