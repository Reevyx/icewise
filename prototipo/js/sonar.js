/* =========================================================================
   KILLA — Sonar por sonido: distancia entre la estación (computadora) y un astronauta (celular)
   -------------------------------------------------------------------------
   Medición acústica de ida y vuelta («BeepBeep», Peng et al., 2007): no necesita relojes sincronizados.
     1) La estación emite el pitido A (barrido 15→18,5 kHz); 2) el celular emite el pitido B (18,5→15 kHz).
     3) Cada uno graba los dos y mide, con SU propio reloj, el tiempo entre ellos:
          ΔA = llegada de B − llegada de A en la grabación de la estación
          ΔB = llegada de B − llegada de A en la grabación del celular
        Distancia = c/2 · (ΔA − ΔB) + (separación altavoz–micrófono de cada aparato)/2
   Cada llegada se busca con un filtro adaptado (correlación por FFT con la forma del pitido) y se toma el primer
   pico fuerte (el camino directo; los ecos llegan después). c depende de la temperatura (343 m/s a 20 °C).
   El mismo archivo lo usan la estación (js/rastreo.js) y el celular (js/movil.js).
   ========================================================================= */
(function (raiz) {
  'use strict';
  const C_SONIDO = 343.2;                     // m/s a ~20 °C
  const SEP = 0.10;                           // altavoz–micrófono de cada aparato (m, aproximado)
  const DUR = 0.045, F0 = 15000, F1 = 18500;  // pitido: 45 ms, casi inaudible
  const N = 1 << 17;                          // ventana de análisis: 131 072 muestras (≈ 2,7 s a 48 kHz)

  // ---------- FFT (radix 2, en el sitio) ----------
  function fft(re, im, inversa) {
    const n = re.length;
    for (let i = 1, j = 0; i < n; i++) {
      let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b;
      if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
    }
    for (let len = 2; len <= n; len <<= 1) {
      const ang = (inversa ? 2 : -2) * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
      for (let i = 0; i < n; i += len) {
        let cr = 1, ci = 0;
        for (let k = 0; k < len >> 1; k++) {
          const a = i + k, b = a + (len >> 1);
          const xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
          re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
          const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
        }
      }
    }
    if (inversa) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
  }
  // forma del pitido (barrido lineal con ventana de Hann)
  function pitido(sr, sube) {
    const n = Math.round(DUR * sr), s = new Float32Array(n), fa = sube ? F0 : F1, fb = sube ? F1 : F0;
    for (let i = 0; i < n; i++) {
      const t = i / sr, fase = 2 * Math.PI * (fa * t + (fb - fa) * t * t / (2 * DUR));
      s[i] = Math.sin(fase) * 0.5 * (1 - Math.cos(2 * Math.PI * i / (n - 1)));
    }
    return s;
  }
  // espectro conjugado de una plantilla, preparado para correlacionar con ventanas de N muestras
  function plantilla(sr, sube) {
    const p = pitido(sr, sube), re = new Float64Array(N), im = new Float64Array(N);
    re.set(p); fft(re, im, false);
    for (let i = 0; i < N; i++) im[i] = -im[i];
    return { re, im, n: p.length };
  }
  // correlación de la señal con las dos plantillas (una FFT de la señal, dos inversas)
  function correlar(senal, plA, plB) {
    const re = new Float64Array(N), im = new Float64Array(N);
    re.set(senal.length > N ? senal.subarray(senal.length - N) : senal);
    fft(re, im, false);
    const salida = [];
    for (const pl of [plA, plB]) {
      const r = new Float64Array(N), i2 = new Float64Array(N);
      for (let k = 0; k < N; k++) { r[k] = re[k] * pl.re[k] - im[k] * pl.im[k]; i2[k] = re[k] * pl.im[k] + im[k] * pl.re[k]; }
      fft(r, i2, true);
      // envolvente aproximada: máximo de |r| en una ventana de 4 muestras (quita la oscilación de la portadora)
      const env = new Float32Array(N);
      for (let k = 0; k < N; k++) { let m = 0; for (let j = Math.max(0, k - 2); j <= Math.min(N - 1, k + 2); j++) { const v = Math.abs(r[j]); if (v > m) m = v; } env[k] = m; }
      salida.push(env);
    }
    return salida;
  }
  // primer pico fuerte (camino directo) dentro de [desde, hasta): el máximo y, antes de él, lo que supere el 60 %
  function llegada(env, desde, hasta) {
    desde = Math.max(0, desde | 0); hasta = Math.min(env.length, hasta | 0);
    if (hasta - desde < 10) return null;
    let iMax = desde; for (let k = desde; k < hasta; k++) if (env[k] > env[iMax]) iMax = k;
    let i = iMax; const umbral = env[iMax] * 0.6, atras = Math.max(desde, iMax - 480);      // como mucho 10 ms antes
    for (let k = atras; k < iMax; k++) if (env[k] >= umbral) { i = k; break; }
    // calidad: pico frente al ruido (mediana de la envolvente en la ventana)
    const muestra = []; for (let k = desde; k < hasta; k += 37) muestra.push(env[k]);
    muestra.sort((a, b) => a - b);
    const ruido = muestra[muestra.length >> 1] || 1e-9;
    return { i, calidad: env[iMax] / ruido };
  }

  function medirSenal(lin, sr, rol, plA, plB) {
    const [envA, envB] = correlar(lin, plA, plB), sep = Math.round(0.15 * sr), max = Math.round(1.6 * sr);
    let a, b;
    if (rol === 'A') { a = llegada(envA, 0, N); if (!a) return null; b = llegada(envB, a.i + sep, a.i + max); }
    else { b = llegada(envB, 0, N); if (!b) return null; a = llegada(envA, b.i - max, b.i - sep); }
    if (!a || !b) return null;
    return { delta: (b.i - a.i) / sr, calidadA: a.calidad, calidadB: b.calidad };
  }

  // ---------- grabador + emisor (uno por aparato) ----------
  async function crear(opc = {}) {
    const ctx = opc.ctx || new (raiz.AudioContext || raiz.webkitAudioContext)();
    if (ctx.state !== 'running') { try { await ctx.resume(); } catch (_) {} }
    const flujo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 } });
    const sr = ctx.sampleRate, anillo = new Float32Array(N); let pos = 0, total = 0;
    const fuente = ctx.createMediaStreamSource(flujo), proc = ctx.createScriptProcessor(2048, 1, 1), mudo = ctx.createGain(); mudo.gain.value = 0;
    proc.onaudioprocess = (e) => {
      const x = e.inputBuffer.getChannelData(0);
      for (let k = 0; k < x.length; k++) { anillo[pos] = x[k]; pos = (pos + 1) & (N - 1); }
      total += x.length;
    };
    fuente.connect(proc); proc.connect(mudo); mudo.connect(ctx.destination);
    const plA = plantilla(sr, true), plB = plantilla(sr, false);
    const sonidos = { A: pitido(sr, true), B: pitido(sr, false) };
    return {
      sr, ctx,
      // emite el pitido A (estación) o B (celular) al máximo volumen
      emitir(tipo) {
        const s = sonidos[tipo], buf = ctx.createBuffer(1, s.length, sr); buf.getChannelData(0).set(s.map((v) => v * 0.95));
        const src = ctx.createBufferSource(); src.buffer = buf; src.connect(ctx.destination); src.start();
      },
      // busca en lo grabado la llegada del pitido A y la del B; devuelve ΔB−A en segundos.
      // rol 'A' (estación) o 'B' (celular): primero el pitido PROPIO (el fuerte) y luego el del otro, solo donde puede
      // estar (A siempre suena antes que B). Si no, el pitido propio, mucho más fuerte, se confunde con el del otro.
      medir(rol) {
        const lin = new Float32Array(N); lin.set(anillo.subarray(pos)); lin.set(anillo.subarray(0, pos), N - pos);
        return medirSenal(lin, sr, rol, plA, plB);
      },
      parar() { try { proc.disconnect(); fuente.disconnect(); flujo.getTracks().forEach((t) => t.stop()); } catch (_) {} }
    };
  }
  // distancia a partir de las dos mediciones (en segundos) — c/2·(ΔA − ΔB) + separación
  const distancia = (deltaEstacion, deltaCelular, c = C_SONIDO) => c / 2 * (deltaEstacion - deltaCelular) + SEP;
  raiz.IceSonar = { crear, distancia, _prueba: { pitido, plantilla, correlar, llegada, medirSenal, N } };
})(typeof window !== 'undefined' ? window : globalThis);
