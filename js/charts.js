function chColors() {
  const cs = getComputedStyle(document.documentElement);
  return {
    text: cs.getPropertyValue('--muted').trim() || '#94a3b8',
    grid: cs.getPropertyValue('--border').trim() || '#273244',
    accent: cs.getPropertyValue('--accent').trim() || '#f472b6',
    accent2: cs.getPropertyValue('--accent2').trim() || '#34d399',
  };
}
function chOpts() {
  const c = chColors();
  return {
    responsive: true, maintainAspectRatio: false,
    scales: { x: { ticks: { color: c.text }, grid: { color: c.grid } }, y: { ticks: { color: c.text }, grid: { color: c.grid } } },
    plugins: { legend: { labels: { color: c.text } } },
  };
}
function killChart(el) { if (el && el._chart) { el._chart.destroy(); el._chart = null; } }
function renderRankChart(data) {
  const el = document.getElementById('rank-chart'); if (!el) return;
  killChart(el); if (!data?.length) return;
  const c = chColors(), o = chOpts(); o.plugins.legend.display = false; o.scales.y.reverse = true;
  el._chart = new Chart(el, { type: 'line', data: { labels: data.map((_, i) => i + 1), datasets: [{ data, borderColor: c.accent, backgroundColor: c.accent + '22', fill: true, tension: .3, pointRadius: 0 }] }, options: o });
}
function renderPlaycountChart(monthly) {
  const el = document.getElementById('playcount-chart'); if (!el) return;
  killChart(el); if (!monthly?.length) return;
  const c = chColors(), o = chOpts(); o.plugins.legend.display = false;
  el._chart = new Chart(el, { type: 'bar', data: { labels: monthly.map((m) => m.start_date.slice(0, 7)), datasets: [{ data: monthly.map((m) => m.count), backgroundColor: c.accent, borderRadius: 4 }] }, options: o });
}
function renderAdminRegChart(regs) {
  const el = document.getElementById('admin-reg-chart'); if (!el) return;
  killChart(el); if (!regs?.length) return;
  const c = chColors(), o = chOpts(); o.plugins.legend.display = false;
  el._chart = new Chart(el, { type: 'bar', data: { labels: regs.map((r) => r.date.slice(5)), datasets: [{ data: regs.map((r) => r.count), backgroundColor: c.accent2, borderRadius: 4 }] }, options: o });
}