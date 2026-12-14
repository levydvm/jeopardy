/**
 * Host phone. Open buzzing on finger release. Right / Wrong / Close
 * use the same scoring as the laptop.
 */
import { mountTrace, trace } from './buzz-trace.js';
import { startLocalPhone, startPeerPhone, transportMode } from './room.js';

const params = new URLSearchParams(window.location.search);
const roomCode = (params.get('room') || '').toUpperCase();
const roomLabel = document.getElementById('host-room');
const pinForm = document.getElementById('host-pin-form');
const pinInput = document.getElementById('host-pin');
const statusNode = document.getElementById('host-status');
const detailNode = document.getElementById('host-detail');
const meter = document.getElementById('host-meter');
const meterFill = document.getElementById('host-meter-fill');
const openButton = document.getElementById('host-open');
const rightButton = document.getElementById('host-right');
const wrongButton = document.getElementById('host-wrong');
const closeButton = document.getElementById('host-close');

let link = null;
let pin = sessionStorage.getItem('jeopardy-host-pin') || '';
let snapshot = null;
let armed = false;

roomLabel.textContent = roomCode ? `Host ${roomCode}` : 'Missing room code';

function send(action) {
  trace('send', action);
  link?.send({ type: 'host', pin, action });
}

function paint() {
  if (!snapshot) return;
  const who = snapshot.winner == null ? '' : `Team ${snapshot.winner + 1}`;
  if (snapshot.phase === 'answering') {
    statusNode.textContent = who ? `${who} buzzed` : 'Answer';
    detailNode.textContent = snapshot.secondsLeft == null ? 'Answer now.' : `${snapshot.secondsLeft}s to answer`;
  } else if (snapshot.phase === 'window') {
    statusNode.textContent = 'Buzzing is open';
    detailNode.textContent = snapshot.secondsLeft == null ? '' : `${snapshot.secondsLeft}s left`;
  } else if (snapshot.clueOpen) {
    statusNode.textContent = 'Hold, then release';
    detailNode.textContent = 'Release at the end of the clue to open buzzing.';
  } else {
    statusNode.textContent = 'Waiting for a clue';
    detailNode.textContent = 'Open a clue on the laptop or use Close after one is up.';
  }
  const showMeter = snapshot.showCountdown !== false && snapshot.secondsLeft != null && (
    snapshot.phase === 'window' || snapshot.phase === 'answering' || snapshot.phase === 'idle'
  );
  meter.hidden = !showMeter;
  if (showMeter) {
    const fraction = Number.isFinite(snapshot.fraction) ? snapshot.fraction : 1;
    meterFill.style.transform = `scaleX(${Math.max(0, Math.min(1, fraction))})`;
  }
  const clue = Boolean(snapshot.clueOpen) && !snapshot.dailyDouble;
  openButton.disabled = !clue || snapshot.phase === 'window' || snapshot.phase === 'answering';
  openButton.textContent = snapshot.phase === 'window' ? 'Buzzing open' : 'Open buzzing';
  const canScore = Boolean(snapshot.canScore);
  rightButton.disabled = !canScore;
  wrongButton.disabled = !canScore;
  closeButton.disabled = !snapshot.clueOpen;
}

function onHost(payload) {
  if (!payload || payload.type === 'reject') {
    statusNode.textContent = 'Check the PIN';
    detailNode.textContent = payload?.reason || 'The laptop rejected this phone.';
    pinForm.hidden = false;
    return;
  }
  if (payload.type !== 'state') return;
  const changed = !snapshot || snapshot.phase !== payload.phase || snapshot.winner !== payload.winner;
  if (changed) trace('recv', `phase=${payload.phase} winner=${payload.winner}`);
  snapshot = payload;
  paint();
}

function boot() {
  if (!/^[A-Z2-9]{4}$/.test(roomCode) || !/^\d{4}$/.test(pin)) return;
  pinForm.hidden = true;
  statusNode.textContent = 'Connecting…';
  const hooks = {
    onMessage: onHost,
    onStatus: (kind, detail) => {
      trace('link', kind + (detail ? ` ${detail}` : ''));
      if (kind === 'ready') link?.send({ type: 'hello' });
      else if (kind === 'error') {
        statusNode.textContent = 'Can’t connect';
        detailNode.textContent = detail || '';
      }
    },
  };
  link?.close();
  link = transportMode() === 'local' ? startLocalPhone(roomCode, hooks) : startPeerPhone(roomCode, hooks);
  if (transportMode() === 'local') link.send({ type: 'hello' });
}

pinForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const value = pinInput.value.trim();
  if (!/^\d{4}$/.test(value)) return;
  pin = value;
  sessionStorage.setItem('jeopardy-host-pin', pin);
  boot();
});

openButton.addEventListener('pointerdown', (event) => {
  if (openButton.disabled) return;
  if (event.pointerType === 'mouse' && event.button !== 0) return;
  armed = true;
  openButton.setPointerCapture?.(event.pointerId);
});
openButton.addEventListener('pointerup', () => {
  if (!armed) return;
  armed = false;
  send('open');
});
openButton.addEventListener('pointercancel', () => { armed = false; });
rightButton.addEventListener('click', () => send('right'));
wrongButton.addEventListener('click', () => send('wrong'));
closeButton.addEventListener('click', () => send('close'));

mountTrace({
  panel: document.getElementById('host-trace-panel'),
  output: document.getElementById('host-trace'),
  copy: document.getElementById('host-trace-copy'),
  download: document.getElementById('host-trace-download'),
});

if (pin) boot();
