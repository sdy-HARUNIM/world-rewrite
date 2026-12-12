export type Speed = 1 | 5 | 10 | 30;

export interface PlaybackSample {
  elapsedMs: number;
  ticks: number;
  frameLossMs: number;
  backlogLossMs: number;
  resetLossMs: number;
  gapLossMs: number;
  gapStops: number;
}

// One accumulator per speed, including separate runs at the same speed.
export class PlaybackStatistics {
  private totals = new Map<Speed, PlaybackSample>();

  reset() {
    this.totals.clear();
  }

  forSpeed(speed: Speed) {
    let sample = this.totals.get(speed);
    if (!sample) {
      sample = { elapsedMs: 0, ticks: 0, frameLossMs: 0, backlogLossMs: 0, resetLossMs: 0, gapLossMs: 0, gapStops: 0 };
      this.totals.set(speed, sample);
    }
    return sample;
  }

  snapshot() {
    return Array.from(this.totals, ([speed, sample]) => {
      const daysPerSecond = sample.elapsedMs > 0 ? sample.ticks * 1000 / sample.elapsedMs : null;
      const attainment = daysPerSecond === null ? null : daysPerSecond / speed * 100;
      const discardedMs = sample.frameLossMs + sample.backlogLossMs + sample.resetLossMs + sample.gapLossMs;
      return { ...sample, speed, daysPerSecond, attainment, discardedMs };
    });
  }
}
