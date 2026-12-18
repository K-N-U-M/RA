/**
 * @fileoverview Selector inteligente con buscador instantáneo y ordenación (A-Z, Potencia, Precio)
 * para los desplegables de catálogo (Módulos FV, Inversores, Microinversores/Optimizadores, Baterías).
 * Mantiene el <select> nativo sincronizado para preservar 100% de compatibilidad con handlers existentes.
 */
(function (global) {
  'use strict';

  const TARGET_IDS = [
    'faldon-module-select',
    'step3-sel-inverter',
    'step3-sel-microinverter',
    'step3-sel-battery'
  ];

  let activePopover = null;
  let activeTrigger = null;

  function closePopover() {
    if (activePopover && activePopover.parentNode) {
      activePopover.parentNode.removeChild(activePopover);
    }
    activePopover = null;
    activeTrigger = null;
  }

  function extractPowerNum(text) {
    const mW = String(text || '').match(/(\d+(?:[.,]\d+)?)\s*(?:Wp|W\b)/i);
    if (mW) return parseFloat(mW[1].replace(',', '.'));
    const mKw = String(text || '').match(/(\d+(?:[.,]\d+)?)\s*(?:kW|kWh)/i);
    if (mKw) return parseFloat(mKw[1].replace(',', '.')) * 1000;
    return 0;
  }

  function lookupPrice(selectId, val) {
    const cat = global.equipmentCatalog;
    if (!cat) return 0;
    let list = null;
    if (selectId === 'faldon-module-select') list = cat.modules;
    else if (selectId === 'step3-sel-inverter') list = cat.inverters;
    else if (selectId === 'step3-sel-microinverter') list = cat.microinverters;
    else if (selectId === 'step3-sel-battery') list = cat.batteries;
    if (!Array.isArray(list)) return 0;
    const found = list.find(x => x && x.id === val);
    return found ? (Number(found.price) || 0) : 0;
  }

  function openPopoverFor(sel, triggerBtn) {
    if (activeTrigger === triggerBtn && activePopover) {
      closePopover();
      return;
    }
    closePopover();

    const rect = triggerBtn.getBoundingClientRect();
    const pop = document.createElement('div');
    pop.className = 'ra-ss-popover';
    const topPos = Math.min(window.innerHeight - 340, rect.bottom + 4);
    const widthPx = Math.max(360, Math.min(window.innerWidth - 16, Math.max(rect.width + 140, 480)));
    const leftPos = Math.max(8, Math.min(window.innerWidth - widthPx - 8, rect.left));

    pop.style.cssText =
      'position:fixed;top:' + topPos + 'px;left:' + leftPos + 'px;width:' + widthPx + 'px;' +
      'max-height:330px;background:#ffffff;border:1px solid #94a3b8;border-radius:8px;' +
      'box-shadow:0 14px 36px rgba(15,23,42,0.28);z-index:9999999;display:flex;flex-direction:column;' +
      'overflow:hidden;font-family:system-ui,-apple-system,sans-serif;color:#0f172a;';

    let sortMode = 'az'; // 'az' | 'power' | 'price'
    let query = '';

    const header = document.createElement('div');
    header.style.cssText = 'padding:7px 8px;background:#f1f5f9;border-bottom:1px solid #cbd5e1;display:flex;flex-direction:column;gap:5px;';

    const searchInp = document.createElement('input');
    searchInp.type = 'text';
    searchInp.placeholder = 'Buscar por marca, modelo o Wp/kW...';
    searchInp.style.cssText = 'width:100%;box-sizing:border-box;padding:5px 8px;border:1px solid #cbd5e1;border-radius:6px;font-size:11px;font-weight:600;color:#0f172a;background:#ffffff;outline:none;';

    const sortRow = document.createElement('div');
    sortRow.style.cssText = 'display:flex;gap:4px;align-items:center;';

    const listBox = document.createElement('div');
    listBox.style.cssText = 'overflow-y:auto;max-height:240px;padding:4px 0;background:#ffffff;';

    function renderSortPills() {
      sortRow.innerHTML = '';
      [
        { id: 'az', label: 'A–Z' },
        { id: 'power', label: 'Potencia ↓' },
        { id: 'price', label: 'Precio ↑' }
      ].forEach(s => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = s.label;
        const active = (sortMode === s.id);
        b.style.cssText = 'padding:2px 7px;border-radius:4px;font-size:9.5px;font-weight:700;cursor:pointer;border:1px solid ' +
          (active ? '#0284c7' : '#cbd5e1') + ';background:' + (active ? '#0284c7' : '#ffffff') + ';color:' + (active ? '#ffffff' : '#334155') + ';';
        b.onclick = function (e) {
          e.stopPropagation();
          sortMode = s.id;
          renderSortPills();
          renderOptions();
        };
        sortRow.appendChild(b);
      });
    }

    function renderOptions() {
      const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
      const opts = Array.from(sel.options).map(o => ({
        value: o.value,
        text: o.textContent || o.innerText || '',
        power: extractPowerNum(o.textContent),
        price: lookupPrice(sel.id, o.value)
      }));

      const filtered = tokens.length === 0
        ? opts
        : opts.filter(o => {
            const hay = o.text.toLowerCase();
            return tokens.every(t => hay.includes(t));
          });

      if (sortMode === 'az') {
        filtered.sort((a, b) => a.text.localeCompare(b.text, 'es'));
      } else if (sortMode === 'power') {
        filtered.sort((a, b) => (b.power - a.power) || a.text.localeCompare(b.text, 'es'));
      } else if (sortMode === 'price') {
        filtered.sort((a, b) => (a.price - b.price) || a.text.localeCompare(b.text, 'es'));
      }

      listBox.innerHTML = '';
      if (filtered.length === 0) {
        const empty = document.createElement('div');
        empty.textContent = 'Sin resultados para "' + query + '"';
        empty.style.cssText = 'padding:12px 10px;font-size:10.5px;color:#64748b;text-align:center;';
        listBox.appendChild(empty);
        return;
      }

      filtered.forEach(o => {
        const item = document.createElement('button');
        item.type = 'button';
        const isCur = (sel.value === o.value);
        item.style.cssText = 'width:100%;text-align:left;padding:6px 10px;border:none;border-bottom:1px solid #f1f5f9;font-size:10.5px;cursor:pointer;display:flex;justify-content:space-between;align-items:center;gap:6px;' +
          'background:' + (isCur ? '#e0f2fe' : '#ffffff') + ';color:' + (isCur ? '#0369a1' : '#0f172a') + ';font-weight:' + (isCur ? '800' : '600') + ';';
        const txtSpan = document.createElement('span');
        txtSpan.textContent = o.text;
        txtSpan.style.cssText = 'flex:1;min-width:0;white-space:normal;word-break:break-word;line-height:1.3;';
        item.appendChild(txtSpan);
        if (o.price > 0) {
          const prSpan = document.createElement('span');
          prSpan.textContent = Math.round(o.price) + '€';
          prSpan.style.cssText = 'font-size:9.5px;color:#64748b;font-weight:700;flex-shrink:0;';
          item.appendChild(prSpan);
        }
        item.onmouseenter = function () { if (!isCur) item.style.background = '#f8fafc'; };
        item.onmouseleave = function () { if (!isCur) item.style.background = '#ffffff'; };
        item.onclick = function (e) {
          e.stopPropagation();
          sel.value = o.value;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          syncTriggerLabel(sel, triggerBtn);
          closePopover();
        };
        listBox.appendChild(item);
      });
    }

    searchInp.oninput = function () {
      query = searchInp.value;
      renderOptions();
    };
    searchInp.onclick = function (e) { e.stopPropagation(); };

    header.appendChild(searchInp);
    header.appendChild(sortRow);
    pop.appendChild(header);
    pop.appendChild(listBox);

    document.body.appendChild(pop);
    activePopover = pop;
    activeTrigger = triggerBtn;

    renderSortPills();
    renderOptions();
    setTimeout(() => { try { searchInp.focus(); } catch (_) {} }, 10);
  }

  function syncTriggerLabel(sel, triggerBtn) {
    if (!sel || !triggerBtn) return;
    const opt = sel.options[sel.selectedIndex];
    const lbl = opt ? (opt.textContent || opt.innerText || '') : 'Seleccionar...';
    const span = triggerBtn.querySelector('.ra-ss-label');
    if (span) span.textContent = lbl;
  }

  function enhanceSelect(sel) {
    if (!sel || sel.dataset.raSearchEnhanced === '1') return;
    sel.dataset.raSearchEnhanced = '1';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'ra-ss-trigger';
    trigger.style.cssText =
      'width:100%;display:flex;align-items:center;justify-content:space-between;gap:6px;' +
      'padding:4px 8px;background:#0f172a;color:#f8fafc;border:1px solid rgba(255,255,255,0.18);' +
      'border-radius:4px;font-size:10px;font-weight:700;cursor:pointer;text-align:left;min-width:0;flex:1;';
    trigger.innerHTML = '<span class="ra-ss-label" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1;"></span><span style="opacity:0.75;font-size:9px;flex-shrink:0;">🔍 ▾</span>';

    sel.style.display = 'none';
    sel.parentNode.insertBefore(trigger, sel.nextSibling);

    syncTriggerLabel(sel, trigger);
    trigger.onclick = function (e) {
      e.stopPropagation();
      openPopoverFor(sel, trigger);
    };

    sel.addEventListener('change', function () { syncTriggerLabel(sel, trigger); });
    const obs = new MutationObserver(() => syncTriggerLabel(sel, trigger));
    obs.observe(sel, { childList: true, subtree: true, attributes: true });
    trigger._raSync = () => syncTriggerLabel(sel, trigger);
  }

  function initAll() {
    TARGET_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (el) enhanceSelect(el);
    });
  }

  document.addEventListener('click', function (e) {
    if (activePopover && !activePopover.contains(e.target) && e.target !== activeTrigger) {
      closePopover();
    }
  });

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initAll);
  } else {
    initAll();
  }

  global.RASearchableSelect = { initAll: initAll, close: closePopover };
})(typeof window !== 'undefined' ? window : this);
