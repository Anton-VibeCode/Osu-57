const darkChartDefaults = {
  scales: {
    x: {
      ticks: { color: '#94a3b8' },
      grid: { color: '#1e293b' },
    },
    y: {
      ticks: { color: '#94a3b8' },
      grid: { color: '#1e293b' },
    },
  },
  plugins: {
    legend: { labels: { color: '#e2e8f0' } },
  },
};

function renderRankChart(rankData) {
  const canvas = document.getElementById('rank-chart');
  if (!canvas) return;

  // Уничтожаем старый график, если он уже был, чтобы не было наложения
  if (canvas._chartInstance) {
    canvas._chartInstance.destroy();
  }

  if (!rankData || !rankData.length) return;

  canvas._chartInstance = new Chart(canvas, {
    type: 'line',
    data: {
      labels: rankData.map((_, i) => i + 1),
      datasets: [{
        label: 'Ранг',
        data: rankData,
        borderColor: '#f472b6',
        backgroundColor: 'rgba(244,114,182,0.1)',
        fill: true,
        tension: 0.3,
        pointRadius: 0,
      }],
    },
    options: {
      ...darkChartDefaults,
      responsive: true,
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

  if (canvas._chartInstance) {
    canvas._chartInstance.destroy();
  }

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
      plugins: { legend: { display: false } },
    },
  });
}