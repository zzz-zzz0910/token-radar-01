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
      if (state.f === 'early' && (r.on_watchlist || r.off_list)) return false;
      if (state.f === 'offlist' && !r.off_list) return false;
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
        (r.on_watchlist ? '<span class="tag">watchlist</span>' : '') + (r.off_list ? '<span class="tag l7">off-list</span>' : '') + ' <span style="color:#5a6675;font-size:12px">' +
        esc(r.category || '') + '</span></td><td>' + money(r.tvl_usd) +
        '</td><td class="' + c + '">' + pct(r.change_7d) + '</td><td>' + age(r.age_days) + '</td><td>' +
        Math.round(r.token_odds * 100) + '%<span class="oddsbar"><i style="width:' + Math.round(r.token_odds * 100) + '%"></i></span></td><td>' + money(r.if_launches_value_usd) + '</td><td><b>' +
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
  function showDetail(slug, keep) {
    var r = null;
    for (var i = 0; i < rows.length; i++) if (rows[i].slug === slug) r = rows[i];
    var box = $('detail');
    if (!r) { box.hidden = true; state.detail = null; return; }
    state.detail = slug;
    box.hidden = false;
    box.innerHTML = '<button class="close" id="dclose">Close</button><h2>#' + r.rank + ' ' + esc(r.name) +
      (r.on_watchlist ? '<span class="tag">watchlist</span>' : '') + (r.off_list ? '<span class="tag l7">off-list</span>' : '') + '</h2><p class="meta">' +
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
  // Deep links for screenshots: #detail=<slug> and #filter=<Farm|Marginal|Skip|watchlist|early|offlist>
  var h = location.hash || '';
  var m = h.match(/detail=([^&]+)/);
  var f = h.match(/filter=([^&]+)/);
  if (f) {
    state.f = decodeURIComponent(f[1]);
    document.querySelectorAll('#filters button').forEach(function (x) { x.classList.toggle('on', x.getAttribute('data-f') === state.f); });
  }
  render();
  if (m) showDetail(decodeURIComponent(m[1]), true);
})();
