// The schema is shared by JSON decoding and the TypeScript model. Each decoder
// either returns a checked value or identifies the field that failed.
type Decoder<T> = (value: unknown, path: string) => T;

function invalid(path: string, expected: string): never {
  throw new Error(`${path}: expected ${expected}`);
}

function text(value: unknown, path: string): string {
  if (typeof value !== 'string' || !value.trim()) invalid(path, 'nonempty text');
  return value;
}

function positive(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1) invalid(path, 'positive integer');
  return value;
}

function choices<const T extends string>(...options: T[]): Decoder<T> {
  return (value, path) => options.find(option => option === value) ?? invalid(path, options.join(' | '));
}

function nullable<T>(read: Decoder<T>): Decoder<T | null> {
  return (value, path) => value === null ? null : read(value, path);
}

function list<T>(read: Decoder<T>): Decoder<T[]> {
  return (value, path) => {
    if (!Array.isArray(value)) invalid(path, 'array');
    return Array.from(value, (item, i) => read(item, `${path}[${i}]`));
  };
}

function object<T>(fields: { [K in keyof T]: Decoder<T[K]> }): Decoder<T> {
  return (value, path) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(path, 'object');
    const input = value as Record<string, unknown>;
    for (const key of Object.keys(input)) {
      if (!Object.hasOwn(fields, key)) invalid(`${path}.${key}`, 'known field');
    }
    const result = {} as T;
    for (const key in fields) result[key] = fields[key](input[key], `${path}.${key}`);
    return result;
  };
}

function gameId<P extends 'c' | 't'>(prefix: P): Decoder<`${P}-${number}`> {
  return (value, path) => {
    const id = text(value, path);
    const n = Number(id.slice(2));
    if (!Number.isSafeInteger(n) || n < 1 || id !== `${prefix}-${n}`) invalid(path, `${prefix}-<positive integer>`);
    return id as `${P}-${number}`;
  };
}

const countryId = gameId('c');
const territoryId = gameId('t');
export type CountryId = ReturnType<typeof countryId>;
export type TerritoryId = ReturnType<typeof territoryId>;

const country = object({
  id: countryId, sourceRef: nullable(text), baseName: text, currentName: text,
  color: (v, p) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : invalid(p, 'RGB hex color'),
  flagRef: nullable(text), status: choices('active', 'extinct'),
  participation: choices('undecided', 'eligible', 'ineligible'),
  politicalClass: text, recognitionNote: text,
  codes: object({ iso2: nullable(text), iso3: nullable(text), m49: nullable(text) }),
  predecessors: list(countryId), successors: list(countryId),
  identity: object({ foundingName: text, selectedName: nullable(text), selectedFlagRef: nullable(text) }),
});

const territory = object({
  id: territoryId, geometryId: text, unitCode: text, name: text, territoryType: text,
  mappingClass: choices('general', 'overseas', 'exception'),
  ownerId: nullable(countryId), controllerId: nullable(countryId), claimantIds: list(countryId),
  displayPolicy: choices('owner', 'representative', 'neutral'), displayCountryId: nullable(countryId),
  ownershipStatus: choices('assigned', 'disputed', 'mixed', 'unresolved', 'special'),
  controlStatus: choices('assigned', 'unresolved', 'special'), protection: nullable(choices('antarctic-treaty')),
  constitution: nullable(object({
    kind: choices('overseas', 'integrated-overseas', 'autonomy', 'crown-dependency', 'kingdom-country', 'free-association'),
    relatedCountryId: countryId, localAdministration: nullable(text),
  })),
  parentTerritoryId: nullable(territoryId), note: nullable(text), sourceKeys: list(text),
});

export const decodeWorld = object({
  schemaVersion: positive, mapVersion: object({ source: text, geometrySha256: text }),
  countries: list(country), territories: list(territory),
  nextCountryId: positive, nextTerritoryId: positive,
  issuedCountryIds: list(countryId), issuedTerritoryIds: list(territoryId),
});

export type Country = ReturnType<typeof country>;
export type Territory = ReturnType<typeof territory>;
export type WorldState = ReturnType<typeof decodeWorld>;
