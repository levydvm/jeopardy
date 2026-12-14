/** Ring buffer of buzzer events. Heartbeats are not recorded. */
const MAX = 500;
const events = [];
const listeners = new Set();

export function trace(type, detail = '') {
  events.push({ t: Date.now(), type, detail: String(detail) });
  if (events.length > MAX) events.shift();
  listeners.forEach((fn) => fn());
}

export function onTrace(fn) {
  listeners.add(fn);
}

export function traceText() {
  return events.map((event) => `${event.t} ${event.type} ${event.detail}`).join('\n');
}

export function mountTrace({ panel, output, copy, download, collect }) {
  // `collect` may be the button or the click handler for #buzz-trace-collect.
  let collectButton = collect;
  let onCollect = null;
  if (typeof collect === 'function') {
    onCollect = collect;
    collectButton = document.getElementById('buzz-trace-collect');
  }
  const debug = new URLSearchParams(window.location.search).get('debug') === '1';
  if (panel) panel.hidden = !debug;
  const paint = () => {
    if (output && debug && panel?.open) output.textContent = traceText();
  };
  onTrace(paint);
  copy?.addEventListener('click', async () => {
    const text = traceText();
    try {
      await navigator.clipboard.writeText(text);
      copy.textContent = 'Copied';
    } catch {
      copy.textContent = 'Copy failed';
    }
  });
  download?.addEventListener('click', () => {
    const blob = new Blob([traceText()], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `jeopardy-buzz-log-${Date.now()}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  });
  if (collectButton && onCollect) collectButton.addEventListener('click', onCollect);
}
