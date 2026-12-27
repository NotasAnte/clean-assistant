/* Tarjeta de Home Assistant con la casa en 3D: custom:clean-assistant-house. Lee lo que Clean Assistant
   publica por MQTT (casa, recorrido y posición), así que no necesita llegar a la aplicación ni iniciar
   sesión en ella. Se sirve junto con plano.js y casa3d.js en /ha-card.js. Ver docs/home-assistant.md. */
(function () {
  'use strict';
  const L = {
    es: ['Limpiar', '¿Limpiar {n}?', 'Cancelar', 'Ver desde arriba', 'Ver la casa entera', 'Toca para mover la casa', 'Esperando el mapa del robot…', 'No existe la entidad {e}', 'Robot', 'Sin registrar', 'Abrir la aplicación', 'Cargando el mapa…'],
    en: ['Clean', 'Clean {n}?', 'Cancel', 'View from above', 'Fit the whole house', 'Tap to move the house', 'Waiting for the robot map…', 'Entity {e} not found', 'Robot', 'Not registered', 'Open the app', 'Loading the map…'],
    pt: ['Limpar', 'Limpar {n}?', 'Cancelar', 'Ver de cima', 'Ver a casa inteira', 'Toca para mover a casa', 'À espera do mapa do robô…', 'A entidade {e} não existe', 'Robô', 'Não registada', 'Abrir a aplicação', 'A carregar o mapa…'],
    fr: ['Nettoyer', 'Nettoyer {n} ?', 'Annuler', 'Vue de dessus', 'Voir toute la maison', 'Touchez pour déplacer la maison', 'En attente de la carte du robot…', 'L’entité {e} n’existe pas', 'Robot', 'Non enregistrée', 'Ouvrir l’application', 'Chargement de la carte…'],
    pl: ['Posprzątaj', 'Posprzątać: {n}?', 'Anuluj', 'Widok z góry', 'Pokaż cały dom', 'Dotknij, aby poruszać domem', 'Oczekiwanie na mapę robota…', 'Encja {e} nie istnieje', 'Robot', 'Niezarejestrowane', 'Otwórz aplikację', 'Wczytywanie mapy…'],
    de: ['Reinigen', '{n} reinigen?', 'Abbrechen', 'Von oben ansehen', 'Ganzes Haus zeigen', 'Tippen, um das Haus zu bewegen', 'Warten auf die Karte des Roboters…', 'Entität {e} nicht gefunden', 'Roboter', 'Nicht registriert', 'App öffnen', 'Karte wird geladen…'],
    it: ['Pulisci', 'Pulire {n}?', 'Annulla', 'Vista dall’alto', 'Mostra tutta la casa', 'Tocca per muovere la casa', 'In attesa della mappa del robot…', 'L’entità {e} non esiste', 'Robot', 'Non registrata', 'Apri l’applicazione', 'Caricamento della mappa…'],
    nl: ['Schoonmaken', '{n} schoonmaken?', 'Annuleren', 'Van bovenaf bekijken', 'Hele huis tonen', 'Tik om het huis te bewegen', 'Wachten op de kaart van de robot…', 'Entiteit {e} bestaat niet', 'Robot', 'Niet geregistreerd', 'App openen', 'Kaart laden…'],
    ca: ['Netejar', 'Netejar {n}?', 'Cancel·lar', 'Veure des de dalt', 'Veure tota la casa', 'Toca per moure la casa', 'Esperant el mapa del robot…', 'No existeix l’entitat {e}', 'Robot', 'Sense registrar', 'Obrir l’aplicació', 'Carregant el mapa…'] };
  const CSS = `:host{display:block;height:100%}
    ha-card{position:relative;overflow:hidden;height:100%;min-height:var(--alto,320px);display:block}
    ha-card.libre{background:var(--primary-background-color);border:0;box-shadow:none;border-radius:0}
    casa-3d{position:absolute;inset:0} [hidden]{display:none!important}
    .velo{position:absolute;inset:0;touch-action:pan-y;background:none;border:0;padding:0;margin:0;width:100%;cursor:pointer}
    .velo span{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);white-space:nowrap}
    .pista,.velo span{font:500 12px/1 var(--fuente);color:var(--secondary-text-color,#888);background:color-mix(in srgb,var(--ha-card-background,var(--card-background-color,#fff)) 80%,transparent);border-radius:99px;padding:7px 12px}
    .ctl{position:absolute;right:10px;top:10px;display:flex;flex-direction:column;gap:8px}
    button,a{font:500 14px/1 var(--fuente)} .ctl button,.ctl a{display:grid;place-items:center;width:40px;height:40px;border-radius:12px;border:1px solid var(--divider-color,#8884);background:var(--ha-card-background,var(--card-background-color,#fff));color:var(--primary-text-color,#222);cursor:pointer;text-decoration:none;padding:0}
    .ctl svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .ctl [aria-pressed=true]{color:var(--primary-color,#03a9f4)}
    .barra{position:absolute;left:50%;bottom:12px;transform:translateX(-50%);display:flex;gap:8px;align-items:center;max-width:calc(100% - 24px)}
    .barra button{min-height:44px;padding:0 18px;border-radius:12px;border:1px solid var(--divider-color,#8884);background:var(--ha-card-background,var(--card-background-color,#fff));color:var(--primary-text-color,#222);cursor:pointer;white-space:nowrap}
    .barra .si{background:var(--primary-color,#03a9f4);border-color:transparent;color:var(--text-primary-color,#fff)}
    .msg{position:absolute;inset:0;display:grid;place-items:center;text-align:center;padding:24px;color:var(--secondary-text-color,#888);font:400 14px/1.4 var(--fuente)}
    .espera{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:var(--secondary-text-color,#888);font:400 14px/1.4 var(--fuente)}
    .espera i{width:36px;height:36px;border-radius:50%;border:3px solid var(--divider-color,#8884);border-top-color:var(--primary-color,#03a9f4);animation:gira 1s linear infinite;will-change:transform}
    @keyframes gira{to{transform:rotate(360deg)}} casa-3d{transition:opacity .35s}
    @media (prefers-reduced-motion:reduce){.espera i{animation-duration:4s} casa-3d{transition:none}}
    button:focus-visible,a:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:2px}`;
  const ICO = { planta: '<path d="M4 4h16v16H4zM4 11h9v9M13 4v3"/>', casa: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', abre: '<path d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6"/>' };

  async function abreRejilla(z) {                 // base64 de zlib -> base64 de la rejilla
    const b = Uint8Array.from(atob(z), c => c.charCodeAt(0));
    const r = new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
    let s = ''; for (let i = 0; i < r.length; i += 8192) s += String.fromCharCode(...r.subarray(i, i + 8192)); return btoa(s);
  }
  /* Los trazos vienen sin los puntos de las rectas; la casa no une dos puntos separados más de 1 m. */
  function puntos(trazos) {
    const o = [];
    for (const t of trazos || []) for (let i = 0; i < t.length; i += 2) {
      const x = t[i] / 100, y = t[i + 1] / 100;
      if (i) { const [a, b] = o[o.length - 1], n = Math.ceil(Math.hypot(x - a, y - b) / 0.5); for (let k = 1; k < n; k++) o.push([a + (x - a) * k / n, b + (y - b) * k / n]); }
      o.push([x, y]);
    }
    return o;
  }
  // cuando ya se ha pintado lo último (en una pestaña oculta no se pinta: no esperar)
  const pintado = () => new Promise(r => { const t = setTimeout(r, 300); requestAnimationFrame(() => requestAnimationFrame(() => { clearTimeout(t); r(); })); });
  const hex = c => { const v = (c || '').match(/[\d.]+/g); return v && v.length >= 3 && !(v.length > 3 && +v[3] < 0.5) ? '#' + v.slice(0, 3).map(n => Math.round(+n).toString(16).padStart(2, '0')).join('') : null; };

  class Tarjeta extends HTMLElement {
    static getStubConfig(hass) {
      const e = Object.keys(hass.states).find(k => k.startsWith('sensor.') && 'cells_z' in hass.states[k].attributes);
      return { house: e || 'sensor.conga_casa_3d' };
    }
    setConfig(c) {
      if (!c || !c.house) throw new Error('house: sensor…');
      this.c = { path: 'sensor.conga_recorrido', pose: 'sensor.conga_posicion', vacuum: 'vacuum.conga', rooms: {}, ...c };
      if (this.raiz) { this.desmonta(); if (this.isConnected) this.monta(); }
    }
    getCardSize() { return 10; }
    getGridOptions() { return { columns: 'full', rows: 9, min_rows: 5, min_columns: 6 }; }
    get t() { const i = L[(this.h && this.h.language || 'en').slice(0, 2)] || L.en; return (k, v) => Object.entries(v || {}).reduce((s, [a, b]) => s.replace('{' + a + '}', b), i[k]); }

    set hass(h) { this.h = h; if (this.isConnected) { if (!this.raiz) this.monta(); this.pone(); } }
    connectedCallback() { clearTimeout(this.adios); if (this.h && this.c) { if (!this.raiz) this.monta(); this.pone(); } }
    disconnectedCallback() { this.adios = setTimeout(() => this.desmonta(), 1500); }   // al cambiar de vista: soltar la tarjeta gráfica

    monta() {
      const t = this.t, s = this.shadowRoot || this.attachShadow({ mode: 'open' });
      s.innerHTML = `<style>${CSS}</style><ha-card style="--fuente:var(--ha-font-family-body,Roboto,system-ui,sans-serif)"><div class="msg" role="status"></div><div class="espera" role="status"><i></i><span></span></div><button class="velo" type="button"><span></span></button>
        <div class="barra" hidden></div><div class="ctl"><button type="button" class="p" aria-pressed="false"><svg viewBox="0 0 24 24">${ICO.planta}</svg></button><button type="button" class="e"><svg viewBox="0 0 24 24">${ICO.casa}</svg></button></div></ha-card>`;
      const q = k => s.querySelector(k); this.raiz = q('ha-card'); this.msg = q('.msg'); this.espera = q('.espera'); this.espera.lastChild.textContent = t(11); this.barra = q('.barra'); this.velo = q('.velo');
      this.raiz.classList.toggle('libre', this.c.frame === false);
      if (this.c.height) this.raiz.style.setProperty('--alto', this.c.height + 'px');
      const casa = this.casa = document.createElement('casa-3d'); casa.texto = v => v === 'Robot' ? t(8) : v === 'Sin registrar' ? t(9) : v; casa.idioma = this.h.language; casa.margen = { arriba: 8, abajo: 20, derecha: 0 }; casa.style.visibility = 'hidden'; casa.style.opacity = 0;
      this.msg.after(casa); this.k = {}; this.planta = this.c.view === 'top'; this.lista = false;
      const bp = q('.p'), be = q('.e'), rot = (b, x) => { b.title = x; b.setAttribute('aria-label', x); };
      rot(bp, t(3)); rot(be, t(4)); bp.setAttribute('aria-pressed', this.planta);
      bp.onclick = () => { this.planta = !this.planta; bp.setAttribute('aria-pressed', this.planta); this.encuadra(); };
      be.onclick = () => this.encuadra();
      if (/^https?:\/\//.test(this.c.url || '')) { const a = document.createElement('a'); a.href = this.c.url; a.target = '_blank'; a.rel = 'noopener'; a.innerHTML = `<svg viewBox="0 0 24 24">${ICO.abre}</svg>`; rot(a, t(10)); q('.ctl').append(a); }
      // con el dedo, la casa no se queda con el desplazamiento de la página hasta que se toca
      this.velo.firstChild.textContent = t(5); this.velo.hidden = !matchMedia('(pointer:coarse)').matches; this.tactil = !this.velo.hidden;
      this.velo.onclick = () => { this.velo.hidden = true; this.quieta(); };
      this.raiz.addEventListener('pointerdown', () => { if (this.tactil && this.velo.hidden) this.quieta(); }, true);
      casa.addEventListener('habitacion', e => this.elige(e.detail.id));
      this.ro = new ResizeObserver(() => { clearTimeout(this.tr); this.tr = setTimeout(() => { if (this.lista) this.encuadra(true); }, 120); }); this.ro.observe(this.raiz);
    }
    desmonta() {
      if (!this.raiz) return; clearTimeout(this.tr); clearTimeout(this.tq); clearTimeout(this.ts); cancelAnimationFrame(this.raf); this.ro.disconnect();
      const g = this.casa.gl && this.casa.gl.getExtension('WEBGL_lose_context'); this.casa.remove(); if (g) g.loseContext();
      this.raiz = this.casa = null; this.shadowRoot.innerHTML = '';
    }
    quieta() { clearTimeout(this.tq); this.tq = setTimeout(() => { if (this.velo) this.velo.hidden = !this.barra.hidden; }, 20000); }
    encuadra(ya) { this.casa.margen = this.planta ? { arriba: 5, abajo: 5, derecha: 0 } : { arriba: 8, abajo: 20, derecha: 0 }; if (this.planta) this.casa.planta(ya); else this.casa.encuadra(ya); }
    est(e) { return this.h.states[e]; }
    limpiando() { const v = this.est(this.c.vacuum); return !!v && ['cleaning', 'paused', 'returning'].includes(v.state); }

    // ---------- lo que llega de Home Assistant ----------
    pone() {
      const S = this.est(this.c.house), a = S && S.attributes, casa = this.casa;
      if (!a || !a.cells_z) { if (!this.lista) this.avisa(S ? this.t(6) : this.t(7, { e: this.c.house })); return; }
      const tema = (this.h.themes && this.h.themes.darkMode ? 'noche' : 'dia') + (this.h.themes ? this.h.themes.theme : '');
      if (tema !== this.k.tema) { this.k.tema = tema; const f = hex(getComputedStyle(this.raiz).backgroundColor); if (f) casa.fondo = f; casa.acento = '#d8401a'; casa.tema = tema.startsWith('noche') ? 'noche' : 'dia'; }
      if (S !== this.k.casa) { this.k.casa = S; this.carga(a); }
      if (this.lista) this.vivo();
    }
    avisa(x) { this.msg.textContent = x; this.espera.hidden = true; }
    async carga(a) {
      const f = JSON.stringify([a.mapid, a.bbox, a.rooms, a.cells_z, a.house]); if (f === this.k.firma) return; this.k.firma = f;
      if (!this.lista) { this.msg.textContent = ''; this.espera.hidden = false; }
      let cells; try { cells = await abreRejilla(a.cells_z); } catch (e) { this.avisa(String(e.message || e)); return; }
      if (!this.lista) await pintado();              // montar la casa ocupa al navegador: que antes se vea que está cargando
      if (!this.casa || this.k.firma !== f) return;
      const casa = this.casa, g = a.house || {}, cam = this.lista ? { ...casa.cam } : null;
      casa.amueblada = !!a.house; casa._corr = g.paredes || null; casa._acabado = g.suelo || ''; this.sillas = !!g.sillas_arriba; this.mapa = a;
      casa.mapa = { bbox: a.bbox, world: a.world, charger: a.charger, robot: null, cells_b64: cells, rooms: (a.rooms || []).map(r => ({ ...r, named: !!r.name })) };
      if (g.muebles) casa.guardados = g.muebles; else casa.muebles = casa.sugeridos();
      if (cam) casa.cam = cam; else this.encuadra(true);
      this.k.ruta = this.k.pose = this.k.st = null; this.pos = null; this.lista = true; this.msg.hidden = true; casa.style.visibility = ''; this.vivo();
      await pintado(); if (this.casa === casa) { this.espera.hidden = true; casa.style.opacity = 1; }
    }
    vivo() {
      const casa = this.casa, R = this.est(this.c.path), P = this.est(this.c.pose), l = this.limpiando();
      if (l !== this.k.st) { this.k.st = l; casa.aparta = l; casa.recogidas = l && this.sillas ? casa.plano.hab.filter(h => h.nombre).map(h => h.id) : null; if (l) this.elige(0); }
      if (R && R !== this.k.ruta) { this.k.ruta = R; casa.camino(puntos(R.attributes.strokes)); }
      if (P && P !== this.k.pose) { this.k.pose = P; const p = P.attributes; if (Number.isFinite(p.x_m)) this.mueve({ x: (p.x_m - this.mapa.world.min_x) / this.mapa.world.res - this.mapa.bbox[0], y: (p.y_m - this.mapa.world.min_y) / this.mapa.world.res - this.mapa.bbox[1], angle: p.angle || 0 }); }
    }
    mueve(a) {                                     // de donde está a donde dice, sin saltos
      const de = this.pos; cancelAnimationFrame(this.raf);
      if (!de || matchMedia('(prefers-reduced-motion:reduce)').matches) { this.pos = a; this.casa.pose = a; return; }
      const t0 = performance.now(), g = Math.atan2(Math.sin(a.angle - de.angle), Math.cos(a.angle - de.angle));
      const paso = () => { if (!this.casa) return; const k = Math.min(1, (performance.now() - t0) / 800); this.pos = { x: de.x + (a.x - de.x) * k, y: de.y + (a.y - de.y) * k, angle: de.angle + g * k }; this.casa.pose = this.pos; if (k < 1) this.raf = requestAnimationFrame(paso); };
      paso();
    }

    // ---------- limpiar la habitación que se toca ----------
    elige(id) {
      const casa = this.casa, h = id && casa.plano.hab.find(q => q.id === id), e = h && h.nombre && this.c.rooms[id];
      clearTimeout(this.ts); this.barra.hidden = true; this.barra.textContent = '';
      if (!e || casa.seleccion.has(id) || this.limpiando() || !this.est(e) || this.est(e).state === 'unavailable') { if (casa.seleccion.size) casa.seleccion = []; return; }
      casa.seleccion = [id];
      const b = (x, c, f) => { const o = document.createElement('button'); o.type = 'button'; o.textContent = x; o.className = c; o.onclick = f; this.barra.append(o); return o; };
      b(this.t(2), '', () => this.elige(0));
      b(this.t(1, { n: h.nombre }), 'si', () => { this.h.callService('button', 'press', { entity_id: e }); this.elige(0); });
      this.barra.hidden = false; this.ts = setTimeout(() => this.elige(0), 15000);
    }
  }
  if (!customElements.get('clean-assistant-house')) customElements.define('clean-assistant-house', Tarjeta);
  window.customCards = window.customCards || [];
  if (!window.customCards.some(c => c.type === 'clean-assistant-house')) window.customCards.push({ type: 'clean-assistant-house', name: 'Clean Assistant: 3D house', description: 'The house in 3D with the robot live', preview: false });
})();
