# 국가 초기 통계와 이용 조건

[공개용 데이터](initial.json) `dev008-stat-review-2026-12-12-r2` · 2026-12-12 확인.
입력 ZIP의 SHA-256은 `91f0228113371973af198f0812cb9e5805f67959e530d4ab97e7ad87bf050f22`입니다.
공개 파일에는 202개 국가의 환산값, 성장 계수와 출처 식별 정보만 담았습니다.
원 통계의 선별, 단위 변환, 반올림, 성장 계수와 군사력 추정은 WORLD : REWRITE가 수행했습니다.
제공기관은 이 게임이나 계산 결과를 후원·승인하지 않았으며 가공 결과의 책임은 제작자에게 있습니다.

## 지표와 스냅샷

**The World Bank: World Development Indicators** · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)
및 [World Bank 추가 이용 조건](https://www.worldbank.org/ext/en/legal/terms-conditions/datasets)을 따릅니다.
재배포 및 후속 재허가 시 제공기관의 출처 표시 의무와 약관 링크를 유지하세요.
세 지표의 공식 페이지에 표시된 라이선스를 적용했습니다. 제3자별 별도 제한이 명시되면 그 조건이 우선합니다.
개별 관측치의 원제공자까지 모두 식별할 수는 없습니다. 미러의 별도 라이선스 표시는 적용하지 않았습니다.

| 출처 키와 지표 | 원제공자와 관측 시점 | 미러와 고정 Git blob |
|---|---|---|
| `wdi_pop` [SP.POP.TOTL](https://data.worldbank.org/indicator/SP.POP.TOTL) | UN Population Division, 각국 통계청, Eurostat Demographic Statistics, UN Statistics Division. 2021·2024년 중간 인구 추정 | [population](https://github.com/datasets/population/blob/main/data/population.csv) `32f35b9041c6394e1a3630aa1c895ab98616b690` · 정확한 추출일 미확인 |
| `wdi_gdp` [NY.GDP.MKTP.CD](https://data.worldbank.org/indicator/NY.GDP.MKTP.CD) | 각국 통계청·중앙은행, OECD National Accounts, World Bank staff estimates. 경상 USD | [gdp](https://github.com/datasets/gdp/blob/main/data/gdp.csv) `ea9ff4d7517137357471e74d23d2ceae4548fb86` · 미러 메타데이터 2026-11-11 |
| `wdi_growth` [NY.GDP.MKTP.KD.ZG](https://data.worldbank.org/indicator/NY.GDP.MKTP.KD.ZG) | 같은 국가계정 공급기관. 2022~2024년 실질 GDP 연간 변화율(%) | [WDI export](https://github.com/Brian-W-Li/2026Datathon-countryPowerTracker/blob/main/GDP_growth_data.csv) `362dc73a11d9985dd16a183945fb2b3e93754b88` · 헤더 2026-01-28 |

[Eurostat 이용 조건](https://ec.europa.eu/eurostat/help/copyright-notice)과
[OECD 자료 조건](https://www.oecd.org/en/about/terms-conditions.html)도 확인했습니다.
Eurostat 원표를 직접 재배포하지 않습니다. Eurostat은 가공 결과에 책임을 지지 않습니다.
OECD (2026), National Accounts, 위 WDI 국가계정 지표 경유, 2026-12-12 확인.
OECD 출처 고지 의무도 후속 이용자에게 전달하세요. WDI 전체 원본과의 재대조 및 동일 개정 시점은 보장하지 않습니다.

**United Nations, DESA, Population Division (2024).** [World Population Prospects 2024](https://population.un.org/wpp/).
© United Nations, [CC BY 3.0 IGO](https://creativecommons.org/licenses/by/3.0/igo/) ·
[공식 자료의 이용 조건 표시](https://population.un.org/dataportal/countryProfiles/types/1/topics/1/coreThemes/7/locations/276?classId=reg&palette=Blues&secpalette=alphabet2).
쿡 제도·니우에·대만·교황청 통계 지역에는 2021년 추정과 2024년 중위 전망을 사용했습니다.
천 명을 명으로 환산했습니다. 원본 일괄 파일과의 직접 대조는 미완료입니다.

- `wpp_est` [2021년 추정](https://github.com/datasets/population-growth-estimates-and-projections/blob/main/data/population-estimates.csv) · `907da9b2fd07e4c153b4630f71526018f41bc85e`
- `wpp_proj` [2024년 중위 전망](https://github.com/datasets/population-growth-estimates-and-projections/blob/main/data/population-medium-fertility.csv) · `47ddbbfecffec403bc055b9ab0182a625a37dbbf`

**UNdata, United Nations Statistics Division.** National Accounts Estimates of Main Aggregates,
GDP at current prices, USD, 2024 · [UNdata 출처 표시 조건](https://data.un.org/Host.aspx?Content=UNdataUse).
[쿡 제도·에리트레아·산마리노·남수단](https://data.un.org/Data.aspx?d=SNAAMA&f=grID%3A101%3BcurrID%3AUSD%3BpcFlag%3A0%3BcrID%3A184%2C232%2C674%2C728%3Byr%3A2024)
(`un_ama`)의 공식 DB 행은 백만 달러 단위로 반올림해 대조했고,
[북한](https://data.un.org/Data.aspx?d=SNAAMA&f=grID%3A101%3BcurrID%3AUSD%3BpcFlag%3A0%3BcrID%3A408%3Byr%3A2024)
(`un_prk`)은 달러 단위로 대조했습니다. r2의 정밀도를 유지하며 출판물의 표나 PDF는 재배포하지 않습니다.

**Directorate-General of Budget, Accounting and Statistics (DGBAS), Taiwan (2026).**
[GDP: Preliminary Estimate for 2026Q3, Outlook for 2026-27](https://eng.dgbas.gov.tw/News_Content.aspx?n=4438&s=236907),
[2026-11-27 Table 1-2](https://ws.dgbas.gov.tw/001/Upload/464/relfile/10854/236907/enewstotal11511.pdf#page=5) (`dgbas`).
[기관 공개 방침](https://eng.dgbas.gov.tw/cp.aspx?n=2287&s=1455) ·
[Open Government Data License 1.0](https://data.gov.tw/en/license).
이 자료는 해당 이용 조건과 출처 표시 의무를 준수하면 사용할 수 있습니다.
발표문과 표 텍스트에서 2024년 개정 GDP와 2022~2024년 실질 성장률을 확인했습니다. XML은 직접 대조하지 않았습니다.

## 범위와 재현

`countryId`와 `sourceRef`가 모두 일치해야 연결합니다. 각 지표의 `code`는 공급기관의 통계 지역입니다.
국경·지도 표시와 별도로 집계하며 해외 영토를 합산하지 않습니다. KOS에는 WDI의 XKX를 사용합니다.
[범위 주의사항](initial.ts)의 33개 예외 외에도 국가별 세부 경계가 미확인된 경우가 있습니다.
`modelCaution`은 군사력 추정에 특히 주의할 항목이며 국가별 보정은 없습니다.

- 인구는 199개국입니다. 북키프로스·소말릴란드·사하라 아랍 민주 공화국은 독립된 통계 범위가 미확정입니다.
- 명목 GDP와 군사력은 196개국입니다. 위 3개국과 니우에·바티칸·예멘에 결측이 있습니다.
  쿠바는 2020년, 시리아는 2022년, 나머지 194개는 2024년 GDP입니다.
- `populationTrend`는 2021년 비교 출처, `economyTrend`는 2022~2024년 실질 성장률 출처입니다.
  각각 199·183개국에서 확인했으며 null은 기본 계수 적용을 뜻합니다.

검증된 r2 입력을 저장소 밖에 풀고 `node scripts/prepare-stats.mjs <폴더>`로 재생성합니다.
[환산 코드](../../../scripts/derive-stats.ts)는 원값에서 계산하며 생성기가 202개 초기값과 성장률을 대조합니다.
다른 스냅샷은 별도 권리 검토가 필요합니다. 게임 실행에는 원자료나 외부 요청이 필요하지 않습니다.
