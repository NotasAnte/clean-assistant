/* La casa en 3D dentro de Clean Assistant. La página principal pone el mapa, el estado y la selección
   (host); aquí van la vista, el editor de paredes y muebles y el archivo de la casa. */
(function () {
  'use strict';
  const CSS = `
  #house3d{position:absolute;inset:0} #house3d[hidden]{display:none}
  #house3d casa-3d{position:absolute;inset:0}
  body.v3d #canvasWrap,body.v3d #zoomCtl,body.v3d .mapctl .only2d{display:none}
  .mapctl .only3d{display:none} body.v3d .mapctl .only3d{display:grid}
  .mapctl .iconbtn[aria-pressed=true]{color:var(--accent-ink);background:var(--accent-soft)}
  .h3p{position:absolute;right:20px;top:72px;bottom:46px;width:280px;z-index:8;display:flex;flex-direction:column;background:var(--surface);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow-lg);font-size:13.5px;overflow:hidden}
  .h3p[hidden],.h3p [hidden]{display:none!important}
  .h3p button,.h3p select,.h3p input{font:inherit;color:inherit}
  .h3p button{cursor:pointer;background:none;border:1px solid var(--line);border-radius:8px;min-height:38px;padding:6px 10px}
  .h3p button:hover{border-color:var(--ink)}
  .h3p nav{display:flex;border-bottom:1px solid var(--line)}
  .h3p nav button{flex:1;border:0;border-radius:0;padding:11px 4px;color:var(--muted)}
  .h3p nav button[aria-pressed=true]{color:var(--ink);font-weight:650;box-shadow:inset 0 -2px var(--accent)}
  .h3p p{margin:0;padding:10px 14px;color:var(--muted);font-size:12.5px;line-height:1.4}
  .h3p .cat{flex:1;overflow:auto;border-top:1px solid var(--line)}
  .h3p .cat button{display:flex;justify-content:space-between;gap:8px;width:100%;border:0;border-radius:0;text-align:left;padding:8px 14px}
  .h3p .cat button:hover{background:var(--inset)} .h3p .cat span{color:var(--faint);font-size:12px;white-space:nowrap}
  .h3p .caja{display:grid;gap:8px;padding:12px 14px;border-top:1px solid var(--line);overflow:auto}
  .h3p .dos{display:grid;grid-template-columns:1fr 1fr;gap:8px}
  .h3p label{font-size:12.5px;color:var(--muted)} .h3p label.si{display:flex;gap:8px;align-items:center;color:var(--ink);min-height:32px}
  .h3p input[type=number],.h3p select{width:100%;border:1px solid var(--line);border-radius:8px;background:var(--surface);padding:6px 8px}
  .h3s{position:absolute;left:12px;bottom:120px;right:12px;text-align:center;z-index:2;font-size:12.5px;color:var(--muted);pointer-events:none}
  @media(max-width:960px){.h3p{left:0;right:0;top:auto;bottom:calc(81px + env(safe-area-inset-bottom));width:auto;height:46dvh;border-radius:18px 18px 0 0;border-width:1px 0 0}.h3p .cat{display:grid;grid-template-columns:1fr 1fr;align-content:start}.h3p .cat span{display:none}.h3s{bottom:170px}}`;

  const el = (t, o, ...h) => { const e = Object.assign(document.createElement(t), o || {}); e.append(...h); return e; };

  window.House3D = function (caja, host) {
    const t = host.t, st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
    const casa = document.createElement('casa-3d'); casa.texto = t; casa.idioma = host.lang; casa.setAttribute('aria-label', t('La casa en 3D. Toca una habitación para elegirla.'));
    const aviso = el('div', { className: 'h3s' }); aviso.setAttribute('role', 'status'); caja.append(casa, aviso);
    let casaG = null, mapid = null, firma = '', habs = '', planta = false, ped = 0, hora = 0, ajustes = { suelo: '', sillas_arriba: false }, listo = false, pedida = false;
    casa.style.visibility = 'hidden';             // hasta tener la casa: ni lienzo vacío ni paredes sin muebles

    // ---------- colores de la aplicación ----------
    function tema() {
      const c = host.css('--bg'), n = parseInt(c.slice(1, 3), 16) < 90;
      casa.fondo = c; casa.acento = host.css('--accent'); casa.style.setProperty('--acento', casa.acento);
      if (casa.tema !== (n ? 'noche' : 'dia')) casa.tema = n ? 'noche' : 'dia'; else casa.pinta();
    }

    // ---------- mapa y casa ----------
    const limpiando = () => ['cleaning', 'paused', 'returning'].includes(host.st().state);
    function mapa(forzar) {
      const m = host.map(); if (!pedida || !m || m.sample || m.no_map || !m.cells_b64 || !m.world) return;
      // con las paredes ya puestas, el plano solo depende de la caja y de las habitaciones; sin ellas, del
      // mapa entero, que mientras limpia cambia a cada poco: entonces, como mucho cada 30 s
      const hs = JSON.stringify((m.rooms || []).map(r => [r.id, r.name, r.material, r.named]));
      // limpiando, el mapa crece cada pocos segundos: con las paredes puestas no hay nada que rehacer (ver robot())
      if (!forzar && listo && casaG && casaG.paredes && hs === habs && limpiando()) return;
      const base = JSON.stringify(m.bbox) + hs, f = base + (casaG && casaG.paredes ? '' : m.cells_b64);
      if (!forzar && listo && (f === firma || casa.edita || (firma.startsWith(base) && limpiando() && Date.now() - hora < 30000))) return;
      firma = f; habs = hs; hora = Date.now(); const cam = listo ? { ...casa.cam } : null;
      const g = casaG || { paredes: null, muebles: null };
      casa.amueblada = !!casaG; casa._corr = g.paredes || null;
      casa.mapa = { ...m, robot: null, rooms: (m.rooms || []).map(r => r.named === false ? { ...r, name: '' } : r) };
      if (casa._acabado !== ajustes.suelo) casa.acabado = ajustes.suelo;
      if (g.muebles) casa.guardados = g.muebles; else casa.muebles = casa.sugeridos();
      if (cam && !forzar) casa.cam = cam; else encuadra(true);
      listo = true; casa.style.visibility = ''; seleccion(); robot(); sillas();
    }
    async function pide() {                       // la casa guardada para el mapa activo
      try { const r = await (await fetch(host.base + 'api/house')).json(); pedida = true; recibe(r); } catch (e) { pedida = true; mapa(true); }
    }
    function recibe(r) {
      const igual = listo && r.mapid === mapid && JSON.stringify(r.house) === JSON.stringify(casaG);
      if (igual || (casa.edita && r.mapid === mapid && ped)) return;
      mapid = r.mapid; casaG = r.house; ajustes = { suelo: (casaG && casaG.suelo) || '', sillas_arriba: !!(casaG && casaG.sillas_arriba) };
      pasado(); mapa(true); controles();
    }
    const pasado = () => { casa.pasado = []; };
    function contenido() {
      const hab = {}; for (const h of casa.plano.hab) if (h.nombre) hab[h.id] = h.nombre;
      return { paredes: casa.paredesPropias, suelo: ajustes.suelo, sillas_arriba: ajustes.sillas_arriba, habitaciones: hab, muebles: casa.aGuardar() };
    }
    async function manda(house, backup) {
      const r = await (await fetch(host.base + 'api/house/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mapid, house, backup }) })).json();
      if (!r.ok) throw new Error(r.error || ''); return r.house;
    }
    function guarda() {                           // tras cada cambio, sin mandar uno por píxel
      clearTimeout(ped); ped = setTimeout(async () => {
        try { casaG = await manda(contenido()); casa.amueblada = true; dice(t('Guardado')); } catch (e) { dice(t('No se pudo guardar.')); }
        ped = 0;
      }, 700);
    }
    let td; function dice(s) { aviso.textContent = s; clearTimeout(td); td = setTimeout(() => { aviso.textContent = ''; }, 2500); }

    // ---------- estado en vivo ----------
    function robot() { if (!listo) return; const r = host.robot(); casa.camino(r.trail, r.n); if (r.x != null) {
      const m = host.map(), o = casa._mapa;        // las celdas son del último mapa: se pasan a las del que está montado
      if (m && o && m.world && m.bbox) { r.x += (m.world.min_x - o.world.min_x) / o.world.res + m.bbox[0] - o.bbox[0]; r.y += (m.world.min_y - o.world.min_y) / o.world.res + m.bbox[1] - o.bbox[1]; }
      const k = [r.x, r.y, r.angle].map(v => Math.round((v || 0) * 50)).join(); if (k !== casa._ur) { casa._ur = k; casa.pose = r; } } }
    function seleccion() { if (!listo) return; const s = [...host.selected]; if (String(s) !== String([...casa.seleccion])) casa.seleccion = s; }
    function sillas() { if (!listo) return; casa.aparta = limpiando() && !casa.edita; casa.recogidas = ajustes.sillas_arriba && limpiando() && !casa.edita ? casa.plano.hab.filter(h => h.nombre).map(h => h.id) : null; }

    // ---------- botones de la cabecera ----------
    const boton = (txt, tit, f) => { const b = el('button', { className: 'iconbtn only3d', type: 'button', title: tit, textContent: txt }); b.setAttribute('aria-label', tit); b.setAttribute('aria-pressed', 'false'); b.onclick = () => f(b); host.bar.append(b); return b; };
    // lo que tapan la cabecera, la barra de abajo y los paneles: la casa se encuadra en lo que queda libre
    const margen = () => { const p = !panel.hidden, m = innerWidth <= 960, o = document.body.classList.contains('panel-open'); casa.margen = m ? { arriba: 70, abajo: p ? innerHeight * .46 + 81 : 165, derecha: 0 } : { arriba: 60, abajo: 110, izquierda: 74, derecha: p ? 310 : o ? 422 : 74 }; };
    // si la casa estaba encuadrada, se vuelve a encuadrar en el hueco nuevo; si la han movido a mano, solo se aparta
    const entera = () => { const c = casa.cam; return !!casa.meta || (Math.abs(c.x) + Math.abs(c.y) < .01 && Math.abs(c.d - casa.ajusta(c.az, c.el)) < .02); };
    const encuadra = ya => { margen(); if (planta) casa.planta(ya); else casa.encuadra(ya); };
    const bP = boton('⬒', t('Ver desde arriba'), b => { planta = !planta; b.setAttribute('aria-pressed', planta); encuadra(); });
    const bE = boton('✎', t('Editar paredes y muebles'), () => edita(panel.hidden));

    // ---------- editor ----------
    const panel = el('aside', { className: 'h3p', hidden: true }), nav = el('nav'), ayuda = el('p'), cat = el('div', { className: 'cat' });
    const b = (txt, f) => el('button', { type: 'button', textContent: txt, onclick: f });
    const num = (txt, k) => { const i = el('input', { type: 'number', min: 20, max: 500, step: 1 }); i.onchange = () => { const v = +i.value / 100; if (v >= .1 && v <= 5) casa.cambia(q => { q[k] = v; }); }; return { i, l: el('label', {}, txt, i) }; };
    const an = num(t('Ancho (cm)'), 'w'), fo = num(t('Fondo (cm)'), 'd'), nom = el('b');
    const ficha = el('div', { className: 'caja', hidden: true }, nom, el('div', { className: 'dos' }, an.l, fo.l, b(t('Girar'), () => casa.cambia(q => { q.giro = (q.giro || 0) + Math.PI / 2; })), b(t('Quitar'), () => casa.borra())));
    const mov = el('input', { type: 'checkbox' }); mov.onchange = () => casa.cambia(q => { if (mov.checked) q.movil = true; else delete q.movil; });
    ficha.append(el('label', { className: 'si' }, mov, t('Se aparta para limpiar')));
    const laser = el('input', { type: 'checkbox' }); laser.onchange = () => { casa.laser = laser.checked; casa.montaMuebles(); casa.pinta(); };
    const muros = el('div', { className: 'caja', hidden: true }, b(t('Deshacer'), () => casa.deshaz()), b(t('Volver a lo que midió el robot'), async () => { if (!(await host.confirm(t('¿Quitar las paredes corregidas y las puertas? Los muebles se quedan.')))) return; pasado(); casa.paredesPropias = null; guarda(); }), el('label', { className: 'si' }, laser, t('Ver todo lo que detecta el láser')));
    const suelo = el('select', {}, el('option', { value: '', textContent: t('Según la habitación') }), el('option', { value: 'granito', textContent: t('Granito') }));
    suelo.onchange = () => { ajustes.suelo = suelo.value; casa.acabado = suelo.value; guarda(); };
    const sube = el('input', { type: 'checkbox' }); sube.onchange = () => { ajustes.sillas_arriba = sube.checked; guarda(); };
    const fich = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
    const arch = el('div', { className: 'caja', hidden: true }, b(t('Exportar la casa'), exporta), b(t('Importar una casa'), () => fich.click()), b(t('Quitar la casa'), vacia), fich,
      el('label', {}, t('Suelo'), suelo), el('label', { className: 'si' }, sube, t('Subir las sillas a la mesa al limpiar')));
    const pes = { muebles: [t('Muebles'), [cat]], paredes: [t('Paredes'), [muros]], archivo: [t('Casa'), [arch]] };
    const TX = { muebles: t('Añade uno de la lista. Para mover otro, tócalo primero y luego arrástralo.'), paredes: t('Arrastra una pared hasta donde esté de verdad. Lo que corrijas manda sobre lo que mide el robot.'), archivo: t('Paredes, puertas y muebles en un archivo, para tener una copia o pasarlo a otro equipo.') };
    for (const k in pes) nav.append(Object.assign(b(pes[k][0], () => modo(k)), { id: 'h3-' + k }));
    panel.append(nav, ayuda, cat, ficha, muros, arch); caja.append(panel);
    for (const m of window.Casa3D.catalogo) cat.append(Object.assign(b(t(m.nombre), () => casa.pon(m.id)), {})), cat.lastChild.append(el('span', { textContent: Math.round(m.w * 100) + ' × ' + Math.round(m.d * 100) }));
    function modo(k) { casa.tira = k === 'paredes'; casa.elige(-1); ayuda.textContent = TX[k]; for (const q in pes) { pes[q][1].forEach(e => { e.hidden = q !== k; }); document.getElementById('h3-' + q).setAttribute('aria-pressed', q === k); } casa.edita = !panel.hidden && k !== 'archivo'; }
    function controles() { suelo.value = ajustes.suelo; sube.checked = ajustes.sillas_arriba; }
    function edita(v) { panel.hidden = !v; bE.setAttribute('aria-pressed', v); if (v) { modo('muebles'); controles(); } else { casa.elige(-1); casa.tira = casa.edita = false; } casa.etiquetas = !v; sillas(); if (v) host.closePane(); encuadra(); }
    casa.addEventListener('mueble', e => { const q = e.detail; ficha.hidden = !q; if (!q) return; nom.textContent = t(window.Casa3D.catalogo.find(m => m.id === q.tipo).nombre); an.i.value = Math.round(q.w * 100); fo.i.value = Math.round(q.d * 100); mov.checked = !!q.movil; });
    casa.addEventListener('muebles', guarda);
    casa.addEventListener('paredes', () => { casa._ur = ''; robot(); guarda(); });
    casa.addEventListener('habitacion', e => { const h = casa.plano.hab.find(q => q.id === e.detail.id); if (h && h.nombre) host.toggle(h.id); });

    // ---------- archivo ----------
    function exporta() {
      const d = { clean_assistant_house: 1, version: host.version(), exported_at: Math.floor(Date.now() / 1000), mapid, ...contenido() };
      const a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' })), download: 'clean-assistant-casa.json' });
      document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
    }
    const alta = async (house, bien) => { clearTimeout(ped); ped = 0; try { await manda(house, true); await pide(); dice(bien); } catch (e) { host.alert(t('No se pudo importar.') + (e.message ? ' ' + e.message : '')); } };
    fich.onchange = async () => {
      const f = fich.files[0]; fich.value = ''; if (!f) return; let d;
      try { d = JSON.parse(await f.text()); } catch (e) { host.alert(t('El archivo no es un JSON válido.')); return; }
      if (!d || !d.clean_assistant_house) { host.alert(t('Este archivo no es una casa exportada de Clean Assistant.')); return; }
      let m = t('Se sustituirán las paredes, puertas y muebles de este mapa por los del archivo. ¿Continuar?');
      if (d.mapid !== mapid) m += ' ' + t('Ojo: el archivo es de otro mapa del robot; si las habitaciones no están en el mismo sitio, la casa saldrá descolocada.');
      if (!(await host.confirm(m))) return;
      await alta(d, t('Casa importada'));
    };
    async function vacia() { if (await host.confirm(t('¿Quitar las paredes corregidas, las puertas y los muebles de este mapa? Antes se guarda una copia en Ajustes.'))) await alta(null, t('Casa vacía')); }

    addEventListener('keydown', e => {
      if (caja.hidden || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === 'Escape') { if (!panel.hidden) edita(false); }
      if (!casa.edita || casa.tira || casa.activo < 0) return;
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); casa.borra(); } if (e.key === 'r') casa.cambia(q => { q.giro = (q.giro || 0) + Math.PI / 2; });
    });
    let tr; new ResizeObserver(() => { clearTimeout(tr); tr = setTimeout(() => { if (!caja.hidden && listo) encuadra(true); }, 120); }).observe(caja);
    this.casa = casa;
    this.on = (que, dato) => {
      if (que === 'map') mapa(); else if (que === 'house') { if (dato.mapid === mapid) recibe(dato); else pide(); }
      else if (que === 'robot') robot(); else if (que === 'sel') seleccion(); else if (que === 'state') sillas(); else if (que === 'theme') tema(); else if (que === 'panel') { if (dato && !panel.hidden) edita(false); else if (entera()) encuadra(); else { margen(); casa.pinta(); } } else if (que === 'maps') { if (dato !== mapid) pide(); }
    };
    this.abre = () => { tema(); pide(); };
    this.cierra = () => { if (!panel.hidden) edita(false); };
  };
})();
