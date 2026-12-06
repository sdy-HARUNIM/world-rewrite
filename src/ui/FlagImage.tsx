import { useState } from 'react';
import defaults from '../data/flags/defaults.json';
import type { Country } from '../world/schema';

const assets = new Set(Object.values(defaults));
const foundingAssets: Readonly<Record<string, string>> = defaults;
export function flagAsset(country: Pick<Country, 'id' | 'flagRef'>) {
  const ref = country.flagRef ?? foundingAssets[country.id];
  return ref && assets.has(ref) ? ref : 'unavailable';
}

function Image({ asset, name }: { asset: string; name: string }) {
  const [source, setSource] = useState<string | null>(asset);
  if (source === null) return <span className="flag-missing">국기 없음</span>;
  return <img className="flag" src={import.meta.env.BASE_URL + 'flags/' + source + '.svg'}
    alt={source === 'unavailable' ? '국기 자료 없음' : name + ' 국기'}
    onError={() => setSource(source === 'unavailable' ? null : 'unavailable')} />;
}

export function FlagImage({ country }: { country: Country }) {
  const asset = flagAsset(country);
  return <Image key={asset} asset={asset} name={country.currentName} />;
}
