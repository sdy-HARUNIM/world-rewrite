import type { CountryId } from '../../world/schema';
import snapshot from './initial.json';

export const providers = {
  wdi_pop: { label: 'World Bank WDI', kind: '추정', url: 'https://data.worldbank.org/indicator/SP.POP.TOTL' },
  wdi_gdp: { label: 'World Bank WDI', kind: '공표 계열', url: 'https://data.worldbank.org/indicator/NY.GDP.MKTP.CD' },
  wpp_proj: { label: 'UN WPP', kind: '중위 전망', url: 'https://population.un.org/wpp/' },
  un_ama: { label: 'UNdata', kind: '추정', url: 'https://data.un.org/Data.aspx?d=SNAAMA&f=grID%3A101%3BcurrID%3AUSD%3BpcFlag%3A0%3BcrID%3A184%2C232%2C674%2C728%3Byr%3A2024' },
  un_prk: { label: 'UNdata', kind: '추정', url: 'https://data.un.org/Data.aspx?d=SNAAMA&f=grID%3A101%3BcurrID%3AUSD%3BpcFlag%3A0%3BcrID%3A408%3Byr%3A2024' },
  dgbas: { label: 'DGBAS', kind: '개정', url: 'https://eng.dgbas.gov.tw/News_Content.aspx?n=4438&s=236907' },
} as const;

export interface Observation {
  readonly source: keyof typeof providers;
  readonly code: string;
  readonly year: number;
}

export interface StatSeed {
  readonly countryId: CountryId;
  readonly sourceRef: string;
  readonly populationMilli: number | null;
  readonly economyMilli: number | null;
  readonly militaryMilli: number | null;
  readonly populationRatePpt: number;
  readonly economyRatePpt: number;
  readonly population: Observation | null;
  readonly economy: Observation | null;
  readonly populationTrend: 'wdi_pop' | 'wpp_est' | null;
  readonly economyTrend: 'wdi_growth' | 'dgbas' | null;
  readonly modelCaution?: boolean;
}

export const dataVersion = snapshot.dataVersion;
export const initialStats = snapshot.countries as readonly StatSeed[];

// Scope notes describe the provider's statistical area, independently of map ownership.
export const scopeNotes: Readonly<Partial<Record<string, string>>> = {
  CHN: 'WDI는 중국, 홍콩, 마카오를 별도 코드로 구분합니다. 대만 통계도 분리했습니다.',
  COK: '쿡 제도는 뉴질랜드와 별도로 UN 통계 지역 184를 사용합니다.',
  CUB: '2020년 GDP를 사용합니다. 연도와 환율 차이로 국가 간 비교에 한계가 있습니다.',
  CYP: '섬 전체 인구와 정부 관할 경제권의 범위가 다를 수 있습니다. 북키프로스와의 중복 여부는 미확정입니다.',
  DNK: '그린란드와 페로 제도는 별도 경제권으로, 덴마크에 더하지 않았습니다.',
  ERI: 'WDI 인구와 UN의 GDP 추정치를 사용합니다. 국가계정 추정에 불확실성이 있습니다.',
  FRA: '해외 통합지역의 포함 범위는 지표별로 미확정입니다. 해외 영토를 따로 더하지 않았습니다.',
  GBR: '영국 통계에 왕실속령과 해외 영토를 별도로 더하지 않았습니다.',
  GEO: '압하지야와 남오세티야의 포함 여부는 지표별로 미확정입니다.',
  ISR: '팔레스타인 통계와 정착지 및 거주 인구의 집계 범위가 다를 수 있습니다.',
  KOS: 'WDI 경제권 코드 XKX를 사용합니다. 세르비아와 별도 집계하며 세부 범위는 미확정입니다.',
  MAR: '서사하라 포함 여부는 지표별로 미확정입니다. 서사하라 수치를 따로 분리하지 않았습니다.',
  MDA: '트란스니스트리아의 포함 여부는 지표별로 미확정입니다.',
  NCY: '키프로스와 분리 가능한 동일 기준 통계와 재사용 조건을 확인하지 못했습니다.',
  NIU: '니우에는 뉴질랜드와 별도로 UN 통계 지역 570을 사용합니다.',
  NLD: '네덜란드 통계 경제권과 왕국 구성 지역의 범위는 지표별로 다를 수 있습니다.',
  NZL: '자유연합 관계인 쿡 제도와 니우에는 뉴질랜드와 별도로 집계합니다.',
  PRK: 'WDI 인구와 UN 국가계정 GDP를 사용합니다. 공식 발표와 기관 추정의 구분은 불확실합니다.',
  PSE: 'WDI의 서안·가자 경제권 기준입니다. 법적 귀속이나 전체 난민의 인구를 나타내지 않습니다.',
  RUS: '크림과 기타 분쟁 지역의 포함 여부는 지표별로 미확정입니다.',
  SADR: '별도 집계 범위가 확인되지 않아 서사하라 전체 인구를 적용하지 않았습니다.',
  SDN: '수단과 남수단은 별도 경제권입니다. 과거 경계와 집계 범위가 다를 수 있습니다.',
  SML: '소말리아와 중복되지 않는 인구·경제 통계의 범위가 미확정입니다.',
  SOM: '소말릴란드와 인구 범위가 겹칠 수 있고 GDP 포함 여부는 미확정입니다.',
  SRB: 'WDI는 세르비아와 XKX를 구분합니다. UN 국가계정의 1999년 이후 코소보 제외 기준을 WDI에 적용하지 않았습니다.',
  SSD: 'UN 통계 지역 728입니다. 분쟁과 회계연도 차이로 추정에 한계가 있습니다.',
  SYR: '분쟁으로 비교에 한계가 있어 2022년 GDP를 사용합니다.',
  TWN: '인구는 UN 통계 지역 158, 경제는 대만 DGBAS 자료를 사용합니다.',
  TZA: 'WDI에서 본토와 잔지바르의 집계 범위는 미확정입니다. UN 국가계정은 별도로 표기합니다.',
  UKR: 'UN 국가계정은 2010~2024년 크림·세바스토폴 자료가 없습니다. WDI의 포함 범위는 별도 확인이 필요합니다.',
  USA: '미국 통계 경제권에 해외 속령을 별도로 더하지 않았습니다.',
  VAT: '인구는 교황청 통계 지역 336의 전망치입니다. 바티칸 거주 인구의 세부 정의는 미확정입니다.',
  YEM: '분쟁으로 신뢰할 수 있는 2024년 명목 GDP 원자료를 확보하지 못했습니다.',
};
