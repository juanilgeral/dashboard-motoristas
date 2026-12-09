


    const CSV_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTd77MkT5hd6gzTkMfzX2BVWY5Hqqfo3NluQY58mnOklN8--hPVIoe2CfzkbttnucJKbnJFiaPEWSmR/pub?gid=1559964021&single=true&output=csv';
    const VEICULOS_URL = 'https://docs.google.com/spreadsheets/d/e/2PACX-1vTd77MkT5hd6gzTkMfzX2BVWY5Hqqfo3NluQY58mnOklN8--hPVIoe2CfzkbttnucJKbnJFiaPEWSmR/pub?gid=1445766214&single=true&output=csv';

    const PESO_VEICULO = { 'TRUCK': 1.3, 'TOCO': 1.1, '3/4': 1.0 };
    let mapaVeiculos = {};

    let rawData = [];
    let rankChart = null;
    let pctChart = null;
    let isFirstLoad = true;

    async function loadVeiculos() {
      return new Promise((resolve) => {
        Papa.parse(VEICULOS_URL + '&_=' + Date.now(), {
          download: true,
          skipEmptyLines: true,
          complete: (results) => {
            mapaVeiculos = {};
            results.data.forEach(r => {
              if (r.length >= 5) {
                const placa = (r[2] || '').toString().trim().toUpperCase();
                const tipo = (r[4] || '').toString().trim().toUpperCase();
                if (placa && tipo && PESO_VEICULO[tipo]) {
                  mapaVeiculos[placa] = tipo;
                }
              }
            });
            resolve();
          },
          error: () => resolve()
        });
      });
    }

    function normalizeHeader(value) {
      return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    }
    function getField(row, name) {
      const wanted = normalizeHeader(name);
      const key = Object.keys(row).find(k => normalizeHeader(k) === wanted);
      return key === undefined ? '' : row[key];
    }
    function normalizeText(value) {
      return String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    }
    function parseClock(value) {
      const match = String(value || '').trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
      if (!match) return null;
      const h = Number(match[1]), m = Number(match[2]), s = Number(match[3] || 0);
      if (h > 23 || m > 59 || s > 59) return null;
      return h * 60 + m + s / 60;
    }
    function isLogisticsDestination(value) {
      const dest = normalizeText(value);
      return /(?:^|[^A-Z0-9])(?:CD|GB)(?:$|[^A-Z0-9])/.test(dest) ||
        /\b(?:GARAGEM|GARAGENS|GARAGE|TRANSFERENCIA|TRANSFERENCIAS|REMANEJAMENTO|ABASTECIMENTO|MANUTENCAO|OFICINA|PATIO)\b/.test(dest);
    }
    function populatePeriodOptions() {
      const select = document.getElementById('period');
      const selected = select.value || 'current';
      const labels = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
      const periods = [...new Set(rawData.map(r => {
        const date = parseDate(r.data);
        return date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` : null;
      }).filter(Boolean))].sort();
      select.querySelectorAll('option[data-month="true"]').forEach(option => option.remove());
      periods.forEach(value => {
        const [year, month] = value.split('-').map(Number);
        const option = document.createElement('option');
        option.value = value;
        option.textContent = `${labels[month - 1]} ${year}`;
        option.dataset.month = 'true';
        select.appendChild(option);
      });
      select.value = [...select.options].some(option => option.value === selected) ? selected : 'current';
    }

    async function loadData(silent = false) {
      if (!silent) {
        document.getElementById('loading').style.display = 'block';
        document.getElementById('app').style.display = 'none';
      }

      return new Promise((resolve, reject) => {
        Papa.parse(CSV_URL + (CSV_URL.includes('?') ? '&' : '?') + '_=' + Date.now(), {
          download: true,
          header: true,
          skipEmptyLines: true,
          complete: (results) => {
            rawData = results.data
              .filter(r => String(getField(r, 'MOTORISTA') || '').trim())
              .map(r => {
                const destStr = String(getField(r, 'DESTINO') || '');
                const destCount = Math.max(1, destStr.split(/\s*\/\s*/).filter(p => p.trim()).length);
                const destUpper = normalizeText(destStr);
                const isRepos = /GARAG[AE]?M|TELERIO|TELE\s*RIO|LASA|C&V|MANUTEN|TESTE DE DIRECAO|CD QUEIMADOS|COBRANCA DEVIDA|GARAGEM/.test(destUpper);
                const placa = String(getField(r, 'VEICULO') || '').trim().toUpperCase();
                const tipoVeiculo = mapaVeiculos[placa] || '';
                const pesoVeiculo = PESO_VEICULO[tipoVeiculo] || 1.0;
                const saida = String(getField(r, 'SAÍDA_VEÍCULO_CD') || '').trim();
                const saidaMinutos = parseClock(saida);
                const isReserva = destStr.trim().toUpperCase() === 'RESERVA';
                let km = 0;
                try {
                  km = parseFloat(String(getField(r, 'KM_PERCORRIDO') || '0').replace(',', '.'));
                  if (isNaN(km) || km < 0 || km > 500) km = 0;
                } catch (e) { km = 0; }
                const isLogistics = isLogisticsDestination(destStr);
                return {
                  data: String(getField(r, 'DATA') || '').trim(),
                  motorista: String(getField(r, 'MOTORISTA') || '').trim().toUpperCase(),
                  veiculo: placa, tipoVeiculo, pesoVeiculo, destino: destStr, destinos: destCount,
                  op: String(getField(r, 'OP') || '').toUpperCase(), isReserva, isRepos, isLogistics,
                  saida, saidaMinutos,
                  pontoOn: parseClock(getField(r, 'PONTO_ON_MOT.')),
                  pontoOff: parseClock(getField(r, 'PONTO_OFF_MOT.')),
                  isProductiveDeparture: saidaMinutos !== null && !!destStr.trim() && !isReserva && !isRepos && !isLogistics,
                  km
                };
              });
            populatePeriodOptions();
            resolve();
          },
          error: reject
        });
      });
    }

    function parseDate(str) {
      if (!str) return null;
      const parts = str.split('/');
      if (parts.length !== 3) return null;
      let day = parseInt(parts[0], 10);
      let month = parseInt(parts[1], 10) - 1;
      let year = parseInt(parts[2], 10);
      if (year < 100) year += 2000;
      return new Date(year, month, day);
    }

    function filterData(period, op) {
      let filtered = rawData;
      let targetPeriod = period;
      if (period === 'current') {
        const now = new Date();
        const y = now.getFullYear();
        const m = String(now.getMonth() + 1).padStart(2, '0');
        targetPeriod = `${y}-${m}`;
      }
      if (targetPeriod !== 'all') {
        const [y, m] = targetPeriod.split('-').map(Number);
        filtered = filtered.filter(r => {
          const d = parseDate(r.data);
          return d && d.getFullYear() === y && (d.getMonth() + 1) === m;
        });
      }
      if (op) {
        filtered = filtered.filter(r => r.op === op);
      }
      return filtered;
    }

    function computeExtraEligibility(allData) {
      const byDay = new Map();
      allData.forEach(r => {
        if (!r.data || !r.motorista) return;
        const key = `${r.motorista}|${r.data}`;
        if (!byDay.has(key)) byDay.set(key, { on: [], off: [], departures: new Set() });
        const day = byDay.get(key);
        if (r.pontoOn !== null) day.on.push(r.pontoOn);
        if (r.pontoOff !== null) day.off.push(r.pontoOff);
        if (r.isProductiveDeparture) day.departures.add(`${r.saidaMinutos}|${r.veiculo}`);
      });
      const eligible = new Set();
      byDay.forEach((day, key) => {
        if (!day.on.length || !day.off.length || day.departures.size <= 1) return;
        const start = Math.min(...day.on);
        const ends = day.off.map(value => value < start ? value + 1440 : value);
        const durationMinutes = Math.max(...ends) - start;
        if (durationMinutes > 9 * 60 && durationMinutes <= 24 * 60) eligible.add(key);
      });
      return eligible;
    }

    function computeStats(data, allData = data) {
      const byDriver = {}, daysByDriver = {}, destByDriver = {}, reservaByDriver = {};
      const weightedTrips = {}, weightedDest = {}, weightedKm = {};
      data.forEach(r => {
        if (!byDriver[r.motorista]) {
          byDriver[r.motorista] = 0; daysByDriver[r.motorista] = new Set(); destByDriver[r.motorista] = 0;
          reservaByDriver[r.motorista] = 0; weightedTrips[r.motorista] = 0; weightedDest[r.motorista] = 0; weightedKm[r.motorista] = 0;
        }
        byDriver[r.motorista]++;
        destByDriver[r.motorista] += r.destinos || 1;
        if (r.isReserva) reservaByDriver[r.motorista]++;
        if (r.data) daysByDriver[r.motorista].add(r.data);
        const w = (r.isRepos ? 0.1 : 1.0) * (r.pesoVeiculo || 1.0);
        weightedTrips[r.motorista] += w;
        weightedDest[r.motorista] += (r.destinos || 1) * w;
        weightedKm[r.motorista] += (r.km || 0) * w;
      });

      const multiDays = {}, dayTrips = {}, dayHasReal = {};
      data.forEach(r => {
        const key = r.motorista + '|' + r.data;
        dayTrips[key] = (dayTrips[key] || 0) + 1;
        if (!r.isRepos) dayHasReal[key] = true;
      });
      Object.keys(dayTrips).forEach(key => {
        const [mot] = key.split('|');
        if (dayTrips[key] > 1 && dayHasReal[key]) multiDays[mot] = (multiDays[mot] || 0) + 1;
      });

      const eligibleExtraDays = computeExtraEligibility(allData);
      const productiveDaysInView = new Set(data.filter(r => r.isProductiveDeparture).map(r => `${r.motorista}|${r.data}`));
      const extraDays = {};
      productiveDaysInView.forEach(key => {
        if (!eligibleExtraDays.has(key)) return;
        const [mot] = key.split('|');
        extraDays[mot] = (extraDays[mot] || 0) + 1;
      });

      const totalTrips = data.length;
      const totalDestinos = data.reduce((s, r) => s + (r.destinos || 1), 0);
      const totalWeightedTrips = Object.values(weightedTrips).reduce((a, b) => a + b, 0);
      const maxTrips = Math.max(...Object.values(weightedTrips), 1), maxDestinos = Math.max(...Object.values(weightedDest), 1);
      const maxKm = Math.max(...Object.values(weightedKm), 1), maxMulti = Math.max(...Object.values(multiDays), 1);
      const maxExtra = Math.max(...Object.values(extraDays), 1);
      const list = Object.keys(byDriver).map(mot => {
        const trips = byDriver[mot], destinos = destByDriver[mot], multi = multiDays[mot] || 0, extra = extraDays[mot] || 0;
        const wTrips = weightedTrips[mot] || 0, wDest = weightedDest[mot] || 0, wKm = weightedKm[mot] || 0;
        const combinado = (wTrips / maxTrips) * 22.5 + (wDest / maxDestinos) * 22.5 +
          (wKm / maxKm) * 22.5 + (multi / maxMulti) * 22.5 + (extra / maxExtra) * 10;
        return { motorista: mot, trips, destinos, reservas: reservaByDriver[mot] || 0, days: daysByDriver[mot].size,
          multiDays: multi, extraDays: extra, weightedTrips: wTrips, weightedDest: wDest, weightedKm: wKm,
          pctTrips: totalTrips ? trips / totalTrips * 100 : 0,
          pctDestinos: totalDestinos ? destinos / totalDestinos * 100 : 0,
          pctWeightedTrips: totalWeightedTrips ? wTrips / totalWeightedTrips * 100 : 0, combinado };
      }).sort((a, b) => b.combinado - a.combinado);
      return { list, totalTrips, totalDestinos, totalDrivers: list.length };
    }

    function render(data) {
      const periodAll = filterData(document.getElementById('period').value, '');
      const stats = computeStats(data, periodAll);
      let sorted = [...stats.list].sort((a, b) => b.combinado - a.combinado);
      const topN = parseInt(document.getElementById('topN').value, 10) || 10;
      const top = sorted.slice(0, topN);

      // Mês / período
      const period = document.getElementById('period').value;
      let mesTexto = 'Mês atual';
      if (period === 'all') mesTexto = 'Todo o período';
      else if (period !== 'current') {
        const [y, m] = period.split('-');
        const meses = ['','Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
        mesTexto = `${meses[parseInt(m)]} ${y}`;
      } else {
        const now = new Date();
        const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
        mesTexto = `${meses[now.getMonth()]} ${now.getFullYear()}`;
      }
      document.getElementById('mes-badge').textContent = `Base: ${mesTexto}`;
      document.getElementById('mes-badge-2').textContent = `Base: ${mesTexto}`;
      document.getElementById('table-title').textContent = `Top ${topN} — Tabela Detalhada`;

      // Índice comparativo
      const ctx2 = document.getElementById('pctChart').getContext('2d');
      if (pctChart) pctChart.destroy();
      const pctData = top.map(d => d.combinado.toFixed(1));
      pctChart = new Chart(ctx2, {
        type: 'bar',
        data: {
          labels: top.map(d => d.motorista),
          datasets: [{
            label: 'Índice (0–100)',
            data: pctData,
            backgroundColor: '#22d3ee',
            borderRadius: 6
          }]
        },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          plugins: { legend: { display: false } },
          scales: {
            y: { beginAtZero: true, max: 100, ticks: { color: '#94a3b8', callback: v => v }, grid: { color: '#334155' } },
            x: { ticks: { color: '#e2e8f0', maxRotation: 45, minRotation: 45, font: { size: 11 } }, grid: { display: false } }
          }
        }
      });

      // Table
      const tbody = document.querySelector('#table tbody');
      tbody.replaceChildren(...top.map((d, i) => {
        const tr = document.createElement('tr');
        const values = [i + 1, d.motorista, d.trips, d.destinos, Math.round(d.weightedKm), d.reservas, d.days, d.multiDays, d.combinado.toFixed(1)];
        values.forEach((value, index) => {
          const td = document.createElement('td');
          if (index === 0) td.className = 'rank';
          if (index === values.length - 1) td.className = 'pct';
          td.textContent = String(value);
          tr.appendChild(td);
        });
        return tr;
      }));

      document.getElementById('loading').style.display = 'none';
      document.getElementById('app').style.display = 'grid';
    }

    async function update(silent = false) {
      try {
        if (Object.keys(mapaVeiculos).length === 0) {
          await loadVeiculos();
        }
        if (rawData.length === 0 || !silent) {
          await loadData(silent && !isFirstLoad);
        } else if (silent) {
          await loadData(true);
        }
        const period = document.getElementById('period').value;
        const op = document.getElementById('opFilter').value;
        const filtered = filterData(period, op);
        render(filtered);
        isFirstLoad = false;
      } catch (e) {
        if (!silent) {
          document.getElementById('loading').innerHTML = 'Erro ao carregar dados. Verifique a conexão ou o link da planilha.';
        }
        console.error(e);
      }
    }

    let dobrasAuthenticated = false;

    function dobrasPeriodValue() {
      const selected = document.getElementById('period').value;
      if (selected !== 'current') return selected;
      const now = new Date();
      return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    }

    function setDobrasAuthView(authenticated) {
      dobrasAuthenticated = authenticated;
      document.getElementById('dobrasLogin').hidden = authenticated;
      document.getElementById('dobrasResults').hidden = !authenticated;
      document.getElementById('refreshDobras').hidden = !authenticated;
      document.getElementById('logoutDobras').hidden = !authenticated;
      if (!authenticated) document.getElementById('dobrasBody').replaceChildren();
    }

    function labelDobrasPeriod(period) {
      if (period === 'all') return 'Todo o período';
      const [year, month] = period.split('-').map(Number);
      const months = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
      return `${months[month - 1] || ''} ${year}`;
    }

    async function loadDobrasRanking() {
      const status = document.getElementById('dobrasStatus');
      status.textContent = 'Carregando comparativo…';
      try {
        const period = dobrasPeriodValue();
        const response = await fetch(`/api/dobras?period=${encodeURIComponent(period)}`, { credentials: 'same-origin', cache: 'no-store' });
        if (response.status === 401) {
          setDobrasAuthView(false);
          status.textContent = 'Informe o código de acesso para visualizar o comparativo.';
          return;
        }
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || 'Não foi possível carregar o comparativo.');
        const body = document.getElementById('dobrasBody');
        body.replaceChildren();
        result.ranking.forEach((entry, index) => {
          const row = document.createElement('tr');
          [index + 1, entry.motorista, entry.dobras].forEach((value, i) => {
            const cell = document.createElement('td');
            cell.textContent = String(value);
            if (i === 0) cell.className = 'rank';
            if (i === 2) cell.className = 'pct';
            row.appendChild(cell);
          });
          body.appendChild(row);
        });
        if (!result.ranking.length) {
          const row = document.createElement('tr');
          const cell = document.createElement('td');
          cell.colSpan = 3; cell.className = 'dobras-empty'; cell.textContent = 'Nenhuma dobra registrada neste período.';
          row.appendChild(cell); body.appendChild(row);
        }
        document.getElementById('dobrasPeriod').textContent = `Base: ${labelDobrasPeriod(result.period)}`;
        setDobrasAuthView(true);
        status.textContent = '';
      } catch (error) {
        status.textContent = error.message || 'Erro ao carregar o comparativo.';
      }
    }

    document.getElementById('openDobras').addEventListener('click', async () => {
      document.getElementById('dobrasPanel').hidden = false;
      await loadDobrasRanking();
      document.getElementById('dobrasCode').focus();
    });
    document.getElementById('closeDobras').addEventListener('click', () => {
      document.getElementById('dobrasPanel').hidden = true;
    });
    document.getElementById('dobrasLogin').addEventListener('submit', async event => {
      event.preventDefault();
      const input = document.getElementById('dobrasCode');
      const status = document.getElementById('dobrasStatus');
      status.textContent = 'Validando acesso…';
      try {
        const response = await fetch('/api/dobras/login', {
          method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ code: input.value })
        });
        const result = await response.json();
        input.value = '';
        if (!response.ok) throw new Error(result.error || 'Código inválido.');
        await loadDobrasRanking();
      } catch (error) { status.textContent = error.message || 'Não foi possível validar o código.'; }
    });
    document.getElementById('refreshDobras').addEventListener('click', loadDobrasRanking);
    document.getElementById('logoutDobras').addEventListener('click', async () => {
      await fetch('/api/dobras/logout', { method: 'POST', credentials: 'same-origin' });
      setDobrasAuthView(false);
      document.getElementById('dobrasStatus').textContent = 'Sessão encerrada. Informe o código novamente para acessar.';
    });
    document.getElementById('period').addEventListener('change', () => { if (dobrasAuthenticated) loadDobrasRanking(); });

    document.getElementById('period').addEventListener('change', () => update(false));
    document.getElementById('topN').addEventListener('change', () => update(false));
    document.getElementById('opFilter').addEventListener('change', () => update(false));
    document.getElementById('refresh').addEventListener('click', async () => {
      rawData = [];
      await update(false);
    });

    // Atualização automática silenciosa a cada 30 segundos
    setInterval(() => {
      if (!isFirstLoad) update(true);
    }, 30000);

    update(false);
  