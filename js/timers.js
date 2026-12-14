/** Host-adjustable clocks. Missing fields on old saves use these defaults. */
export const DEFAULT_TIMERS = {
  enabled: true,
  buzzEnabled: true,
  answerEnabled: true,
  dailyDoubleEnabled: true,
  finalEnabled: true,
  buzzSeconds: 5,
  answerSeconds: 5,
  dailyDoubleSeconds: 15,
  finalSeconds: 30,
  autoMarkOnTimeout: false,
  earlyLockoutSeconds: 0.25,
  soundEnabled: false,
  soundVolume: 0.8,
  showCountdown: true,
  themeShow: false,
};

/** One clock is live only when the master switch and that clock's switch are on. */
export function timerOn(timers, flag) {
  if (!timers || timers.enabled === false) return false;
  return timers[flag] !== false;
}

function clampSeconds(value, fallback) {
  if (!Number.isInteger(value) || value < 1 || value > 120) return fallback;
  return value;
}

function clampVolume(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 1) return fallback;
  return Math.round(number * 20) / 20;
}

function clampLockout(value, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number) || number < 0 || number > 5) return fallback;
  return Math.round(number * 1000) / 1000;
}

export function normalizeTimers(input) {
  const timers = { ...DEFAULT_TIMERS };
  if (!input || typeof input !== 'object') return timers;
  if (typeof input.enabled === 'boolean') timers.enabled = input.enabled;
  if (typeof input.autoMarkOnTimeout === 'boolean') timers.autoMarkOnTimeout = input.autoMarkOnTimeout;
  for (const flag of ['buzzEnabled', 'answerEnabled', 'dailyDoubleEnabled', 'finalEnabled', 'soundEnabled', 'showCountdown', 'themeShow']) {
    if (typeof input[flag] === 'boolean') timers[flag] = input[flag];
  }
  timers.buzzSeconds = clampSeconds(input.buzzSeconds, timers.buzzSeconds);
  timers.answerSeconds = clampSeconds(input.answerSeconds, timers.answerSeconds);
  timers.dailyDoubleSeconds = clampSeconds(input.dailyDoubleSeconds, timers.dailyDoubleSeconds);
  timers.finalSeconds = clampSeconds(input.finalSeconds, timers.finalSeconds);
  timers.earlyLockoutSeconds = clampLockout(input.earlyLockoutSeconds, timers.earlyLockoutSeconds);
  timers.soundVolume = clampVolume(input.soundVolume, timers.soundVolume);
  return timers;
}
