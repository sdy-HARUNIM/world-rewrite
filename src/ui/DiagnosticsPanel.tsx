import { useEffect, useRef, useState } from 'react';
import { version } from '../../package.json';
import { FRAME_LIMIT, INPUT_GAP_MS, LONG_FRAME_MS, MapDiagnostics, SELECTION_LIMIT } from '../map/diagnostics';
import type { LoadTiming } from '../map/loadWorld';

const copyFailure = '자동 복사에 실패했습니다. 아래 결과를 선택해 복사하세요.';
const ms = (value: number | null) => value === null ? '미측정' : value.toFixed(1) + ' ms';

function loadLine(load?: LoadTiming) {
  if (!load) return '미측정';
  const source = load.source === 'cache' ? '준비된 경로 재사용' : 'fetch (브라우저 HTTP 캐시 사용 가능)';
  return `${source}, ${load.succeeded ? '성공' : '실패'} / 요청~JSON ${ms(load.fetchMs)} / 검증·경로 ${ms(load.prepareMs)}`;
}

function playbackLines(diagnostics: MapDiagnostics) {
  const samples = diagnostics.playback.snapshot();
  if (!samples.length) return ['시간 진행 미측정'];
  return samples.map(sample => {
    const { speed, elapsedMs, ticks, daysPerSecond, attainment, gapStops, discardedMs } = sample;
    const rate = daysPerSecond === null || attainment === null ? '미측정'
      : `${daysPerSecond.toFixed(2)}일/초 · 달성률 ${attainment.toFixed(1)}%`;
    return [
      `시간 진행 ${speed}× / 실제 ${(elapsedMs / 1000).toFixed(3)}초 / ${ticks}틱 / ${rate}`,
      `간격 자동 정지 ${gapStops}회 / 폐기 ${ms(discardedMs)}`,
      `  프레임 상한 ${ms(sample.frameLossMs)}, 대기 상한 ${ms(sample.backlogLossMs)}, 초기화 ${ms(sample.resetLossMs)}, 지연 ${ms(sample.gapLossMs)}`,
    ].join('\n');
  });
}

function duration(stats: { median: number; p95: number; max: number; count: number } | null) {
  return stats
    ? `중앙값 ${ms(stats.median)} / P95 ${ms(stats.p95)} / 최대 ${ms(stats.max)} / ${stats.count}회`
    : '미측정';
}

function weeklyLines(diagnostics: MapDiagnostics) {
  const week = diagnostics.weeklySnapshot();
  if (!week) return [];
  const { goals, intents, choices, ai, total, combined } = week;
  return [
    `주간 AI · ${week.tick}틱 평가 ${week.evaluated}개국 / 제외 ${week.excluded}개국`,
    `목표 · 생존 ${goals.survival} / 발전 ${goals.development} / 방어 ${goals.defense} / 확장 ${goals.expansion}`,
    `활성 의도 · 발전 ${intents.develop} / 방어 준비 ${intents.prepareDefense} / 안정화 ${intents.stabilize} / 확장 탐색 ${intents.exploreExpansion}`,
    `신규 선택 · 현상 유지 ${choices.hold} / 발전 ${choices.develop} / 방어 준비 ${choices.prepareDefense} / 안정화 ${choices.stabilize} / 확장 탐색 ${choices.exploreExpansion}`,
    `기존 의도 유지 ${week.retained}개국 / 신규 선택 보류 ${week.waiting}개국`,
    `AI 측정 누계 · 복수 후보 추첨 ${week.multiple}회 / 전역 난수 소비 ${week.draws}회`,
    'AI 처리 ' + duration(ai), '주간 전체 틱 ' + duration(total), '월별 성장 동시 틱 ' + duration(combined),
    ...(week.limited ? ['주간 처리시간 표본 한도 도달, 이후에는 국가 수와 추첨·난수 누계만 갱신'] : []),
  ];
}

function warLines(diagnostics: MapDiagnostics) {
  const s = diagnostics.warSnapshot();
  if (!s) return [];
  return [
    `전쟁 모드 ${s.mode}${s.reason ? ' · ' + s.reason : ''} / 진행 중 ${s.active} / 평화 처리 대기 ${s.awaitingPeace}`,
    `신규 전쟁 검토 ${s.reviews}회 / 추첨 ${s.attempts}회 / 제안 ${s.proposals}건 / 채택 ${s.accepted}건 / 탈락 ${s.rejected}건`,
    `전투 ${s.battles}회 / 점령 ${s.captures}회 / 재탈환 ${s.recaptures}회 / 전쟁 난수 소비 ${s.draws}회`,
    '전쟁 처리 ' + duration(s.war), '전투 처리 ' + duration(s.battle),
    '전체 틱 ' + duration(s.total), '월 성장·AI·전투 동시 틱 ' + duration(s.combined),
    ...(s.limited ? [`처음 ${FRAME_LIMIT}틱의 처리시간만 집계하며 이후에는 건수만 갱신합니다.`] : []),
  ];
}

function report(diagnostics: MapDiagnostics, firstDisplayMs: number | null) {
  const { frame, selection, fps, durationMs, longFrames, limited } = diagnostics.snapshot();
  const orientation = matchMedia('(orientation: landscape)').matches ? '가로' : '세로';
  const retry = diagnostics.latestRetry;
  return [
    `WORLD : REWRITE V${version} DEV`,
    `빌드 커밋 ${import.meta.env.VITE_BUILD_SHA || '미확인 (직접 기록 가능)'}`,
    `측정 시작 ${diagnostics.started ?? '미측정'} / 결과 확인 ${new Date().toISOString()}`,
    `뷰포트 ${innerWidth} × ${innerHeight} CSS px (${orientation})`,
    `지도 조작 ${fps === null ? '미측정 (0개 표본)' :
      `${fps.toFixed(1)} FPS / 간격 P95 ${ms(frame!.p95)} / 긴 프레임 ${longFrames}회 / ${frame!.count}개 / 유효 시간 ${(durationMs / 1000).toFixed(2)} s`}`,
    `선택 반응 ${selection === null ? '미측정 (0개 표본)' :
      `중앙값 ${ms(selection.median)} / P95 ${ms(selection.p95)} / 최대 ${ms(selection.max)} / ${selection.count}개`}`,
    ...playbackLines(diagnostics),
    ...weeklyLines(diagnostics),
    ...warLines(diagnostics),
    `최초 로딩 ${loadLine(diagnostics.initialLoad)}`,
    `최근 재시도 ${retry ? `#${retry.attempt} ${loadLine(retry)}` : '미측정'}`,
    `탐색 시작~지도 DOM 반영 후 첫 프레임 ${ms(firstDisplayMs)}`,
    `표본 한도 프레임 ${FRAME_LIMIT}개, 선택 ${SELECTION_LIMIT}개${limited ? ' (한도 도달, 이후 표본 제외)' : ''}`,
    '',
    `FPS는 드래그·핀치 중 카메라 rAF 간격 수 ÷ 합계 시간입니다. 입력 간격 ${INPUT_GAP_MS} ms 초과, 포인터 구간 종료 및 백그라운드에서 기준을 끊습니다. 긴 프레임은 ${LONG_FRAME_MS} ms 초과입니다. P95는 순위 올림을 사용합니다.`,
    '시간 진행은 배속별 완료 틱 ÷ 상한 적용 전 재생 프레임 간격 합계(초)입니다. 달성률은 초당 일수 ÷ 배속 × 100입니다.',
    '선택은 지도·검색의 새 국가/영토 확정부터 강조·정보창 DOM 반영 이후 rAF까지입니다. 국기 로딩은 제외합니다.',
    'fetch 시작부터 JSON 파싱 완료까지와, 이후 지형 검증부터 SVG 경로 준비 완료까지를 각각 측정합니다.',
    '브라우저 타이밍 추정치입니다. 물리적 화면 출력의 FPS나 지연 시간은 별도 계측이 필요합니다.',
  ].join('\n');
}

export function DiagnosticsPanel({ diagnostics, firstDisplayMs }: { diagnostics: MapDiagnostics; firstDisplayMs: number | null }) {
  const [measuring, setMeasuring] = useState(false);
  const [result, setResult] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const resultField = useRef<HTMLTextAreaElement>(null);
  const copyVersion = useRef(0);

  useEffect(() => {
    function visibility() { if (document.hidden) diagnostics.interrupt(); }
    document.addEventListener('visibilitychange', visibility);
    const hide = () => diagnostics.interrupt();
    window.addEventListener('pagehide', hide);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', hide);
      diagnostics.stop();
      copyVersion.current++;
    };
  }, [diagnostics]);

  function start() {
    copyVersion.current++;
    diagnostics.start();
    setMeasuring(true);
    setResult('');
    setCopyStatus('');
  }

  function finish(reset: boolean) {
    copyVersion.current++;
    if (reset) diagnostics.reset();
    else diagnostics.stop();
    setMeasuring(false);
    setResult(report(diagnostics, firstDisplayMs));
    setCopyStatus('');
  }

  async function copy() {
    const text = report(diagnostics, firstDisplayMs);
    const operation = ++copyVersion.current;
    setResult(text);
    setCopyStatus('');
    try {
      await navigator.clipboard.writeText(text);
      if (operation === copyVersion.current) setCopyStatus('복사했습니다.');
    } catch {
      if (operation !== copyVersion.current) return;
      resultField.current?.focus();
      resultField.current?.select();
      setCopyStatus(copyFailure);
    }
  }

  return <details className="diagnostics">
    <summary>성능 진단 · {measuring ? '측정 중' : diagnostics.started ? '측정 종료' : '측정 대기'}</summary>
    <div className="diagnostics-body">
      <div className="diagnostics-actions">
        <button type="button" disabled={measuring} onClick={start}>측정 시작</button>
        <button type="button" disabled={!measuring} onClick={() => finish(false)}>측정 종료</button>
        <button type="button" onClick={() => finish(true)}>초기화</button>
        <button type="button" disabled={measuring} onClick={() => void copy()}>결과 복사</button>
      </div>
      <p className="diagnostics-status" role="status" data-placeholder={copyFailure}>
        <span>{copyStatus}</span>
      </p>
      <textarea ref={resultField} readOnly aria-label="진단 결과"
        style={{ visibility: measuring ? 'hidden' : 'visible' }}
        value={measuring ? '' : result || report(diagnostics, firstDisplayMs)} />
    </div>
  </details>;
}
