export const DAY_LENGTH = 24000;
export const DEFAULT_DAY_TIME = 1000;
export const WORLD_RULE_DEFAULTS = Object.freeze({ doMobSpawning: true, mobGriefing: true, doDaylightCycle: true,
  randomTickSpeed: 3, naturalRegeneration: true, raining: false });
export const validRandomTickSpeed = value => Number.isInteger(value) && value >= 0 && value <= 12;
export const TIME_PRESETS = Object.freeze({ sunrise: 0, day: 1000, morning: 1000, noon: 6000, midday: 6000,
  sunset: 12000, evening: 12000, night: 13000, midnight: 18000 });

export class WorldClock {
  constructor(dayTime = DEFAULT_DAY_TIME) {
    this.dayTime = Number.isSafeInteger(dayTime) && dayTime >= 0 ? dayTime : DEFAULT_DAY_TIME;
  }
  get phase() { return this.dayTime % DAY_LENGTH; }
  tick() { if (this.dayTime < Number.MAX_SAFE_INTEGER) this.dayTime++; }
  setPhase(phase) {
    const next = this.dayTime - this.phase + phase;
    if (!Number.isInteger(phase) || phase < 0 || phase >= DAY_LENGTH || !Number.isSafeInteger(next)) return false;
    this.dayTime = next;
    return true;
  }
  set(input) {
    const preset = Object.hasOwn(TIME_PRESETS, input);
    let time = preset ? this.dayTime - this.phase + TIME_PRESETS[input] : /^\d+$/.test(input) ? Number(input) : NaN;
    if (preset && time <= this.dayTime) time += DAY_LENGTH;
    if (!Number.isSafeInteger(time) || time < 0) return false;
    this.dayTime = time;
    return true;
  }
}
