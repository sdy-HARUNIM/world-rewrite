import { lastDate } from '../simulation/calendar';
import { advanceTick } from '../simulation/engine';
import { restoreSimulation, type SimulationState } from '../simulation/state';
import type { MapDiagnostics } from '../map/diagnostics';
import type { Speed } from './statistics';

const MAX_TICKS = 4;
const BUDGET_MS = 4;
const FRAME_CAP_MS = 250;
const BACKLOG_MS = 1000;
const STOP_GAP_MS = 1000;
const DAY_MS = 1000;
const ROUNDING_TOLERANCE_MS = 1e-7;
const nowMs = () => performance.now();

type StopReason = 'background' | 'gap' | 'end' | 'error' | null;

interface PlaybackState {
  simulation: SimulationState;
  playing: boolean;
  speed: Speed;
  reason: StopReason;
}

function paused(simulation: SimulationState): PlaybackState {
  return { simulation, playing: false, speed: 1, reason: simulation.currentDate === lastDate ? 'end' : null };
}

export class Playback {
  private current: PlaybackState;
  private frameId?: number;
  private generation = 0;
  private previous?: number;
  // Scaled milliseconds keep one day exactly 1000 units even at 30×.
  private pending = 0;
  private notify?: () => void;

  constructor(initial: SimulationState, private readonly diagnostics?: MapDiagnostics) {
    this.current = paused(initial);
  }

  snapshot = () => this.current;

  // The app owns one subscription. React also tears it down during StrictMode checks.
  subscribe = (notify: () => void) => {
    this.notify = notify;
    const suspend = () => this.pause('background');
    const visibility = () => { if (document.hidden) suspend(); };
    document.addEventListener('visibilitychange', visibility);
    window.addEventListener('pagehide', suspend);
    window.addEventListener('pageshow', suspend);
    return () => {
      document.removeEventListener('visibilitychange', visibility);
      window.removeEventListener('pagehide', suspend);
      window.removeEventListener('pageshow', suspend);
      this.notify = undefined;
      this.pause();
    };
  };

  private update(next: PlaybackState) {
    this.current = next;
    this.notify?.();
  }

  private resetTiming() {
    this.generation++;
    if (this.frameId !== undefined) cancelAnimationFrame(this.frameId);
    this.frameId = undefined;
    this.previous = undefined;
    if (this.pending && this.diagnostics?.active) {
      const { speed } = this.current;
      this.diagnostics.playback.forSpeed(speed).resetLossMs += this.pending / speed;
    }
    this.pending = 0;
  }

  play() {
    if (this.current.playing || this.current.simulation.currentDate === lastDate || document.hidden) return;
    this.resetTiming();
    this.update({ ...this.current, playing: true, reason: null });
    this.schedule();
  }

  pause(reason: StopReason = null) {
    if (!this.current.playing) return;
    this.resetTiming();
    this.update({ ...this.current, playing: false, reason });
  }

  setSpeed(speed: Speed) {
    if (speed !== 1 && speed !== 5 && speed !== 10 && !(speed === 30 && this.diagnostics)) {
      throw new RangeError('Unsupported playback speed');
    }
    if (speed === this.current.speed) return;
    this.resetTiming();
    this.update({ ...this.current, speed });
    if (this.current.playing) this.schedule();
  }

  restore(json: string) {
    const restored = restoreSimulation(json);
    this.resetTiming();
    this.update(paused(restored));
  }

  private schedule() {
    const generation = this.generation;
    this.frameId = requestAnimationFrame(now => {
      if (generation !== this.generation || !this.current.playing) return;
      this.frameId = undefined;
      if (document.hidden) return this.pause('background');
      if (!Number.isFinite(now) || now < 0 || (this.previous !== undefined && now < this.previous)) {
        return this.pause('gap');
      }
      const elapsed = this.previous === undefined ? 0 : now - this.previous;
      this.previous = now;
      this.processFrame(elapsed);
      if (generation === this.generation && this.current.playing) this.schedule();
    });
  }

  private processFrame(elapsed: number) {
    const { speed } = this.current;
    const sample = this.diagnostics?.active ? this.diagnostics.playback.forSpeed(speed) : undefined;
    if (sample) sample.elapsedMs += elapsed;
    if (elapsed >= STOP_GAP_MS) {
      if (sample) {
        sample.gapStops++;
        sample.gapLossMs += elapsed;
      }
      return this.pause('gap');
    }

    const accepted = Math.min(elapsed, FRAME_CAP_MS);
    const total = this.pending + accepted * speed;
    this.pending = Math.min(total, BACKLOG_MS * speed);
    if (sample) {
      sample.frameLossMs += elapsed - accepted;
      sample.backlogLossMs += (total - this.pending) / speed;
    }
    if (this.pending + ROUNDING_TOLERANCE_MS < DAY_MS) return;

    let { simulation } = this.current;
    let reason: StopReason = null;
    const started = performance.now();
    for (let i = 0; i < MAX_TICKS && this.pending + ROUNDING_TOLERANCE_MS >= DAY_MS; i++) {
      if (i > 0 && performance.now() - started >= BUDGET_MS) break;
      try {
        const tickStart = sample ? nowMs() : 0;
        const result = advanceTick(simulation, sample ? nowMs : undefined);
        simulation = result.state;
        if (sample && this.diagnostics) {
          // Stop the clock before collecting either summary. Battles also occur on non-weekly days.
          const tickMs = nowMs() - tickStart;
          if (result.weekly) {
            this.diagnostics.recordWeek(simulation.ai.records, simulation.tickCount, result.weekly,
              result.weekly.aiMs, tickMs, result.cycles.monthly);
          }
          if (result.warMetrics) {
            this.diagnostics.recordWar(simulation.war, result.warMetrics, tickMs,
              result.cycles.monthly && result.cycles.weekly);
          }
        }
      } catch {
        reason = 'error';
        break;
      }
      this.pending = Math.max(0, this.pending - DAY_MS);
      if (sample) sample.ticks++;
      if (simulation.currentDate === lastDate) {
        reason = 'end';
        break;
      }
    }
    if (reason) this.resetTiming();
    this.update({ simulation, speed, playing: reason === null, reason });
  }
}
