/**
 * Short synthesized cues. No recorded show audio.
 * Audio starts only after a click or key press, which browsers require.
 */
let ctx = null;
let enabled = false;
let volume = 0.8;

export function unlockSounds() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  if (!ctx) ctx = new AudioCtx();
  if (ctx.state === 'suspended') ctx.resume();
}

export function configureSounds(options) {
  enabled = options?.enabled === true;
  if (Number.isFinite(options?.volume)) volume = Math.max(0, Math.min(1, options.volume));
}

function beep(freq, at, dur, type, peak) {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, at);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peak), at + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(at);
  osc.stop(at + dur + 0.02);
}

export function playCue(name) {
  if (!enabled || !ctx) return;
  const t = ctx.currentTime;
  const peak = 0.18 * volume;
  if (name === 'buzz') beep(880, t, 0.1, 'square', peak);
  else if (name === 'timeout') {
    beep(494, t, 0.16, 'square', peak);
    beep(330, t + 0.14, 0.26, 'square', peak);
  } else if (name === 'correct') {
    beep(523, t, 0.1, 'triangle', peak);
    beep(659, t + 0.09, 0.1, 'triangle', peak);
    beep(784, t + 0.18, 0.18, 'triangle', peak);
  } else if (name === 'wrong') beep(140, t, 0.26, 'sawtooth', peak * 0.7);
  else if (name === 'daily') {
    beep(392, t, 0.12, 'triangle', peak);
    beep(523, t + 0.11, 0.2, 'triangle', peak);
  }
}
