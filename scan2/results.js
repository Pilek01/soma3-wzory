(function () {
  'use strict';
  const api = 'https://soma3-wzory-api.pileksoftware.workers.dev/api/';
  const active = new WeakMap();
  let guest;
  const same = (a, b) => String(a ?? '').trim().replace(/^0+(?=\d)/, '') === String(b ?? '').trim().replace(/^0+(?=\d)/, '');
  function node(tag, text, cls) {
    const el = document.createElement(tag);
    if (text !== undefined && text !== null) el.textContent = String(text);
    if (cls) el.className = cls;
    return el;
  }
  function button(text, fn, primary) {
    const b = node('button', text, primary ? 'primary' : '');
    b.type = 'button'; b.onclick = fn; return b;
  }
  function styles() {
    if (document.getElementById('scan-results-style')) return;
    const s = node('style'); s.id = 'scan-results-style';
    s.textContent = '.scan-results .sr-section{display:flex;align-items:center;gap:.7rem;flex-wrap:wrap;padding:.65rem 0;border-bottom:1px solid #8884}.scan-results .sr-swatch{display:inline-block;width:1em;height:1em;border:1px solid #8888;border-radius:50%;vertical-align:middle}.scan-results .sr-note{white-space:pre-wrap;overflow-wrap:anywhere}.scan-results .sr-choice{display:block;width:100%;text-align:left;margin:.4rem 0}.scan-results .sr-section b{min-width:2.5rem}.scan-results h1,.scan-results .panel{overflow-wrap:anywhere}';
    document.head.append(s);
  }
  async function request(path, token, body) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const r = await fetch(api + path, {
        method: body ? 'POST' : 'GET',
        headers: body ? {'Content-Type': 'application/json'} : {Authorization: 'Bearer ' + token},
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal, cache: 'no-store'
      });
      if (!r.ok) throw Error('Błąd połączenia');
      return await r.json();
    } finally { clearTimeout(timer); }
  }
  function show(container, index, again) {
    styles();
    const id = {}; active.set(container, id);
    const root = node('section', null, 'scan-results');
    container.replaceChildren(root);
    const current = () => active.get(container) === id && root.parentNode === container;
    const restart = () => { active.delete(container); if (typeof again === 'function') again(); };
    const actions = () => root.append(button('Szukaj ponownie', restart));
    const label = () => root.append(node('span', index, 'tag'));
    const match = String(index ?? '').trim().match(/^(\d+)\s*\/\s*(\d+)$/);
    if (!match) { label(); root.append(node('h1', 'Nieprawidłowy indeks')); actions(); return; }
    const [, clientNumber, patternNumber] = match;
    label(); root.append(node('h1', 'Szukam wzoru…'));
    function render(sheets, client) {
      if (!current()) return;
      root.replaceChildren(); label();
      const rows = sheets.Wzory.slice(1).filter(r => String(r[3]) === String(client[0]) && same(r[1], patternNumber));
      const row = rows.sort((a, b) => Number(b[0]) - Number(a[0]))[0];
      root.append(node('h1', row ? (row[2] || 'Wzór nr ' + patternNumber) : 'Nie znaleziono wzoru nr ' + patternNumber));
      root.append(node('p', 'Klient nr ' + client[1] + ' · ' + client[2], 'muted'));
      if (row) {
        const sections = sheets.Sekcje.slice(1).filter(r => String(r[0]) === String(row[0]) && (r[2] || r[3])).sort((a, b) => Number(a[1]) - Number(b[1]));
        const colors = new Map((sheets.kolor || []).slice(1).map(r => [String(r[0]).trim().toLowerCase(), r[1]]));
        const panel = node('div', null, 'panel');
        panel.append(node('h2', 'Sekcje i wałki'));
        if (!sections.length) panel.append(node('p', 'Brak zapisanych sekcji.', 'muted'));
        for (const r of sections) {
          const line = node('div', null, 'sr-section');
          line.append(node('b', r[1] || '—'));
          const hex = String(r[4] || colors.get(String(r[2]).trim().toLowerCase()) || '');
          if (/^#[0-9a-f]{6}$/i.test(hex)) {
            const swatch = node('span', null, 'sr-swatch'); swatch.style.backgroundColor = hex; line.append(swatch);
          }
          line.append(node('span', r[2] || '—'), node('span', 'Anilox: ' + (r[3] || '—'), 'muted'));
          panel.append(line);
        }
        root.append(panel);
        const notes = sheets.Uwagi.slice(1).filter(r => String(r[0]) === String(row[0]) && r[3]);
        if (notes.length) {
          root.append(node('h2', 'Uwagi'));
          for (const n of notes) {
            const p = node('div', null, 'panel');
            p.append(node('p', n[3], 'sr-note'), node('small', [n[1], n[2]].filter(Boolean).join(' · '), 'muted'));
            root.append(p);
          }
        }
      }
      actions();
    }
    async function load() {
      try {
        if (!guest || Date.parse(guest.expiresAt) <= Date.now()+30000) {
          guest = await request('login', null, {name: 'Gość', pin: ''});
        }
        const login = guest;
        if (!login.token || login.user?.role !== 'guest') throw Error('Brak sesji gościa');
        const data = await request('bootstrap', login.token);
        if (!current()) return;
        const sheets = data.sheets;
        if (!['Klienci', 'Wzory', 'Sekcje', 'Uwagi'].every(k => Array.isArray(sheets?.[k]))) throw Error('Niepełne dane');
        const clients = sheets.Klienci.slice(1).filter(r => same(r[1], clientNumber));
        if (clients.length === 1) return render(sheets, clients[0]);
        root.replaceChildren(); label();
        root.append(node('h1', clients.length ? 'Wybierz klienta' : 'Nie znaleziono klienta'));
        root.append(node('p', 'Klient nr ' + clientNumber, 'muted'));
        for (const client of clients) {
          const b = button(client[2] || 'Klient ' + client[1], () => render(sheets, client));
          b.className = 'sr-choice'; root.append(b);
        }
        actions();
      } catch (_) {
        guest = null;
        if (!current()) return;
        root.replaceChildren(); label();
        root.append(node('h1', 'Nie udało się połączyć z bazą'), node('p', 'Sprawdź połączenie i spróbuj ponownie.', 'muted'));
        root.append(button('Spróbuj ponownie', () => show(container, index, again), true)); actions();
      }
    }
    load();
  }
  window.ScanResults = {show};
})();
