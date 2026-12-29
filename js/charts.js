function chartTheme() {
  const cs = getComputedStyle(document.documentElement);
  return {
    text: cs.getPropertyValue('--muted').trim() || '#94a3b8',
    grid: cs.getPropertyValue('--border').trim() || '#273244',
    accent: cs.getPropertyValue('--accent').trim() || '#f472b6',
    accent2: cs.getPropertyValue('--accent2').trim() || '#34d399',
    surface: cs.getPropertyValue('--surface').trim() || '#111827',
  };
}
function chartBaseOptions() {
  const t = chartTheme();
  return {
    responsive: true, maintainAspectRatio: false,
    scales: {
      x: { ticks: { color: t.text }, grid: { color: t.grid } },
      y: { ticks: { color: t.text }, grid: { color: t.grid } },
    },
    plugins: { legend: { labels: { color: t.text } } },
  };
}
function destroyChart(canvas) {
  if (canvas && canvas._chartInstance) { canvas._chartInstance.destroy(); canvas._chartInstance = null; }
}
function renderRankChart(rankData) {
  const c = document.getElementById('rank-chart'); if (!c) return;
  destroyChart(c); if (!rankData?.length) return;
  const t = chartTheme(), opts = chartBaseOptions();
  opts.plugins.legend.display = false; opts.scales.y.reverse = true;
  c._chartInstance = new Chart(c, {
    type: 'line',
    data: { labels: rankData.map((_, i) => i + 1), datasets: [{ label: 'Rank', data: rankData, borderColor: t.accent, backgroundColor: t.accent + '22', fill: true, tension: .3, pointRadius: 0 }] },
    options: opts,
  });
}
function renderPlaycountChart(monthly) {
  const c = document.getElementById('playcount-chart'); if (!c) return;
  destroyChart(c); if (!monthly?.length) return;
  const t = chartTheme(), opts = chartBaseOptions();
  opts.plugins.legend.display = false;
  c._chartInstance = new Chart(c, {
    type: 'bar',
    data: { labels: monthly.map((m) => m.start_date.slice(0, 7)), datasets: [{ label: 'Plays', data: monthly.map((m) => m.count), backgroundColor: t.accent, borderRadius: 4 }] },
    options: opts,
  });
}
function renderAdminRegChart(regs) {
  const c = document.getElementById('admin-reg-chart'); if (!c) return;
  destroyChart(c); if (!regs?.length) return;
  const t = chartTheme(), opts = chartBaseOptions();
  opts.plugins.legend.display = false;
  c._chartInstance = new Chart(c, {
    type: 'bar',
    data: { labels: regs.map((r) => r.date.slice(5)), datasets: [{ label: 'Regs', data: regs.map((r) => r.count), backgroundColor: t.accent2, borderRadius: 4 }] },
    options: opts,
  });
}