/* Del mapa del robot (rejilla de 5 cm, dentada y algo girada) a un plano limpio: paredes rectas, habitaciones,
   huecos de paso y obstáculos. Sin dependencias; sirve en el navegador y en node. */
(function (root) {
  'use strict';
  const S = 2;                    // píxeles de plano por celda (2,5 cm)
  const LIMPIO = 50;              // ids del robot: habitación + 50 = suelo ya limpiado

  function celdas(m) {
    const bin = atob(m.cells_b64), out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  /* Componentes conexas de lo que cumpla `f`: [{px:[...], borde}] */
  function componentes(W, H, f) {
    const vis = new Uint8Array(W * H), res = [];
    for (let s = 0; s < W * H; s++) {
      if (vis[s] || !f(s)) continue;
      const px = [s]; vis[s] = 1; let borde = false;
      for (let k = 0; k < px.length; k++) {
        const i = px[k], x = i % W, y = (i / W) | 0;
        if (!x || !y || x === W - 1 || y === H - 1) borde = true;
        if (x && !vis[i - 1] && f(i - 1)) { vis[i - 1] = 1; px.push(i - 1); }
        if (x < W - 1 && !vis[i + 1] && f(i + 1)) { vis[i + 1] = 1; px.push(i + 1); }
        if (y && !vis[i - W] && f(i - W)) { vis[i - W] = 1; px.push(i - W); }
        if (y < H - 1 && !vis[i + W] && f(i + W)) { vis[i + W] = 1; px.push(i + W); }
      }
      res.push({ px, borde });
    }
    return res;
  }

  /* Distancia (en píxeles, por pasos) de cada punto al más cercano que cumpla `f`. */
  function distancia(W, H, f, diagonal) {
    const d = new Uint16Array(W * H).fill(9999);
    let cola = [];
    for (let i = 0; i < W * H; i++) if (f(i)) { d[i] = 0; cola.push(i); }
    for (let k = 0; k < cola.length; k++) {
      const i = cola[k], x = i % W, n = d[i] + 1;
      if (x && d[i - 1] > n) { d[i - 1] = n; cola.push(i - 1); }
      if (x < W - 1 && d[i + 1] > n) { d[i + 1] = n; cola.push(i + 1); }
      if (i >= W && d[i - W] > n) { d[i - W] = n; cola.push(i - W); }
      if (i < W * (H - 1) && d[i + W] > n) { d[i + W] = n; cola.push(i + W); }
      if (diagonal) for (const v of [-W, W]) for (const u of [-1, 1]) {
        const j = i + v + u;
        if (j >= 0 && j < W * H && x + u >= 0 && x + u < W && d[j] > n) { d[j] = n; cola.push(j); }
      }
    }
    return d;
  }

  /* Giro que deja más paredes alineadas con los ejes. */
  function giro(c, w, h) {
    const p = [];
    for (let i = 0; i < c.length; i++) if (c[i] === 255) p.push([i % w, (i / w) | 0]);
    let mejor = 0, max = -1;
    for (let g = -20; g <= 20; g += 0.5) {
      const a = g * Math.PI / 180, co = Math.cos(a), se = Math.sin(a), hx = new Map(), hy = new Map();
      for (const [x, y] of p) {
        const u = Math.round(x * co - y * se), v = Math.round(x * se + y * co);
        hx.set(u, (hx.get(u) || 0) + 1); hy.set(v, (hy.get(v) || 0) + 1);
      }
      let s = 0;
      for (const n of hx.values()) s += n * n;
      for (const n of hy.values()) s += n * n;
      if (s > max) { max = s; mejor = a; }
    }
    return mejor;
  }

  /* Contorno exterior de una máscara (por los bordes de los píxeles). */
  function contorno(W, H, dentro) {
    const sig = new Map(), k = (x, y) => y * (W + 1) + x;
    const add = (a, b) => { const l = sig.get(a); l ? l.push(b) : sig.set(a, [b]); };
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!dentro(x, y)) continue;
      if (!dentro(x, y - 1)) add(k(x, y), k(x + 1, y));
      if (!dentro(x + 1, y)) add(k(x + 1, y), k(x + 1, y + 1));
      if (!dentro(x, y + 1)) add(k(x + 1, y + 1), k(x, y + 1));
      if (!dentro(x - 1, y)) add(k(x, y + 1), k(x, y));
    }
    let mejor = [];
    for (const ini of [...sig.keys()]) {
      while (sig.get(ini) && sig.get(ini).length) {
        const loop = []; let a = ini;
        for (;;) {
          const l = sig.get(a); if (!l || !l.length) break;
          const b = l.pop(); loop.push(a); a = b; if (a === ini) break;
        }
        if (loop.length > mejor.length) mejor = loop;
        if (!loop.length) break;
      }
    }
    return mejor.map(i => [i % (W + 1), (i / (W + 1)) | 0]);
  }

  function simplifica(p, eps) {                    // Douglas-Peucker sobre un polígono cerrado
    if (p.length < 4) return p;
    let lejos = 0, dm = 0;
    p.forEach((q, i) => { const d = Math.hypot(q[0] - p[0][0], q[1] - p[0][1]); if (d > dm) { dm = d; lejos = i; } });
    const tramo = (a, b) => {
      const out = [], pila = [[a, b]], guarda = new Set();
      while (pila.length) {
        const [i, j] = pila.pop(), A = p[i], B = p[j % p.length], L = Math.hypot(B[0] - A[0], B[1] - A[1]) || 1;
        let m = -1, d = eps;
        for (let n = i + 1; n < j; n++) {
          const e = Math.abs((B[0] - A[0]) * (A[1] - p[n][1]) - (A[0] - p[n][0]) * (B[1] - A[1])) / L;
          if (e > d) { d = e; m = n; }
        }
        if (m > 0) { guarda.add(m); pila.push([i, m], [m, j]); }
      }
      out.push(p[a], ...[...guarda].sort((x, y) => x - y).map(i => p[i]));
      return out;
    };
    return [...tramo(0, lejos), ...tramo(lejos, p.length)];
  }

  /* Endereza: los lados casi horizontales o verticales lo son del todo, y los escalones pequeños desaparecen. */
  function endereza(p, minimo) {
    const n = p.length;
    let L = p.map((a, i) => {
      const b = p[(i + 1) % n], dx = Math.abs(b[0] - a[0]), dy = Math.abs(b[1] - a[1]), len = Math.hypot(dx, dy);
      if (dy <= dx * (len < 44 ? 1 : 0.42)) return { t: 'H', c: (a[1] + b[1]) / 2, len };
      if (dx <= dy * (len < 44 ? 1 : 0.42)) return { t: 'V', c: (a[0] + b[0]) / 2, len };
      return { t: 'D', a, b, len };
    }).filter(l => l.len > 0);
    const corte = (l, m) => {
      if (l.t === 'D' && m.t === 'D') return l.b;
      if (l.t === 'D') return m.t === 'H' ? [l.b[0], m.c] : [m.c, l.b[1]];
      if (m.t === 'D') return l.t === 'H' ? [m.a[0], l.c] : [l.c, m.a[1]];
      return l.t === 'H' ? [m.c, l.c] : [l.c, m.c];
    };
    for (let vuelta = 0; vuelta < 400 && L.length > 4; vuelta++) {
      let cambio = false;
      for (let i = 0; i < L.length; i++) {         // dos seguidos del mismo tipo: uno solo
        const j = (i + 1) % L.length, a = L[i], b = L[j];
        if (a.t !== 'D' && a.t === b.t) {
          L[i] = { t: a.t, c: (a.c * a.len + b.c * b.len) / (a.len + b.len), len: a.len + b.len };
          L.splice(j, 1); cambio = true; break;
        }
      }
      if (cambio) continue;
      let peor = -1, corto = minimo;               // el lado más corto, fuera
      for (let i = 0; i < L.length; i++) {
        const q = corte(L[(i + L.length - 1) % L.length], L[i]), r = corte(L[i], L[(i + 1) % L.length]);
        const d = Math.hypot(q[0] - r[0], q[1] - r[1]);
        if (d < corto) { corto = d; peor = i; }
      }
      if (peor < 0) break;
      L.splice(peor, 1);
    }
    return L.map((l, i) => corte(L[(i + L.length - 1) % L.length], l));
  }

  /* Paredes casi en línea, aunque sean de habitaciones distintas: todas a la misma recta. */
  function alinea(polis, tol) {
    for (const eje of [0, 1]) {
      const l = [];
      for (const p of polis) p.forEach((a, i) => { const b = p[(i + 1) % p.length]; if (Math.abs(a[eje] - b[eje]) < 0.01) l.push({ c: a[eje], len: Math.abs(a[1 - eje] - b[1 - eje]), v: [a, b] }); });
      l.sort((a, b) => b.len - a.len);                   // mandan las paredes largas
      const rectas = [];
      for (const s of l) { const r = rectas.filter(r => Math.abs(r.c - s.c) <= tol).sort((a, b) => Math.abs(a.c - s.c) - Math.abs(b.c - s.c))[0]; if (r) { r.s.push(s); r.n += s.len; } else rectas.push({ c: s.c, n: s.len, s: [s] }); }
      for (const r of rectas) { const c = Math.round(r.s.reduce((t, s) => t + s.c * s.len, 0) / r.n); for (const s of r.s) for (const v of s.v) v[eje] = c; }
    }
  }

  function rellena(W, H, p, pinta) {               // relleno par-impar por filas
    for (let y = 0; y < H; y++) {
      const c = [], yy = y + 0.5;
      for (let i = 0; i < p.length; i++) {
        const a = p[i], b = p[(i + 1) % p.length];
        if ((a[1] <= yy) !== (b[1] <= yy)) c.push(a[0] + (yy - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      c.sort((a, b) => a - b);
      for (let k = 0; k + 1 < c.length; k += 2)
        for (let x = Math.max(0, Math.round(c[k])); x < Math.min(W, Math.round(c[k + 1])); x++) pinta(y * W + x);
    }
  }

  /* Máscara -> rectángulos que la cubren sin solaparse. */
  function rectangulos(W, H, f) {
    const hecho = new Uint8Array(W * H), out = [];
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (hecho[i] || !f(i)) continue;
      let x1 = x; while (x1 + 1 < W && f(y * W + x1 + 1) && !hecho[y * W + x1 + 1]) x1++;
      let y1 = y;
      for (; y1 + 1 < H; y1++) {
        let ok = true;
        for (let u = x; u <= x1 && ok; u++) { const j = (y1 + 1) * W + u; ok = f(j) && !hecho[j]; }
        if (!ok) break;
      }
      for (let v = y; v <= y1; v++) hecho.fill(1, v * W + x, v * W + x1 + 1);
      out.push([x, y, x1 + 1, y1 + 1]);
    }
    return out;
  }

  /* `corr`: paredes corregidas a mano, {angulo, polis: [{id, p: [[x, y]...]}]} en metros del robot. Mandan sobre lo medido. */
  function construye(m, corr) {
    const c = celdas(m), [bx, by, w, h] = m.bbox, res = m.world.res;
    const con = new Map(m.rooms.filter(r => r.named).map(r => [r.id, r]));
    // 1. a qué habitación pertenece cada celda; lo de fuera, nada. Las zonas grandes sin nombre también cuentan
    const lab = new Int16Array(w * h);
    for (let i = 0; i < lab.length; i++) {
      let v = c[i];
      if (v < 2 || v === 255) continue;
      if (!con.has(v) && con.has(v - LIMPIO)) v -= LIMPIO;
      lab[i] = v;
    }
    for (const q of componentes(w, h, i => lab[i] && !con.has(lab[i]))) if (q.px.length < 300) q.px.forEach(i => { lab[i] = 0; });

    // 2. plano girado y con más resolución
    const ang = corr ? corr.angulo : giro(c, w, h), co = Math.cos(ang), se = Math.sin(ang);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (let i = 0; i < lab.length; i++) if (lab[i]) {
      const x = i % w, y = (i / w) | 0, u = x * co - y * se, v = x * se + y * co;
      x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v);
    }
    const mar = 44, W = Math.ceil((x1 - x0) * S) + 2 * mar, H = Math.ceil((y1 - y0) * S) + 2 * mar;
    const aPlano = (cx, cy) => [(cx * co - cy * se - x0) * S + mar, (cx * se + cy * co - y0) * S + mar];
    const deMundo = (x, y) => aPlano((x - m.world.min_x) / res - bx - 0.5, (y - m.world.min_y) / res - by - 0.5);
    const aMundo = (px, py) => { const u = (px - mar) / S + x0, v = (py - mar) / S + y0; return [(u * co + v * se + bx + 0.5) * res + m.world.min_x, (-u * se + v * co + by + 0.5) * res + m.world.min_y]; };
    const orig = new Int16Array(W * H), pared = new Uint8Array(W * H);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const u = (x + 0.5 - mar) / S + x0, v = (y + 0.5 - mar) / S + y0;
      const a = Math.round(u * co + v * se), b = Math.round(-u * se + v * co);
      if (a < 0 || b < 0 || a >= w || b >= h) continue;
      orig[y * W + x] = lab[b * w + a]; pared[y * W + x] = c[b * w + a] === 255 ? 1 : 0;
    }

    // 3. cada habitación: su contorno, enderezado
    const ids = [...new Set(orig)].filter(Boolean), L = new Int16Array(W * H), obst = new Uint8Array(W * H);
    const polis = [], infla = (m, r) => { const d = distancia(W, H, i => m[i], true); return m.map((_, i) => d[i] <= r ? 1 : 0); };
    const encoge = (m, r) => { const d = distancia(W, H, i => !m[i], true); return m.map((_, i) => d[i] > r ? 1 : 0); };
    const cierra = (m, r) => encoge(infla(m, r), r), abre = (m, r) => infla(encoge(m, r), r);
    for (const id of ids) {
      const huecos = componentes(W, H, i => orig[i] !== id).filter(q => !q.borde);
      const mio = new Uint8Array(W * H);
      for (let i = 0; i < mio.length; i++) mio[i] = orig[i] === id ? 1 : 0;
      for (const q of huecos) {
        if (q.px.some(i => orig[i])) continue;
        q.px.forEach(i => { mio[i] = 1; });
        if (q.px.length >= 6) q.px.forEach(i => { obst[i] = 1; });
      }
      if (corr) continue;
      // un entrante estrecho es algo pegado a la pared (mueble, radiador); un saliente estrecho, el láser colándose por
      // una rendija o una ventana. Ni uno ni otro son pared
      let M = cierra(mio, 16); M = abre(M, 9);
      const mas = componentes(W, H, i => M[i]).sort((a, b) => b.px.length - a.px.length)[0];
      if (!mas) continue;
      const N = new Uint8Array(W * H); mas.px.forEach(i => { N[i] = 1; });
      polis.push({ id, p: endereza(simplifica(contorno(W, H, (x, y) => x >= 0 && y >= 0 && x < W && y < H && N[y * W + x]), 6), 17) });
    }
    if (corr) for (const q of corr.polis) polis.push({ id: q.id, n: q.n || 0, p: q.p.map(v => deMundo(v[0], v[1]).map(Math.round)) });
    else alinea(polis.map(q => q.p), 9);
    // donde dos se pisan manda lo que vio el robot, salvo que alguien haya movido la pared: entonces, la última movida
    for (const { id, p, n } of polis.slice().sort((a, b) => (a.n || 0) - (b.n || 0))) rellena(W, H, p, i => { if (!L[i] || n || orig[i] === id) L[i] = id; });

    // 3b. entrantes que el robot rodea por tres lados (una cama, un armario): son suelo de esa habitación con un mueble encima
    const huecos = [], MAXG = Math.round(2.3 / (res / S)), g = new Int16Array(W * H);
    const barre = (n, m, at) => {
      for (let a = 0; a < n; a++) {
        let ult = -1, id = 0;
        for (let b = 0; b < m; b++) {
          const v = L[at(a, b)]; if (!v) continue;
          if (v === id && b - ult > 24 && b - ult <= MAXG) for (let k = ult + 1; k < b; k++) g[at(a, k)] = id;
          ult = b; id = v;
        }
      }
    };
    barre(H, W, (a, b) => a * W + b); barre(W, H, (a, b) => b * W + a);
    for (const q of componentes(W, H, i => g[i])) {
      let a = W, b = H, d = 0, e = 0;
      for (const i of q.px) { const x = i % W, y = (i / W) | 0; a = Math.min(a, x); b = Math.min(b, y); d = Math.max(d, x); e = Math.max(e, y); }
      const an = d + 1 - a, al = e + 1 - b, m2 = q.px.length * (res / S) ** 2;
      if (m2 < 0.9 || m2 > 5 || Math.min(an, al) * res / S < 0.75 || q.px.length < an * al * 0.7) continue;
      const id = g[q.px[0]], toca = [0, 0, 0, 0];                       // cuánto linda con la habitación por cada lado
      for (let y = b; y <= e; y++) { if (L[y * W + a - 1] === id) toca[0]++; if (L[y * W + d + 1] === id) toca[1]++; }
      for (let x = a; x <= d; x++) { if (L[(b - 1) * W + x] === id) toca[2]++; if (L[(e + 1) * W + x] === id) toca[3]++; }
      const lado = [toca[0] / al, toca[1] / al, toca[2] / an, toca[3] / an];
      for (let y = b; y <= e; y++) for (let x = a; x <= d; x++) if (!L[y * W + x]) L[y * W + x] = id;
      huecos.push({ id, x0: a, y0: b, x1: d + 1, y1: e + 1, pared: lado.indexOf(Math.min(...lado)) });   // 0 -x, 1 +x, 2 -y, 3 +y
    }

    // 4. pasos: donde el robot cruzó de una habitación a otra
    const cruce = new Uint8Array(W * H);
    for (let i = W; i < W * H; i++) {
      const v = orig[i]; if (!v) continue;
      if ((orig[i - 1] && orig[i - 1] !== v) || (orig[i - W] && orig[i - W] !== v)) cruce[i] = 1;
    }
    const puertas = corr && corr.puertas ? corr.puertas.map(q => { const f = v => v && deMundo(v[0], v[1]), a = f(q.a), b = f(q.b), eje = Math.abs(a[0] - b[0]) < Math.abs(a[1] - b[1]) ? 0 : 1; return { t: q.t, a, b, h: f(q.h) || null, eje }; }) : null;
    const dCruce = distancia(W, H, i => cruce[i], true), dOrig = distancia(W, H, i => orig[i]);
    const largo = corr ? new Uint8Array(W * H) : null, paso = i => (dCruce[i] <= 7 && dOrig[i] <= 5) || (largo !== null && largo[i] === 1);
    if (corr && !puertas) for (const q of componentes(W, H, i => cruce[i])) {         // si la pared se ha movido, el paso llega hasta ella
      let a = W, b = H, d = 0, e = 0; const veces = new Map();
      for (const i of q.px) {
        const x = i % W, y = (i / W) | 0; a = Math.min(a, x); b = Math.min(b, y); d = Math.max(d, x); e = Math.max(e, y);
        for (const j of [i - 1, i - W]) if (orig[j] && orig[j] !== orig[i]) { const k = [orig[i], orig[j]].sort((s, t) => s - t).join(); veces.set(k, (veces.get(k) || 0) + 1); }
      }
      if (!veces.size) continue;
      const [A, B] = [...veces].sort((s, t) => t[1] - s[1])[0][0].split(',').map(Number), sal = d - a >= e - b ? W : 1;
      for (const i of q.px) {
        let ka = null, kb = null;
        for (let k = 0; k <= 48 && (ka === null || kb === null); k++) for (const s of [k, -k]) { const v = L[i + s * sal]; if (v === A && ka === null) ka = s; if (v === B && kb === null) kb = s; }
        if (ka === null || kb === null) continue;
        const s0 = Math.min(ka, kb), s1 = Math.max(ka, kb);
        for (let s = s0 - 4; s <= s1 + 4; s++) { const j = i + s * sal; if (s > s0 && s < s1 && !L[j]) L[j] = A; if (L[j]) largo[j] = 1; }
      }
    }
    if (!puertas) for (let r = 0; r < 12; r++) {                                       // sin rendija de pared en los pasos
      const nuevo = [];
      for (let i = W; i < W * (H - 1); i++) if (!L[i] && paso(i)) { const v = L[i - 1] || L[i + 1] || L[i - W] || L[i + W]; if (v) nuevo.push([i, v]); }
      if (!nuevo.length) break;
      nuevo.forEach(([i, v]) => { L[i] = v; });
    }

    if (!puertas) {
    // rendijas de menos de 15 cm entre dos habitaciones: se reparten, y el tabique sale con el mismo grosor siempre
    const r1 = distancia(W, H, i => L[i], true), r2 = distancia(W, H, i => r1[i] > 4, true);
    for (let r = 0; r < 4; r++) {
      const nuevo = [];
      for (let i = W; i < W * (H - 1); i++) if (!L[i] && r2[i] > 4) { const v = L[i - 1] || L[i + 1] || L[i - W] || L[i + W]; if (v) nuevo.push([i, v]); }
      nuevo.forEach(([i, v]) => { L[i] = v; });
    }
    }

    // 5. paredes: tabique entre habitaciones, muro por fuera y macizo donde queda un hueco estrecho
    const muro = new Uint8Array(W * H), T = 3, F = 6;
    if (puertas) {                                                      // con las puertas marcadas, tabiques enteros; los huecos se abren luego
      for (let y = T; y < H - T; y++) for (let x = T; x < W - T; x++) { const i = y * W + x, v = L[i]; if (!v) continue; for (let b = -T; b <= T && !muro[i]; b++) for (let a = -T; a <= T; a++) { const j = L[i + b * W + a]; if (j && j !== v) { muro[i] = 1; break; } } }
    } else
    for (let y = T; y < H - T; y++) for (let x = T; x < W - T; x++) {
      const i = y * W + x, v = L[i]; if (!v || paso(i)) continue;
      for (let k = 1; k <= T && !muro[i]; k++)
        for (const j of [i - k, i + k, i - k * W, i + k * W]) if (L[j] && L[j] !== v) { muro[i] = 1; break; }
    }
    const dDentro = distancia(W, H, i => L[i], true);
    const dFuera = distancia(W, H, i => dDentro[i] > 20, true);
    for (let i = 0; i < W * H; i++) if (!L[i] && (dDentro[i] <= F || dFuera[i] > 20)) muro[i] = 1;
    for (const q of componentes(W, H, i => !L[i] && !muro[i])) if (!q.borde && q.px.length < 2400) q.px.forEach(i => { muro[i] = 1; });

    if (corr) { const lleno = cierra(muro.map((v, i) => v || L[i] ? 1 : 0), 10); for (let i = 0; i < W * H; i++) if (lleno[i] && !L[i]) muro[i] = 1; }   // muesca estrecha en la fachada: muro macizo

    if (!puertas) {
    // sin astillas en los marcos: apertura de 3x3 y fuera los restos sueltos
    const nMuro = distancia(W, H, i => !muro[i], true), nucleo = distancia(W, H, i => nMuro[i] > 1, true);
    for (let i = 0; i < W * H; i++) if (muro[i] && nucleo[i] > 1) muro[i] = 0;
    for (const q of componentes(W, H, i => muro[i])) if (q.px.length < 90) q.px.forEach(i => { muro[i] = 0; });
    }
    // puertas: hueco recto en el muro, del ancho del marco. Las cerradas y las de cristal no abren hueco
    for (const q of puertas || []) {
      const e = q.eje, at = (u, v) => e ? v * W + u : u * W + v, lo = Math.round(Math.min(q.a[1 - e], q.b[1 - e])), hi = Math.round(Math.max(q.a[1 - e], q.b[1 - e])), c = Math.round(q.a[e]), mid = (lo + hi) >> 1;
      let g0 = c, g1 = c; while (c - g0 < 16 && muro[at(mid, g0 - 1)]) g0--; while (g1 - c < 16 && muro[at(mid, g1)]) g1++;
      q.g0 = g0; q.g1 = g1; q.lo = lo; q.hi = hi; if (q.t !== 'puerta') continue;
      const id = L[at(mid, g0 - 2)] || L[at(mid, g1 + 2)];
      for (let v = g0; v < g1; v++) for (let u = lo; u < hi; u++) { const i = at(u, v); muro[i] = 0; if (!L[i]) L[i] = id; }
    }

    // 6. obstáculos: lo que el láser ve dentro de una habitación (patas, columnas, muebles bajos)
    const obstaculos = [];
    for (const q of componentes(W, H, i => obst[i] && L[i] && !muro[i])) {
      let a = W, b = H, d = 0, e = 0;
      q.px.forEach(i => { const x = i % W, y = (i / W) | 0; a = Math.min(a, x); b = Math.min(b, y); d = Math.max(d, x); e = Math.max(e, y); });
      const lado = Math.max(d + 1 - a, e + 1 - b) * res / S, corto = Math.min(d + 1 - a, e + 1 - b) * res / S;
      obstaculos.push({ x0: a, y0: b, x1: d + 1, y1: e + 1, area: q.px.length, px: q.px, mueble: lado >= 0.5 && corto >= 0.2 });
    }

    // 7. ficha de cada habitación
    const dBorde = distancia(W, H, i => !L[i] || muro[i]), hab = [];
    for (const id of ids) {
      let n = 0, mejor = -1, sx = 0, sy = 0, a = W, b = H, d = 0, e = 0;
      for (let i = 0; i < W * H; i++) if (L[i] === id && !muro[i]) {
        const x = i % W, y = (i / W) | 0;
        n++; sx += x; sy += y; a = Math.min(a, x); d = Math.max(d, x); b = Math.min(b, y); e = Math.max(e, y);
        if (mejor < 0 || dBorde[i] > dBorde[mejor]) mejor = i;
      }
      if (corr) { n = 0; for (let i = 0; i < W * H; i++) if (orig[i] === id) n++; }   // con paredes corregidas, lo que pisa el robot sigue siendo lo medido
      else for (const q of huecos) if (q.id === id) n -= (q.x1 - q.x0) * (q.y1 - q.y0);      // los m² que el robot limpia
      if (n > 0 && mejor >= 0) hab.push({ id, nombre: con.has(id) ? con.get(id).name : '', material: con.has(id) ? con.get(id).material : null,
        m2: n * (res / S) ** 2, x: mejor % W + 0.5, y: ((mejor / W) | 0) + 0.5, radio: dBorde[mejor], caja: [a, b, d + 1, e + 1] });
    }
    const mpp = res / S;
    return { W, H, mpp, polis, dDentro, puertas: puertas || [], correccion: () => ({ angulo: ang, ...(puertas ? { puertas: puertas.map(q => ({ t: q.t, a: aMundo(...q.a), b: aMundo(...q.b), h: q.h && aMundo(...q.h) })) } : {}), polis: polis.map(q => ({ id: q.id, n: q.n || 0, p: q.p.map(v => aMundo(v[0], v[1])) })) }), lab: L, muro, obstaculos, huecos, hab, dBorde, angulo: ang, rectangulos,
      deCelda: (cx, cy) => aPlano(cx - 0.5, cy - 0.5),
      deMundo, aMundo };
  }

  root.Plano = { construye, distancia, componentes, rectangulos };
})(typeof window !== 'undefined' ? window : globalThis);
