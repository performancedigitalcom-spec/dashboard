/* Budgets, tactic filter and targeting — all from the Asana campaign orders (dataset `asana`).
   Internal only: nothing here is drawn into the PDF export (pdf.js builds its pages from its own data). */
(function () {
  const PD = window.PD;
  const nf = d3.format(',');
  const pct = (v) => (v == null || !isFinite(v) ? '—' : d3.format('.2%')(v));
  const money = (v) => '$' + d3.format(',.0f')(v);
  const kmoney = (v) => (v >= 1000 ? '$' + d3.format(',.1~f')(v / 1000) + 'K' : '$' + d3.format(',.0f')(v));
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  };
  const get = (id) => {
    const r = PD.data ? PD.data(id) : dash.data(id);
    return r && r.status === 'ok' ? r.data : null;
  };
  const MONTHS = d3.utcFormat('%B %Y');
  const SHORT = d3.utcFormat('%b %-d, %Y');
  const mDate = (m) => new Date(m + '-01T00:00:00Z');
  const addM = (m, n) => {
    const d = mDate(m);
    d.setUTCMonth(d.getUTCMonth() + n);
    return d.toISOString().slice(0, 7);
  };

  // tactics: Asana budget key -> label and the dashboard channels that deliver it
  const TAC = [
    { k: 'CTV', label: 'Connected TV', ch: ['CTV'] },
    { k: 'Display', label: 'Display', ch: ['Display'] },
    { k: 'Native', label: 'Native', ch: ['Native'] },
    { k: 'Audio', label: 'Streaming audio', ch: ['Audio'] },
    { k: 'DOOH', label: 'Digital out-of-home', ch: ['DOOH'] },
    { k: 'Meta', label: 'Meta', ch: ['Meta'] },
    { k: 'TikTok', label: 'TikTok', ch: ['TikTok'] },
    { k: 'Search', label: 'Google Search', ch: ['Search'] },
    { k: 'YouTube', label: 'YouTube', ch: ['YouTube'] },
    { k: 'App', label: 'Google App', ch: ['App'] },
    { k: 'Email', label: 'Email', ch: [] },
  ];
  const TBY = Object.fromEntries(TAC.map((t) => [t.k, t]));
  const VIDEO = new Set(['CTV', 'YouTube', 'TikTok']);
  const tacOfChannel = (ch) => (TAC.find((t) => t.ch.includes(ch)) || { k: ch }).k;
  const lineTacs = (l) => (Array.isArray(l.t) ? l.t : [l.t]);

  const S = { month: null, min: 0, tacEl: null };
  PD.asanaState = S;

  // ---------- header: tactic filter ----------
  const selTac = document.getElementById('pd-tactic');
  if (selTac) {
    selTac.addEventListener('change', () => {
      const v = selTac.value || null;
      dash.setParams({ tactic: v });
    });
  }
  const tactic = () => {
    const t = dash.params().tactic;
    return t && TBY[t] ? t : null;
  };

  // budget of one client for a month (optionally one tactic): { total, by: {tac: amt}, shared: bool }
  function budgetOf(rec, month, tac) {
    const out = { total: 0, by: {}, shared: false, lines: [] };
    if (!rec) return out;
    for (const o of rec.orders) {
      for (const l of o.lines) {
        if (month < l.frm || month > l.to) continue;
        const ts = lineTacs(l);
        if (tac && !ts.includes(tac)) continue;
        out.total += l.amt;
        const key = ts.join(' + ');
        out.by[key] = (out.by[key] || 0) + l.amt;
        if (ts.length > 1) out.shared = true;
        out.lines.push({ ...l, order: o });
      }
    }
    return out;
  }

  // delivery per client per channel in a period (from the `camps` calc)
  function deliveryIndex(periodId, fixed) {
    const r0 = fixed ? dash.data('camps') : null;
    const camps = (fixed ? (r0 && r0.status === 'ok' ? r0.data : null) : get('camps')) || [];
    const idx = new Map();
    for (const r of camps) {
      if (r.period !== periodId) continue;
      const tac = tacOfChannel(r.channel);
      for (const k of [r.client + '|*', r.client + '|' + tac]) {
        let o = idx.get(k);
        if (!o) idx.set(k, (o = { imp: 0, clk: 0, plays: 0, p100: 0 }));
        o.imp += r.imp || 0;
        o.clk += r.clk || 0;
        o.plays += r.plays || 0;
        o.p100 += r.p100 || 0;
      }
    }
    return idx;
  }

  function render(st, period) {
    const A = get('asana');
    const box = document.getElementById('asana-sec');
    if (!box) return;
    const all = st.client === 'All clients';
    const recs = A && A.clients ? A.clients : [];
    const byClient = new Map(recs.map((r) => [r.client, r]));
    const tac = tactic();
    const latest = PD.latest || (period && period.end) || new Date().toISOString().slice(0, 10);
    if (!S.month) S.month = latest.slice(0, 7);

    // tactic select options: every tactic seen in orders or delivery
    if (selTac) {
      const seen = new Set();
      for (const r of recs) for (const o of r.orders) for (const l of o.lines) lineTacs(l).forEach((t) => seen.add(t));
      for (const c of get('campaigns') || []) seen.add(tacOfChannel(c.channel));
      const opts = [{ v: '', l: 'All tactics' }, ...TAC.filter((t) => seen.has(t.k)).map((t) => ({ v: t.k, l: t.label }))];
      const want = opts.map((o) => o.v + '|' + o.l).join(';');
      if (selTac.dataset.opts !== want) {
        selTac.replaceChildren(...opts.map((o) => Object.assign(document.createElement('option'), { value: o.v, textContent: o.l })));
        selTac.dataset.opts = want;
      }
      selTac.value = tac || '';
    }

    // with a tactic chosen, the client menu only lists clients running it (order this month or delivery this period)
    const live = deliveryIndex('last7', true);
    const inPeriod = period ? deliveryIndex(period.period) : new Map();
    const selClient = document.getElementById('pd-client');
    if (selClient && tac) {
      const keep = (c) => c === 'All clients' || c === st.client || budgetOf(byClient.get(c), S.month, tac).total > 0 || (inPeriod.get(c + '|' + tac) || {}).imp > 0;
      [...selClient.options].forEach((op) => {
        if (!keep(op.value)) op.remove();
      });
      selClient.dataset.sig = 'filtered:' + tac; // makes the next draw rebuild the full list
    }

    groupClients(selClient, live, st.client, tac);

    box.hidden = false;
    document.getElementById('budget-card').hidden = !all || !!window.PD_LIMITED;
    document.getElementById('target-card').hidden = all;
    if (all) drawBudgets(recs, byClient, tac, period, live, inPeriod, st);
    else drawTargeting(byClient.get(st.client), st);
  }

  // ---------- client menu: live clients first, then the rest ----------
  // "Live" = delivered impressions in the last 7 days (any platform), the same rule as the Delivering status.
  function groupClients(sel, live, current, tac) {
    if (!sel) return;
    const lab = new Map([...sel.querySelectorAll('option')].map((o) => [o.value, o.textContent]));
    const opts = [...lab.keys()];
    if (!opts.length) return;
    const isLive = (c) => ((live.get(c + '|' + (tac || '*')) || {}).imp || 0) > 0;
    const rest = opts.filter((c) => c !== 'All clients');
    const on = rest.filter(isLive).sort((a, b) => a.localeCompare(b));
    const off = rest.filter((c) => !isLive(c)).sort((a, b) => a.localeCompare(b));
    const sig = 'g:' + (tac || '') + ':' + on.join('|') + '#' + off.join('|');
    if (sel.dataset.grouped === sig && sel.querySelector('optgroup')) { sel.value = current; return; }
    const mk = (v) => Object.assign(document.createElement('option'), { value: v, textContent: lab.get(v) || v });
    const kids = [];
    if (opts.includes('All clients')) kids.push(mk('All clients'));
    if (on.length) {
      const g = document.createElement('optgroup');
      g.label = `Live now — ${tac ? TBY[tac].label + ' ' : ''}delivered in the last 7 days (${on.length})`;
      g.append(...on.map(mk));
      kids.push(g);
    }
    if (off.length) {
      const g = document.createElement('optgroup');
      g.label = `Not delivering${tac ? ' ' + TBY[tac].label : ''} (${off.length})`;
      g.append(...off.map(mk));
      kids.push(g);
    }
    sel.replaceChildren(...kids);
    sel.dataset.grouped = sig;
    sel.value = current;
  }

  // ---------- All clients: clients by monthly budget (+ tactic view) ----------
  function drawBudgets(recs, byClient, tac, period, live, inPeriod, st) {
    const card = document.getElementById('budget-card');
    const title = card.querySelector('h3');
    const tl = tac ? TBY[tac].label : null;
    title.textContent = tac ? `${tl} — clients, budgets and delivery` : 'Clients by monthly budget';
    const showMoney = st.spend;
    card.querySelector('.pd-bud-off').hidden = showMoney;
    card.querySelector('.pd-bud-body').hidden = !showMoney;
    if (!showMoney) return;

    // month stepper bounds
    let lo = '9999-12', hi = '0000-01';
    for (const r of recs) for (const o of r.orders) for (const l of o.lines) { if (l.frm < lo) lo = l.frm; if (l.to > hi) hi = l.to; }
    const mEl = card.querySelector('.pd-bud-month b');
    mEl.textContent = MONTHS(mDate(S.month));
    card.querySelector('[data-m="-1"]').disabled = S.month <= lo;
    card.querySelector('[data-m="1"]').disabled = S.month >= hi;

    // rows: every client with a budget this month; with a tactic, also clients delivering it without an order
    const names = new Set(recs.map((r) => r.client));
    if (tac) for (const k of inPeriod.keys()) { const [c, t] = k.split('|'); if (t === tac) names.add(c); }
    let rows = [...names].map((c) => {
      const rec = byClient.get(c);
      const b = budgetOf(rec, S.month, tac);
      const all = budgetOf(rec, S.month, null);
      const d = inPeriod.get(c + '|' + (tac || '*')) || { imp: 0, clk: 0, plays: 0, p100: 0 };
      const l7 = live.get(c + '|' + (tac || '*'));
      const ends = b.lines.length ? b.lines.map((x) => x.order.end).sort().slice(-1)[0] : null;
      const starts = b.lines.length ? b.lines.map((x) => x.order.start).sort()[0] : null;
      let status = 'none';
      if (l7 && l7.imp > 0) status = 'on';
      else if (b.total > 0 && starts && starts > (PD.latest || '')) status = 'upcoming';
      else if (b.total > 0) status = 'off';
      return { c, rec, b, all, d, status, ends, onDash: rec ? rec.on_dash : true };
    });
    rows = rows.filter((r) => r.b.total > 0 || (tac && r.d.imp > 0));
    const counts = { all: rows.length };
    const TH = [1000, 2000, 5000, 10000];
    for (const t of TH) counts[t] = rows.filter((r) => r.b.total >= t).length;
    if (S.min) rows = rows.filter((r) => r.b.total >= S.min);
    rows.sort((a, b) => b.b.total - a.b.total || b.d.imp - a.d.imp || a.c.localeCompare(b.c));

    // budget chips
    const chips = card.querySelector('.pd-bud-chips');
    chips.replaceChildren(
      ...[[0, 'All', counts.all], ...TH.map((t) => [t, '$' + t / 1000 + 'K+', counts[t]])].map(([v, lab, n]) => {
        const b = el('button', null);
        b.type = 'button';
        b.setAttribute('aria-pressed', String(S.min === v));
        b.append(el('span', null, lab), el('em', null, String(n)));
        b.addEventListener('click', () => { S.min = v; render(PD.state(), PD.period); });
        return b;
      })
    );

    // summary
    const sum = rows.reduce((a, r) => a + r.b.total, 0);
    const on = rows.filter((r) => r.status === 'on').length;
    const imp = rows.reduce((a, r) => a + r.d.imp, 0);
    const clk = rows.reduce((a, r) => a + r.d.clk, 0);
    const plays = rows.reduce((a, r) => a + r.d.plays, 0);
    const p100 = rows.reduce((a, r) => a + r.d.p100, 0);
    const stats = [
      ['Clients', nf(rows.length), S.min ? `with ${'$' + S.min / 1000 + 'K'}+ a month` : tac ? `running ${tl}` : 'with a budget this month'],
      [tac ? `${tl} budget` : 'Combined budget', money(sum), MONTHS(mDate(S.month))],
      ['Delivering now', `${on} of ${rows.length}`, 'impressions in the last 7 days'],
      ['Impressions', d3.format('.3~s')(imp).replace('G', 'B'), period ? period.label : ''],
    ];
    if (tac && VIDEO.has(tac) && plays) stats.push(['Video completion', d3.format('.1%')(p100 / plays), `${nf(p100)} complete views`]);
    else stats.push(['CTR', pct(imp ? clk / imp : null), `${nf(clk)} clicks`]);
    card.querySelector('.pd-bud-stats').replaceChildren(
      ...stats.map(([a, b, c]) => {
        const d = el('div', 'pd-bud-stat');
        d.append(el('div', 'lbl', a), el('div', 'val', b), el('div', 'sub', c));
        return d;
      })
    );

    // table
    const max = d3.max(rows, (r) => r.b.total) || 1;
    const vid = tac && VIDEO.has(tac);
    const thead = card.querySelector('thead tr');
    const head = ['Client', tac ? `${tl} budget / month` : 'Budget / month', tac ? 'Share of client budget' : 'Tactics this month', 'Impressions', vid ? 'Completion' : 'CTR', 'Status', 'Order ends'];
    thead.replaceChildren(...head.map((h, i) => el('th', i === 0 || i === 2 || i === 5 ? 'txt' : null, h)));
    const tb = card.querySelector('tbody');
    tb.replaceChildren();
    for (const r of rows) {
      const tr = el('tr');
      const c0 = el('td', 'pd-bud-name');
      if (r.onDash) {
        const a = el('button', 'pd-linkbtn', r.c);
        a.type = 'button';
        a.addEventListener('click', () => { dash.setParams({ client: r.c }); window.scrollTo({ top: 0, behavior: 'smooth' }); });
        c0.append(a);
      } else {
        c0.append(el('span', null, r.c), el('small', 'pd-bud-note', 'Not running yet — no delivery data'));
      }
      const c1 = el('td', 'pd-bud-amt');
      if (r.b.total > 0) {
        const barw = el('div', 'pd-bud-bar');
        const i = el('i');
        i.style.width = (r.b.total / max) * 100 + '%';
        barw.append(i);
        c1.append(el('span', null, money(r.b.total) + (r.b.shared ? '*' : '')), barw);
        if (r.b.shared) c1.title = 'Shared with another tactic on the order';
      } else c1.append(el('span', 'pd-muted', r.rec ? 'Order on file, budget not itemized' : 'No order in Asana'));
      const c2 = el('td', 'txt');
      if (tac) {
        c2.textContent = r.all.total ? d3.format('.0%')(r.b.total / r.all.total) + ' of ' + kmoney(r.all.total) : '—';
      } else {
        const wrap = el('div', 'pd-bud-tacs');
        Object.entries(r.b.by).sort((a, b) => b[1] - a[1]).forEach(([k, v]) => {
          const ch = el('span', 'pd-bud-tac');
          ch.append(el('b', null, k.split(' + ').map((x) => (TBY[x] ? TBY[x].label : x)).join(' + ')), el('span', null, kmoney(v)));
          wrap.append(ch);
        });
        c2.append(wrap);
      }
      const c3 = el('td', null, r.d.imp ? nf(r.d.imp) : '—');
      const c4 = el('td', null, vid ? (r.d.plays ? d3.format('.1%')(r.d.p100 / r.d.plays) : '—') : pct(r.d.imp ? r.d.clk / r.d.imp : null));
      const c5 = el('td', 'txt');
      const SL = { on: ['on', 'Delivering'], off: ['off', 'Not delivering'], upcoming: ['up', 'Starts ' + (r.b.lines[0] ? SHORT(new Date(r.b.lines.map((x) => x.order.start).sort()[0] + 'T00:00:00Z')) : '')], none: ['off', 'Not delivering'] };
      const s = SL[r.status];
      c5.append(el('span', 'pd-bud-st ' + s[0], s[1]));
      const c6 = el('td', null, r.ends ? SHORT(new Date(r.ends + 'T00:00:00Z')) : '—');
      if (r.ends && r.ends <= addM(S.month, 1) + '-31' && r.ends >= (PD.latest || '')) c6.classList.add('pd-bud-soon');
      tr.append(c0, c1, c2, c3, c4, c5, c6);
      tb.append(tr);
    }
    card.querySelector('.pd-bud-empty').hidden = rows.length > 0;
    const shared = rows.some((r) => r.b.shared);
    card.querySelector('.pd-bud-foot').textContent =
      'Budgets are the monthly paid-media investment sold on each Asana order (Google Search = ad spend + management fee; social media management, SEO and design are not counted). ' +
      (shared ? '* Budget shared by two tactics on the order. ' : '') +
      `Impressions and ${vid ? 'completion' : 'CTR'} cover ${period ? period.label.toLowerCase() : 'the selected period'}. ` +
      (get('asana') && get('asana').updated ? `Orders read ${SHORT(new Date(get('asana').updated + 'T00:00:00Z'))}.` : '');
  }

  // ---------- client page: targeting from Asana ----------
  function drawTargeting(rec, st) {
    const card = document.getElementById('target-card');
    const body = card.querySelector('.pd-tg-body');
    body.replaceChildren();
    const links = card.querySelector('.pd-tg-links');
    links.replaceChildren();
    if (!rec) {
      body.append(el('p', 'pd-muted', 'No campaign order for this client was found in Asana’s Campaigns project.'));
      return;
    }
    const t = rec.targeting || {};
    const F = [['goals', 'Goal'], ['geo', 'Geography'], ['audience', 'Audience'], ['interests', 'Interests & behaviors']];
    const grid = el('dl', 'pd-tg-grid');
    for (const [k, lab] of F) {
      if (!t[k]) continue;
      const d = el('div', 'pd-tg-item');
      d.append(el('dt', null, lab), el('dd', null, t[k]));
      grid.append(d);
    }
    body.append(grid);
    if (rec.note) body.append(el('p', 'pd-tg-note', rec.note));
    for (const o of rec.orders) {
      const a = el('a', 'pd-tg-order');
      a.href = o.url;
      a.target = '_blank';
      a.rel = 'noopener';
      const dates = `${SHORT(new Date(o.start + 'T00:00:00Z'))} – ${SHORT(new Date(o.end + 'T00:00:00Z'))}`;
      a.append(el('b', null, o.name), el('span', null, `${o.status} · ${dates}`));
      if (st.spend) {
        const b = budgetOf({ orders: [o] }, S.month, null);
        if (b.total) a.append(el('span', 'pd-tg-bud', `${MONTHS(mDate(S.month))}: ` + Object.entries(b.by).map(([k, v]) => `${k.split(' + ').map((x) => (TBY[x] ? TBY[x].label : x)).join(' + ')} ${money(v)}`).join(' · ')));
      }
      if (o.note) a.append(el('small', null, o.note));
      links.append(a);
    }
  }

  // month stepper
  document.querySelectorAll('#budget-card [data-m]').forEach((b) =>
    b.addEventListener('click', () => {
      S.month = addM(S.month, +b.dataset.m);
      render(PD.state(), PD.period);
    })
  );

  // run after the main page and its extras have drawn
  const orig = PD.extras;
  PD.extras = function (st, period) {
    const r = orig ? orig.apply(this, arguments) : undefined;
    try { render(st, period); } catch (e) { console.error('asana', e); }
    return r;
  };
})();
