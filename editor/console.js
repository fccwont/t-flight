// Console panel: log / warn / error output from scripts and the editor, with collapsing and counters.
(function () {
  const ED = window.TE.ED;
  const MAX = 500;

  const C = (ED.console = { entries: [], counts: { log: 0, warn: 0, error: 0 }, clearOnPlay: true, list: null, badge: null });

  C.mount = function (list, badge) {
    C.list = list;
    C.badge = badge;
    C.updateBadge();
  };

  // Turn script arguments into display text.
  C.format = (args) =>
    args.map((a) => {
      if (typeof a === 'string') return a;
      if (a instanceof Error) return a.message;
      if (ArrayBuffer.isView(a)) a = Array.from(a);
      if (typeof a === 'object' && a !== null) {
        try { return JSON.stringify(a); } catch (e) { return String(a); }
      }
      return String(a);
    }).join(' ');

  C.add = function (type, msg, source = '') {
    type = C.counts[type] != null ? type : 'log';
    C.counts[type]++;
    const last = C.entries[C.entries.length - 1];
    if (last && last.type === type && last.msg === msg && last.source === source) {
      last.count++;
      if (last.countEl) { last.countEl.textContent = last.count; last.countEl.classList.remove('hidden'); }
      C.updateBadge();
      return;
    }
    const now = new Date();
    const time = [now.getHours(), now.getMinutes(), now.getSeconds()].map((v) => String(v).padStart(2, '0')).join(':');
    const entry = { type, msg, source, count: 1, time };
    C.entries.push(entry);
    if (C.list) {
      const el = ED.el;
      entry.countEl = el('span.log-count.hidden', { textContent: '1' });
      const row = el('div.log-row.log-' + type, {},
        el('span.log-icon', { textContent: type === 'error' ? '⛔︎' : type === 'warn' ? '⚠︎' : 'ⓘ' }),
        el('span.log-time', { textContent: '[' + time + ']' }),
        source ? el('span.log-src', { textContent: source }) : null,
        el('span.log-msg', { textContent: msg }),
        entry.countEl);
      const stick = C.list.scrollTop + C.list.clientHeight >= C.list.scrollHeight - 4;
      C.list.append(row);
      if (C.entries.length > MAX) {
        C.entries.shift();
        if (C.list.firstChild) C.list.firstChild.remove();
      }
      if (stick) C.list.scrollTop = C.list.scrollHeight;
    } else if (C.entries.length > MAX) C.entries.shift();
    C.updateBadge();
  };

  C.log = (msg, src) => C.add('log', msg, src);
  C.warn = (msg, src) => C.add('warn', msg, src);
  C.error = (msg, src) => C.add('error', msg, src);

  C.clear = function () {
    C.entries = [];
    C.counts = { log: 0, warn: 0, error: 0 };
    if (C.list) C.list.innerHTML = '';
    C.updateBadge();
  };

  C.updateBadge = function () {
    if (!C.badge) return;
    const { error, warn } = C.counts;
    C.badge.innerHTML = '';
    if (error) C.badge.append(ED.el('span.badge.badge-error', { textContent: error }));
    if (warn) C.badge.append(ED.el('span.badge.badge-warn', { textContent: warn }));
  };
})();
