(function (global) {
  'use strict';

  const CACHE_KEY = 'ra_ree_live_prices_v1';
  const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hora

  function _todayIsoDate() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function _readCache() {
    try {
      const raw = global.localStorage && global.localStorage.getItem(CACHE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || parsed.date !== _todayIsoDate()) return null;
      if (Date.now() - (parsed.fetchedAt || 0) > CACHE_TTL_MS) return null;
      return parsed;
    } catch (e) {
      return null;
    }
  }

  function _writeCache(data) {
    try {
      if (global.localStorage) {
        global.localStorage.setItem(CACHE_KEY, JSON.stringify(data));
      }
    } catch (e) {}
  }

  function _avgEurKwh(series) {
    if (!series || !series.attributes || !Array.isArray(series.attributes.values) || series.attributes.values.length === 0) {
      return null;
    }
    const vals = series.attributes.values
      .map(v => Number(v && v.value))
      .filter(v => Number.isFinite(v) && v >= 0);
    if (vals.length === 0) return null;
    const avgMwh = vals.reduce((a, b) => a + b, 0) / vals.length;
    return Number((avgMwh / 1000).toFixed(4));
  }

  async function fetchLivePrices(forceRefresh) {
    if (!forceRefresh) {
      const cached = _readCache();
      if (cached) {
        global.RAReeLivePrices.lastData = cached;
        return cached;
      }
    }

    const today = _todayIsoDate();
    const url = `https://apidatos.ree.es/es/datos/mercados/precios-mercados-tiempo-real?start_date=${today}T00:00&end_date=${today}T23:59&time_trunc=hour`;
    const resp = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const json = await resp.json();
    const included = Array.isArray(json && json.included) ? json.included : [];

    const spotSeries = included.find(x => String(x.id) === '600' || /spot/i.test(String(x.type || '')));
    const pvpcSeries = included.find(x => String(x.id) === '1001' || /pvpc/i.test(String(x.type || '')));

    const spotEurKwh = _avgEurKwh(spotSeries);
    const pvpcEurKwh = _avgEurKwh(pvpcSeries);

    const result = {
      date: today,
      fetchedAt: Date.now(),
      spotEurKwh: spotEurKwh,
      pvpcEurKwh: pvpcEurKwh,
      source: 'REE · ESIOS'
    };
    _writeCache(result);
    global.RAReeLivePrices.lastData = result;
    return result;
  }

  function renderWidget(data, errMsg) {
    const box = document.getElementById('ra-ree-live-prices-box');
    if (!box) return;

    box.style.background = '#f8fafc';
    box.style.border = '1px solid #cbd5e1';
    box.style.borderRadius = '6px';
    box.style.padding = '7px 8px';

    if (errMsg) {
      box.innerHTML = `
        <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;font-size:9.5px;color:#64748b;">
          <span>⚡ Mercado REE: no disponible ahora</span>
          <button type="button" onclick="window.RAReeLivePrices.refresh(true)" style="background:#e0f2fe;border:1px solid #7dd3fc;color:#0369a1;border-radius:4px;padding:2px 6px;font-size:9px;font-weight:700;cursor:pointer;">Reintentar</button>
        </div>`;
      return;
    }

    if (!data || (data.spotEurKwh == null && data.pvpcEurKwh == null)) {
      box.innerHTML = `<div style="font-size:9.5px;color:#64748b;">Consultando precios oficiales de Red Eléctrica (REE)...</div>`;
      return;
    }

    const spotStr = data.spotEurKwh != null ? data.spotEurKwh.toFixed(3).replace('.', ',') + ' €/kWh' : 'N/D';
    const pvpcStr = data.pvpcEurKwh != null ? data.pvpcEurKwh.toFixed(3).replace('.', ',') + ' €/kWh' : 'N/D';
    const appliedVal = global.solarProjectConfig && typeof global.solarProjectConfig.customSurplusPriceEur === 'number'
      ? global.solarProjectConfig.customSurplusPriceEur
      : null;
    const isApplied = appliedVal != null && data.spotEurKwh != null && Math.abs(appliedVal - data.spotEurKwh) < 0.0005;

    box.innerHTML = `
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:5px;">
        <span style="font-size:9px;font-weight:800;color:#0369a1;text-transform:uppercase;">⚡ Mercado Hoy · REE (${data.date})</span>
        <button type="button" onclick="window.RAReeLivePrices.refresh(true)" title="Actualizar precios REE" style="background:#e2e8f0;border:none;color:#334155;border-radius:4px;padding:1px 6px;font-size:9px;font-weight:700;cursor:pointer;">↻</button>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:6px;">
        <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:5px;padding:5px 6px;">
          <div style="font-size:8px;color:#64748b;font-weight:700;text-transform:uppercase;">Compra PVPC</div>
          <div style="font-size:11px;font-weight:900;color:#b45309;margin-top:1px;">${pvpcStr}</div>
        </div>
        <div style="background:#ffffff;border:1px solid #bbf7d0;border-radius:5px;padding:5px 6px;display:flex;align-items:center;justify-content:space-between;gap:4px;">
          <div>
            <div style="font-size:8px;color:#047857;font-weight:700;text-transform:uppercase;">Excedente Spot</div>
            <div style="font-size:11px;font-weight:900;color:#059669;margin-top:1px;">${spotStr}</div>
          </div>
          ${data.spotEurKwh != null ? `<button type="button" onclick="window.RAReeLivePrices.applySpotPrice()" style="background:${isApplied ? '#059669' : '#ecfdf5'};border:1px solid #10b981;color:${isApplied ? '#fff' : '#047857'};border-radius:4px;padding:2px 6px;font-size:8.5px;font-weight:800;cursor:pointer;">${isApplied ? '✓' : 'Aplicar'}</button>` : ''}
        </div>
      </div>`;
  }

  async function refresh(force) {
    renderWidget(null, null);
    try {
      const data = await fetchLivePrices(!!force);
      renderWidget(data, null);
      return data;
    } catch (e) {
      renderWidget(null, e && e.message ? e.message : 'error');
      return null;
    }
  }

  function applySpotPrice() {
    const data = global.RAReeLivePrices && global.RAReeLivePrices.lastData;
    if (!data || data.spotEurKwh == null) return;
    if (!global.solarProjectConfig) global.solarProjectConfig = {};
    global.solarProjectConfig.customSurplusPriceEur = data.spotEurKwh;
    const inp = document.getElementById('step3-bill-surplus-price');
    if (inp) inp.value = data.spotEurKwh.toFixed(3);
    renderWidget(data, null);
    if (typeof global.recalculateFinancials === 'function') {
      try { global.recalculateFinancials(); } catch (e) {}
    }
    if (typeof global.showStatus === 'function') {
      global.showStatus(`⚡ Precio excedentes REE aplicado: ${data.spotEurKwh.toFixed(3).replace('.', ',')} €/kWh`, 3000);
    }
  }

  global.RAReeLivePrices = {
    lastData: null,
    fetchLivePrices,
    refresh,
    applySpotPrice
  };

  if (typeof document !== 'undefined') {
    document.addEventListener('DOMContentLoaded', () => {
      refresh(false);
    });
  }
})(typeof window !== 'undefined' ? window : globalThis);
