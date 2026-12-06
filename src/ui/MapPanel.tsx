import type { WorldState } from '../world/schema';
import { useEffect, useState } from 'react';
import { loadWorld } from '../map/loadWorld';
import type { ProjectedUnit } from '../map/projection';
import { WorldMap } from '../map/WorldMap';

export function MapPanel({ world }: { world: WorldState }) {
  const [units, setUnits] = useState<ProjectedUnit[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let mounted = true;
    loadWorld().then(result => {
      if (mounted) setUnits(result);
    }).catch((error: unknown) => {
      if (mounted) {
        console.error(error);
        setFailed(true);
      }
    });
    return () => { mounted = false; };
  }, []);

  return (
    <figure className="atlas">
      <figcaption className="atlas-heading">
        <h2>세계 지도</h2>
        <span>1:50m · 정거원통도법</span>
      </figcaption>
      <div className="map-sheet">
        {units ? <WorldMap units={units} world={world} /> :
          <p role="status">{failed ? '지도 로딩에 실패했습니다. 페이지를 새로고침해 주세요.' : '지도를 불러오는 중…'}</p>}
      </div>
      <div className="atlas-source">
        <span>Admin 0 Map Units · 실효 지배 기준</span>
        <a href="https://www.naturalearthdata.com/downloads/50m-cultural-vectors/">Natural Earth 5.1.1</a>
      </div>
    </figure>
  );
}
