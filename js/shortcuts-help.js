/**
 * js/shortcuts-help.js
 * Modal de ayuda con el listado completo de atajos de teclado de RA.
 */
(function (global) {
  'use strict';

  const MODAL_ID = 'ra-shortcuts-help-modal';

  const SHORTCUT_GROUPS = [
    {
      title: 'Gizmo 3D & Edición CAD',
      items: [
        { keys: 'W / E', desc: 'Cambiar modo del Gizmo (Traslación / Rotación)' },
        { keys: '+ / −', desc: 'Aumentar o reducir tamaño de los ejes del Gizmo' },
        { keys: 'Shift + Arrastrar', desc: 'Rotación con snap cada 15° / bloqueo ortogonal 90°' },
        { keys: 'U · V/Y · Z/N', desc: 'Bloquear eje U, V o Z al mover vértices' },
        { keys: 'X', desc: 'Activar / desactivar imán magnético (Snap)' },
        { keys: 'Intro', desc: 'Cerrar polilínea de cubierta o edificio' },
        { keys: 'Esc', desc: 'Cancelar herramienta o deseleccionar' }
      ]
    },
    {
      title: 'Selección, Historial & Medición',
      items: [
        { keys: 'Ctrl + Z', desc: 'Deshacer última acción' },
        { keys: 'Ctrl + Shift + Z / Ctrl + Y', desc: 'Rehacer acción deshecha' },
        { keys: 'Ctrl + A', desc: 'Seleccionar todos los paneles' },
        { keys: 'Supr / Retroceso', desc: 'Eliminar elemento o vértice seleccionado' },
        { keys: 'M', desc: 'Activar / desactivar Cinta Métrica 3D' }
      ]
    },
    {
      title: 'Vista 3D & Escena',
      items: [
        { keys: 'C', desc: 'Modo Captura Limpia (oculta guías CAD)' },
        { keys: 'L', desc: 'Mostrar / ocultar etiquetas 3D de paneles' },
        { keys: 'T', desc: 'Alternar textura fotorrealista PBR de paneles' },
        { keys: 'H / Shift + H', desc: 'Sonda solar en vivo / HUD compacto' },
        { keys: 'R / Espacio', desc: 'Restablecer vista / Auto-rotación de cámara' }
      ]
    }
  ];

  function buildModalHTML() {
    const groupsHtml = SHORTCUT_GROUPS.map(g => {
      const rows = g.items.map(it =>
        `<div style="display:flex;justify-content:space-between;align-items:center;gap:12px;padding:6px 0;border-bottom:1px solid rgba(255,255,255,0.06);">` +
          `<span style="font-size:11.5px;color:var(--text-slate-300,#cbd5e1);">${it.desc}</span>` +
          `<kbd style="flex-shrink:0;padding:2px 7px;border-radius:5px;background:rgba(15,23,42,0.85);border:1px solid rgba(148,163,184,0.35);color:#f8fafc;font-family:'JetBrains Mono',monospace;font-size:10.5px;font-weight:700;white-space:nowrap;">${it.keys}</kbd>` +
        `</div>`
      ).join('');
      return `<div style="margin-bottom:12px;">` +
        `<div style="font-size:10.5px;font-weight:900;color:#38bdf8;text-transform:uppercase;letter-spacing:0.6px;margin-bottom:4px;">${g.title}</div>` +
        rows +
      `</div>`;
    }).join('');

    return `<div style="background:rgba(15,23,42,0.96);border:1px solid rgba(56,189,248,0.35);border-radius:12px;width:min(520px,92vw);max-height:82vh;display:flex;flex-direction:column;box-shadow:0 24px 60px rgba(0,0,0,0.65);overflow:hidden;">` +
      `<div style="display:flex;justify-content:space-between;align-items:center;padding:12px 16px;border-bottom:1px solid rgba(255,255,255,0.08);">` +
        `<span style="font-size:13px;font-weight:900;color:#f8fafc;letter-spacing:0.3px;">⌨️ Atajos de Teclado</span>` +
        `<button type="button" id="ra-shortcuts-close-btn" class="doc-mini-btn" style="padding:3px 8px;font-size:12px;font-weight:800;cursor:pointer;" aria-label="Cerrar ayuda">✕</button>` +
      `</div>` +
      `<div class="custom-scrollbar" style="padding:12px 16px;overflow-y:auto;">${groupsHtml}</div>` +
    `</div>`;
  }

  function closeShortcutsHelpModal() {
    const el = document.getElementById(MODAL_ID);
    if (el) el.style.display = 'none';
  }

  function openShortcutsHelpModal() {
    let modal = document.getElementById(MODAL_ID);
    if (!modal) {
      modal = document.createElement('div');
      modal.id = MODAL_ID;
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-label', 'Atajos de Teclado');
      modal.style.cssText = 'position:fixed;inset:0;z-index:10050;display:flex;align-items:center;justify-content:center;background:rgba(15,23,42,0.56);backdrop-filter:blur(8px);-webkit-backdrop-filter:blur(8px);';
      modal.innerHTML = buildModalHTML();
      document.body.appendChild(modal);

      modal.addEventListener('click', function (e) {
        if (e.target === modal) closeShortcutsHelpModal();
      });
      const closeBtn = document.getElementById('ra-shortcuts-close-btn');
      if (closeBtn) closeBtn.addEventListener('click', closeShortcutsHelpModal);
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && modal.style.display !== 'none') {
          closeShortcutsHelpModal();
        }
      });
    } else {
      modal.style.display = 'flex';
    }
  }

  global.openShortcutsHelpModal = openShortcutsHelpModal;
  global.closeShortcutsHelpModal = closeShortcutsHelpModal;
})(typeof window !== 'undefined' ? window : globalThis);
