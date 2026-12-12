import type { Playback } from '../time/playback';

const messages = {
  background: '화면 전환으로 자동 정지했습니다.',
  gap: '프레임 지연으로 자동 정지했습니다.',
  end: '마지막 날짜에 도달했습니다.',
  error: '날짜 진행 중 오류가 발생해 정지했습니다.',
};

interface Props {
  controller: Playback;
  state: ReturnType<Playback['snapshot']>;
  diagnostics: boolean;
}

export function TimeControls({ controller, state, diagnostics }: Props) {
  const { simulation, speed, playing, reason } = state;
  const speeds = diagnostics ? [1, 5, 10, 30] as const : [1, 5, 10] as const;
  return <section className="time-controls" aria-label="게임 시간">
    <div className="clock">
      <time dateTime={simulation.currentDate}>{simulation.currentDate}</time>
      <span className={playing ? 'running' : ''}>{playing ? '재생 중' : '일시정지'} · {speed}×</span>
    </div>
    <div className="playback-buttons">
      <button className="play-toggle" type="button" aria-label={playing ? '일시정지' : '재생'}
        disabled={reason === 'end'} onClick={() => playing ? controller.pause() : controller.play()}>
        <span aria-hidden="true" className={playing ? 'pause-icon' : 'play-icon'} />
      </button>
      <div className="speed-buttons" role="group" aria-label="시간 배속">
        {speeds.map(rate => <button key={rate} type="button" aria-pressed={speed === rate}
          onClick={() => controller.setSpeed(rate)}>{rate}×</button>)}
      </div>
    </div>
    {reason && <p role="status">{messages[reason]}</p>}
  </section>;
}
