/* =========================================================================
   KILLA — Celular como astronauta (movil.html, se abre al escanear el QR de la página 7 «Prototipo»)
   · Se conecta DIRECTO con la estación (la computadora que muestra el QR) por WebRTC (PeerJS) y le envía su posición.
   · Ubicación, de lo mejor a lo más sencillo:
       1) GPS fino; 2) si no responde (bajo techo), ubicación aproximada por wifi / red móvil;
       3) si el teléfono o el navegador no dan permiso: asistente con los pasos para ESTE teléfono y navegador
          (y aviso si el enlace se abrió dentro de otra app, donde la ubicación no funciona);
       4) sin GPS: «Marcar mi posición en el mapa» (se toca el mapa; en la estación sale como «marcada a mano»).
   · «Fijar aquí la estación»: con este celular junto a la computadora, promedia ~8 s de GPS.
   · La estación devuelve la distancia, que se muestra en grande. Nada se guarda en ningún servidor.
   ========================================================================= */
(function () {
  'use strict';
  let lang = 'en';
  try { lang = localStorage.getItem('icewise-lang') || ((navigator.language || 'en').toLowerCase().startsWith('es') ? 'es' : 'en'); } catch (_) {}
  const T = (es, en) => (lang === 'es' ? es : en);
  document.documentElement.lang = lang;
  const TXT = {
    k: T('Prototipo · astronauta', 'Prototype · astronaut'),
    h: T('Este celular es un astronauta.', 'This phone is an astronaut.'),
    p: T('Comparte tu ubicación y aparecerás en el mapa de la estación (la computadora) como un astronauta en una salida a la superficie, con los metros que te separan de ella.', 'Share your location and you will appear on the station’s map (the computer) as an astronaut on a surface walk, with the metres between you.'),
    distT: T('Distancia a la estación', 'Distance to the station'),
    nombreT: T('Nombre en el mapa', 'Name on the map'),
    fijarAyuda: T('Pon este celular junto a la computadora y púlsalo: mide 12 s de GPS y marca dónde está la estación. Mejor cerca de una ventana o al aire libre.', 'Place this phone next to the computer and tap it: it measures 12 s of GPS and marks where the station is. Best near a window or outdoors.'),
    manualAyuda: T('Toca el mapa donde estás (o arrastra tu punto). Sin GPS: en la estación saldrá como «marcada a mano».', 'Tap the map where you are (or drag your dot). No GPS: the station will show it as “set by hand”.'),
    pie: T('Tu ubicación va directo a la estación por la red y no se guarda.', 'Your location goes straight to the station over the network and is not stored.')
  };
  document.querySelectorAll('[data-t]').forEach((e) => { e.textContent = TXT[e.dataset.t] || ''; });
  const $ = (id) => document.getElementById(id);
  const dec = (x, d) => x.toFixed(d).replace('.', lang === 'es' ? ',' : '.');
  const PUNTOS = lang === 'es' ? ['N', 'NE', 'E', 'SE', 'S', 'SO', 'O', 'NO'] : ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];

  // ---------- qué teléfono y navegador es (para dar los pasos correctos) ----------
  const ua = navigator.userAgent || '';
  const iOS = /iPhone|iPad|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const android = /Android/.test(ua);
  const dentroDeApp = /FBAN|FBAV|Instagram|Line\/|WhatsApp|Snapchat|TikTok|MicroMessenger|; wv\)|GSA\//.test(ua);   // navegador interno de otra app
  const nav = /CriOS/.test(ua) ? 'chrome-ios' : /FxiOS/.test(ua) ? 'firefox-ios' : /SamsungBrowser/.test(ua) ? 'samsung' : /EdgA|EdgiOS/.test(ua) ? 'edge'
    : /Firefox/.test(ua) ? 'firefox' : iOS ? 'safari' : 'chrome';

  // nombre (se recuerda en este celular)
  const nombreIn = $('nombre');
  try { nombreIn.value = localStorage.getItem('icewise-astronauta-nombre') || T('Astronauta ', 'Astronaut ') + (10 + Math.floor(Math.random() * 90)); } catch (_) { nombreIn.value = T('Astronauta', 'Astronaut'); }
  nombreIn.addEventListener('change', () => { try { localStorage.setItem('icewise-astronauta-nombre', nombreIn.value); } catch (_) {} enviar({ tipo: 'nombre' }); });

  function estado(tipo, txt) { const e = $('estado'); e.className = 'estado es-' + tipo; e.querySelector('b').textContent = txt; }
  function aviso(txt) { const a = $('aviso'); a.hidden = !txt; a.textContent = txt || ''; }

  // ---------- conexión con la estación ----------
  const idEst = decodeURIComponent((location.hash || '').slice(1));
  let peer = null, conn = null, conectado = false, estacion = null, expulsado = false;
  function enviar(m) { if (conn && conn.open) { try { conn.send(Object.assign({ nombre: nombreIn.value.trim() || T('Astronauta', 'Astronaut') }, m)); } catch (_) {} } }
  function conectar() {
    if (!idEst) { estado('error', T('Falta el código de la estación', 'Missing station code')); aviso(T('Abre esta página escaneando el código QR de la página «Prototipo».', 'Open this page by scanning the QR code on the “Prototype” page.')); return; }
    if (!window.Peer) { estado('error', T('Sin conexión', 'No connection')); return; }
    estado('espera', T('Conectando con la estación…', 'Connecting to the station…'));
    peer = new window.Peer({ debug: 0 });
    peer.on('open', () => abrir());   // (expulsado se comprueba dentro)
    peer.on('error', (e) => {
      if (e.type === 'peer-unavailable') { estado('error', T('La estación no responde', 'The station is not responding')); aviso(T('Comprueba que la página «Prototipo» siga abierta en la computadora. Reintentando…', 'Check that the “Prototype” page is still open on the computer. Retrying…')); setTimeout(() => abrir(), 3000); }
      else if (['network', 'server-error', 'socket-error'].includes(e.type)) { estado('error', T('Sin internet para enlazar', 'No internet to pair')); setTimeout(() => { try { peer.reconnect(); } catch (_) {} }, 3000); }
    });
    peer.on('disconnected', () => setTimeout(() => { try { peer.reconnect(); } catch (_) {} }, 2000));
  }
  function abrir(volver) {
    if (!peer || peer.destroyed || expulsado) return;
    conn = peer.connect(idEst, { reliable: true, metadata: volver ? { volver: true } : {} });
    conn.on('open', () => { conectado = true; estado('ok', T('Conectado a la estación', 'Connected to the station')); aviso(''); enviar({ tipo: 'nombre' }); if (ultima) enviarPos(ultima, true); });
    conn.on('data', (m) => {
      if (!m) return;
      if (m.tipo === 'hola' && m.color) document.documentElement.style.setProperty('--c', m.color);
      if ((m.tipo === 'hola' || m.tipo === 'estacion') && m.lat != null) { estacion = { lat: m.lat, lon: m.lon }; marcarEstacionEnMapa(); }
      if (m.tipo === 'dist') {
        const dir = PUNTOS[Math.round((m.rumbo || 0) / 45) % 8];
        if (m.fuente === 'sonar') {                                // sonar: precisión de decímetros
          $('dist').innerHTML = (m.m < 100 ? dec(m.m, 2) : Math.round(m.m)) + '<i>m</i>';
          $('distS').textContent = T(`Sonar · ± 0,3 m · ${dir} desde la estación`, `Sonar · ± 0.3 m · ${dir} from the station`);
        } else {
          $('dist').innerHTML = (m.cerca ? '≈ ' : '') + (m.m < 100 ? dec(m.m, 1) : Math.round(m.m)) + '<i>m</i>';
          $('distS').textContent = m.cerca ? T(`GPS · ± ${Math.round(m.acc || 0)} m · junto a la estación`, `GPS · ± ${Math.round(m.acc || 0)} m · at the station`)
            : `GPS · ± ${Math.round(m.acc || 0)} m · ${dir} ${T('desde la estación', 'from the station')}`;
        }
      }
      if (m.tipo === 'sonar-pide' && !son) { aviso(T('La estación usa el sonar: pulsa «Activar sonar» para medir la distancia exacta.', 'The station is using the sonar: tap “Turn on sonar” to measure the exact distance.')); btnS.classList.add('es-pide'); }
      if (m.tipo === 'sonar-B' && son) setTimeout(() => son.emitir('B'), 350);
      if (m.tipo === 'sonar-mide' && son) {
        const r = son.medir('B');
        enviar({ tipo: 'sonar-res', ronda: m.ronda, delta: r ? r.delta : null, qa: r ? r.calidadA : 0, qb: r ? r.calidadB : 0 });
      }
      if (m.tipo === 'expulsado') quitado();
      if (m.tipo === 'estacion') aviso('');
    });
    conn.on('close', () => { conectado = false; if (expulsado) return; estado('espera', T('Reconectando…', 'Reconnecting…')); setTimeout(() => abrir(), 2000); });
  }
  // la estación quitó a este astronauta del mapa: se deja de compartir y no se reconecta solo
  function quitado() {
    expulsado = true; conectado = false;
    if (compartiendo) { compartiendo = false; pintarBoton(); mantenerPantalla(false); soltarGPS(); }
    estado('error', T('Quitado del mapa por la estación', 'Removed from the map by the station'));
    $('dist').innerHTML = '—<i>m</i>'; $('distS').textContent = '';
    aviso(''); volverBtn.hidden = false;
  }
  const volverBtn = document.createElement('button');
  volverBtn.type = 'button'; volverBtn.className = 'primario'; volverBtn.hidden = true;
  volverBtn.textContent = T('Volver a conectarme', 'Reconnect me');
  volverBtn.addEventListener('click', () => {
    expulsado = false; volverBtn.hidden = true; estado('espera', T('Conectando con la estación…', 'Connecting to the station…'));
    try { conn && conn.close(); } catch (_) {}
    abrir(true);
  });
  document.querySelector('main').insertBefore(volverBtn, document.querySelector('.dist').nextSibling);
  conectar();

  // ---------- asistente de permisos ----------
  function pasos() {
    if (dentroDeApp) return { t: T('Este enlace se abrió dentro de otra app.', 'This link opened inside another app.'), p: [
      T('Las apps (WhatsApp, Instagram, el lector de QR…) no dan la ubicación a las páginas.', 'Apps (WhatsApp, Instagram, the QR reader…) do not give location to web pages.'),
      iOS ? T('Toca <b>⋯</b> o el icono de compartir y elige <b>Abrir en Safari</b>.', 'Tap <b>⋯</b> or the share icon and choose <b>Open in Safari</b>.')
          : T('Toca <b>⋮</b> y elige <b>Abrir en Chrome</b> (o en el navegador).', 'Tap <b>⋮</b> and choose <b>Open in Chrome</b> (or in the browser).'),
      T('O usa el botón <b>Copiar enlace</b> y pégalo en el navegador.', 'Or use <b>Copy link</b> and paste it in the browser.')], copiar: true };
    if (iOS) {
      const app = nav === 'chrome-ios' ? 'Chrome' : nav === 'firefox-ios' ? 'Firefox' : T('Sitios web de Safari', 'Safari Websites');
      return { t: T('Activa la ubicación para el navegador (iPhone):', 'Turn on location for the browser (iPhone):'), p: [
        T('Abre <b>Ajustes → Privacidad y seguridad → Localización</b> y actívala.', 'Open <b>Settings → Privacy & Security → Location Services</b> and turn it on.'),
        T(`En esa misma lista entra en <b>${app}</b> → <b>Al usar la app</b> y activa <b>Ubicación exacta</b>.`, `In that same list open <b>${app}</b> → <b>While Using the App</b> and turn on <b>Precise Location</b>.`),
        nav === 'safari' ? T('Vuelve aquí, toca <b>aA</b> en la barra → <b>Configuración del sitio web</b> → <b>Ubicación: Permitir</b>.', 'Come back, tap <b>aA</b> in the address bar → <b>Website Settings</b> → <b>Location: Allow</b>.')
                         : T('Vuelve aquí y toca <b>Reintentar</b>; acepta cuando lo pida.', 'Come back and tap <b>Try again</b>; accept when asked.')] };
    }
    if (android) {
      const app = nav === 'samsung' ? 'Samsung Internet' : nav === 'firefox' ? 'Firefox' : nav === 'edge' ? 'Edge' : 'Chrome';
      return { t: T('Activa la ubicación para el navegador (Android):', 'Turn on location for the browser (Android):'), p: [
        T('Baja la barra de notificaciones y activa <b>Ubicación</b>.', 'Pull down the notification shade and turn on <b>Location</b>.'),
        T(`Toca el <b>candado</b> junto a la dirección → <b>Permisos</b> → <b>Ubicación: Permitir</b>.`, `Tap the <b>lock</b> next to the address → <b>Permissions</b> → <b>Location: Allow</b>.`),
        T(`Si sigue sin funcionar: <b>Ajustes → Aplicaciones → ${app} → Permisos → Ubicación → Permitir solo con la app en uso</b> (y <b>Usar ubicación exacta</b>).`, `If it still fails: <b>Settings → Apps → ${app} → Permissions → Location → Allow only while using the app</b> (and <b>Use precise location</b>).`)] };
    }
    return { t: T('Permite la ubicación en el navegador:', 'Allow location in the browser:'), p: [
      T('Toca el icono junto a la dirección y permite la <b>Ubicación</b>.', 'Tap the icon next to the address and allow <b>Location</b>.'),
      T('Comprueba que la ubicación del dispositivo esté activada.', 'Check that the device location is turned on.')] };
  }
  function mostrarAyuda(motivo) {
    const s = pasos();
    $('permT').textContent = motivo === 'sin-senal' ? T('No llega la señal de ubicación.', 'No location signal.') : s.t;
    $('permPasos').innerHTML = (motivo === 'sin-senal'
      ? [T('Comprueba que la <b>Ubicación</b> del teléfono esté activada.', 'Check that the phone <b>Location</b> is on.'),
         T('Acércate a una ventana o sal al aire libre y toca <b>Reintentar</b>.', 'Move near a window or outdoors and tap <b>Try again</b>.')]
      : s.p).map((x) => `<li>${x}</li>`).join('') +
      `<li>${T('Si no se puede, usa <b>Marcar mi posición en el mapa</b>: no necesita GPS.', 'If it is not possible, use <b>Set my position on the map</b>: no GPS needed.')}</li>`;
    $('copiar').hidden = !s.copiar || motivo === 'sin-senal';
    $('permiso').hidden = false;
    $('permiso').scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  $('reintentar').textContent = T('Reintentar', 'Try again');
  $('reintentar').addEventListener('click', () => { $('permiso').hidden = true; if (!compartiendo) btn.click(); else empezarGPS(); });
  $('copiar').textContent = T('Copiar enlace', 'Copy link');
  $('copiar').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); $('copiar').textContent = T('Enlace copiado ✓', 'Link copied ✓'); }
    catch (_) { prompt(T('Copia este enlace:', 'Copy this link:'), location.href); }
  });

  // ---------- GPS ----------
  let vigia = null, ultima = null, ultEnvio = 0, compartiendo = false, wake = null, manual = false;
  const btn = $('compartir');
  function pintarBoton() { btn.textContent = compartiendo ? T('Dejar de compartir', 'Stop sharing') : T('Compartir mi ubicación', 'Share my location'); btn.classList.toggle('es-on', compartiendo); }
  pintarBoton();
  // como mucho un envío cada 0,7 s, pero sin perder nunca la última posición (se manda al terminar el intervalo)
  let pendiente = null, tPend = 0;
  function enviarPos(p, ya) {
    const ahora = Date.now(), falta = 700 - (ahora - ultEnvio);
    if (!ya && falta > 0) { pendiente = p; if (!tPend) tPend = setTimeout(() => { tPend = 0; if (pendiente && compartiendo) { const q = pendiente; pendiente = null; enviarPos(q, true); } }, falta); return; }
    ultEnvio = ahora; pendiente = null;
    enviar({ tipo: 'pos', lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy, t: p.timestamp, manual: !!p.manual });
  }
  function nueva(p) {
    ultima = p;
    $('gps').textContent = `${p.manual ? T('Marcada a mano', 'Set by hand') : 'GPS'} ± ${Math.round(p.coords.accuracy)} m · ${dec(p.coords.latitude, 6)}, ${dec(p.coords.longitude, 6)}`;
    if (compartiendo) enviarPos(p);
    fijando && !p.manual && fijando.push(p);
    if (miMarca && !p.manual) miMarca.setLatLng([p.coords.latitude, p.coords.longitude]);
  }
  const pedir = (opc) => new Promise((ok, mal) => navigator.geolocation.getCurrentPosition(ok, mal, opc));
  // pide la ubicación: primero precisa, y si no llega a tiempo, la aproximada (wifi / red móvil)
  async function empezarGPS() {
    if (!('geolocation' in navigator)) { mostrarAyuda(); return false; }
    $('gps').textContent = T('Buscando tu ubicación…', 'Finding your location…');
    let p = null, err = null;
    try { p = await pedir({ enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }); }
    catch (e) { err = e; if (e.code !== 1) { try { p = await pedir({ enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 }); err = null; } catch (e2) { err = e2; } } }
    if (!p) { $('gps').textContent = ''; mostrarAyuda(err && err.code === 1 ? 'permiso' : 'sin-senal'); return false; }
    $('permiso').hidden = true; manual = false; nueva(p);
    if (vigia === null) vigia = navigator.geolocation.watchPosition(nueva, (e) => { if (e.code === 1) mostrarAyuda('permiso'); }, { enableHighAccuracy: true, maximumAge: 2000, timeout: 30000 });
    return true;
  }
  function soltarGPS() { if (!compartiendo && !fijando && vigia !== null) { navigator.geolocation.clearWatch(vigia); vigia = null; } }
  async function mantenerPantalla(on) {
    try { if (on && 'wakeLock' in navigator) wake = await navigator.wakeLock.request('screen'); else if (!on && wake) { await wake.release(); wake = null; } } catch (_) {}
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && compartiendo) mantenerPantalla(true); });
  btn.addEventListener('click', async () => {
    if (compartiendo) { compartiendo = false; pintarBoton(); mantenerPantalla(false); soltarGPS(); aviso(''); return; }
    if (dentroDeApp) { mostrarAyuda('permiso'); }                  // avisa antes, aunque se intente igual
    compartiendo = true; pintarBoton();
    const ok = manual ? true : await empezarGPS();
    if (!ok && !manual) { compartiendo = false; pintarBoton(); return; }
    mantenerPantalla(true); if (ultima) enviarPos(ultima, true);
    aviso(T('Mantén esta página abierta y la pantalla encendida.', 'Keep this page open and the screen on.'));
  });
  // si el permiso ya estaba concedido, se comparte sin preguntar nada más
  try { navigator.permissions && navigator.permissions.query({ name: 'geolocation' }).then((s) => { if (s.state === 'granted' && !compartiendo) btn.click(); }).catch(() => {}); } catch (_) {}

  // ---------- sonar: distancia exacta de cerca por sonido (js/sonar.js) ----------
  let son = null;
  const btnS = document.createElement('button');
  btnS.type = 'button'; btnS.className = 'secundario'; btnS.id = 'sonar';
  btnS.textContent = T('Activar sonar (distancia exacta de cerca)', 'Turn on sonar (exact distance up close)');
  btn.insertAdjacentElement('afterend', btnS);
  btnS.addEventListener('click', async () => {
    if (son) return;
    btnS.textContent = T('Activando el micrófono…', 'Turning on the microphone…');
    try { son = await window.IceSonar.crear(); }
    catch (e) { btnS.textContent = T('Activar sonar (distancia exacta de cerca)', 'Turn on sonar (exact distance up close)'); aviso(T('El sonar necesita el micrófono: permítelo y sube el volumen del celular.', 'The sonar needs the microphone: allow it and turn up the phone volume.')); return; }
    btnS.textContent = T('Sonar activo ✓ · sube el volumen', 'Sonar on ✓ · turn the volume up'); btnS.classList.remove('es-pide'); btnS.classList.add('es-on');
    enviar({ tipo: 'sonar-ok' }); aviso('');
  });

  // ---------- sin GPS: marcar la posición tocando el mapa ----------
  let mapa = null, miMarca = null, marcaEst = null, Lf = null;
  const btnM = $('manual'); btnM.textContent = T('Marcar mi posición en el mapa (sin GPS)', 'Set my position on the map (no GPS)');
  const cargar = (src, css) => new Promise((ok, mal) => { const e = css ? Object.assign(document.createElement('link'), { rel: 'stylesheet', href: src }) : Object.assign(document.createElement('script'), { src }); e.onload = ok; e.onerror = mal; document.head.appendChild(e); });
  function marcarEstacionEnMapa() {
    if (!mapa || !estacion) return;
    const ll = [estacion.lat, estacion.lon];
    if (!marcaEst) marcaEst = Lf.marker(ll, { icon: Lf.divIcon({ className: 'mk-est', html: '<i></i>', iconSize: [0, 0] }), interactive: false }).addTo(mapa); else marcaEst.setLatLng(ll);
    if (!miMarca) { mapa.setView(ll, 19); aviso(''); }             // el mapa se centra en la estación en cuanto se conoce
  }
  function ponerManual(lat, lon) {
    const p = { coords: { latitude: lat, longitude: lon, accuracy: 5 }, timestamp: Date.now(), manual: true };
    manual = true;
    if (vigia !== null) { navigator.geolocation.clearWatch(vigia); vigia = null; }
    if (!miMarca) {
      miMarca = Lf.marker([lat, lon], { draggable: true, icon: Lf.divIcon({ className: 'mk-yo', html: '<i></i>', iconSize: [0, 0] }) }).addTo(mapa);
      miMarca.on('drag', (e) => { const q = e.target.getLatLng(); ponerManual(q.lat, q.lng); });
    } else miMarca.setLatLng([lat, lon]);
    if (!compartiendo) { compartiendo = true; pintarBoton(); }
    nueva(p); enviarPos(p, true);
  }
  btnM.addEventListener('click', async () => {
    const caja = $('mapaCaja'); caja.hidden = !caja.hidden;
    if (caja.hidden) return;
    if (!mapa) {
      await cargar('assets/vendor/leaflet/leaflet.css', true); await cargar('assets/vendor/leaflet/leaflet.js');
      Lf = window.L;
      const centro = ultima ? [ultima.coords.latitude, ultima.coords.longitude] : estacion ? [estacion.lat, estacion.lon] : [20, -40];
      mapa = Lf.map('mapa', { zoomControl: true, attributionControl: true, maxZoom: 21 }).setView(centro, ultima || estacion ? 19 : 2);
      Lf.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxNativeZoom: 19, maxZoom: 21, attribution: 'Esri, Maxar' }).addTo(mapa);
      mapa.attributionControl.setPrefix(false);
      mapa.on('click', (e) => {
        if (!estacion && !ultima && mapa.getZoom() < 15) { aviso(T('Espera a que se marque la estación (o acerca el mapa a donde estás).', 'Wait until the station is set (or zoom the map to where you are).')); return; }
        ponerManual(e.latlng.lat, e.latlng.lng);
      });
      marcarEstacionEnMapa();
      if (!estacion && !ultima) aviso(T('Cuando se marque la estación, el mapa irá hasta ella.', 'When the station is set, the map will move to it.'));
    }
    setTimeout(() => mapa.invalidateSize(), 50);
    caja.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });

  // ---------- fijar la estación: promedio de ~8 s de GPS, pesado por la precisión ----------
  let fijando = null;
  const btnF = $('fijar');
  btnF.textContent = T('Fijar aquí la estación', 'Set the station here');
  btnF.addEventListener('click', async () => {
    if (fijando) return;
    if (!conectado) { aviso(T('Primero espera a que diga «Conectado a la estación».', 'Wait until it says “Connected to the station”.')); return; }
    if (vigia === null && !(await empezarGPS())) { aviso(T('Para fijar la estación hace falta el GPS. También puedes marcarla con un clic en el mapa de la computadora («Marcar estación»).', 'Setting the station needs GPS. You can also mark it with a click on the computer’s map (“Mark station”).')); return; }
    fijando = []; btnF.disabled = true;
    const barra = $('barra'), i = barra.querySelector('i'); barra.style.display = 'block';
    const t0 = Date.now(), DUR = 12000;
    const tick = setInterval(() => {
      const f = Math.min(1, (Date.now() - t0) / DUR); i.style.width = (f * 100) + '%';
      btnF.textContent = T('Midiendo la posición… ', 'Measuring position… ') + Math.ceil((DUR - (Date.now() - t0)) / 1000) + ' s';
      if (f < 1) return;
      clearInterval(tick);
      let ps = fijando.length ? fijando : (ultima && !ultima.manual ? [ultima] : []); fijando = null;
      // solo el 70 % de lecturas más precisas (las peores suelen ser rebotes en edificios)
      if (ps.length >= 4) ps = ps.slice().sort((a, b) => a.coords.accuracy - b.coords.accuracy).slice(0, Math.max(3, Math.ceil(ps.length * 0.7)));
      btnF.disabled = false; barra.style.display = 'none'; btnF.textContent = T('Fijar aquí la estación', 'Set the station here');
      if (!ps.length) { aviso(T('No llegó ninguna lectura de GPS. Inténtalo cerca de una ventana o al aire libre.', 'No GPS reading arrived. Try near a window or outdoors.')); soltarGPS(); return; }
      let sw = 0, la = 0, lo = 0, ac = 0;
      ps.forEach((p) => { const w = 1 / Math.max(1, p.coords.accuracy) ** 2; sw += w; la += w * p.coords.latitude; lo += w * p.coords.longitude; ac += w * p.coords.accuracy; });
      enviar({ tipo: 'ref', lat: la / sw, lon: lo / sw, acc: ac / sw, n: ps.length });
      // se queda compartiendo como «estación en vivo»: la distancia de los demás se mide contra él al mismo tiempo
      if (!compartiendo) { compartiendo = true; pintarBoton(); mantenerPantalla(true); if (ultima) enviarPos(ultima, true); }
      aviso(T(`Estación fijada (± ${Math.round(ac / sw)} m). Deja ESTE celular junto a la computadora con la pantalla encendida: así las distancias son más precisas.`,
        `Station set (± ${Math.round(ac / sw)} m). Leave THIS phone next to the computer with the screen on: distances will be more precise.`));
    }, 250);
  });
})();
