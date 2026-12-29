const darkChartDefaults = {
  scales: {
    x: { ticks: { color: '#94a3b8' }, grid: { color: '#1e293b' } },
    y: { ticks: { color: '#94a3b8' }, grid: { color: '#1e293b' } },
  },
  plugins: {
    legend: { labels: { color: '#e2e8f0' } },
  },
};

function destroyChart(canvas) {
  if (canvas && canvas._chartInstance) {
    canvas._chartInstance.destroy();
    canvas._chartInstance = null;
  }
}

function renderRankChart(rankData) {
  const canvas = document.getElementById('rank-chart');
  if (!canvas) return;
  destroyChart(canvas);
  if (!rankData || !rankData.length) return;

  canvas._chartInstance = new Chart(canvas, {
    type: 'line',
    data: {
      labels: rankData.map((_, i) => i + 1),
      datasets: [{
        label: 'Ранг',
        data: rankData,
        borderColor: '#f472b6',
        backgroundColor: 'rgba(244,114,182,0.12)',
        fill: true,
        tension: 0.3,
        pointRadius: 0,
      }],
    },
    options: {
      ...darkChartDefaults,
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        ...darkChartDefaults.scales,
        y: { reverse: true, ...darkChartDefaults.scales.y },
      },
    },
  });
}

function renderPlaycountChart(monthly) {
  const canvas = document.getElementById('playcount-chart');
  if (!canvas) return;
  destroyChart(canvas);
  if (!monthly || !monthly.length) return;

  canvas._chartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: monthly.map((m) => m.start_date.slice(0, 7)),
      datasets: [{
        label: 'Игры',
        data: monthly.map((m) => m.count),
        backgroundColor: '#f472b6',
        borderRadius: 4,
      }],
    },
    options: {
      ...darkChartDefaults,
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
    },
  });
}

function renderAdminRegChart(registrations) {
  const canvas = document.getElementById('admin-reg-chart');
  if (!canvas) return;
  destroyChart(canvas);
  if (!registrations || !registrations.length) return;

  canvas._chartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: registrations.map((r) => r.date.slice(5)),
      datasets: [{
        label: 'Регистрации',
        data: registrations.map((r) => r.count),
        backgroundColor: '#34d399',
        borderRadius: 4,
      }],
    },
    options: {
      ...darkChartDefaults,
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { display: false } },
    },
  });
}