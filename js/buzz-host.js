/**
 * Host buzzer panel, countdown, and the link to phone clicks.
 * Scoring still goes through the normal team buttons when no phone has joined.
 */
import {
  allowsTeamBuzz,
  fractionLeft,
  acceptBuzzToggle,
  freshBuzz,
  isDailyDoubleClue,
  markCorrect,
  markIncorrect,
  noteEarlyBuzz,
  openBuzzWindow,
  phoneStatus,
  receiveBuzz,
  secondsLeft,
  startAnswerClock,
  tickBuzz,
} from './buzzer.js';
import { teamLabel } from './game.js';
import { normalizeTimers, timerOn } from './timers.js';
import { configureSounds, playCue, unlockSounds } from './sounds.js';
import { mountTrace, trace } from './buzz-trace.js';
import {
  hostUrl,
  joinUrl,
  loadRoomCode,
  makeRoomCode,
  mountLinkDebug,
  saveRoomCode,
  startLocalHost,
  startPeerHost,
  transportMode,
} from './room.js';
import { setBuzzHighlight } from './ui.js';

const panel = document.getElementById('buzz-panel');
const openButton = document.getElementById('open-buzzers');
const codeNode = document.getElementById('buzz-code');
const urlNode = document.getElementById('buzz-url');
const qrCanvas = document.getElementById('buzz-qr');
const linkList = document.getElementById('buzz-links');
const statusNode = document.getElementById('buzz-status');
const meter = document.getElementById('buzz-meter');
const meterFill = document.getElementById('buzz-meter-fill');
const meterLabel = document.getElementById('buzz-meter-label');
const banner = document.getElementById('buzz-banner');
const openBuzzing = document.getElementById('open-buzzing');
const closeBuzzing = document.getElementById('close-buzzing');
const timersEnabled = document.getElementById('timers-enabled');
const buzzSeconds = document.getElementById('timers-buzz');
const answerSeconds = document.getElementById('timers-answer');
const ddSeconds = document.getElementById('timers-dd');
const autoMark = document.getElementById('timers-auto');
const earlySeconds = document.getElementById('timers-early');
const buzzEnabled = document.getElementById('timers-buzz-on');
const answerEnabled = document.getElementById('timers-answer-on');
const ddEnabled = document.getElementById('timers-dd-on');
const finalEnabled = document.getElementById('timers-final-on');
const finalSeconds = document.getElementById('timers-final');
const soundEnabled = document.getElementById('sound-enabled');
const soundVolume = document.getElementById('sound-volume');
const showCountdown = document.getElementById('show-countdown');
const themeShow = document.getElementById('theme-show');
const startFinalBtn = document.getElementById('start-final');

let getState = () => null;
let persist = () => {};
let applyIncorrect = () => {};
let applyScore = () => false;
let closeClue = () => {};
let buzz = freshBuzz();
let room = null;
let roomCode = '';
let clueKey = '';
let lastToggleAt = 0;
let hostPin = '';
let ddDeadline = 0;
let ddTotal = 0;
let ddSignaled = false;
let finalDeadline = 0;
let finalTotal = 0;
let finalSignaled = false;
let bannerText = '';

function timersOf(state) {
  return normalizeTimers(state?.timers);
}

function assignBuzz(next, cause) {
  const previous = buzz.phase;
  buzz = next;
  if (previous !== buzz.phase) trace('phase', `${previous} -> ${buzz.phase} (${cause})`);
}

function toggleAllowed() {
  const decision = acceptBuzzToggle(lastToggleAt, Date.now());
  lastToggleAt = decision.at;
  return decision.accept;
}

function drawQr(canvas, text) {
  if (!canvas || !window.qrcode) return;
  const qr = window.qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const size = 180;
  const cell = size / count;
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size, size);
  context.fillStyle = '#071033';
  for (let row = 0; row < count; row += 1) {
    for (let col = 0; col < count; col += 1) {
      if (qr.isDark(row, col)) context.fillRect(col * cell, row * cell, Math.ceil(cell), Math.ceil(cell));
    }
  }
}

function publicState(state, teamIndex) {
  const clue = allowsTeamBuzz(state);
  const dailyDouble = isDailyDoubleClue(state);
  return {
    type: 'state',
    teams: state.teams.map((team, index) => ({ index, name: teamLabel(state, index) })),
    phase: buzz.phase,
    winner: buzz.winner,
    lockedOut: buzz.lockedOut,
    secondsLeft: clockSeconds(state),
    status: phoneStatus(buzz, teamIndex, Boolean(state.openClue), dailyDouble && !clue),
    clueOpen: Boolean(state.openClue) && (state.openClue.stage || 'clue') === 'clue',
    dailyDouble,
    earlyLockoutSeconds: timersOf(state).earlyLockoutSeconds,
    fraction: clockFraction(state),
    clueKey,
    canScore: buzz.phase === 'answering' || buzz.signaledTeam != null,
    showCountdown: timersOf(state).showCountdown !== false,
  };
}

function clockFraction(state) {
  const now = Date.now();
  if (finalDeadline && finalTotal && !finalSignaled) {
    return Math.max(0, Math.min(1, (finalDeadline - now) / finalTotal));
  }
  if (isDailyDoubleClue(state) && ddTotal) {
    return Math.max(0, Math.min(1, (ddDeadline - now) / ddTotal));
  }
  return fractionLeft(buzz, now);
}

function clockSeconds(state) {
  const now = Date.now();
  if (finalDeadline && !finalSignaled) {
    return Math.max(0, Math.ceil((finalDeadline - now) / 1000));
  }
  if (isDailyDoubleClue(state) && ddDeadline) {
    return Math.max(0, Math.ceil((ddDeadline - now) / 1000));
  }
  return secondsLeft(buzz, now);
}

function broadcast() {
  if (!room) return;
  const state = getState();
  room.phones.forEach((record, id) => {
    room.send(id, publicState(state, record.teamIndex));
  });
}

function renderLinks(state) {
  linkList.replaceChildren();
  const byTeam = new Map();
  room?.phones.forEach((record) => {
    if (record.teamIndex != null && record.open !== false) byTeam.set(record.teamIndex, true);
  });
  state.teams.forEach((team, index) => {
    const item = document.createElement('li');
    const dot = document.createElement('span');
    dot.className = byTeam.has(index) ? 'buzz-dot on' : 'buzz-dot';
    const label = document.createElement('span');
    label.textContent = `${teamLabel(state, index)}${byTeam.has(index) ? ' · phone connected' : ' · no phone'}`;
    item.append(dot, label);
    linkList.append(item);
  });
  if (state.teams.length === 0) {
    const item = document.createElement('li');
    item.textContent = 'No teams yet. A phone can type a name.';
    linkList.append(item);
  }
}

function renderMeter(state) {
  const now = Date.now();
  const timers = timersOf(state);
  if (timers.showCountdown === false) {
    meter.hidden = true;
    return;
  }
  const daily = isDailyDoubleClue(state);
  const finalLive = Boolean(finalDeadline) && !finalSignaled;
  const active = finalLive || (daily ? Boolean(ddDeadline) && !ddSignaled : buzz.phase === 'window' || buzz.phase === 'answering');
  meter.hidden = !active;
  if (!active) return;
  let fraction = 1;
  let label = '';
  if (finalLive) {
    fraction = finalTotal ? Math.max(0, Math.min(1, (finalDeadline - now) / finalTotal)) : 0;
    label = `Final ${Math.max(0, Math.ceil((finalDeadline - now) / 1000))}`;
    meter.dataset.kind = 'answer';
  } else if (daily) {
    fraction = ddTotal ? Math.max(0, Math.min(1, (ddDeadline - now) / ddTotal)) : 0;
    label = `Answer ${Math.max(0, Math.ceil((ddDeadline - now) / 1000))}`;
    meter.dataset.kind = 'answer';
  } else if (buzz.phase === 'window') {
    fraction = buzz.deadline ? fractionLeft(buzz, now) : 1;
    const left = secondsLeft(buzz, now);
    label = left == null ? 'Buzzing open' : `Buzz ${left}`;
    meter.dataset.kind = 'buzz';
  } else {
    fraction = buzz.deadline ? fractionLeft(buzz, now) : 1;
    const left = secondsLeft(buzz, now);
    const who = buzz.winner == null ? 'Team' : teamLabel(state, buzz.winner);
    label = left == null ? `${who} is answering` : `${who} ${left}`;
    meter.dataset.kind = 'answer';
  }
  meterFill.style.transform = `scaleX(${fraction})`;
  meterLabel.textContent = label;
}

function syncView() {
  const state = getState();
  if (!state) return;
  syncClue(state);
  renderSettings(state);
  renderLinks(state);
  renderMeter(state);
  renderBanner(state);
  if (room) broadcast();
}

function renderBanner(state) {
  banner.hidden = !bannerText;
  banner.textContent = bannerText;
  const highlight = buzz.phase === 'answering' || buzz.phase === 'closed' ? buzz.winner : null;
  setBuzzHighlight(highlight);
  const canBuzz = allowsTeamBuzz(state);
  openBuzzing.hidden = !canBuzz || buzz.phase === 'window' || buzz.phase === 'answering';
  closeBuzzing.hidden = buzz.phase !== 'window';
  openButton.hidden = state.mode !== 'play';
  if (startFinalBtn) {
    const timers = timersOf(state);
    startFinalBtn.hidden = !timerOn(timers, 'finalEnabled') || !state.openClue || isDailyDoubleClue(state);
  }
}

function renderSettings(state) {
  const timers = timersOf(state);
  if (document.activeElement !== timersEnabled) timersEnabled.checked = timers.enabled;
  if (document.activeElement !== autoMark) autoMark.checked = timers.autoMarkOnTimeout;
  if (document.activeElement !== buzzSeconds) buzzSeconds.value = String(timers.buzzSeconds);
  if (document.activeElement !== answerSeconds) answerSeconds.value = String(timers.answerSeconds);
  if (document.activeElement !== ddSeconds) ddSeconds.value = String(timers.dailyDoubleSeconds);
  if (document.activeElement !== earlySeconds) earlySeconds.value = String(timers.earlyLockoutSeconds);
  if (document.activeElement !== finalSeconds) finalSeconds.value = String(timers.finalSeconds);
  if (document.activeElement !== soundVolume) soundVolume.value = String(timers.soundVolume);
  const checks = [
    [buzzEnabled, timers.buzzEnabled],
    [answerEnabled, timers.answerEnabled],
    [ddEnabled, timers.dailyDoubleEnabled],
    [finalEnabled, timers.finalEnabled],
    [soundEnabled, timers.soundEnabled],
    [showCountdown, timers.showCountdown],
    [themeShow, timers.themeShow],
  ];
  for (const [input, value] of checks) {
    if (input && document.activeElement !== input) input.checked = value;
  }
  document.body.classList.toggle('is-show-theme', timers.themeShow === true);
  configureSounds({ enabled: timers.soundEnabled, volume: timers.soundVolume });
}

function setStatus(text) {
  statusNode.textContent = text;
}

const TAKEN_DELAYS = [1000, 2000, 4000];
let takenTries = 0;
let takenTimer = 0;

function ensureRoom() {
  if (room) return;
  roomCode = loadRoomCode() || makeRoomCode();
  saveRoomCode(roomCode);
  const hooks = {
    onMessage: onPhoneMessage,
    onStatus: (kind, detail) => {
      if (kind === 'ready') {
        takenTries = 0;
        trace('link', 'ready');
        setStatus('Room is open. Phones can join.');
      } else if (kind === 'taken') {
        if (takenTimer) return;
        room?.close();
        room = null;
        const delay = TAKEN_DELAYS[takenTries];
        if (delay) {
          takenTries += 1;
          trace('link', `id-taken retry ${takenTries}`);
        setStatus(`Room code is still registered. Retrying the same code in ${delay / 1000}s…`);
          takenTimer = window.setTimeout(() => {
            takenTimer = 0;
            ensureRoom();
          }, delay);
          return;
        }
        takenTries = 0;
        roomCode = makeRoomCode();
        saveRoomCode(roomCode);
        setStatus('That code stayed busy. A new room code is ready.');
        ensureRoom();
      } else if (kind === 'reconnecting') setStatus('Reconnecting the buzzer room…');
      else if (kind === 'error') setStatus(detail || 'Buzzers are unavailable on this network.');
    },
  };
  room = transportMode() === 'local' ? startLocalHost(roomCode, hooks) : startPeerHost(roomCode, hooks);
  hostPin = ensurePin();
  const url = joinUrl(roomCode);
  const remote = hostUrl(roomCode);
  codeNode.textContent = roomCode;
  urlNode.textContent = url;
  urlNode.href = url;
  drawQr(qrCanvas, url);
  const pinNode = document.getElementById('buzz-pin');
  const hostLink = document.getElementById('host-url');
  const hostQr = document.getElementById('host-qr');
  if (pinNode) pinNode.textContent = hostPin;
  if (hostLink) {
    hostLink.textContent = remote;
    hostLink.href = remote;
  }
  drawQr(hostQr, remote);
}

const PIN_KEY = 'jeopardy-buzz-pin-v1';

function ensurePin() {
  try {
    const saved = localStorage.getItem(PIN_KEY) || '';
    if (/^\d{4}$/.test(saved)) return saved;
    const pin = String(crypto.getRandomValues(new Uint32Array(1))[0] % 10000).padStart(4, '0');
    localStorage.setItem(PIN_KEY, pin);
    return pin;
  } catch {
    return '0000';
  }
}

function claimTeam(id, payload) {
  const state = getState();
  const record = room.phones.get(id);
  if (!record) return;
  let teamIndex = Number.isInteger(payload.teamIndex) ? payload.teamIndex : null;
  if (teamIndex == null && payload.name && state.teams.length === 0) {
    teamIndex = null;
  } else if (teamIndex == null && typeof payload.name === 'string') {
    const wanted = payload.name.trim().toLowerCase();
    teamIndex = state.teams.findIndex((team, index) => teamLabel(state, index).toLowerCase() === wanted);
  }
  if (state.teams.length > 0 && (teamIndex == null || !state.teams[teamIndex])) {
    room.send(id, { type: 'reject', reason: 'Pick a team from the list.' });
    return;
  }
  room.phones.forEach((other, otherId) => {
    if (otherId !== id && other.teamIndex === teamIndex) {
      other.teamIndex = null;
      room.send(otherId, { type: 'reject', reason: 'This team was opened on another phone.' });
    }
  });
  record.teamIndex = teamIndex;
  record.open = true;
  room.send(id, publicState(state, teamIndex));
  renderLinks(state);
}

function bindBuzzControl(button, run) {
  button.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    button.setPointerCapture?.(event.pointerId);
  });
  button.addEventListener('pointerup', (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    run();
  });
  button.addEventListener('click', (event) => {
    if (event.detail !== 0) return;
    run();
  });
}

function openBuzzingNow(cause) {
  const state = getState();
  if (!allowsTeamBuzz(state) || buzz.phase === 'window' || buzz.phase === 'answering') return;
  assignBuzz(openBuzzWindow(buzz, timersOf(state), Date.now(), state.teams.length), cause);
  bannerText = buzz.phase === 'window' ? 'Buzzing is open.' : 'Every team is locked out.';
  trace('timer', buzz.phase === 'window' ? `window start ${timersOf(state).buzzSeconds}s` : 'window not started');
  syncView();
}

function onPhoneMessage(id, payload) {
  if (!payload || typeof payload !== 'object') return;
  const state = getState();
  if (payload.type === 'log') {
    trace('phone-log', `${id} ${String(payload.text || '').slice(0, 4000)}`);
    return;
  }
  if (payload.type === 'host') {
    if (String(payload.pin) !== hostPin) {
      room.send(id, { type: 'reject', reason: 'Wrong host PIN.' });
      trace('remote', 'rejected pin');
      return;
    }
    trace('remote', payload.action || '');
    if (payload.action === 'open') openBuzzingNow('remote-release');
    else if (payload.action === 'right') scoreFromRemote(1);
    else if (payload.action === 'wrong') scoreFromRemote(-1);
    else if (payload.action === 'close') closeClueFromRemote();
    else room.send(id, publicState(state, null));
    return;
  }
  if (payload.type === 'disconnect') {
    renderLinks(state);
    broadcast();
    return;
  }
  if (payload.type === 'hello' || payload.type === 'join') {
    if (payload.type === 'join') claimTeam(id, payload);
    else room.send(id, publicState(state, room.phones.get(id)?.teamIndex ?? null));
    renderLinks(state);
    return;
  }
  if (payload.type === 'early') {
    const teamIndex = room.phones.get(id)?.teamIndex;
    trace('early', `team ${teamIndex}`);
    buzz = noteEarlyBuzz(buzz, teamIndex, timersOf(state), Date.now());
    const view = publicState(state, teamIndex);
    view.status = 'too-early';
    room.send(id, view);
    return;
  }
  if (payload.type !== 'buzz') return;
  const teamIndex = room.phones.get(id)?.teamIndex;
  const buzzingClosed = buzz.phase === 'idle' || buzz.phase === 'closed';
  if (buzzingClosed && allowsTeamBuzz(state)) {
    buzz = noteEarlyBuzz(buzz, teamIndex, timersOf(state), Date.now());
    const view = publicState(state, teamIndex);
    view.status = 'too-early';
    room.send(id, view);
    return;
  }
  const result = receiveBuzz(buzz, teamIndex, Date.now());
  if (!result.accepted) {
    const view = publicState(state, teamIndex);
    if (result.reason === 'early') view.status = 'too-early';
    room.send(id, view);
    return;
  }
  assignBuzz(startAnswerClock(result.buzz, timersOf(state), Date.now()), 'buzz');
  const latency = Number.isFinite(payload.sentAt) ? Date.now() - payload.sentAt : null;
  trace('buzz', `team ${teamIndex}${latency == null ? '' : ` latency ${latency}ms`}`);
  trace('timer', `answer start ${timersOf(state).answerSeconds}s`);
  playCue('buzz');
  bannerText = `${teamLabel(state, teamIndex)} buzzed in.`;
  syncView();
}

function scoreFromRemote(direction) {
  const teamIndex = buzz.phase === 'answering' ? buzz.winner : buzz.signaledTeam;
  if (teamIndex == null) return;
  const scored = applyScore(teamIndex, direction);
  if (scored && direction > 0) closeClueFromRemote();
}

function closeClueFromRemote() {
  trace('clue', 'remote close');
  closeClue();
}

function applyTick(state) {
  const now = Date.now();
  const timers = timersOf(state);
  if (finalDeadline && !finalSignaled && timerOn(timers, 'finalEnabled') && now >= finalDeadline) {
    finalSignaled = true;
    finalDeadline = 0;
    playCue('timeout');
    bannerText = 'Final time is up. Mark the answer right or wrong.';
    trace('timer', 'final expire');
    return;
  }
  if (isDailyDoubleClue(state) && ddDeadline && !ddSignaled && timerOn(timers, 'dailyDoubleEnabled') && now >= ddDeadline) {
    ddSignaled = true;
    ddDeadline = 0;
    playCue('timeout');
    const teamIndex = state.openClue?.wagerTeam;
    if (timers.autoMarkOnTimeout && teamIndex != null) {
      bannerText = `Time is up. ${teamLabel(state, teamIndex)} is marked incorrect.`;
      applyIncorrect(teamIndex);
    } else {
      bannerText = `Time is up${teamIndex == null ? '' : ` for ${teamLabel(state, teamIndex)}`}. You can mark the answer incorrect.`;
    }
    return;
  }
  const ticked = tickBuzz(buzz, timers, now, state.teams.length);
  if (!ticked.event) return;
  assignBuzz(ticked.buzz, `timer-${ticked.event.type}`);
  trace('timer', `${ticked.event.type} team=${ticked.event.teamIndex ?? ''}`);
  if (ticked.event.type === 'buzz-expired') {
    playCue('timeout');
    bannerText = 'No one buzzed. You can reveal the answer.';
  } else if (ticked.event.type === 'auto-incorrect') {
    playCue('timeout');
    bannerText = `Time is up. ${teamLabel(state, ticked.event.teamIndex)} is marked incorrect.`;
    applyIncorrect(ticked.event.teamIndex);
  } else if (ticked.event.type === 'time-up') {
    playCue('timeout');
    bannerText = `Time is up for ${teamLabel(state, ticked.event.teamIndex)}. Mark them incorrect, or leave the score. Buzzing is open for the others.`;
  }
  broadcast();
}

function syncClue(state) {
  const open = state.openClue;
  const key = open ? `${open.categoryIndex}:${open.rowIndex}:${open.stage || 'clue'}` : '';
  if (key === clueKey) return;
  clueKey = key;
  assignBuzz(freshBuzz(), 'clue-change');
  trace('clue', key || 'closed');
  ddDeadline = 0;
  ddTotal = 0;
  ddSignaled = false;
  finalDeadline = 0;
  finalTotal = 0;
  finalSignaled = false;
  bannerText = '';
  if ((open?.stage || '') === 'announce') playCue('daily');
  if (isDailyDoubleClue(state)) {
    const timers = timersOf(state);
    if (timerOn(timers, 'dailyDoubleEnabled')) {
      ddTotal = timers.dailyDoubleSeconds * 1000;
      ddDeadline = Date.now() + ddTotal;
    }
  }
}

export function installBuzzers({
  getState: readState,
  persist: save,
  applyIncorrect: mark,
  applyScore: score,
  closeClue: finish,
}) {
  getState = readState;
  persist = save;
  applyIncorrect = mark;
  if (score) applyScore = score;
  if (finish) closeClue = finish;

  openButton.addEventListener('click', () => {
    if (getState().mode !== 'play') return;
    ensureRoom();
    if (!panel.open) panel.showModal();
    syncView();
  });
  document.getElementById('buzz-panel-close').addEventListener('click', () => panel.close());
  mountLinkDebug(document.getElementById('buzz-details'), document.getElementById('buzz-debug'));
  mountTrace({
    panel: document.getElementById('buzz-trace-panel'),
    output: document.getElementById('buzz-trace'),
    copy: document.getElementById('buzz-trace-copy'),
    download: document.getElementById('buzz-trace-download'),
    collect: () => {
      if (!room) return;
      trace('log', 'requested phone logs');
      room.phones.forEach((record, id) => room.send(id, { type: 'log-request' }));
    },
  });
  if (loadRoomCode()) ensureRoom();
  const runOpen = () => {
    if (!toggleAllowed()) {
      trace('toggle', 'ignored');
      return;
    }
    openBuzzingNow('open-button');
  };
  const runClose = () => {
    if (!toggleAllowed()) {
      trace('toggle', 'ignored');
      return;
    }
    assignBuzz({ ...buzz, phase: 'closed', deadline: 0, totalMs: 0 }, 'close-button');
    trace('timer', 'window stop');
    bannerText = 'Buzzing is closed.';
    syncView();
  };
  bindBuzzControl(openBuzzing, runOpen);
  bindBuzzControl(closeBuzzing, runClose);

  const writeTimers = (patch) => {
    const state = getState();
    state.timers = normalizeTimers({ ...timersOf(state), ...patch });
    persist();
    renderSettings(state);
    if (room) broadcast();
  };
  timersEnabled.addEventListener('change', () => writeTimers({ enabled: timersEnabled.checked }));
  autoMark.addEventListener('change', () => writeTimers({ autoMarkOnTimeout: autoMark.checked }));
  for (const [input, key] of [
    [buzzSeconds, 'buzzSeconds'],
    [answerSeconds, 'answerSeconds'],
    [ddSeconds, 'dailyDoubleSeconds'],
    [finalSeconds, 'finalSeconds'],
  ]) {
    input.addEventListener('change', () => {
      const value = input.valueAsNumber;
      if (!Number.isInteger(value)) {
        renderSettings(getState());
        return;
      }
      writeTimers({ [key]: value });
    });
  }
  for (const [input, key] of [
    [buzzEnabled, 'buzzEnabled'],
    [answerEnabled, 'answerEnabled'],
    [ddEnabled, 'dailyDoubleEnabled'],
    [finalEnabled, 'finalEnabled'],
    [soundEnabled, 'soundEnabled'],
    [showCountdown, 'showCountdown'],
    [themeShow, 'themeShow'],
  ]) {
    input.addEventListener('change', () => writeTimers({ [key]: input.checked }));
  }
  soundVolume.addEventListener('change', () => {
    const value = soundVolume.valueAsNumber;
    if (!Number.isFinite(value)) {
      renderSettings(getState());
      return;
    }
    writeTimers({ soundVolume: value });
  });
  startFinalBtn.addEventListener('click', () => {
    const state = getState();
    const timers = timersOf(state);
    if (!timerOn(timers, 'finalEnabled') || !state.openClue) return;
    finalTotal = timers.finalSeconds * 1000;
    finalDeadline = Date.now() + finalTotal;
    finalSignaled = false;
    trace('timer', `final start ${timers.finalSeconds}s`);
    syncView();
  });
  const unlock = () => unlockSounds();
  document.addEventListener('pointerdown', unlock, { once: true });
  document.addEventListener('keydown', unlock, { once: true });
  earlySeconds.addEventListener('change', () => {
    const value = earlySeconds.valueAsNumber;
    if (!Number.isFinite(value)) {
      renderSettings(getState());
      return;
    }
    writeTimers({ earlyLockoutSeconds: value });
  });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'b' && event.key !== 'B') return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return;
    const state = getState();
    if (state.mode !== 'play' || !allowsTeamBuzz(state)) return;
    if (event.repeat) return;
    if (buzz.phase === 'window' || buzz.phase === 'answering') return;
    event.preventDefault();
    openBuzzingNow('key-b');
  });

  window.setInterval(() => {
    const state = getState();
    if (!state) return;
    const previousClue = clueKey;
    syncClue(state);
    applyTick(state);
    const live = buzz.phase === 'window' || buzz.phase === 'answering' || ddDeadline || finalDeadline;
    if (room && (live || clueKey !== previousClue || state.openClue)) broadcast();
    renderMeter(state);
    renderBanner(state);
  }, 200);

  return {
    sync: syncView,
    afterScore(teamIndex, direction) {
      const state = getState();
      if (!allowsTeamBuzz(state)) return;
      if (buzz.phase === 'answering' && teamIndex === buzz.winner) {
        if (direction < 0) {
          playCue('wrong');
          assignBuzz(markIncorrect(buzz, teamIndex, timersOf(state), Date.now(), state.teams.length), 'wrong');
          bannerText = buzz.phase === 'window'
            ? `${teamLabel(state, teamIndex)} is locked out. Buzzing is open again.`
            : `${teamLabel(state, teamIndex)} is locked out.`;
        } else {
          playCue('correct');
          assignBuzz(markCorrect(buzz), 'right');
          bannerText = `${teamLabel(state, teamIndex)} is correct.`;
        }
        syncView();
        return;
      }
      if (direction < 0 && teamIndex === buzz.signaledTeam) {
        bannerText = `${teamLabel(state, teamIndex)} is marked incorrect.`;
        buzz = { ...buzz, signaledTeam: null };
        syncView();
      }
    },
  };
}
