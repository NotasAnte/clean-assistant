/* <casa-3d>: maqueta de la casa con el robot en directo. WebGL2 a pelo, sin librerías: el mismo elemento vale para la
   web y para una tarjeta de Home Assistant.
     el.mapa = <respuesta de /api/map>      el.pose = {x, y, angle}  (celdas, como la da la API)
     el.seleccion = Set(ids)                el.muebles = [{tipo, x, y, giro, w, d}]  (metros)
     eventos: 'habitacion' {id}, 'muebles' {lista}, 'listo' */
(function () {
  'use strict';
  // ---------- matrices (por columnas) ----------
  const mul = (a, b) => { const o = new Float32Array(16); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3]; return o; };
  const res3 = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cruz = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const esc = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const uni = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const mira = (ojo, a, arriba) => { const z = uni(res3(ojo, a)), x = uni(cruz(arriba, z)), y = cruz(z, x); return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -esc(x, ojo), -esc(y, ojo), -esc(z, ojo), 1]); };
  const persp = (f, asp, n, l) => { const t = 1 / Math.tan(f / 2); return new Float32Array([t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (l + n) / (n - l), -1, 0, 0, 2 * l * n / (n - l), 0]); };
  const orto = (r, n, l) => new Float32Array([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / (l - n), 0, 0, 0, -(l + n) / (l - n), 1]);
  const pon = (x, y, z, g) => { const c = Math.cos(g), s = Math.sin(g); return new Float32Array([c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, x, y, z, 1]); };
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
  const azar = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  // ---------- geometría ----------
  class Malla {
    constructor(tope = 99) { this.v = []; this.tope = tope; }   // nada pasa de `tope`: como un plano en sección
    cara(a, b, c, d, n, k) { for (const p of [a, b, c, a, c, d]) this.v.push(p[0], p[1], p[2], n[0], n[1], n[2], k[0], k[1], k[2]); }
    caja(x0, y0, z0, x1, y1, z1, k, tapa) {
      if (z0 >= this.tope) return; z1 = Math.min(z1, this.tope);
      const t = tapa || k;
      this.cara([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], t);
      this.cara([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], k);
      this.cara([x1, y1, z0], [x0, y1, z0], [x0, y1, z1], [x1, y1, z1], [0, 1, 0], k);
      this.cara([x0, y1, z0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [-1, 0, 0], k);
      this.cara([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], k);
    }
    cilindro(cx, cy, z0, z1, r, k, tapa, n = 40) {
      if (z0 >= this.tope) return; z1 = Math.min(z1, this.tope);
      for (let i = 0; i < n; i++) {
        const a = i / n * 2 * Math.PI, b = (i + 1) / n * 2 * Math.PI, A = [Math.cos(a), Math.sin(a)], B = [Math.cos(b), Math.sin(b)];
        const p = (q, z) => [cx + q[0] * r, cy + q[1] * r, z], m = [Math.cos((a + b) / 2), Math.sin((a + b) / 2), 0];
        this.cara(p(A, z0), p(B, z0), p(B, z1), p(A, z1), m, k);
        for (const v of [[cx, cy, z1], p(A, z1), p(B, z1)]) this.v.push(...v, 0, 0, 1, ...(tapa || k));
      }
    }
    girada(x, y, z, g) {                         // copia colocada en su sitio
      const c = Math.cos(g), s = Math.sin(g), o = [];
      for (let i = 0; i < this.v.length; i += 9) {
        const v = this.v;
        o.push(v[i] * c - v[i + 1] * s + x, v[i] * s + v[i + 1] * c + y, v[i + 2] + z, v[i + 3] * c - v[i + 4] * s, v[i + 3] * s + v[i + 4] * c, v[i + 5], v[i + 6], v[i + 7], v[i + 8]);
      }
      return o;
    }
  }

  // ---------- muebles: cajas con medidas reales (metros). El frente mira a -y ----------
  const C = { tela: hex('#7f93a6'), tela2: hex('#93a6b8'), sabana: hex('#f1eee8'), manta: hex('#c98f6b'), madera: hex('#b98d62'), oscura: hex('#7a5c43'), blanco: hex('#eef0f0'),
    gris: hex('#9aa2a6'), negro: hex('#2a2e31'), verde: hex('#6d9560'), maceta: hex('#b5694a'), agua: hex('#cfe3ea'), encimera: hex('#5b6165') };
  const clara = k => k.map(v => Math.min(1, v * 1.14 + 0.03));
  const patas = (m, w, d, h, k, g = 0.05) => { for (const x of [-w / 2, w / 2 - g]) for (const y of [-d / 2, d / 2 - g]) m.caja(x, y, 0, x + g, y + g, h, k); };
  const ALTO = 0.6;                              // las paredes están cortadas: los muebles bajan en proporción para que no parezcan enormes
  const MUEBLES = {
    cama: { n: 'Cama', w: 1.5, d: 2, f(m, w, d, k) {
      m.caja(-w / 2, -d / 2, 0.08, w / 2, d / 2, 0.3, k ? C.negro : C.madera); m.caja(-w / 2 + 0.03, -d / 2 + 0.03, 0.3, w / 2 - 0.03, d / 2 - 0.05, 0.5, C.sabana);
      m.caja(-w / 2 + 0.01, -d / 2 + 0.01, 0.31, w / 2 - 0.01, d * 0.12, 0.54, k || C.manta); m.caja(-w / 2, d / 2 - 0.06, 0, w / 2, d / 2, 0.95, k ? C.negro : C.madera);
      const n = w > 1.2 ? 2 : 1, a = (w - 0.2) / n; for (let i = 0; i < n; i++) m.caja(-w / 2 + 0.1 + i * a + 0.04, d / 2 - 0.5, 0.5, -w / 2 + 0.1 + (i + 1) * a - 0.04, d / 2 - 0.12, 0.62, C.blanco); } },
    litera: { n: 'Litera', w: 1, d: 2, f(m, w, d) {
      for (const z of [0.25, 1.25]) { m.caja(-w / 2, -d / 2, z, w / 2, d / 2, z + 0.1, C.madera); m.caja(-w / 2 + 0.04, -d / 2 + 0.04, z + 0.1, w / 2 - 0.04, d / 2 - 0.04, z + 0.25, C.sabana); m.caja(-w / 2 + 0.03, -d / 2 + 0.03, z + 0.12, w / 2 - 0.03, d * 0.1, z + 0.28, C.tela); }
      patas(m, w, d, 1.6, C.madera, 0.07); } },
    sofa: { n: 'Sofá', w: 2.1, d: 0.9, f(m, w, d, k) { const t = k || C.tela, t2 = k ? clara(k) : C.tela2;
      m.caja(-w / 2, -d / 2, 0.06, w / 2, d / 2, 0.3, t); m.caja(-w / 2, d / 2 - 0.2, 0.3, w / 2, d / 2, 0.82, t);
      for (const x of [-w / 2, w / 2 - 0.18]) m.caja(x, -d / 2, 0.3, x + 0.18, d / 2 - 0.2, 0.6, t);
      const n = Math.max(1, Math.round((w - 0.36) / 0.75)), a = (w - 0.36) / n; for (let i = 0; i < n; i++) m.caja(-w / 2 + 0.18 + i * a + 0.01, -d / 2 + 0.02, 0.3, -w / 2 + 0.18 + (i + 1) * a - 0.01, d / 2 - 0.2, 0.46, t2); } },
    mesa: { n: 'Mesa', w: 1.4, d: 0.8, f(m, w, d, k, q) { if (q && q.pared) for (const x of [-w / 2, w / 2 - 0.06]) m.caja(x, -d / 2, 0, x + 0.06, -d / 2 + 0.06, 0.72, C.negro); else patas(m, w, d, 0.72, k || C.oscura, 0.06); m.caja(-w / 2, -d / 2, 0.72, w / 2, d / 2, 0.76, k ? clara(k) : C.madera); } },
    silla: { n: 'Silla', w: 0.4, d: 0.4, f(m, w, d, k) { const c = k || C.madera; patas(m, w, d, 0.42, C.oscura, 0.035); m.caja(-w / 2, -d / 2, 0.42, w / 2, d / 2, 0.48, c); m.caja(-w / 2, d / 2 - 0.05, 0.48, w / 2, d / 2, 0.88, c); } },
    escritorio: { n: 'Escritorio', w: 1.4, d: 0.7, f(m, w, d) { patas(m, w, d, 0.72, C.gris); m.caja(-w / 2, -d / 2, 0.72, w / 2, d / 2, 0.75, C.madera); m.caja(-0.3, d / 2 - 0.18, 0.86, 0.3, d / 2 - 0.15, 1.2, C.negro); m.caja(-0.04, d / 2 - 0.2, 0.75, 0.04, d / 2 - 0.14, 0.9, C.negro); } },
    tv: { n: 'Mueble de TV', w: 1.6, d: 0.4, f(m, w, d, k) { patas(m, w, d, 0.23, C.negro, 0.04); m.caja(-w / 2, -d / 2, 0.23, w / 2, d / 2, 0.45, k || C.madera); { const t = Math.min(w * 0.38, 0.72); m.caja(-t, 0.02, 0.52, t, 0.06, 1.15, C.negro); }; m.caja(-0.15, -0.04, 0.45, 0.15, 0.12, 0.52, C.negro); } },
    armario: { n: 'Armario', w: 1.6, d: 0.6, f(m, w, d, k, q) { m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 2.1, k || C.blanco); const n = (q && q.hojas) || Math.max(1, Math.round(w / 0.55)); for (let i = 1; i < n; i++) m.caja(-w / 2 + i * w / n - 0.006, -d / 2 - 0.006, 0.05, -w / 2 + i * w / n + 0.006, -d / 2, 2.05, k ? C.oscura : C.gris); } },
    estanteria: { n: 'Estantería', w: 0.8, d: 0.3, f(m, w, d, k) { const c = k || C.madera; m.caja(-w / 2, d / 2 - 0.02, 0, w / 2, d / 2, 1.8, c); for (const x of [-w / 2, w / 2 - 0.03]) m.caja(x, -d / 2, 0, x + 0.03, d / 2, 1.8, c); for (let z = 0.05; z < 1.8; z += 0.43) m.caja(-w / 2, -d / 2, z, w / 2, d / 2, z + 0.03, c); } },
    cocina: { n: 'Encimera', w: 2, d: 0.6, f(m, w, d) { m.caja(-w / 2, -d / 2 + 0.03, 0, w / 2, d / 2, 0.86, C.blanco); m.caja(-w / 2, -d / 2, 0.86, w / 2, d / 2, 0.9, C.encimera); m.caja(w / 2 - 0.7, -0.18, 0.9, w / 2 - 0.15, 0.2, 0.91, C.negro); if (w > 1.7) m.caja(-0.4, -0.16, 0.9, 0.3, 0.18, 0.908, C.blanco); } },
    nevera: { n: 'Nevera', w: 0.6, d: 0.65, f(m, w, d) { m.caja(-w / 2, -d / 2, 0.02, w / 2, d / 2, 1.85, C.gris); m.caja(w / 2 - 0.09, -d / 2 - 0.03, 0.5, w / 2 - 0.06, -d / 2, 1.5, C.negro); } },
    inodoro: { n: 'Inodoro', w: 0.38, d: 0.65, f(m, w, d) { m.caja(-w / 2, d / 2 - 0.18, 0, w / 2, d / 2, 0.8, C.blanco); m.caja(-w / 2 + 0.04, -d / 2 + 0.12, 0, w / 2 - 0.04, d / 2 - 0.18, 0.4, C.blanco); m.cilindro(0, -d / 2 + 0.17, 0, 0.42, 0.17, C.blanco); } },
    lavabo: { n: 'Lavabo', w: 0.8, d: 0.45, f(m, w, d) { m.caja(-w / 2, -d / 2, 0.25, w / 2, d / 2, 0.8, C.madera); m.caja(-w / 2, -d / 2, 0.8, w / 2, d / 2, 0.86, C.blanco); m.caja(-w * 0.28, -0.14, 0.86, w * 0.28, 0.1, 0.865, C.agua); } },
    ducha: { n: 'Ducha', w: 1.2, d: 0.75, f(m, w, d) { m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 0.05, C.blanco, C.agua); m.caja(-w / 2, -d / 2, 0.05, w / 2, -d / 2 + 0.02, 1.1, C.agua); } },
    hornacina: { n: 'Hornacina de obra', w: 0.33, d: 0.47, f(m, w, d, k) { const c = k || hex('#e4dfd6'); for (const z of [0.34, 0.78, 1.2, 1.5]) m.caja(-w / 2, -d / 2, z, w / 2, d / 2, z + 0.09, c); } },
    plato: { n: 'Plato de ducha', w: 1.1, d: 0.8, f(m, w, d) { m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 0.07, C.blanco); m.caja(-0.06, d * 0.2, 0.07, 0.06, d * 0.2 + 0.09, 0.076, C.gris); } },
    lavabopie: { n: 'Lavabo de pie', w: 0.62, d: 0.48, f(m, w, d) { m.caja(-0.09, d / 2 - 0.24, 0, 0.09, d / 2 - 0.06, 0.72, C.blanco); m.caja(-w / 2, -d / 2, 0.72, w / 2, d / 2, 0.86, C.blanco); m.caja(-w * 0.34, -d * 0.36, 0.86, w * 0.34, d * 0.18, 0.866, C.agua); m.caja(-0.02, d * 0.22, 0.86, 0.02, d * 0.36, 0.98, C.gris); } },
    alfombra: { n: 'Alfombra', w: 2, d: 1.4, f(m, w, d, k) { m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 0.012, k || hex('#b9776a')); m.caja(-w / 2 + 0.1, -d / 2 + 0.1, 0.012, w / 2 - 0.1, d / 2 - 0.1, 0.015, k ? clara(k) : hex('#e2cdb8')); } },
    banco: { n: 'Banco', w: 0.9, d: 0.4, f(m, w, d, k) { patas(m, w, d, 0.4, k || C.madera, 0.05); m.caja(-w / 2, -d / 2, 0.4, w / 2, d / 2, 0.45, k || C.madera); } },
    chaise: { n: 'Chaise longue', w: 0.9, d: 0.7, f(m, w, d, k) { const c = k || C.tela; m.caja(-w / 2, -d / 2, 0.06, w / 2, d / 2, 0.3, c); m.caja(-w / 2 + 0.01, -d / 2 + 0.02, 0.3, w / 2 - 0.01, d / 2, 0.46, clara(c)); } },
    casita: { n: 'Cama casita', w: 2, d: 1, f(m, w, d) {
      const g = 0.06; m.caja(-w / 2, -d / 2, 0.02, w / 2, d / 2, 0.28, C.madera); m.caja(-w / 2 + 0.05, -d / 2 + 0.05, 0.28, w / 2 - 0.05, d / 2 - 0.05, 0.42, C.sabana); m.caja(-w / 2 + 0.06, -d / 2 + 0.04, 0.3, w * 0.2, d / 2 - 0.04, 0.46, hex('#cfc3cf')); m.caja(w / 2 - 0.45, -d / 2 + 0.15, 0.42, w / 2 - 0.1, d / 2 - 0.15, 0.53, C.blanco);
      for (const x of [-w / 2, w / 2 - g]) { for (const y of [-d / 2, d / 2 - g]) m.caja(x, y, 0, x + g, y + g, 0.95, C.madera); const n = 8; for (let i = 0; i < n; i++) { const a = -d / 2 + i * d / n, z = 0.95 + 0.22 * (1 - Math.abs((i + 0.5) / n * 2 - 1)); m.caja(x, a, z - 0.1, x + g, a + d / n, z, C.madera); } } m.caja(-w / 2, -g / 2, 1.1, w / 2, g / 2, 1.16, C.madera); } },
    comoda: { n: 'Cómoda', w: 0.8, d: 0.48, f(m, w, d, k) { const c = k || C.blanco; m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 0.8, c); for (const z of [0.2, 0.4, 0.6]) m.caja(-w / 2 + 0.02, -d / 2 - 0.006, z - 0.006, w / 2 - 0.02, -d / 2, z + 0.006, C.gris); } },
    cubos: { n: 'Estantería de cubos', w: 1.5, d: 0.4, f(m, w, d, k) { const c = k || hex('#d3b78f'), h = w > 1.6 ? 0.78 : 1.47, n = Math.round(w / 0.37), v = Math.round(h / 0.37), a = w / n, b = h / v, t = [C.blanco, C.negro, C.tela2, hex('#b9574b'), hex('#d9b44a'), C.verde]; m.caja(-w / 2, -d / 2 + 0.05, 0, w / 2, d / 2 - 0.05, h - 0.03, hex('#8f7753')); m.caja(-w / 2, -d / 2, h - 0.03, w / 2, d / 2, h, c);
      for (let i = 0; i <= n; i++) { const x = Math.min(w / 2 - 0.03, -w / 2 + i * a); m.caja(x, -d / 2, 0, x + 0.03, d / 2, h, c); } for (let j = 0; j < v; j++) { m.caja(-w / 2, -d / 2, j * b, w / 2, d / 2, j * b + 0.03, c); for (let i = 0; i < n; i++) m.caja(-w / 2 + i * a + 0.05, -d / 2 + 0.02, j * b + 0.03, -w / 2 + (i + 1) * a - 0.02, d / 2 - 0.02, j * b + b * 0.75, t[(azar(i, j + 3) * t.length) | 0]); } } },
    sillaoficina: { n: 'Silla de oficina', w: 0.6, d: 0.6, f(m, w, d) { m.caja(-w / 2, -0.025, 0.05, w / 2, 0.025, 0.09, C.gris); m.caja(-0.025, -d / 2, 0.05, 0.025, d / 2, 0.09, C.gris); m.caja(-0.03, -0.03, 0.08, 0.03, 0.03, 0.42, C.gris); m.caja(-w * 0.4, -d * 0.4, 0.42, w * 0.4, d * 0.4, 0.51, C.negro); m.caja(-w * 0.36, d * 0.33, 0.55, w * 0.36, d * 0.44, 1.12, C.negro); } },
    horno: { n: 'Torre de horno', w: 0.6, d: 0.6, f(m, w, d) { m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 2, C.blanco); m.caja(-w / 2 + 0.03, -d / 2 - 0.01, 0.5, w / 2 - 0.03, -d / 2, 1.0, C.negro); m.caja(-w / 2 + 0.03, -d / 2 - 0.01, 1.1, w / 2 - 0.03, -d / 2, 1.5, C.negro); } },
    banera: { n: 'Bañera', w: 1.5, d: 0.7, f(m, w, d) { const b = 0.07; m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 0.2, C.agua); for (const [x0, y0, x1, y1] of [[-w / 2, -d / 2, w / 2, -d / 2 + b], [-w / 2, d / 2 - b, w / 2, d / 2], [-w / 2, -d / 2, -w / 2 + b, d / 2], [w / 2 - b, -d / 2, w / 2, d / 2]]) m.caja(x0, y0, 0, x1, y1, 0.52, C.blanco); } },
    zapatero: { n: 'Zapatero', w: 0.6, d: 0.25, f(m, w, d) { m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 0.95, hex('#565c63')); for (const z of [0.32, 0.64]) m.caja(-w / 2, -d / 2 - 0.005, z - 0.007, w / 2, -d / 2, z + 0.007, C.negro); } },
    recreativa: { n: 'Máquina recreativa', w: 0.65, d: 0.7, f(m, w, d) { m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 0.75, C.negro); m.caja(-w / 2, -d / 2 + 0.05, 0.75, w / 2, d / 2, 0.82, hex('#3a4f8f')); m.caja(-w * 0.3, -d / 2 + 0.12, 0.82, -w * 0.2, -d / 2 + 0.18, 0.92, hex('#d8401a')); m.caja(-w / 2, 0, 0.82, w / 2, d / 2, 1.7, C.negro); m.caja(-w / 2 + 0.06, -0.02, 0.9, w / 2 - 0.06, 0, 1.4, hex('#5fa8c4')); } },
    arbol: { n: 'Árbol de Navidad', w: 0.8, d: 0.8, f(m, w) { m.cilindro(0, 0, 0, 0.2, w * 0.22, C.oscura, 0, 16); const n = 9, b = [hex('#c8a24a'), hex('#b9574b'), hex('#7f93a6')]; for (let i = 0; i < n; i++) { const z = 0.15 + i * 0.15, r = w / 2 * (1 - i / n); m.cilindro(0, 0, z, z + 0.15, r, hex('#edf0ee'), hex('#f7f8f6'), 14); for (let j = 0; j < 7 - (i >> 1); j++) { const a = j * 1.2 + i * 0.7, x = Math.cos(a) * r, y = Math.sin(a) * r; m.caja(x - 0.025, y - 0.025, z + 0.05, x + 0.025, y + 0.025, z + 0.1, b[(i + j) % 3]); } } m.caja(-0.04, -0.04, 1.5, 0.04, 0.04, 1.6, b[0]); } },
    rascador: { n: 'Rascador de gato', w: 0.6, d: 0.45, f(m, w, d) { const k = hex('#5d6268'), s = hex('#cdb791'); m.caja(-w / 2, -d / 2, 0, w / 2, d / 2, 0.06, k); m.cilindro(-w * 0.28, 0, 0.06, 0.8, 0.045, s, 0, 12); m.cilindro(w * 0.25, 0.05, 0.06, 1.2, 0.045, s, 0, 12); m.caja(-w / 2, -d * 0.45, 0.8, w * 0.02, d * 0.45, 0.86, k); m.caja(-w * 0.02, -d * 0.45, 0.45, w / 2, d * 0.45, 0.5, k); m.caja(0, -d * 0.4, 1.2, w / 2, d * 0.45, 1.3, k); } },
    planta: { n: 'Planta', w: 0.45, d: 0.45, f(m, w) { m.cilindro(0, 0, 0, 0.3, w * 0.3, C.maceta, hex('#5b4636'), 20); m.cilindro(0, 0, 0.3, 0.55, w * 0.42, C.verde, 0, 9); m.cilindro(0.03, 0, 0.55, 0.85, w * 0.32, hex('#7fa86f'), 0, 7); } },
  };

  // ---------- sombreadores ----------
  const VS = `#version 300 es
  layout(location=0) in vec3 p; layout(location=1) in vec3 n; layout(location=2) in vec3 k;
  uniform mat4 pv, luz, mod; out vec3 vn, vk, vp; out vec4 vl;
  void main(){ vec4 w = mod*vec4(p,1.); vp=w.xyz; vn=mat3(mod)*n; vk=k; vl=luz*w; gl_Position=pv*w; }`;
  const FS = `#version 300 es
  precision highp float; precision highp sampler2DShadow;
  in vec3 vn, vk, vp; in vec4 vl; out vec4 o;
  uniform vec3 sol, cSol, cCielo, cSuelo, ojo; uniform sampler2DShadow som; uniform sampler2D tex, capa; uniform vec4 suelo; uniform float esSuelo, resalta, noche;
  float sombra(vec3 n){ vec3 q=vl.xyz/vl.w*.5+.5; q.z-=.0012+.002*(1.-max(dot(n,sol),0.)); float s=0.; vec2 d=1./vec2(textureSize(som,0));
    for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++) s+=texture(som,vec3(q.xy+vec2(i,j)*d*1.3,q.z)); return s/9.; }
  void main(){ vec3 n=normalize(vn), k=vk; if(dot(n,normalize(ojo-vp))<.02) discard;   // caras de espaldas o de canto: asomaban a través de los muros
    vec2 uv=(vp.xy-suelo.xy)*suelo.zw; bool piso=esSuelo>.5;
    if(piso){ vec4 t=texture(tex,uv); if(t.a<.5) discard; k=t.rgb; }
    if(piso||(n.z>.9&&vp.z<.02)){ vec4 c=texture(capa,uv); if(c.a>.0) k=mix(k,c.rgb/c.a,c.a); }   // también sobre las alfombras
    k=pow(k,vec3(2.2)); float d=max(dot(n,sol),0.); if(d>0.) d*=sombra(n);
    vec3 a=mix(cSuelo,cCielo,n.z*.5+.5); vec3 c=k*(a+cSol*d); c=mix(c,vec3(1.,.32,.1),resalta*.35); c=c/(1.+c*.12); o=vec4(pow(c,vec3(1./2.2)),1.); }`;
  const VP = `#version 300 es
  layout(location=0) in vec3 p; uniform mat4 luz, mod; void main(){ gl_Position=luz*mod*vec4(p,1.); }`;
  const FP = `#version 300 es
  precision mediump float; void main(){}`;

  const TEMAS = {
    dia: { fondo: '#d9dee2', pared: '#f7f6f3', corte: '#33393e', macizo: '#a9b1b7', cSol: [0.86, 0.79, 0.67], cCielo: [0.5, 0.535, 0.6], cSuelo: [0.42, 0.405, 0.385], tinta: '#1d2225' },
    noche: { fondo: '#14181c', pared: '#8d949b', corte: '#cfd5da', macizo: '#59626a', cSol: [0.62, 0.6, 0.62], cCielo: [0.3, 0.34, 0.42], cSuelo: [0.2, 0.19, 0.2], tinta: '#f1f3f4' } };

  class Casa3D extends HTMLElement {
    constructor() {
      super();
      const r = this.attachShadow({ mode: 'open' });
      r.innerHTML = `<style>:host{display:block;position:relative;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none}
        canvas{width:100%;height:100%;display:block;outline:none;cursor:grab}canvas.mueve{cursor:grabbing}
        .n{position:absolute;left:0;top:0;font:600 13px/1.15 var(--fuente,system-ui,sans-serif);text-align:center;pointer-events:none;color:var(--t);white-space:nowrap;text-shadow:0 0 3px var(--h),0 0 3px var(--h),0 0 6px var(--h)}
        .n small{display:block;font-weight:450;font-size:11.5px;opacity:.85}.aqui{position:absolute;left:0;top:0;pointer-events:none;font:600 11.5px/1 var(--fuente,system-ui,sans-serif);color:#fff;background:var(--acento,#d8401a);padding:4px 6px;border-radius:3px}.aqui::after{content:'';position:absolute;left:50%;top:100%;margin-left:-4px;border:4px solid transparent;border-top-color:var(--acento,#d8401a)}.peq small{display:none}.peq .n{font-size:12px}.n.sel{color:#fff;background:var(--acento,#d8401a);padding:4px 9px;border-radius:4px;text-shadow:none}</style><canvas tabindex="0"></canvas><div id="n"></div>`;
      this.cv = r.querySelector('canvas'); this.nom = r.querySelector('#n');
      this.cam = { az: Math.PI, el: 0.98, d: 20, x: 0, y: 0 }; this.meta = null;
      this._sel = new Set(); this._mueb = []; this._altura = 0.98; this._tema = 'dia'; this.activo = -1; this.edita = false; this.tira = false; this.laser = false; this.etiquetas = true; this.margen = { arriba: 0, abajo: 0, derecha: 0 };
      this.gestos();
    }
    texto(s) { return s; }                        // la página pone aquí su traductor
    connectedCallback() { if (!this.gl) this.inicia(); this.ro = new ResizeObserver(() => this.pinta()); this.ro.observe(this); }
    disconnectedCallback() { if (this.ro) this.ro.disconnect(); }

    inicia() {
      const gl = this.gl = this.cv.getContext('webgl2', { antialias: true, alpha: false, powerPreference: 'low-power' });
      if (!gl) { this.shadowRoot.innerHTML = '<p style="padding:2em">' + this.texto('Este navegador no puede mostrar la casa en 3D (falta WebGL 2).') + '</p>'; return; }
      const prog = (v, f) => { const p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(h)); gl.attachShader(p, h); } gl.linkProgram(p); const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); } return { p, u }; };
      this.p1 = prog(VS, FS); this.p2 = prog(VP, FP);
      this.somT = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, this.somT);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 2048, 2048);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.somF = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.somF); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.somT, 0); gl.drawBuffers([gl.NONE]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      this.mallas = {};
      const rob = new Malla(), n1 = hex('#24282b'), n2 = hex('#3b4146');
      rob.cilindro(0, 0, 0.015, 0.085, 0.17, n1, n2, 56); rob.cilindro(-0.03, 0, 0.085, 0.115, 0.052, hex('#d8401a'), hex('#ef6a43'), 32); rob.caja(0.1, -0.035, 0.085, 0.13, 0.035, 0.088, hex('#e8ecee')); this.sube('robot', rob.v);
      const bas = new Malla(); bas.caja(-0.14, -0.17, 0, 0, 0.17, 0.13, hex('#3b4146')); bas.caja(0, -0.14, 0, 0.14, 0.14, 0.012, hex('#565e63')); this.sube('base', bas.v);
      if (this._mapa) this.monta();
    }
    sube(nombre, datos, dinamico) {
      const gl = this.gl; let m = this.mallas[nombre];
      if (!m) { m = this.mallas[nombre] = { vao: gl.createVertexArray(), b: gl.createBuffer() }; gl.bindVertexArray(m.vao); gl.bindBuffer(gl.ARRAY_BUFFER, m.b); for (let i = 0; i < 3; i++) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 36, i * 12); } }
      gl.bindVertexArray(null); gl.bindBuffer(gl.ARRAY_BUFFER, m.b); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(datos), dinamico ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW); m.n = datos.length / 9;
    }
    textura(nombre, lienzo) {
      const gl = this.gl; let t = this[nombre];
      if (!t) { t = this[nombre] = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); }
      gl.bindTexture(gl.TEXTURE_2D, t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, lienzo); gl.generateMipmap(gl.TEXTURE_2D);
    }

    // ---------- datos ----------
    set mapa(m) { this._mapa = m; this.plano = window.Plano.construye(m, this._corr); if (this.gl) this.monta(); }
    /* Paredes corregidas a mano (null = las que deduce del mapa). */
    set paredesPropias(c) { this._corr = c || null; if (this._mapa) this.mapa = this._mapa; }
    get paredesPropias() { return this._corr || null; }
    paredEn(x, y) {                               // la pared más cercana al punto, con los lados que se mueven con ella
      const P = this.plano, q = this.aPlano(x, y); let r = null, dm = 14;
      P.polis.forEach((o, k) => o.p.forEach((a, i) => { const b = o.p[(i + 1) % o.p.length]; for (const e of [0, 1]) if (Math.abs(a[e] - b[e]) < 0.5 && Math.abs(a[1 - e] - b[1 - e]) > 1) { const lo = Math.min(a[1 - e], b[1 - e]), hi = Math.max(a[1 - e], b[1 - e]), d = Math.hypot(q[e] - a[e], Math.max(0, lo - q[1 - e], q[1 - e] - hi)); if (d < dm) { dm = d; r = { eje: e, c: a[e], lo, hi, k, i }; } } }));
      if (!r) return null; r.v = [];
      const L = (o, i) => { const a = o.p[i], b = o.p[(i + 1) % o.p.length]; return Math.abs(a[r.eje] - b[r.eje]) < 0.5 && Math.abs(a[r.eje] - r.c) < 2 && Math.min(r.hi, Math.max(a[1 - r.eje], b[1 - r.eje])) - Math.max(r.lo, Math.min(a[1 - r.eje], b[1 - r.eje])) > 4; };
      P.polis.forEach((o, k) => o.p.forEach((a, i) => { if ((k === r.k && i === r.i) || L(o, i)) r.v.push([k, i]); }));
      return r;
    }
    marcaPared(r, c) { const m = new Malla(); if (r) { const w = 3, a = r.eje ? [r.lo, c - w] : [c - w, r.lo], b = r.eje ? [r.hi, c + w] : [c + w, r.hi], A = this.aEscena(a), B = this.aEscena(b); m.caja(A[0], A[1], 0, B[0], B[1], this._altura + 0.03, hex('#e0532c')); } this.sube('marca', m.v, true); this.pinta(); }
    muevePared(r, c) {
      // de la habitación de al lado solo se mueve el tramo compartido; el resto de su pared se queda donde está
      const P = this.plano, e = r.eje, n = 1 + Math.max(0, ...P.polis.map(o => o.n || 0));
      for (const [k, i] of r.v.slice().sort((a, b) => b[1] - a[1])) {
        const o = P.polis[k], a = o.p[i], b = o.p[(i + 1) % o.p.length], u = a[1 - e], v = b[1 - e], viejo = a[e], sube = u < v, nuevos = [], pt = (t, w) => { const q = [0, 0]; q[1 - e] = t; q[e] = w; return q; };
        const ini = sube ? r.lo : r.hi, fin = sube ? r.hi : r.lo, s = sube ? 1 : -1;
        if ((ini - u) * s > 6) nuevos.push(pt(ini, viejo), pt(ini, c)); else a[e] = c;
        if ((v - fin) * s > 6) nuevos.push(pt(fin, c), pt(fin, viejo)); else b[e] = c;
        o.p.splice(i + 1, 0, ...nuevos); o.n = n;
      }
      for (const q of P.puertas) if (q.eje === e && Math.abs(q.a[e] - r.c) <= 8 && Math.min(r.hi, q.hi) - Math.max(r.lo, q.lo) > 4) { const d = c - r.c; for (const v of [q.a, q.b, q.h]) if (v) v[e] += d; }
      const nueva = P.correccion(); (this.pasado || (this.pasado = [])).push(this._corr || null); this.paredesPropias = nueva; this.dispatchEvent(new CustomEvent('paredes', { detail: nueva }));
    }
    deshaz() { if (!this.pasado || !this.pasado.length) return; this.paredesPropias = this.pasado.pop(); this.dispatchEvent(new CustomEvent('paredes', { detail: this._corr })); }
    get mapa() { return this._mapa; }
    aEscena(p) { const P = this.plano; return [(p[0] - P.W / 2) * P.mpp, (p[1] - P.H / 2) * P.mpp]; }
    aPlano(x, y) { const P = this.plano; return [x / P.mpp + P.W / 2, y / P.mpp + P.H / 2]; }
    habEn(x, y) { const P = this.plano, [u, v] = this.aPlano(x, y).map(Math.floor); if (u < 0 || v < 0 || u >= P.W || v >= P.H || P.muro[v * P.W + u]) return 0; return P.lab[v * P.W + u]; }
    cercaEn(x, y, r = 0.35) {                     // la habitación tocada, o la más próxima si se da en una pared o un hueco
      let id = this.habEn(x, y);
      for (let d = 0.05; !id && d <= r; d += 0.05) for (let i = 0; !id && i < 16; i++) id = this.habEn(x + d * Math.cos(i * Math.PI / 8), y + d * Math.sin(i * Math.PI / 8));
      return id;
    }

    monta() {
      const P = this.plano, b = this._mapa.charger;
      this.R = Math.hypot(P.W, P.H) * P.mpp / 2;
      if (b) { const [x, y] = this.aEscena(P.deCelda(b.x, b.y)); this.base = { x, y, a: b.angle + P.angulo }; }
      this.paredes(); this.pintaSuelo(); this.limpiaRastro(); this.montaMuebles(); this.nombres();
      if (this._mapa.robot) this.pose = this._mapa.robot;
      if (!this.encuadrado) { this.encuadra(true); this.encuadrado = true; }
      this.dispatchEvent(new CustomEvent('listo')); this.pinta();
    }
    paredes() {
      const P = this.plano, { W, H, muro, mpp } = P, m = new Malla(), T = TEMAS[this._tema], k = hex(T.pared), h = this._altura;
      const e = (x, y) => this.aEscena([x, y]), hay = (x, y) => x >= 0 && y >= 0 && x < W && y < H && muro[y * W + x];
      const maci = hex(T.macizo), gordo = new Uint8Array(W * H); for (const q of Plano.componentes(W, H, i => muro[i] && P.dDentro[i] > 6)) if (q.px.length > 150) q.px.forEach(i => { gordo[i] = 1; });
      for (const [f, tapa] of [[i => muro[i] && !gordo[i], hex(T.corte)], [i => gordo[i], maci]]) for (const [x0, y0, x1, y1] of P.rectangulos(W, H, f)) { const [a, b] = e(x0, y0), [c, d] = e(x1, y1); m.cara([a, b, h], [c, b, h], [c, d, h], [a, d, h], [0, 0, 1], tapa); }
      for (let y = 0; y <= H; y++) for (const s of [0, 1]) for (let x = 0; x < W; x++) {           // caras norte y sur
        const f = u => s ? hay(u, y - 1) && !hay(u, y) : hay(u, y) && !hay(u, y - 1); if (!f(x)) continue;
        const x0 = x; while (x + 1 < W && f(x + 1)) x++;
        const [a, b] = e(x0, y), [c] = e(x + 1, y); s ? m.cara([c, b, 0], [a, b, 0], [a, b, h], [c, b, h], [0, 1, 0], k) : m.cara([a, b, 0], [c, b, 0], [c, b, h], [a, b, h], [0, -1, 0], k);
      }
      for (let x = 0; x <= W; x++) for (const s of [0, 1]) for (let y = 0; y < H; y++) {           // este y oeste
        const f = v => s ? hay(x - 1, v) && !hay(x, v) : hay(x, v) && !hay(x - 1, v); if (!f(y)) continue;
        const y0 = y; while (y + 1 < H && f(y + 1)) y++;
        const [a, b] = e(x, y0), [, d] = e(x, y + 1); s ? m.cara([a, b, 0], [a, d, 0], [a, d, h], [a, b, h], [1, 0, 0], k) : m.cara([a, d, 0], [a, b, 0], [a, b, h], [a, d, h], [-1, 0, 0], k);
      }
      this.pintaPuertas(m, h); this.sube('casa', m.v);
    }
    /* Marco y hoja de cada puerta; las de cristal, con su cerco. */
    pintaPuertas(m, h) {
      const mad = hex('#6e3a20'), hoja = hex('#8c4f2f'), osc = hex('#2f3a3a'), cri = hex('#bcd6de'), lat = hex('#c9a45a');
      const caja = (e, u0, u1, v0, v1, z0, z1, k) => { const p = e ? [u0, v0] : [v0, u0], q = e ? [u1, v1] : [v1, u1], A = this.aEscena(p), B = this.aEscena(q); m.caja(A[0], A[1], z0, B[0], B[1], z1, k); };
      for (const q of this.plano.puertas) {
        const { eje: e, lo, hi, g0, g1 } = q, w = 2.2, s = 0.6, z = h + 0.006;
        if (q.t === 'cristal' || q.t === 'ventana') { const z0 = q.t === 'ventana' ? 0.54 : 0; caja(e, lo, hi, g0 - s, g1 + s, z0, z, cri); const n = Math.max(2, Math.round((hi - lo) / 28)); for (let i = 0; i <= n; i++) { const u = lo + (hi - lo) * i / n; caja(e, u - 1.2, u + 1.2, g0 - s - 0.4, g1 + s + 0.4, z0, z + 0.004, osc); } caja(e, lo, hi, g0 - s - 0.3, g1 + s + 0.3, z0, z0 + 0.05, osc); continue; }
        caja(e, lo - w * 0.4, lo + w * 0.6, g0 - s, g1 + s, 0, z, mad); caja(e, hi - w * 0.6, hi + w * 0.4, g0 - s, g1 + s, 0, z, mad);
        if (q.t === 'cerrada') { caja(e, lo + w * 0.6, hi - w * 0.6, g0 - s * 0.6, g1 + s * 0.6, 0, z - 0.004, hoja); continue; }
        if (!q.h) continue;
        const u = q.a[1 - e], v = q.a[e], f = q.h[e], sg = Math.sign(f - v), v0 = sg > 0 ? g1 : g0, x = u === Math.min(q.a[1 - e], q.b[1 - e]) ? u + 0.7 : u - 2.3;   // la hoja, abierta contra su lado
        caja(e, x, x + 1.6, Math.min(v0, f), Math.max(v0, f), 0.01, h - 0.02, hoja); const k = f - sg * 3; caja(e, x - 0.9, x + 2.5, Math.min(k, k + sg * 1.6), Math.max(k, k + sg * 1.6), 0.55, 0.59, lat);
      }
    }
    /* Lo que el láser ve dentro y no se sabe qué es: bloques bajos, salvo donde ya hay un mueble puesto. */
    bultos() {
      const P = this.plano, m = new Malla(), e = (x, y) => this.aEscena([x, y]);
      const g = hex('#c7b8a4');
      for (const o of P.obstaculos) { if (!this.laser && (!o.mueble || this.amueblada)) continue; const [a, b] = e(o.x0, o.y0), [c, d] = e(o.x1, o.y1); if (this.muebleEn((a + c) / 2, (b + d) / 2) >= 0) continue; const lado = Math.max(c - a, d - b); m.caja(a, b, 0, c, d, lado > 0.35 ? 0.4 : 0.2, g); }
      this.sube('bultos', m.v, true);
    }
    /* Suelo: tarima o baldosa según la habitación, con la sombra suave del rincón ya pintada. */
    pintaSuelo() {
      const P = this.plano, { W, H, lab, muro, mpp } = P, Z = 4, c = this.lSuelo = document.createElement('canvas'); c.width = W * Z; c.height = H * Z;
      const x = c.getContext('2d'), im = x.createImageData(c.width, c.height), D = im.data, tipo = new Map();
      const TAR = [[198, 160, 118], [190, 151, 109], [205, 169, 128], [183, 143, 102]], BAL = [221, 224, 222];
      for (const h of P.hab) tipo.set(h.id, { baldosa: h.material ? h.material !== 1 : /coc|ba[ñn]|wc|aseo|kitch|bath/i.test(h.nombre) || !h.nombre, largo: h.caja[2] - h.caja[0] >= h.caja[3] - h.caja[1] });
      const ultimo = P.hab.find(h => /pasillo|hall|corridor/i.test(h.nombre)), eje = ultimo ? tipo.get(ultimo.id).largo : true;
      for (let v = 0; v < c.height; v++) for (let u = 0; u < c.width; u++) {
        const i = ((v / Z) | 0) * W + ((u / Z) | 0), id = lab[i]; if (!id) continue;
        const t = tipo.get(id) || {}, mx = u / Z * mpp, my = v / Z * mpp, o = (v * c.width + u) * 4; let k;
        if (this._acabado === 'granito') { const L = 0.4, j = mx % L < 0.006 || my % L < 0.006, a = azar(u, v), b = azar(u >> 1, (v >> 1) + 99), q = a * 0.45 + b * 0.55; k = q < 0.3 ? [112, 114, 117] : q < 0.62 ? [158, 156, 154] : q < 0.8 ? [186, 176, 168] : [203, 198, 192]; if (j) k = k.map(z => z * 0.88); }
        else if (t.baldosa) { const L = 0.45, a = mx % L, b = my % L, j = a < 0.007 || b < 0.007; const n = azar((mx / L) | 0, (my / L) | 0) * 7 - 3; k = j ? [188, 192, 191] : BAL.map(q => q + n); }
        else { const [a, b] = eje ? [mx, my] : [my, mx], A = 0.14, f = (b / A) | 0, B = 1.35, dd = azar(f, 7) * B, l = ((a + dd) / B) | 0; const j = b % A < 0.0065 || (a + dd) % B < 0.0065; k = TAR[(azar(f, l) * 4) | 0].map(q => q + (azar((a * 9) | 0, f * 31 + ((b * 260) | 0)) - 0.5) * 7); if (j) k = k.map(q => q * 0.8); }
        let s = 1; const dm = P.dBorde[i]; if (dm < 9) s = 0.74 + 0.26 * dm / 9;
        D[o] = k[0] * s; D[o + 1] = k[1] * s; D[o + 2] = k[2] * s; D[o + 3] = 255;
      }
      x.putImageData(im, 0, 0); this.textura('tSuelo', c);
      const w2 = W * mpp / 2, h2 = H * mpp / 2; const m = new Malla(); m.cara([-w2, -h2, 0], [w2, -h2, 0], [w2, h2, 0], [-w2, h2, 0], [0, 0, 1], [1, 1, 1]); this.sube('suelo', m.v);
    }
    set acabado(a) { this._acabado = a; if (this.plano && this.gl) { this.pintaSuelo(); this.pinta(); } }
    limpiaRastro() { this._cam0 = null; const P = this.plano, c = this.lRastro = document.createElement('canvas'); c.width = P.W * 2; c.height = P.H * 2; const d = this.lCamino = document.createElement('canvas'); d.width = c.width; d.height = c.height; this.ult = null; this.capas(); }
    capas() {
      const A = hex(this.acento || '#d8401a').map(v => v * 255);
      const P = this.plano, R = this.lRastro, c = this.lCapa || (this.lCapa = document.createElement('canvas')); c.width = R.width; c.height = R.height;
      const x = c.getContext('2d');
      if (this._sel.size) { const im = x.createImageData(c.width, c.height); for (let v = 0; v < c.height; v++) for (let u = 0; u < c.width; u++) { const i = (v >> 1) * P.W + (u >> 1); if (this._sel.has(P.lab[i])) { const o = (v * c.width + u) * 4; im.data[o] = A[0]; im.data[o + 1] = A[1]; im.data[o + 2] = A[2]; im.data[o + 3] = 120; } } x.putImageData(im, 0, 0); }
      x.globalAlpha = 0.42; x.drawImage(R, 0, 0); x.globalAlpha = 0.85; x.drawImage(this.lCamino, 0, 0); x.globalAlpha = 1; if (this.gl) this.textura('tCapa', c);
    }
    set seleccion(s) { this._sel = new Set(s); if (this.plano) { this.capas(); this.nombres(); this.pinta(); } }
    get seleccion() { return this._sel; }
    set pose(p) {
      if (!this.plano || !p) { return; }
      const q = this.plano.deCelda(p.x, p.y), [x, y] = this.aEscena(q); this.rob = { x, y, a: (p.angle || 0) + this.plano.angulo };
      this.pinta();
    }
    /* Pasa la escoba: marca como limpio el tramo desde el último punto (en metros de la escena). */
    barre(x, y, a) {
      const [u, v] = this.aPlano(x, y).map(k => k * 2), c = this.lRastro.getContext('2d'); this.rob = { x, y, a };
      if (this.ult) { c.lineCap = 'round'; c.lineWidth = 0.27 / this.plano.mpp * 2; c.globalCompositeOperation = 'source-over'; c.strokeStyle = 'rgb(226,244,252)'; c.globalAlpha = 1; c.beginPath(); c.moveTo(...this.ult); c.lineTo(u, v); c.stroke();
        const l = this.lCamino.getContext('2d'); l.lineWidth = 1.5; l.strokeStyle = 'rgb(255,255,255)'; l.beginPath(); l.moveTo(...this.ult); l.lineTo(u, v); l.stroke(); }
      this.ult = [u, v]; this.sucio = true; this.pinta();
    }
    levanta() { this.ult = null; }
    /* Recorrido del robot (puntos en metros del robot), hasta el punto n. Solo pinta lo nuevo si es el mismo camino. */
    camino(pts, n) {
      if (!this.plano) return; n = Math.min(n == null ? pts.length : n, pts.length);
      const v = this._cam0, igual = v && n >= v.n && (!v.n || (pts[0][0] === v.a[0] && pts[0][1] === v.a[1] && pts[v.n - 1][0] === v.b[0] && pts[v.n - 1][1] === v.b[1]));
      if (igual && n === v.n) return;
      if (!igual) { for (const c of [this.lRastro, this.lCamino]) c.getContext('2d').clearRect(0, 0, c.width, c.height); }
      const de = igual ? Math.max(0, v.n - 1) : 0, q = pts.slice(de, n).map(p => this.plano.deMundo(p[0], p[1]).map(k => k * 2));
      const salto = 1 / this.plano.mpp * 2;        // más de 1 m sin noticias del robot: no se sabe por dónde fue, no se une
      this._cam0 = n ? { n, a: pts[0].slice(), b: pts[n - 1].slice() } : null;
      if (q.length > 1) for (const [c, w, k] of [[this.lRastro, 0.27 / this.plano.mpp * 2, 'rgb(226,244,252)'], [this.lCamino, 2.6, this.acento || 'rgb(255,255,255)']]) { const x = c.getContext('2d'); x.lineCap = x.lineJoin = 'round'; x.lineWidth = w; x.strokeStyle = k; x.beginPath(); q.forEach((p, i) => i && Math.hypot(p[0] - q[i - 1][0], p[1] - q[i - 1][1]) < salto ? x.lineTo(p[0], p[1]) : x.moveTo(p[0], p[1])); x.stroke(); }
      this.sucio = true; this.pinta();
    }
    // los muebles se guardan en coordenadas del robot: la escena cambia de origen si el mapa crece
    aGuardar() { return this._mueb.map(q => { const [x, y] = this.plano.aMundo(...this.aPlano(q.x, q.y)); return { ...q, x, y, giro: (q.giro || 0) - this.plano.angulo }; }); }
    set guardados(l) { this.activo = -1; this.muebles = l.filter(q => Object.hasOwn(MUEBLES, q.tipo)).map(q => { const [x, y] = this.aEscena(this.plano.deMundo(q.x, q.y)); return { ...q, x, y, giro: q.giro + this.plano.angulo }; }); }
    set altura(h) { this._altura = h; if (this.plano && this.gl) { this.paredes(); this.montaMuebles(); this.pinta(); } }
    get altura() { return this._altura; }
    set tema(t) { this._tema = t; if (this.plano && this.gl) { this.paredes(); this.pinta(); } }
    get tema() { return this._tema; }

    // ---------- muebles ----------
    /* Lo que se aparta para limpiar (q.movil) se ve transparente mientras limpia: por ahí también pasa el robot. */
    set aparta(v) { v = !!v; if (v === !!this._aparta) return; this._aparta = v; if (this.gl && this.plano) { this.montaMuebles(); this.pinta(); } }
    static get catalogo() { return Object.entries(MUEBLES).map(([id, m]) => ({ id, nombre: m.n, w: m.w, d: m.d })); }
    set muebles(l) { this._mueb = l.map(q => ({ ...q })); if (this.gl && this.plano) { this.montaMuebles(); this.pinta(); } }
    get muebles() { return this._mueb; }
    /* Muebles deducidos del mapa: lo que el robot rodea por tres lados en un dormitorio es una cama. */
    sugeridos() {
      const P = this.plano;
      return P.huecos.map(h => {
        const [x, y] = this.aEscena([(h.x0 + h.x1) / 2, (h.y0 + h.y1) / 2]), a = (h.x1 - h.x0) * P.mpp, b = (h.y1 - h.y0) * P.mpp, hab = P.hab.find(q => q.id === h.id) || {};
        const giro = [Math.PI / 2, -Math.PI / 2, Math.PI, 0][h.pared], [w, d] = h.pared < 2 ? [b, a] : [a, b];
        return { tipo: /dorm|habit|bed|cuarto/i.test(hab.nombre) ? 'cama' : 'armario', x, y, giro, w: +(w - 0.06).toFixed(2), d: +d.toFixed(2) };
      });
    }
    malla(q) { const t = MUEBLES[q.tipo], m = new Malla((this._altura - 0.01) / ALTO); t.f(m, q.w || t.w, q.d || t.d, q.color && hex(q.color), q); for (let i = 2; i < m.v.length; i += 9) m.v[i] *= ALTO; return m; }
    /* Mientras limpia, las sillas van boca abajo encima de su mesa: asiento apoyado y respaldo colgando por delante. */
    set recogidas(ids) { const v = ids ? [...ids] : null; if (String(v) === String(this._recog || null)) return; this._recog = v; if (this.gl && this.plano) { this.montaMuebles(); this.pinta(); } }
    get recogidas() { return this._recog || null; }
    subidas() {
      const r = new Map(); if (!this._recog) return r;
      const mesas = this._mueb.filter(q => q.tipo === 'mesa' && this._recog.includes(this.habEn(q.x, q.y))).map(q => ({ q, s: [] }));
      this._mueb.forEach((q, i) => {
        if (q.tipo !== 'silla' || i === this.activo) return; let m = null, dm = 0.7;
        for (const o of mesas) { const c = Math.cos(o.q.giro), s = Math.sin(o.q.giro), dx = q.x - o.q.x, dy = q.y - o.q.y, u = dx * c + dy * s, v = dy * c - dx * s, D = Math.hypot(Math.max(0, Math.abs(u) - o.q.w / 2), Math.max(0, Math.abs(v) - o.q.d / 2)); if (D < dm) { dm = D; m = { o, u }; } }
        if (m) m.o.s.push({ i, u: m.u });
      });
      for (const { q: t, s } of mesas) s.sort((a, b) => a.u - b.u).forEach(({ i }, k) => { const d = this._mueb[i].d, u = ((k + 0.5) / s.length - 0.5) * t.w, v = -t.d / 2 + d / 2 - 0.055, c = Math.cos(t.giro), e = Math.sin(t.giro); r.set(i, { x: t.x + u * c - v * e, y: t.y + u * e + v * c, giro: t.giro + Math.PI }); });
      return r;
    }
    volcada(q) { const m = this.malla(q), v = m.v, z = (0.76 + 0.48) * ALTO; for (let i = 0; i < v.length; i += 9) { v[i] = -v[i]; v[i + 2] = z - v[i + 2]; v[i + 3] = -v[i + 3]; v[i + 5] = -v[i + 5]; } const k = q.color ? hex(q.color) : C.madera; m.caja(-q.w / 2, -q.d / 2, 0.765 * ALTO, q.w / 2, q.d / 2, 0.822 * ALTO, k.map(n => n * 0.88)); return m; }   // el asiento por debajo, que del derecho no se dibuja
    montaMuebles() {
      const todo = [], claros = [], arriba = this.subidas(); this._mueb.forEach((q, i) => { const s = arriba.get(i); if (s) { for (const v of this.volcada(q).girada(s.x, s.y, 0, s.giro)) todo.push(v); return; } if (i !== this.activo && MUEBLES[q.tipo]) for (const v of this.malla(q).girada(q.x, q.y, 0, q.giro || 0)) (this._aparta && q.movil ? claros : todo).push(v); });
      this.bultos(); this.sube('muebles', todo, true); this.sube('claros', claros, true); const a = this._mueb[this.activo]; this.sube('activo', a ? this.malla(a).v : [], true);
    }
    pon(tipo) { const t = MUEBLES[tipo]; this._mueb.push({ tipo, x: this.cam.x, y: this.cam.y, giro: 0, w: t.w, d: t.d, ...(['planta', 'arbol', 'sillaoficina'].includes(tipo) ? { movil: true } : {}) }); this.elige(this._mueb.length - 1); this.avisa(); }
    elige(i) { this.activo = i; this.montaMuebles(); this.pinta(); this.dispatchEvent(new CustomEvent('mueble', { detail: this._mueb[i] || null })); }
    cambia(f) { const q = this._mueb[this.activo]; if (!q) return; f(q); this.montaMuebles(); this.pinta(); this.avisa(); this.dispatchEvent(new CustomEvent('mueble', { detail: q })); }
    borra() { if (this.activo < 0) return; this._mueb.splice(this.activo, 1); this.elige(-1); this.avisa(); }
    avisa() { this.dispatchEvent(new CustomEvent('muebles', { detail: this._mueb })); }
    muebleEn(x, y) { let r = -1, area = 1e9; this._mueb.forEach((q, i) => { if (this._recog && q.tipo === 'silla') return; const c = Math.cos(-q.giro), s = Math.sin(-q.giro), dx = x - q.x, dy = y - q.y, a = dx * c - dy * s, b = dx * s + dy * c; if (Math.abs(a) < q.w / 2 + 0.05 && Math.abs(b) < q.d / 2 + 0.05 && q.w * q.d < area) { r = i; area = q.w * q.d; } }); return r; }

    // ---------- cámara ----------
    frente() {                                    // el lado largo de la casa, a lo largo de la pantalla
      const P = this.plano, ancho = this.clientWidth > this.clientHeight;   // sin contar los paneles: abrir uno no gira la casa
      return (P.H > P.W) === ancho ? Math.PI : -Math.PI / 2;
    }
    encuadra(ya) { this.vuela({ az: this.frente(), el: 0.98, d: 0, x: 0, y: 0 }, ya); }
    planta(ya) {                                  // la casa llena el hueco: cuentan las habitaciones, no todo lo que vio el láser
      const P = this.plano, az = this.frente(), el = 1.5607, c = P.hab.map(h => h.caja); let d = 0, x = 0, y = 0;
      if (c.length) {
        const a = [0, 1].map(i => Math.min(...c.map(q => q[i])) * P.mpp), b = [2, 3].map(i => Math.max(...c.map(q => q[i])) * P.mpp);
        x = (a[0] + b[0] - P.W * P.mpp) / 2; y = (a[1] + b[1] - P.H * P.mpp) / 2;
        d = this.ajusta(az, el, (b[0] - a[0]) / 2 + 0.35, (b[1] - a[1]) / 2 + 0.35) / 1.05;   // 0,35 m: los muros; sin más aire alrededor
      }
      this.vuela({ az, el, d, x, y }, ya);
    }
    ajusta(az, el, w = this.plano.W * this.plano.mpp / 2, h = this.plano.H * this.plano.mpp / 2) {   // distancia a la que cabe toda la casa
      const asp = Math.max(0.2, this.clientWidth / Math.max(1, this.clientHeight)), f = 0.5, t = Math.tan(f / 2), ancho = Math.max(0.3, 1 - (this.margen.derecha + (this.margen.izquierda || 0)) / Math.max(1, this.clientWidth)), alto = Math.max(0.3, 1 - (this.margen.arriba + this.margen.abajo) / Math.max(1, this.clientHeight));
      let d = 1; const dir = [Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el)], der = uni(cruz([0, 0, 1], dir)), arr = cruz(dir, der);
      for (const a of [-w, w]) for (const b of [-h, h]) { const p = [a, b, 0]; d = Math.max(d, esc(p, dir) + Math.abs(esc(p, der)) / (t * asp * ancho), esc(p, dir) + Math.abs(esc(p, arr)) / (t * alto)); }
      return d * 1.05;
    }
    vuela(m, ya) { if (!m.d) m.d = this.ajusta(m.az, m.el); this.lejos = m.d * 1.6; if (ya) { this.meta = null; Object.assign(this.cam, m); this.pinta(); return; } const c = this.cam; while (m.az - c.az > Math.PI) c.az += 2 * Math.PI; while (c.az - m.az > Math.PI) c.az -= 2 * Math.PI; this.meta = { de: { ...c }, a: m, t: performance.now() }; this.pinta(); }
    vista() {
      const c = this.cam, dir = [Math.cos(c.el) * Math.cos(c.az), Math.cos(c.el) * Math.sin(c.az), Math.sin(c.el)], ojo = [c.x + dir[0] * c.d, c.y + dir[1] * c.d, dir[2] * c.d];
      const pr = persp(0.5, this.cv.width / this.cv.height, c.d * 0.05, c.d * 4 + 10); pr[9] = -this.sube_(); pr[8] = this.lado_();
      return { ojo, pv: mul(pr, mira(ojo, [c.x, c.y, 0], [0, 0, 1])) };
    }
    sube_() { return (this.margen.abajo - this.margen.arriba) / Math.max(1, this.clientHeight); }
    lado_() { return (this.margen.derecha - (this.margen.izquierda || 0)) / Math.max(1, this.clientWidth); }
    proyecta(p, pv = this.vista().pv) { const w = pv[3] * p[0] + pv[7] * p[1] + pv[11] * p[2] + pv[15]; return [((pv[0] * p[0] + pv[4] * p[1] + pv[8] * p[2] + pv[12]) / w * 0.5 + 0.5) * this.clientWidth, (0.5 - (pv[1] * p[0] + pv[5] * p[1] + pv[9] * p[2] + pv[13]) / w * 0.5) * this.clientHeight]; }
    suelo(px, py, z = 0) {                        // punto del suelo bajo el cursor
      const c = this.cam, { ojo } = this.vista(), f = uni(res3([c.x, c.y, 0], ojo)), der = uni(cruz(f, [0, 0, 1])), arr = cruz(der, f), t = Math.tan(0.25), nx = px / this.clientWidth * 2 - 1 + this.lado_(), ny = 1 - py / this.clientHeight * 2 - this.sube_(), asp = this.clientWidth / this.clientHeight;
      const d = [0, 1, 2].map(i => f[i] + der[i] * nx * t * asp + arr[i] * ny * t); if (d[2] >= -1e-3) return null; const k = (z - ojo[2]) / d[2]; return [ojo[0] + d[0] * k, ojo[1] + d[1] * k];
    }
    gestos() {
      const cv = this.cv, P = new Map(); let mov = 0, pin = null, arr = null, par = null;
      const pos = e => { const r = this.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const lim = () => { const c = this.cam; c.el = Math.min(1.5607, Math.max(0.3, c.el)); c.d = Math.min(this.lejos || 60, Math.max(2.5, c.d)); c.x = Math.max(-this.R, Math.min(this.R, c.x)); c.y = Math.max(-this.R, Math.min(this.R, c.y)); };
      cv.addEventListener('contextmenu', e => e.preventDefault());
      cv.addEventListener('pointerdown', e => {
        cv.setPointerCapture(e.pointerId); P.set(e.pointerId, pos(e)); mov = 0; this.meta = null; pin = null;
        if (this.edita && this.tira && P.size === 1 && e.button === 0) { const s = this.suelo(...pos(e)); par = s && this.paredEn(...s); if (par) { par.de = this.aPlano(...s)[par.eje]; par.n = par.c; this.marcaPared(par, par.c); } }
        else if (this.edita && P.size === 1 && e.button === 0) { const s = this.suelo(...pos(e)), i = s ? this.muebleEn(...s) : -1; if (i >= 0 && i === this.activo) { const q = this._mueb[i]; arr = [q.x - s[0], q.y - s[1]]; } }
        cv.classList.add('mueve');
      });
      cv.addEventListener('pointermove', e => {
        if (!P.has(e.pointerId)) return; const a = P.get(e.pointerId), b = pos(e), dx = b[0] - a[0], dy = b[1] - a[1]; P.set(e.pointerId, b); mov += Math.abs(dx) + Math.abs(dy); const c = this.cam;
        if (P.size === 2) { const [u, v] = [...P.values()], d = Math.hypot(u[0] - v[0], u[1] - v[1]), g = Math.atan2(v[1] - u[1], v[0] - u[0]), m = [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2]; if (pin) { c.d *= pin.d / d; c.az += g - pin.g; const A = this.suelo(...pin.m), B = this.suelo(...m); if (A && B) { c.x += A[0] - B[0]; c.y += A[1] - B[1]; } } pin = { d, g, m }; }
        else if (par) { const s = this.suelo(...b); if (s) { par.n = Math.round(par.c + this.aPlano(...s)[par.eje] - par.de); this.marcaPared(par, par.n); } return; }
        else if (arr && mov > 3) { const s = this.suelo(...b); if (s) { const q = this._mueb[this.activo]; q.x = Math.round((s[0] + arr[0]) * 40) / 40; q.y = Math.round((s[1] + arr[1]) * 40) / 40; } }
        else if (arr) return;
        else if (e.buttons & 2 || e.shiftKey) { const A = this.suelo(...a), B = this.suelo(...b); if (A && B) { c.x += A[0] - B[0]; c.y += A[1] - B[1]; } }
        else { c.az -= dx * 0.006; c.el += dy * 0.005; }
        lim(); this.pinta();
      });
      const fin = e => { if (!P.has(e.pointerId)) return; P.delete(e.pointerId); pin = null; cv.classList.remove('mueve'); if (par) { const r = par; par = null; this.marcaPared(null); if (r.n !== r.c && e.type === 'pointerup') this.muevePared(r, r.n); return; } if (arr) { arr = null; if (mov > 3) this.avisa(); return; } if (e.type === 'pointerup' && mov < 6 && this.edita && !this.tira && e.button === 0) { const s = this.suelo(...pos(e)); this.elige(s ? this.muebleEn(...s) : -1); return; } if (e.type === 'pointerup' && mov < 6 && !this.edita && e.button === 0) { const s = this.suelo(...pos(e)), id = s && this.cercaEn(...s); if (id) this.dispatchEvent(new CustomEvent('habitacion', { detail: { id } })); } };
      cv.addEventListener('pointerup', fin); cv.addEventListener('pointercancel', fin);
      cv.addEventListener('wheel', e => { e.preventDefault(); const c = this.cam, A = this.suelo(...pos(e)); c.d *= Math.exp(e.deltaY * 0.0012); lim(); const B = this.suelo(...pos(e)); if (A && B) { c.x += A[0] - B[0]; c.y += A[1] - B[1]; } lim(); this.pinta(); }, { passive: false });
      cv.addEventListener('keydown', e => { const c = this.cam, k = { ArrowLeft: () => c.az -= 0.12, ArrowRight: () => c.az += 0.12, ArrowUp: () => c.el += 0.08, ArrowDown: () => c.el -= 0.08, '+': () => c.d *= 0.88, '-': () => c.d *= 1.14 }[e.key]; if (k) { e.preventDefault(); k(); lim(); this.pinta(); } });
    }

    // ---------- dibujo: solo cuando algo cambia ----------
    nombres() {
      if (!this.plano) return; this.nom.textContent = '';
      this.et = this.plano.hab.map(h => { const d = document.createElement('div'); d.className = 'n' + (this._sel.has(h.id) ? ' sel' : ''); d.textContent = h.nombre || this.texto('Sin registrar'); const s = document.createElement('small'); s.textContent = h.m2.toLocaleString(this.idioma || undefined, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' m²'; d.append(s); this.nom.append(d); return { d, p: [...this.aEscena([h.x, h.y]), 0], m2: h.m2 }; });
    }
    pinta() { if (!this.ped) { this.ped = true; requestAnimationFrame(t => { this.ped = false; this.dibuja(t); }); } }
    dibuja(t) {
      const gl = this.gl; if (!gl || !this.plano || !this.clientWidth) return;
      if (this.meta) { const { de, a, t: t0 } = this.meta; let k = Math.min(1, (performance.now() - t0) / 650); k = k < 0.5 ? 4 * k ** 3 : 1 - (-2 * k + 2) ** 3 / 2; for (const q in a) this.cam[q] = de[q] + (a[q] - de[q]) * k; if (k < 1) this.pinta(); else this.meta = null; }
      const e = Math.min(2, devicePixelRatio || 1), w = Math.round(this.clientWidth * e), h = Math.round(this.clientHeight * e); if (this.cv.width !== w || this.cv.height !== h) { this.cv.width = w; this.cv.height = h; }
      if (this.sucio) { this.sucio = false; this.capas(); }
      const T = TEMAS[this._tema], f = hex(this.fondo || T.fondo), sol = uni([-0.42, 0.5, 0.86]), R = this.R * 1.08;
      const luz = mul(orto(R, 0.1, R * 4), mira(sol.map(v => v * R * 2), [0, 0, 0], [0, 0, 1])), I = pon(0, 0, 0, 0), act = this._mueb[this.activo];
      const cosas = [['casa', I], ['bultos', I], ['muebles', I], ['marca', I]]; if (act) cosas.push(['activo', pon(act.x, act.y, 0, act.giro || 0)]); if (this.base) cosas.push(['base', pon(this.base.x - 0.12 * Math.cos(this.base.a), this.base.y - 0.12 * Math.sin(this.base.a), 0, this.base.a)]); if (this.rob) cosas.push(['robot', pon(this.rob.x, this.rob.y, 0, this.rob.a)]);
      const draw = (u, n, m) => { const q = this.mallas[n]; if (!q || !q.n) return; gl.uniformMatrix4fv(u.mod, false, m); gl.bindVertexArray(q.vao); gl.drawArrays(gl.TRIANGLES, 0, q.n); };
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.somF); gl.viewport(0, 0, 2048, 2048); gl.clear(gl.DEPTH_BUFFER_BIT); gl.useProgram(this.p2.p); gl.uniformMatrix4fv(this.p2.u.luz, false, luz); for (const [n, m] of cosas) draw(this.p2.u, n, m);
      gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w, h); gl.clearColor(f[0], f[1], f[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const { pv, ojo } = this.vista(), u = this.p1.u; gl.useProgram(this.p1.p); gl.uniform3fv(u.ojo, ojo); gl.uniformMatrix4fv(u.pv, false, pv); gl.uniformMatrix4fv(u.luz, false, luz); gl.uniform3fv(u.sol, sol); gl.uniform3fv(u.cSol, T.cSol); gl.uniform3fv(u.cCielo, T.cCielo); gl.uniform3fv(u.cSuelo, T.cSuelo);
      const P = this.plano, W2 = P.W * P.mpp, H2 = P.H * P.mpp; gl.uniform4f(u.suelo, -W2 / 2, -H2 / 2, 1 / W2, 1 / H2);
      [['som', this.somT], ['tex', this.tSuelo], ['capa', this.tCapa]].forEach(([n, x], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, x); gl.uniform1i(u[n], i); }); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(u.resalta, 0); gl.uniform1f(u.esSuelo, 1); draw(u, 'suelo', I); gl.uniform1f(u.esSuelo, 0);
      for (const [n, m] of cosas) { gl.uniform1f(u.resalta, n === 'activo' ? 1 : 0); draw(u, n, m); }
      if (this.mallas.claros && this.mallas.claros.n) {   // primero solo la profundidad: así no se ven las caras de dentro
        gl.uniform1f(u.resalta, 0); gl.colorMask(false, false, false, false); draw(u, 'claros', I); gl.colorMask(true, true, true, true);
        gl.enable(gl.BLEND); gl.blendColor(0, 0, 0, 0.3); gl.blendFunc(gl.CONSTANT_ALPHA, gl.ONE_MINUS_CONSTANT_ALPHA); gl.depthFunc(gl.LEQUAL); draw(u, 'claros', I); gl.depthFunc(gl.LESS); gl.disable(gl.BLEND);
      }
      gl.bindVertexArray(null);
      this.style.setProperty('--t', this._tema === 'dia' ? '#1d2225' : '#fff'); this.style.setProperty('--h', this._tema === 'dia' ? 'rgba(255,255,255,.95)' : 'rgba(8,12,13,.95)');
      if (this.rob) {                               // bajo un mueble no se ve: se señala dónde está
        const o = this.aqui || (this.aqui = Object.assign(document.createElement('div'), { className: 'aqui', textContent: this.texto('Robot') })); if (!o.isConnected) this.shadowRoot.append(o);
        const i = this.muebleEn(this.rob.x, this.rob.y), tapa = i >= 0 && this._mueb[i].tipo !== 'alfombra' && !(this._aparta && this._mueb[i].movil), [x, y] = this.proyecta([this.rob.x, this.rob.y, 0.5], pv);
        o.style.display = tapa ? '' : 'none'; o.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-100%)`;
      }
      if (this.et) { this.nom.className = this.clientHeight / (2 * Math.tan(0.25) * this.cam.d) < 42 ? 'peq' : ''; for (const q of this.et) { const [x, y] = this.proyecta(q.p, pv); q.d.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) translate(-50%,-50%)`; q.d.style.display = this.etiquetas ? '' : 'none'; } }
    }
  }
  if (!customElements.get('casa-3d')) customElements.define('casa-3d', Casa3D);
  window.Casa3D = Casa3D;
})();
