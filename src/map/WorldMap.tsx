import { gridPath, height, width, type ProjectedUnit } from './projection';

export function WorldMap({ units }: { units: ProjectedUnit[] }) {
  return (
    <svg className="world-map" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid meet"
      role="img" aria-labelledby="map-title map-description">
      <title id="map-title">전 세계 지리 구획</title>
      <desc id="map-description">남극을 포함한 세계의 육지와 바다. 색상은 Natural Earth의 지리 구획을 구분합니다.</desc>
      <path className="map-grid" d={gridPath} />
      <g className="map-land" fillRule="evenodd" strokeLinejoin="round">
        {units.map(({ id, d, fill }) => (
          <path key={id} data-unit={id} d={d} fill={fill} vectorEffect="non-scaling-stroke" />
        ))}
      </g>
    </svg>
  );
}
