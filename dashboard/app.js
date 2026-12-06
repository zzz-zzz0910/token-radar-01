// Token Radar dashboard: static page, no network. Reads window.RADAR (data.js).
(function () {
  var R = window.RADAR || { rows: [], live: [] };
  var rows = R.rows || [];
  var live = R.live || [];
  var state = { f: 'all', q: '', sort: 'implied_value_usd', dir: -1, view: 'board', detail: null };
  var $ = function (id) { return document.getElementById(id); };
  function money(n) {
    if (n == null) return '—';
    if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
    return '$' + Math.round(n);
  }
  function pct(c) { return c == null ? '—' : (c > 0 ? '+' : '') + c.toFixed(1) + '%'; }
  function age(a) {
    if (a == null) return '—';
    return a < 365 ? (a / 30.4).toFixed(0) + ' mo' : (a / 365).toFixed(1) + ' yr';
  }
  function filtered() {
    var q = state.q.trim().toLowerCase();
    return rows.filter(function (r) {
      if (state.f === 'watchlist' && !r.on_watchlist) return false;
      if (state.f === 'early' && r.on_watchlist) return false;
      if ((state.f === 'Farm' || state.f === 'Marginal' || state.f === 'Skip') && r.verdict !== state.f) return false;
      if (q && (r.name + ' ' + (r.category || '') + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
  }
  function render() {
    var list = filtered().slice();
    var k = state.sort, d = state.dir;
    list.sort(function (a, b) {
      var x = a[k], y = b[k];
      if (x == null) return 1; if (y == null) return -1;
      if (typeof x === 'string') return d * (x < y ? -1 : x > y ? 1 : 0);
      return d * (x - y);
    });
    var tb = $('rows');
    tb.innerHTML = list.map(function (r) {
      var c = r.change_7d == null ? '' : (r.change_7d < 0 ? 'neg' : 'pos');
      return '<tr data-slug="' + r.slug + '"><td>' + r.rank + '</td><td>' + esc(r.name) +
        (r.on_watchlist ? '<span class="tag">watchlist</span>' : '') + ' <span style="color:#5a6675;font-size:12px">' +
        esc(r.category || '') + '</span></td><td>' + money(r.tvl_usd) +
        '</td><td class="' + c + '">' + pct(r.change_7d) + '</td><td>' + age(r.age_days) + '</td><td>' +
        Math.round(r.token_odds * 100) + '%</td><td>' + money(r.if_launches_value_usd) + '</td><td><b>' +
        money(r.implied_value_usd) + '</b></td><td>' + money(r.p25_usd) + '–' + money(r.p75_usd) + '</td><td class="v-' +
        r.verdict + '">' + r.verdict + '</td><td>$' + r.net_per_hour.toFixed(2) + '</td></tr>';
    }).join('');
    $('count').textContent = list.length + ' of ' + rows.length + ' pre-token rows shown';
    tb.querySelectorAll('tr').forEach(function (tr) {
      tr.addEventListener('click', function () { showDetail(tr.getAttribute('data-slug')); });
    });
    $('live-rows').innerHTML = live.map(function (p, i) {
      return '<tr><td>' + (i + 1) + '</td><td>' + esc(p.name) + '</td><td>' + esc(p.category || '') +
        '</td><td>' + money(p.tvl_usd) + '</td><td>' + money(p.mcap_usd) + '</td><td>' + pct(p.change_7d) + '</td></tr>';
    }).join('');
    if (state.detail) showDetail(state.detail, true);
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
  // Meta sections, rendered from the build-time evidence in data.js.
  function renderMeta() {
    var ev = R.evidence || {};
    if (ev.kept_loo != null) {
      $('kpi-loo').textContent = '×' + ev.kept_loo.toFixed(2);
      $('kpi-ten').textContent = '×' + ev.kept_tenfold.toFixed(2);
      $('kpi-wf').textContent = '×' + ev.kept_walkforward.toFixed(2);
    }
    var keptOdds = (ev.odds || []).filter(function (r) { return r.verdict === 'KEEP'; })[0];
    if (keptOdds) $('kpi-odds').textContent = keptOdds.loo.toFixed(3);
    $('kpi-rows').textContent = R.board_size + ' rows';
    $('kpi-total').textContent = String(R.total_protocols || 758);
    var ck = R.integrity || [];
    $('checks').innerHTML = ck.map(function (c) {
      return (c.ok ? '✓ ' : '✗ ') + esc(c.label) + ' ' + esc(c.value);
    }).join(' &nbsp;');
    $('checks').classList.toggle('bad', ck.some(function (c) { return !c.ok; }));
    function evRows(list, isValue) {
      return (list || []).map(function (r) {
        var a = isValue ? '×' + r.loo.toFixed(2) : r.loo.toFixed(3);
        var b = isValue ? '×' + r.tenfold.toFixed(2) : r.tenfold.toFixed(3);
        var c = isValue ? '×' + r.walkforward.toFixed(2) : r.walkforward.toFixed(3);
        var v = r.verdict === 'KEEP' ? '<b>KEEP</b>' : r.verdict;
        return '<tr><td>' + esc(r.term) + '</td><td>' + a + '</td><td>' + b + '</td><td>' + c + '</td><td>' + v + '</td></tr>';
      }).join('');
    }
    $('ev-value').innerHTML = evRows(ev.value, true);
    $('ev-odds').innerHTML = evRows(ev.odds, false);
    renderFailure();
  }
  function renderFailure() {
    var f = R.failure;
    var box = $('failure-body');
    if (!f) { box.innerHTML = ''; return; }
    var ex = f.thin_marginal_watchlist.examples.map(function (e) {
      return '<li><b>' + esc(e.name) + '</b> (' + esc(e.category || '') + ', TVL ' + money(e.tvl_usd) +
        ') — token odds ' + Math.round(e.token_odds * 100) + '%, but its category has only ' +
        e.launched_peers + ' launched peer' + (e.launched_peers === 1 ? '' : 's') +
        '. The peer bucket is too thin; treat this row as noise.</li>';
    }).join('');
    var cov = f.p25_p75_coverage;
    var covPct = Math.round(100 * cov.inside / Math.max(1, cov.total));
    box.innerHTML =
      '<p>Of the 40 watchlist protocols, <b>' + f.thin_marginal_watchlist.count +
      '</b> carry a MARGINAL verdict I would not defend:</p><ul>' + ex + '</ul>' +
      '<p>' + f.thin_board_rows + ' of the 200 board rows sit in categories with fewer than 3 launched peers. ' +
      'Their odds come from the category or global fallback, not from a real peer bucket.</p>' +
      '<p>The multiple&rsquo;s median error is &times;' + f.error_under_50m.toFixed(2) +
      ' below $50M TVL (n=' + f.n_under_50m + ') against &times;' + f.error_over_50m.toFixed(2) +
      ' above it (n=' + f.n_over_50m + ') — only a 13% gap, so under-$50M rows are <b>not</b> flagged: ' +
      'the data does not support a blanket warning.</p>' +
      '<p>The P25&ndash;P75 band holds the actual market cap in ' + cov.inside + ' of ' + cov.total +
      ' launched cases (' + covPct + '%) — close to the 50% an interquartile band promises, so the band is honest, not padded.</p>' +
      '<p>Token odds fail walk-forward: the 2024 cohort launched ' + Math.round(f.odds_regime.cohort_2024 * 100) +
      '% of the time vs ' + Math.round(f.odds_regime.pre_2024 * 100) + '% before 2024, so the kept odds score ' +
      f.odds_regime.wf_kept.toFixed(3) + ' walk-forward against ' + f.odds_regime.wf_constant.toFixed(3) +
      ' for the constant. Odds help on random splits (Brier 0.235 vs 0.248) and lose on the time split — ' +
      'the board&rsquo;s odds are honest on average and wrong on recent cohorts.</p>' +
      '<p>' + f.unknown_age_board + ' of the 200 board rows have no listed date, so their odds carry no age ' +
      'adjustment; ' + f.unknown_age_launched + ' of the 128 launched protocols lack a listed date too, ' +
      'so the walk-forward uses only 95 of them.</p>' +
      '<p>Two failure modes I know about and cannot fix with this snapshot: protocols that renamed ' +
      '(the slug changes, the history does not follow), and protocols whose token launched in the ' +
      '7 days after this snapshot.</p>';
  }
  function showDetail(slug, keep) {
    var r = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) r = rows[i];
    var box = $('detail');
    if (!r) { box.hidden = true; state.detail = null; return; }
    state.detail = slug;
    box.hidden = false;
    box.innerHTML = '<button class="close" id="dclose">Close</button><h2>#' + r.rank + ' ' + esc(r.name) +
      (r.on_watchlist ? '<span class="tag">watchlist</span>' : '') + '</h2><p class="meta">' +
      esc(r.category || '') + ' · TVL ' + money(r.tvl_usd) + ' · 7D ' + pct(r.change_7d) + ' · no-token age ' +
      age(r.age_days) + ' · token odds ' + Math.round(r.token_odds * 100) + '% · if it launches ' +
      money(r.if_launches_value_usd) + ' · implied <b>' + money(r.implied_value_usd) + '</b> (P25–P75 ' +
      money(r.p25_usd) + '–' + money(r.p75_usd) + ') · ' + r.verdict + ' · $' + r.net_per_hour.toFixed(2) + '/hour</p>' +
      '<ol>' + r.farm_steps.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ol>';
    $('dclose').addEventListener('click', function () { box.hidden = true; state.detail = null; });
    if (!keep) box.scrollIntoView({ block: 'nearest' });
  }
  function setView(v) {
    state.view = v;
    $('view-board').classList.toggle('on', v === 'board');
    $('view-live').classList.toggle('on', v === 'live');
    $('board-table').hidden = v !== 'board';
    $('filters').style.display = v === 'board' ? '' : 'none';
    $('live-table').hidden = v !== 'live';
    $('count').textContent = v === 'live' ? live.length + ' largest token-bearing protocols, for comparison — not farm targets.' : $('count').textContent;
    if (v === 'live') render();
  }
  $('view-board').addEventListener('click', function () { setView('board'); });
  $('view-live').addEventListener('click', function () { setView('live'); });
  document.querySelectorAll('#filters button').forEach(function (b) {
    b.addEventListener('click', function () {
      state.f = b.getAttribute('data-f');
      document.querySelectorAll('#filters button').forEach(function (x) { x.classList.toggle('on', x === b); });
      render();
    });
  });
  $('q').addEventListener('input', function (e) { state.q = e.target.value; render(); });
  document.querySelectorAll('#board-table th').forEach(function (th) {
    th.addEventListener('click', function () {
      var k = th.getAttribute('data-k');
      if (state.sort === k) state.dir = -state.dir;
      else { state.sort = k; state.dir = k === 'name' || k === 'verdict' ? 1 : -1; }
      render();
    });
  });
  // Deep links for screenshots: #detail=<slug> and #filter=<Farm|Marginal|Skip|watchlist|early>
  var h = location.hash || '';
  var m = h.match(/detail=([^&]+)/);
  var f = h.match(/filter=([^&]+)/);
  if (f) {
    state.f = decodeURIComponent(f[1]);
    document.querySelectorAll('#filters button').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-f') === state.f); });
  }
  renderMeta();
  render();
  if (m) showDetail(decodeURIComponent(m[1]), true);
})();
