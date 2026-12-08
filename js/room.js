/**
 * Host/phone messaging. Production uses PeerJS's free public broker
 * (WebRTC, no account). Tests and a same-computer fallback use
 * BroadcastChannel when the page is opened with ?bus=local.
 */

import { iceServersFromLocation } from './config.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_KEY = 'jeopardy-buzz-room-v1';

const linkDebug = {
  broker: '—',
  ice: '—',
  gathering: '—',
  candidate: '—',
  error: '—',
  started: 0,
};
const debugListeners = new Set();

function noteDebug(patch) {
  if (!linkDebug.started) linkDebug.started = Date.now();
  Object.assign(linkDebug, patch);
  debugListeners.forEach((fn) => fn());
}

export function onLinkDebug(fn) {
  debugListeners.add(fn);
}

export function linkDebugText() {
  const elapsed = linkDebug.started ? Math.max(0, Math.round((Date.now() - linkDebug.started) / 1000)) : 0;
  return [
    `broker ${linkDebug.broker}`,
    `ice ${linkDebug.ice}`,
    `gathering ${linkDebug.gathering}`,
    `candidate ${linkDebug.candidate}`,
    `error ${linkDebug.error}`,
    `elapsed ${elapsed}s`,
  ].join('\n');
}

export function mountLinkDebug(button, output) {
  if (!button || !output) return;
  let open = new URLSearchParams(window.location.search).get('debug') === '1';
  const paint = () => {
    output.hidden = !open;
    if (open) output.textContent = linkDebugText();
    button.textContent = open ? 'Hide connection details' : 'Connection details';
  };
  button.addEventListener('click', () => {
    open = !open;
    paint();
  });
  onLinkDebug(paint);
  window.setInterval(paint, 1000);
  paint();
}

function peerOptions() {
  const search = typeof location === 'undefined' ? '' : location.search;
  return {
    host: '0.peerjs.com',
    port: 443,
    path: '/',
    secure: true,
    config: { iceServers: iceServersFromLocation(search) },
  };
}

function watchConn(conn) {
  if (!conn) return;
  conn.on('iceStateChanged', (state) => {
    noteDebug({
      ice: state || '—',
      gathering: conn.peerConnection?.iceGatheringState || linkDebug.gathering,
    });
    if (state === 'checking' || state === 'connected' || state === 'completed') noteCandidate(conn);
  });
  conn.on('error', (error) => {
    noteDebug({ error: error?.type || error?.message || 'connection error' });
  });
}

async function noteCandidate(conn) {
  const pc = conn?.peerConnection;
  if (!pc?.getStats) return;
  noteDebug({ gathering: pc.iceGatheringState || '—' });
  try {
    const stats = await pc.getStats();
    let selected = '';
    stats.forEach((report) => {
      if (report.type !== 'candidate-pair') return;
      if (!(report.nominated || report.selected || report.state === 'succeeded')) return;
      const local = stats.get(report.localCandidateId);
      if (local?.candidateType) selected = local.candidateType;
    });
    if (selected) noteDebug({ candidate: selected });
  } catch (error) {
    noteDebug({ error: error?.message || String(error) });
  }
}

export function makeRoomCode() {
  const bytes = new Uint8Array(4);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('');
}

export function peerIdFor(code) {
  return `jg${String(code || '').toUpperCase()}`;
}

export function loadRoomCode() {
  try {
    const code = localStorage.getItem(ROOM_KEY) || '';
    return /^[A-Z2-9]{4}$/.test(code) ? code : '';
  } catch {
    return '';
  }
}

export function saveRoomCode(code) {
  try {
    localStorage.setItem(ROOM_KEY, code);
  } catch {
    // The game already warns when storage is blocked.
  }
}

export function transportMode() {
  const params = new URLSearchParams(window.location.search);
  return params.get('bus') === 'local' ? 'local' : 'peer';
}

function pageUrl(page, code) {
  const url = new URL(page, window.location.href);
  url.search = '';
  url.searchParams.set('room', code);
  const current = new URLSearchParams(window.location.search);
  if (transportMode() === 'local') url.searchParams.set('bus', 'local');
  current.getAll('turn').forEach((value) => url.searchParams.append('turn', value));
  if (current.get('tu')) url.searchParams.set('tu', current.get('tu'));
  if (current.get('tp')) url.searchParams.set('tp', current.get('tp'));
  if (current.get('debug') === '1') url.searchParams.set('debug', '1');
  return url.toString();
}

export function joinUrl(code) {
  return pageUrl('buzz.html', code);
}

export function hostUrl(code) {
  return pageUrl('host.html', code);
}

function channelName(code) {
  return `jeopardy-buzz-${code}`;
}

export function startLocalHost(code, { onMessage, onStatus }) {
  const channel = new BroadcastChannel(channelName(code));
  const phones = new Map();
  channel.onmessage = (event) => {
    const data = event.data;
    if (!data || data.from === 'host' || !data.from) return;
    if (!phones.has(data.from)) phones.set(data.from, { teamIndex: null, open: true });
    onMessage(data.from, data.payload);
  };
  onStatus('ready');
  return {
    kind: 'local',
    phones,
    send(id, payload) {
      channel.postMessage({ from: 'host', to: id, payload });
    },
    broadcast(payload) {
      channel.postMessage({ from: 'host', to: '*', payload });
    },
    close() {
      channel.close();
    },
  };
}

export function startLocalPhone(code, { onMessage, onStatus }) {
  const channel = new BroadcastChannel(channelName(code));
  const id = `phone-${Math.random().toString(36).slice(2, 10)}`;
  channel.onmessage = (event) => {
    const data = event.data;
    if (!data || data.from !== 'host') return;
    if (data.to !== '*' && data.to !== id) return;
    onMessage(data.payload);
  };
  onStatus('ready');
  return {
    send(payload) {
      channel.postMessage({ from: id, payload });
    },
    close() {
      channel.close();
    },
  };
}

export function startPeerHost(code, { onMessage, onStatus }) {
  if (!window.Peer) {
    onStatus('error', 'The buzzer library did not load.');
    return { kind: 'peer', phones: new Map(), send() {}, broadcast() {}, close() {} };
  }
  noteDebug({ broker: 'opening', error: '—' });
  const peer = new window.Peer(peerIdFor(code), peerOptions());
  const phones = new Map();
  let stopped = false;
  peer.on('open', (id) => {
    if (stopped) return;
    noteDebug({ broker: `open ${id}` });
    onStatus('ready');
  });
  peer.on('disconnected', () => {
    if (stopped) return;
    noteDebug({ broker: 'reconnecting' });
    onStatus('reconnecting');
    if (!peer.destroyed) peer.reconnect();
  });
  peer.on('error', (error) => {
    if (stopped) return;
    const type = error?.type || '';
    noteDebug({ broker: 'error', error: `${type} ${error?.message || ''}`.trim() });
    if (type === 'unavailable-id') onStatus('taken');
    else if (type === 'network' || type === 'server-error' || type === 'socket-error') {
      onStatus('error', 'This network blocked the buzzer service. Phones cannot join from here.');
    } else onStatus('error', 'The buzzer connection failed. Try the Buzzers button again.');
  });
  peer.on('connection', (conn) => {
    const id = conn.peer + Math.random().toString(36).slice(2, 6);
    const record = { conn, teamIndex: null, open: false };
    phones.set(id, record);
    watchConn(conn);
    conn.on('open', () => {
      record.open = true;
    });
    conn.on('data', (payload) => onMessage(id, payload));
    const drop = () => {
      record.open = false;
      phones.delete(id);
      onMessage(id, { type: 'disconnect' });
    };
    conn.on('close', drop);
    conn.on('error', drop);
  });
  return {
    kind: 'peer',
    phones,
    send(id, payload) {
      const record = phones.get(id);
      if (record?.open) record.conn.send(payload);
    },
    broadcast(payload) {
      phones.forEach((record) => {
        if (record.open) record.conn.send(payload);
      });
    },
    close() {
      stopped = true;
      if (!peer.destroyed) peer.destroy();
    },
  };
}

export function startPeerPhone(code, { onMessage, onStatus }) {
  if (!window.Peer) {
    onStatus('error', 'The buzzer library did not load.');
    return { send() {}, close() {} };
  }
  noteDebug({ broker: 'opening', error: '—' });
  let peer = new window.Peer(peerOptions());
  let conn = null;
  let closed = false;
  const connect = () => {
    if (closed || !peer.open) return;
    const target = peerIdFor(code);
    noteDebug({ broker: `dialing ${target}` });
    conn = peer.connect(target, { reliable: true });
    watchConn(conn);
    conn.on('open', () => {
      noteDebug({ broker: `open ${target}` });
      onStatus('ready');
    });
    conn.on('data', (payload) => onMessage(payload));
    conn.on('close', () => { if (!closed) onStatus('disconnected'); });
    conn.on('error', () => { if (!closed) onStatus('disconnected'); });
  };
  peer.on('open', () => {
    if (!closed) connect();
  });
  peer.on('disconnected', () => {
    if (closed) return;
    noteDebug({ broker: 'reconnecting' });
    if (!peer.destroyed) peer.reconnect();
  });
  peer.on('error', (error) => {
    if (closed) return;
    const type = error?.type || '';
    noteDebug({ broker: 'error', error: `${type} ${error?.message || ''}`.trim() });
    if (type === 'peer-unavailable') onStatus('error', 'That room is not open. Check the code with the host.');
    else onStatus('error', 'This network blocked the buzzer connection.');
  });
  return {
    send(payload) {
      if (conn?.open) conn.send(payload);
    },
    close() {
      closed = true;
      if (conn) conn.close();
      if (!peer.destroyed) peer.destroy();
    },
  };
}
