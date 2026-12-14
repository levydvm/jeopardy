/**
 * Phone buzzer. The early-press lockout is timed on the phone so the
 * button reacts immediately, and the host rejects those presses too.
 */
import { mountTrace, trace, traceText } from './buzz-trace.js';
import { mountLinkDebug, startLocalPhone, startPeerPhone, transportMode } from './room.js';

const params = new URLSearchParams(window.location.search);
const roomCode = (params.get('room') || '').toUpperCase();
const roomLabel = document.getElementById('phone-room');
const statusNode = document.getElementById('phone-status');
const detailNode = document.getElementById('phone-detail');
const teamsNode = document.getElementById('phone-teams');
const nameForm = document.getElementById('phone-name-form');
const nameInput = document.getElementById('phone-name');
const buzzButton = document.getElementById('phone-buzz');
const retryButton = document.getElementById('phone-retry');
const meter = document.getElementById('phone-meter');
const meterFill = document.getElementById('phone-meter-fill');

const COPY = {
  connecting: ['Connecting…', 'Stay on this page.'],
  waiting: ['Waiting', 'The host has not opened buzzing.'],
  open: ['Buzz!', 'First press wins.'],
  you: ['You buzzed first', 'Answer out loud.'],
  other: ['Too late', 'Another team buzzed first.'],
  'locked-out': ['Locked out', 'You cannot buzz for this clue.'],
  'too-early': ['Too early', 'Wait a moment, then you can buzz.'],
  closed: ['Buzzing is closed', 'Wait for the host to open buzzing again.'],
  error: ['Can’t connect', 'Check the room code and try again.'],
};

let link = null;
let snapshot = null;
let earlyMs = 250;
let earlyUntil = 0;
let joined = false;
let savedTeam = sessionStorage.getItem('jeopardy-buzz-team');
let reconnectTimer = 0;

roomLabel.textContent = roomCode ? `Room ${roomCode}` : 'Missing room code';

function paint(status) {
  const [title, detail] = COPY[status] || COPY.waiting;
  statusNode.textContent = title;
  detailNode.textContent = detail;
  const tone = status === 'too-early' ? 'early' : status === 'locked-out' || status === 'closed' ? 'locked' : status;
  buzzButton.className = `phone-buzz is-${tone}`;
  const clueOpen = Boolean(snapshot?.clueOpen) && !snapshot?.dailyDouble;
  const canPressEarly = clueOpen && earlyMs > 0 && status === 'waiting' && joined;
  const canBuzz = status === 'open' && joined;
  buzzButton.disabled = !(canBuzz || canPressEarly || (status === 'too-early' && earlyMs > 0));
  const seconds = snapshot?.secondsLeft;
  const showMeter = snapshot && snapshot.showCountdown !== false && seconds != null && (
    snapshot.phase === 'window' || snapshot.phase === 'answering' || snapshot.phase === 'idle'
  );
  meter.hidden = !showMeter;
  if (showMeter) {
    const fraction = Number.isFinite(snapshot.fraction) ? snapshot.fraction : 1;
    meterFill.style.transform = `scaleX(${Math.max(0, Math.min(1, fraction))})`;
  }
}

function renderTeams() {
  teamsNode.replaceChildren();
  const teams = snapshot?.teams || [];
  nameForm.hidden = teams.length > 0;
  teamsNode.hidden = teams.length === 0;
  teams.forEach((team) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = team.name;
    if (savedTeam === String(team.index)) button.classList.add('is-mine');
    button.addEventListener('click', () => join(team.index));
    teamsNode.append(button);
  });
}

function join(teamIndex, name) {
  joined = true;
  if (teamIndex != null) {
    savedTeam = String(teamIndex);
    sessionStorage.setItem('jeopardy-buzz-team', savedTeam);
  }
  if (snapshot?.teams?.length) renderTeams();
  link?.send({ type: 'join', teamIndex, name });
}

function currentStatus() {
  if (Date.now() < earlyUntil) return 'too-early';
  return snapshot?.status || 'waiting';
}

function onBuzz() {
  const now = Date.now();
  const clueOpen = Boolean(snapshot?.clueOpen) && !snapshot?.dailyDouble;
  const hostOpen = snapshot?.phase === 'window' && snapshot?.status === 'open';
  if (clueOpen && !hostOpen && earlyMs > 0) {
    earlyUntil = now + earlyMs;
    paint('too-early');
    link?.send({ type: 'early', sentAt: now });
    trace('send', 'early');
    return;
  }
  if (now < earlyUntil) {
    if (earlyMs > 0) {
      earlyUntil = now + earlyMs;
      link?.send({ type: 'early', sentAt: now });
      trace('send', 'early-restart');
    }
    paint('too-early');
    return;
  }
  if (snapshot?.status !== 'open') return;
  link?.send({ type: 'buzz', sentAt: Date.now() });
  trace('send', 'buzz');
}

function onHost(payload) {
  if (!payload || payload.type === 'reject') {
    detailNode.textContent = payload?.reason || 'Try another team.';
    joined = false;
    return;
  }
  if (payload.type === 'log-request') {
    link?.send({ type: 'log', text: traceText().split('\n').slice(-80).join('\n') });
    return;
  }
  if (payload.type !== 'state') return;
  const clueChanged = snapshot && payload.clueKey !== snapshot.clueKey;
  const changed = !snapshot || snapshot.phase !== payload.phase || snapshot.status !== payload.status || clueChanged;
  if (changed) trace('recv', `phase=${payload.phase} status=${payload.status} clue=${payload.clueKey || ''}`);
  if (clueChanged) earlyUntil = 0;
  snapshot = payload;
  if (Number.isFinite(payload.earlyLockoutSeconds)) earlyMs = Math.round(payload.earlyLockoutSeconds * 1000);
  if (payload.status === 'too-early' && earlyMs > 0) earlyUntil = Math.max(earlyUntil, Date.now() + earlyMs);
  if (!joined && payload.teams) renderTeams();
  if (!snapshot.teams?.length && !joined) {
    nameForm.hidden = false;
    renderTeams();
  } else if (!teamsNode.childElementCount) renderTeams();
  paint(currentStatus());
}

function boot() {
  window.clearTimeout(reconnectTimer);
  link?.close();
  link = null;
  if (!/^[A-Z2-9]{4}$/.test(roomCode)) {
    statusNode.textContent = 'Missing room code';
    return;
  }
  const hooks = {
    onMessage: onHost,
    onStatus: (kind, detail) => {
      trace('link', kind + (detail ? ` ${detail}` : ''));
      if (kind === 'ready') {
        retryButton.hidden = true;
        link?.send({ type: 'hello' });
        if (savedTeam != null && savedTeam !== '') join(Number(savedTeam));
        paint(snapshot ? currentStatus() : 'waiting');
      } else if (kind === 'disconnected') {
        paint('connecting');
        reconnectTimer = window.setTimeout(boot, 1200);
      } else if (kind === 'error') {
        statusNode.textContent = 'Can’t connect';
        detailNode.textContent = detail || 'Check the room code and try again.';
        retryButton.hidden = false;
      }
    },
  };
  link = transportMode() === 'local'
    ? startLocalPhone(roomCode, hooks)
    : startPeerPhone(roomCode, hooks);
  if (transportMode() === 'local') {
    retryButton.hidden = true;
    link.send({ type: 'hello' });
    if (savedTeam != null && savedTeam !== '') join(Number(savedTeam));
    paint(snapshot ? currentStatus() : 'waiting');
  }
}

let lastPress = 0;
buzzButton.addEventListener('pointerdown', (event) => {
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  const now = Date.now();
  if (now - lastPress < 250) return;
  lastPress = now;
  onBuzz();
});
buzzButton.addEventListener('click', (event) => {
  if (event.detail !== 0) return;
  onBuzz();
});
retryButton.addEventListener('click', boot);
mountLinkDebug(document.getElementById('phone-details'), document.getElementById('phone-log'));
mountTrace({
  panel: document.getElementById('phone-trace-panel'),
  output: document.getElementById('phone-trace'),
  copy: document.getElementById('phone-trace-copy'),
  download: document.getElementById('phone-trace-download'),
});
nameForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const name = nameInput.value.trim();
  if (!name) return;
  join(null, name);
});
window.setInterval(() => {
  if (!snapshot) link?.send({ type: 'hello' });
  else paint(currentStatus());
}, 200);
window.addEventListener('pagehide', () => link?.send({ type: 'disconnect' }));
boot();
