/* Monitor Ciber-Geopolítico · Argentina — interfaz web (sin dependencias externas). */
"use strict";

const NIVEL_TXT = { verde: "Verde", amarillo: "Amarillo", rojo: "Rojo", info: "Info" };
const NIVEL_DESC = {
  verde: "Sin hechos geopolíticos detonantes recientes.",
  amarillo: "Se detectó un hecho geopolítico detonante: ventana de vigilancia abierta.",
  rojo: "Dentro de la ventana de vigilancia se detectaron ataques contra objetivos argentinos.",
};
const ORIGEN_TXT = {
  rss: "RSS", gdelt: "GDELT", gdelt_historico: "GDELT (histórico)",
  hecho_clave: "Hecho clave (manual)", incidente_csv: "Incidente (manual)",
  telegram: "Telegram (reclamo del grupo, sin verificar)",
};
const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

const $ = (id) => document.getElementById(id);
const estado = { datos: null, modo: "vivo", desde: null, hasta: null, diaSel: null };

// ---------- utilidades de fechas (todas en UTC, formato AAAA-MM-DD) ----------
const aFecha = (s) => new Date(s + "T00:00:00Z");
const aISO = (d) => d.toISOString().slice(0, 10);
const sumarDias = (s, n) => { const d = aFecha(s); d.setUTCDate(d.getUTCDate() + n); return aISO(d); };
const difDias = (a, b) => Math.round((aFecha(b) - aFecha(a)) / 86400000);
const fechaLarga = (s) => { const d = aFecha(s); return `${d.getUTCDate()} ${MESES[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const hoyISO = () => aISO(new Date());
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const enlace = (url, txt) => url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(txt)}</a>` : esc(txt);
const plural = (n, uno, varios) => `${n} ${n === 1 ? uno : varios}`;
const esCurado = (e) => e.origen === "hecho_clave" || e.origen === "incidente_csv";

// ---------- carga ----------
async function iniciar() {
  try {
    const r = await fetch("datos.json", { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    estado.datos = await r.json();
  } catch (e) {
    $("actualizado").textContent = "No se pudieron cargar los datos (" + e.message + ").";
    return;
  }
  const d = estado.datos;
  d.porId = Object.fromEntries(d.eventos.map((e) => [e.id, e]));
  d.serieMap = Object.fromEntries(d.serie_diaria.map((s) => [s.dia, s]));
  $("actualizado").textContent = "Última revisión: " + new Date(d.generado).toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" });

  $("btn-vivo").onclick = () => modoVivo();
  $("btn-hist").onclick = () => modoHistorico();
  const presets = d.parametros.periodos_web || [];
  $("presets").innerHTML = presets.map((p, i) => `<button type="button" class="secundario" data-i="${i}">${esc(p.nombre)}</button>`).join("");
  $("presets").querySelectorAll("button").forEach((b) => (b.onclick = () => modoHistorico(presets[+b.dataset.i])));
  $("desde").onchange = $("hasta").onchange = () => {
    estado.desde = $("desde").value; estado.hasta = $("hasta").value;
    if (estado.desde > estado.hasta) [estado.desde, estado.hasta] = [estado.hasta, estado.desde];
    marcarModo(estado.hasta >= sumarDias(hoyISO(), -1) ? "vivo" : "historico");
    render();
  };
  $("ver-info").onchange = renderAlertas;
  let t; window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(dibujarLinea, 150); });
  renderFuentes(); renderMetodologia(); renderInforme(); renderPerfil(); renderEvaluacion(); renderSinFecha();
  modoVivo();
}

function marcarModo(m) {
  estado.modo = m;
  $("btn-vivo").classList.toggle("activo", m === "vivo");
  $("btn-hist").classList.toggle("activo", m === "historico");
  $("btn-vivo").setAttribute("aria-pressed", m === "vivo");
  $("btn-hist").setAttribute("aria-pressed", m === "historico");
}
function modoVivo() {
  marcarModo("vivo");
  $("aviso-hist").hidden = true;
  estado.hasta = hoyISO();
  estado.desde = sumarDias(estado.hasta, -(estado.datos.parametros.dias_modo_vivo || 30));
  render();
}
function modoHistorico(preset) {
  marcarModo("historico");
  const h = estado.datos.historico_gdelt || {};
  $("aviso-hist").hidden = !!h.completo;
  const presets = estado.datos.parametros.periodos_web || [];
  const p = preset || presets[presets.length - 1] || estado.datos.parametros.historico;
  estado.desde = p.inicio;
  estado.hasta = p.fin;
  render();
}

function render() {
  $("desde").value = estado.desde; $("hasta").value = estado.hasta;
  estado.diaSel = null; $("detalle-dia").hidden = true;
  renderSemaforo(); dibujarLinea(); renderAlertas(); renderTabla();
}

const eventosEnRango = () => estado.datos.eventos.filter((e) => e.dia >= estado.desde && e.dia <= estado.hasta);

// ---------- semáforo ----------
function renderSemaforo() {
  const d = estado.datos;
  const enVivo = estado.modo === "vivo";
  const dia = enVivo ? d.actual.fecha : estado.hasta;
  const s = d.serieMap[dia] || { nivel: "verde", periodo: null };
  const periodo = d.periodos.find((p) => p.id === s.periodo);
  $("semaforo").dataset.nivel = s.nivel;
  $("semaforo").setAttribute("aria-label", "Semáforo: nivel " + NIVEL_TXT[s.nivel]);
  $("sem-contexto").textContent = enVivo ? "Nivel actual" : `Nivel al ${fechaLarga(dia)}`;
  $("sem-nivel").textContent = NIVEL_TXT[s.nivel];
  let det = NIVEL_DESC[s.nivel];
  if (periodo) det += ` Ventana abierta el ${fechaLarga(periodo.inicio)}, vigente hasta el ${fechaLarga(periodo.fin)}.`;
  $("sem-detalle").textContent = det;

  const evs = eventosEnRango();
  const dias = d.serie_diaria.filter((x) => x.dia >= estado.desde && x.dia <= estado.hasta);
  const cuenta = (n) => dias.filter((x) => x.nivel === n).length;
  const max = cuenta("rojo") ? "rojo" : cuenta("amarillo") ? "amarillo" : "verde";
  $("resumen").innerHTML = [
    ["Hechos geopolíticos", evs.filter((e) => e.carril === "geo").length],
    ["Ataques", evs.filter((e) => e.carril === "ataque").length],
    ["Días en amarillo", cuenta("amarillo")],
    ["Días en rojo", cuenta("rojo")],
    ["Nivel máximo del periodo", NIVEL_TXT[max]],
  ].map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join("");
}

// ---------- línea de tiempo (SVG) ----------
function dibujarLinea() {
  const cont = $("linea");
  const W = Math.max(320, cont.clientWidth);
  const ML = W < 560 ? 64 : 96, MR = 12, MT = 10;
  const H_CARRIL = W < 560 ? 70 : 92, H_FRANJA = 12, H_EJE = 26;
  const H = MT + H_CARRIL + 6 + H_FRANJA + 6 + H_CARRIL + H_EJE;
  const yGeoBase = MT + H_CARRIL, yFr = yGeoBase + 6, yAtqBase = yFr + H_FRANJA + 6;
  const n = difDias(estado.desde, estado.hasta) + 1;
  const pw = W - ML - MR, bw = pw / n;
  const x = (dia) => ML + difDias(estado.desde, dia) * bw;

  // Agregación por día y carril
  const porDia = {};
  for (const e of eventosEnRango()) {
    const k = (porDia[e.dia] ||= { geo: [], ataque: [] });
    k[e.carril].push(e);
  }
  const conteo = (lista) => lista.filter((e) => !esCurado(e)).length;
  const maxGeo = Math.max(1, ...Object.values(porDia).map((v) => conteo(v.geo)));
  const maxAtq = Math.max(1, ...Object.values(porDia).map((v) => conteo(v.ataque)));
  const anchoBarra = Math.max(1, bw - (bw > 4 ? 2 : 0));
  const rx = Math.min(4, anchoBarra / 2);

  const p = [];
  p.push(`<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Línea de tiempo de ${fechaLarga(estado.desde)} a ${fechaLarga(estado.hasta)}">`);

  // Ventanas de vigilancia (bandas de fondo)
  for (const per of estado.datos.periodos) {
    if (per.fin < estado.desde || per.inicio > estado.hasta) continue;
    const a = per.inicio < estado.desde ? estado.desde : per.inicio;
    const b = per.fin > estado.hasta ? estado.hasta : per.fin;
    p.push(`<rect x="${x(a)}" y="${MT}" width="${x(sumarDias(b, 1)) - x(a)}" height="${yAtqBase + H_CARRIL - MT}" fill="var(--banda-a)"/>`);
    if (per.primer_ataque && per.primer_ataque <= estado.hasta) {
      const ra = per.primer_ataque < a ? a : per.primer_ataque;
      p.push(`<rect x="${x(ra)}" y="${MT}" width="${x(sumarDias(b, 1)) - x(ra)}" height="${yAtqBase + H_CARRIL - MT}" fill="var(--banda-r)"/>`);
    }
  }

  // Rejilla y rótulos de carril
  p.push(`<line class="rejilla" x1="${ML}" x2="${W - MR}" y1="${MT}" y2="${MT}"/>`);
  p.push(`<line class="eje" x1="${ML}" x2="${W - MR}" y1="${yGeoBase}" y2="${yGeoBase}"/>`);
  p.push(`<line class="eje" x1="${ML}" x2="${W - MR}" y1="${yAtqBase}" y2="${yAtqBase}"/>`);
  p.push(`<line class="rejilla" x1="${ML}" x2="${W - MR}" y1="${yAtqBase + H_CARRIL}" y2="${yAtqBase + H_CARRIL}"/>`);
  p.push(`<text class="rotulo-carril" x="4" y="${MT + 14}">Geopolítica</text><text x="4" y="${MT + 29}">máx ${maxGeo}/día</text>`);
  p.push(`<text class="rotulo-carril" x="4" y="${yAtqBase + 14}">Ataques</text><text x="4" y="${yAtqBase + 29}">máx ${maxAtq}/día</text>`);
  p.push(`<text x="4" y="${yFr + 10}">Nivel</text>`);

  // Ticks del eje temporal
  const ticks = [];
  if (n > 75) {
    const d0 = aFecha(estado.desde); d0.setUTCDate(1);
    for (let d = d0; aISO(d) <= estado.hasta; d.setUTCMonth(d.getUTCMonth() + 1)) {
      const s = aISO(d); if (s >= estado.desde) ticks.push([s, `${MESES[d.getUTCMonth()]} ${String(d.getUTCFullYear()).slice(2)}`]);
    }
  } else {
    const paso = n > 35 ? 14 : 7;
    for (let s = estado.desde; s <= estado.hasta; s = sumarDias(s, paso)) { const d = aFecha(s); ticks.push([s, `${d.getUTCDate()} ${MESES[d.getUTCMonth()]}`]); }
  }
  const minSep = 44; let ultimo = -1e9;
  for (const [s, txt] of ticks) {
    const tx = x(s); if (tx - ultimo < minSep) continue; ultimo = tx;
    p.push(`<line class="rejilla" x1="${tx}" x2="${tx}" y1="${MT}" y2="${yAtqBase + H_CARRIL}"/>`);
    p.push(`<text x="${tx + 3}" y="${H - 8}">${txt}</text>`);
  }

  // Franja de nivel diario + barras + marcas curadas + zonas de interacción
  for (let i = 0; i < n; i++) {
    const dia = sumarDias(estado.desde, i), xd = ML + i * bw;
    const nivel = (estado.datos.serieMap[dia] || {}).nivel || "verde";
    const color = nivel === "rojo" ? "var(--critico)" : nivel === "amarillo" ? "var(--aviso)" : "var(--ok)";
    p.push(`<rect x="${xd}" y="${yFr}" width="${bw + 0.5}" height="${H_FRANJA}" fill="${color}" opacity="${nivel === "verde" ? 0.35 : 0.9}"/>`);
    const v = porDia[dia];
    if (v) {
      const g = conteo(v.geo), a = conteo(v.ataque);
      const bx = xd + (bw - anchoBarra) / 2;
      if (g) { const h = Math.max(2, (g / maxGeo) * (H_CARRIL - 22)); p.push(`<path d="${barraArriba(bx, yGeoBase, anchoBarra, h, rx)}" fill="var(--geo)"/>`); }
      if (a) { const h = Math.max(2, (a / maxAtq) * (H_CARRIL - 22)); p.push(`<path d="${barraAbajo(bx, yAtqBase, anchoBarra, h, rx)}" fill="var(--ataque)"/>`); }
      const cx = xd + bw / 2;
      if (v.geo.some(esCurado)) p.push(rombo(cx, MT + 9));
      if (v.ataque.some(esCurado)) p.push(rombo(cx, yAtqBase + H_CARRIL - 9));
    }
    p.push(`<rect class="hit" data-dia="${dia}" x="${xd}" y="${MT}" width="${Math.max(bw, 1)}" height="${yAtqBase + H_CARRIL - MT}"/>`);
  }
  p.push("</svg>");
  cont.innerHTML = p.join("");

  cont.querySelectorAll(".hit").forEach((r) => {
    r.addEventListener("mousemove", (ev) => mostrarTooltip(ev, r.dataset.dia, porDia[r.dataset.dia]));
    r.addEventListener("mouseleave", () => ($("tooltip").hidden = true));
    r.addEventListener("click", () => mostrarDia(r.dataset.dia, porDia[r.dataset.dia]));
  });
}
function barraArriba(x, base, w, h, r) {
  r = Math.min(r, h);
  return `M${x},${base}V${base - h + r}Q${x},${base - h} ${x + r},${base - h}H${x + w - r}Q${x + w},${base - h} ${x + w},${base - h + r}V${base}Z`;
}
function barraAbajo(x, base, w, h, r) {
  r = Math.min(r, h);
  return `M${x},${base}V${base + h - r}Q${x},${base + h} ${x + r},${base + h}H${x + w - r}Q${x + w},${base + h} ${x + w},${base + h - r}V${base}Z`;
}
const rombo = (cx, cy) => `<path d="M${cx},${cy - 6}L${cx + 6},${cy}L${cx},${cy + 6}L${cx - 6},${cy}Z" fill="var(--superficie)" stroke="var(--curado)" stroke-width="2"/>`;

function mostrarTooltip(ev, dia, v) {
  const tt = $("tooltip"), caja = $("linea").parentElement.getBoundingClientRect();
  const nivel = (estado.datos.serieMap[dia] || {}).nivel || "verde";
  const geo = v ? v.geo : [], atq = v ? v.ataque : [];
  const ejemplos = [...atq, ...geo].slice(0, 3).map((e) => `<div>· ${esc(e.titulo.slice(0, 90))}</div>`).join("");
  tt.innerHTML = `<b>${fechaLarga(dia)} · ${NIVEL_TXT[nivel]}</b>${geo.length} geopolíticos · ${atq.length} ataques${ejemplos}` +
    (geo.length + atq.length ? `<div style="color:var(--texto-3);margin-top:3px">Clic para ver el detalle</div>` : "");
  tt.hidden = false;
  let left = ev.clientX - caja.left + 14;
  if (left + 330 > caja.width) left = ev.clientX - caja.left - 330;
  tt.style.left = Math.max(4, left) + "px";
  tt.style.top = ev.clientY - caja.top + 14 + "px";
}

function mostrarDia(dia, v) {
  const box = $("detalle-dia");
  document.querySelectorAll(".hit.sel").forEach((r) => r.classList.remove("sel"));
  if (!v || estado.diaSel === dia) { estado.diaSel = null; box.hidden = true; return; }
  estado.diaSel = dia;
  document.querySelector(`.hit[data-dia="${dia}"]`)?.classList.add("sel");
  const lista = (arr) => arr.length ? `<ul>${arr.map(itemEvento).join("")}</ul>` : `<p class="vacio">Ninguno</p>`;
  box.innerHTML = `<strong>${fechaLarga(dia)}</strong>
    <p style="margin:8px 0 0"><b>Ataques (${v.ataque.length})</b></p>${lista(v.ataque)}
    <p style="margin:8px 0 0"><b>Hechos geopolíticos (${v.geo.length})</b></p>${lista(v.geo.slice(0, 40))}
    ${v.geo.length > 40 ? `<p class="vacio">… y ${v.geo.length - 40} más (ver tabla)</p>` : ""}`;
  box.hidden = false;
}

function chipsMitre(tecnicas) {
  return (tecnicas || []).map((t) => {
    const m = estado.datos.mitre[t];
    const url = m?.url || `https://attack.mitre.org/techniques/${t.replace(".", "/")}/`;
    return `<a class="chip" href="${esc(url)}" target="_blank" rel="noopener" title="${esc(m?.nombre || "")}">${esc(t)}${m ? " · " + esc(m.nombre) : ""}</a>`;
  }).join("");
}
const ACTOR_TXT = { lulzsec: "LulzSec (foco)", hacktivista: "Otros hacktivistas", cibercriminal: "Cibercriminal", estatal: "Estatal", desconocido: "Actor desconocido", reclamo_telegram: "Reclamos en Telegram", detectado_automaticamente: "Detectados en noticias" };
function itemEvento(e) {
  const grupos = (e.grupos || []).map((g) => `<span class="chip">👥 ${esc(g)}</span>`).join("");
  const actor = e.tipo_actor ? `<span class="chip">${esc(ACTOR_TXT[e.tipo_actor] || e.tipo_actor)}</span>` : "";
  const aprox = e.fecha_precision && e.fecha_precision !== "dia" ? `<span class="chip" title="La fecha no es exacta">fecha ${esc(e.fecha_precision)}</span>` : "";
  const verif = e.origen !== "incidente_csv" ? "" : e.verificado === "si"
    ? `<span class="chip chip-ok" title="Verificado por el analista (Código Almirantazgo: fiabilidad de la fuente A-F y credibilidad 1-6)">✔ verificado${e.codigo_almirantazgo ? " · " + esc(e.codigo_almirantazgo) : ""}</span>`
    : `<span class="chip" title="Pendiente de verificación por el analista">sin verificar</span>`;
  return `<li>${enlace(e.url, e.titulo)} <span class="fecha">— ${esc(e.fuente)} · ${ORIGEN_TXT[e.origen] || e.origen}</span> ${actor}${grupos}${aprox}${verif}${chipsMitre(e.tecnicas)}</li>`;
}

// ---------- perfil del actor en foco (LulzSec Muslims) ----------
// Lo descriptivo es fijo; el historial y el resultado se calculan desde datos.json.
const PERFIL_TECNICAS = ["T1213", "T1567", "T1491.002", "T1485"];
const TIPO_ATAQUE_TXT = { filtracion: "Filtración de datos", defacement: "Desfiguración / borrado", ddos: "DDoS", ransomware: "Ransomware", otro: "Otro" };
function renderPerfil() {
  const d = estado.datos;
  const esLulz = (e) => (e.grupos || []).some((g) => /lulz/i.test(g));
  const ataques = d.eventos.filter((e) => e.origen === "incidente_csv" && esLulz(e)).sort((a, b) => a.dia.localeCompare(b.dia));
  const hechos = d.eventos.filter((e) => e.origen === "hecho_clave").sort((a, b) => a.dia.localeCompare(b.dia));
  const ventana = d.parametros.ventana_vigilancia_dias;
  const previo = (dia) => hechos.filter((h) => h.dia <= dia).pop();
  const tipo = (e) => { const m = (e.titulo || "").match(/\(([^()]+)\)\s*$/); return m ? (TIPO_ATAQUE_TXT[m[1]] || m[1]) : "—"; };
  const objetivo = (e) => (e.titulo || "").replace(/^.*?→\s*/, "").replace(/\s*\([^()]+\)\s*$/, "");
  const filas = ataques.map((e) => {
    const h = previo(e.dia);
    const dias = h ? difDias(h.dia, e.dia) : null;
    const dentro = dias !== null && dias <= ventana;
    const PREC = { aproximada: "fecha aproximada", mes: "solo se conoce el mes" };
    const fecha = (e.fecha_precision === "mes" ? fechaLarga(e.dia).replace(/^\d+ /, "") : fechaLarga(e.dia)) +
      (e.fecha_precision && e.fecha_precision !== "dia" ? ` <small>(${esc(PREC[e.fecha_precision] || e.fecha_precision)})</small>` : "");
    return `<tr><td>${fecha}</td><td>${esc(objetivo(e))}</td><td>${esc(tipo(e))}</td>
      <td>${enlace(e.url, e.fuente)}${e.codigo_almirantazgo ? `<br><small>Almirantazgo ${esc(e.codigo_almirantazgo)}</small>` : ""}</td>
      <td>${h ? `${esc(h.titulo)}<br><small>${fechaLarga(h.dia)} · <b class="${dentro ? "dentro" : "fuera"}">${plural(dias, "día", "días")} después${dentro ? "" : " (fuera de la ventana)"}</b></small>` : "—"}</td></tr>`;
  }).join("");

  // Resultado con la ventana del semáforo, tomado de la evaluación (solo verificados si existe esa variante).
  const ev = d.evaluacion?.verificados || d.evaluacion?.todos || d.evaluacion;
  const v = ev?.ventanas?.find((x) => x.ventana_dias === ventana);
  const g = v?.grupos?.lulzsec;
  const resultado = g && g.n
    ? `<p class="perfil-resultado"><b>${g.dentro} de ${g.n}</b> ataques ocurrieron dentro de una ventana de ${ventana} días posterior a un hecho clave.
       Esas ventanas cubren el <b>${v.cobertura_pct}%</b> de los días del período: razón <b>${g.razon}</b> (1 = lo esperable por azar).</p>` : "";

  $("perfil-contenido").innerHTML = `
    <dl class="perfil">
      <dt>Quién es</dt><dd>Grupo hacktivista pro-Palestina que reivindica sus ataques en canales de Telegram.</dd>
      <dt>Motivación declarada</dt><dd>Represalia contra los países que apoyan a Israel.</dd>
      <dt>Objetivos en Argentina</dt><dd>Fuerzas Armadas, fuerzas de seguridad y organismos públicos.</dd>
      <dt>Técnicas (MITRE ATT&amp;CK)</dt><dd class="chips">${chipsMitre(PERFIL_TECNICAS)}</dd>
    </dl>
    ${resultado}
    <h3>Historial de ataques contra Argentina</h3>
    <div class="tabla-scroll"><table class="perfil-tabla"><thead><tr><th>Fecha</th><th>Objetivo</th><th>Tipo</th><th>Fuente</th><th>Hecho clave previo</th></tr></thead>
      <tbody>${filas || `<tr><td colspan="5">Sin incidentes cargados.</td></tr>`}</tbody></table></div>
    <p class="metodologia"><b>Limitaciones:</b> pocos casos (${ataques.length}); son ataques reivindicados por el grupo, sin confirmación oficial;
      no hay incidentes del grupo contra Argentina después de ${ataques.length ? fechaLarga(ataques[ataques.length - 1].dia).replace(/^\d+ /, "") : "—"}.
      <b>Método:</b> fuentes secundarias (medios e informes) y lectura pasiva de la vista pública de canales de Telegram, sin cuenta ni interacción.
      El canal de LulzSec Muslims no ofrece vista pública; el de LulzSec Black sí.</p>`;
}

// ---------- evaluación del modelo ----------
function renderEvaluacion() {
  const variantes = estado.datos.evaluacion || {};
  const clave = estado.variante || "todos";
  const ev = variantes.ventanas ? variantes : variantes[clave];
  if (!ev || !ev.ventanas || !ev.ventanas.length) return;
  const grupos = ["lulzsec", "hacktivista", "cibercriminal", "desconocido", "estatal", "reclamo_telegram", "detectado_automaticamente"]
    .filter((g) => ev.ventanas.some((v) => v.grupos[g] && v.grupos[g].n));
  const actual = estado.datos.parametros.ventana_vigilancia_dias;
  const celda = (x) => !x || !x.n ? "—" : `${x.dentro}/${x.n} (${x.pct_dentro}%)` +
    (x.razon !== null ? `<br><small>razón ${x.razon}${x.anticipacion_mediana !== null ? ` · ${x.anticipacion_mediana} d` : ""}</small>` : "");
  const selector = variantes.ventanas ? "" : `<p class="metodologia"><label>Incidentes incluidos:
    <select id="variante-eval"><option value="todos"${clave === "todos" ? " selected" : ""}>Todos</option>
    <option value="confianza_media_alta"${clave === "confianza_media_alta" ? " selected" : ""}>Solo confianza media o alta</option>
    <option value="verificados"${clave === "verificados" ? " selected" : ""}>Solo verificados por el analista</option></select></label>
    · Si las conclusiones se mantienen en ambos casos, el resultado es más sólido.</p>`;
  $("evaluacion").innerHTML = selector + `
    <p class="metodologia">Período evaluado: ${fechaLarga(ev.inicio)} – ${fechaLarga(ev.fin)} · ${ev.detonantes} días detonantes.
    Cada celda muestra cuántos ataques cayeron <b>dentro</b> de una ventana de vigilancia. La <b>cobertura</b> es el porcentaje de días cubiertos por ventanas,
    es decir, lo esperable por azar. Una <b>razón</b> mayor que 1 significa que ese tipo de actor ataca dentro de las ventanas más de lo esperable por azar.
    La plataforma se centra en <b>LulzSec</b>: los ataques de otros actores no se muestran en la línea de tiempo ni en el semáforo,
    pero se usan aquí como <b>grupo de comparación</b> (sobre todo los cibercriminales, que no deberían reaccionar a hechos geopolíticos).
    «d» es la mediana de días entre el detonante y el ataque.</p>
    <div class="tabla-scroll"><table><thead><tr><th>Ventana</th><th>Cobertura</th>${grupos.map((g) => `<th>${ACTOR_TXT[g]}</th>`).join("")}</tr></thead><tbody>
    ${ev.ventanas.map((v) => `<tr${v.ventana_dias === actual ? ' class="actual"' : ""}><td>${v.ventana_dias} días${v.ventana_dias === actual ? " (semáforo)" : ""}</td>
      <td>${v.cobertura_pct}%</td>${grupos.map((g) => `<td>${celda(v.grupos[g])}</td>`).join("")}</tr>`).join("")}
    </tbody></table></div>
    ${htmlComparacion(clave)}
    <p class="metodologia">⚠️ Resultados preliminares: pocos incidentes y los hechos clave todavía sin verificar. Sirven para mostrar el método, no para sacar conclusiones.</p>`;
  const sel = $("variante-eval");
  if (sel) sel.onchange = () => { estado.variante = sel.value; renderEvaluacion(); };
}
// Detonantes automáticos (antes) frente a curados (ahora), por tramo: calibración, validación y total.
function htmlComparacion(clave) {
  const comp = (estado.datos.comparacion_modos || {})[clave];
  if (!comp || !comp.curado) return "";
  const celda = (x) => !x || !x.n ? "—" : `${x.dentro}/${x.n}` + (x.razon !== null ? ` · <b>${x.razon}</b>` : "");
  const tramos = Object.keys(comp.curado);
  const filas = tramos.map((t) => {
    const a = comp.automatico[t], c = comp.curado[t];
    return c.ventanas.map((vc, i) => {
      const va = a.ventanas[i];
      return `<tr${i === 0 ? ' class="inicio-tramo"' : ""}>${i === 0 ? `<th rowspan="${c.ventanas.length}">${esc(c.nombre)}<br><small>${fechaLarga(c.inicio)} – ${fechaLarga(c.fin)}<br>detonantes: ${a.detonantes} → ${c.detonantes}</small></th>` : ""}
        <td>${vc.ventana_dias} d</td>
        <td>${va.cobertura_pct}%</td><td>${celda(va.grupos.lulzsec)}</td><td>${celda(va.grupos.cibercriminal)}</td>
        <td>${vc.cobertura_pct}%</td><td>${celda(vc.grupos.lulzsec)}</td><td>${celda(vc.grupos.cibercriminal)}</td></tr>`;
    }).join("");
  }).join("");
  return `<h3>Antes y después: detonantes automáticos frente a curados</h3>
    <p class="metodologia"><b>Automático</b> (antes): abre ventana cualquier día con noticias geopolíticas de 2 o más fuentes.
    <b>Curado</b> (ahora): solo abren ventana los hechos clave revisados por el analista. Cada celda muestra ataques dentro / total · <b>razón</b>.
    La <b>calibración</b> es el período con el que se ajustaron las reglas; la <b>validación</b> son datos posteriores que no se usaron para ajustarlas.</p>
    <div class="tabla-scroll"><table class="comparacion"><thead>
      <tr><th rowspan="2">Tramo</th><th rowspan="2">Ventana</th><th colspan="3">Automático (antes)</th><th colspan="3">Curado (ahora)</th></tr>
      <tr><th>Cobertura</th><th>LulzSec</th><th>Cibercriminales</th><th>Cobertura</th><th>LulzSec</th><th>Cibercriminales</th></tr>
    </thead><tbody>${filas}</tbody></table></div>`;
}

function renderSinFecha() {
  const sf = estado.datos.incidentes_sin_fecha || [];
  const desc = estado.datos.incidentes_descartados || [];
  $("sin-fecha").hidden = !sf.length && !desc.length;
  $("sin-fecha").innerHTML =
    (sf.length ? `<p><b>Incidentes sin fecha conocida (${sf.length})</b>: no se dibujan en la línea de tiempo ni entran al cálculo hasta conocer la fecha.</p><ul>${sf.map(itemEvento).join("")}</ul>` : "") +
    (desc.length ? `<p><b>Incidentes descartados por el analista (${desc.length})</b>: se conservan por trazabilidad, pero no entran a ningún cálculo.</p>
      <ul>${desc.map((e) => `<li><s>${esc(e.titulo)}</s> <span class="fecha">— ${esc(e.motivo_decision || "descartado")}</span></li>`).join("")}</ul>` : "");
}

// ---------- alertas ----------
function renderAlertas() {
  const d = estado.datos;
  const alertas = d.alertas.filter((a) => {
    if (a.nivel === "amarillo") { const p = d.periodos.find((x) => x.id === a.periodo); return p && p.inicio <= estado.hasta && p.fin >= estado.desde; }
    if (a.nivel === "info" && !$("ver-info").checked) return false;
    return a.fecha >= estado.desde && a.fecha <= estado.hasta;
  });
  const n = (nv) => alertas.filter((a) => a.nivel === nv).length;
  $("contador-alertas").textContent = `${plural(n("rojo"), "roja", "rojas")} · ${plural(n("amarillo"), "amarilla", "amarillas")}` +
    ($("ver-info").checked ? ` · ${plural(n("info"), "informativa", "informativas")}` : "");
  if (!alertas.length) { $("alertas").innerHTML = `<li class="vacio" style="border:0">No hay alertas en el periodo seleccionado.</li>`; return; }
  $("alertas").innerHTML = alertas.map((a) => {
    const evs = (a.eventos || []).map((id) => d.porId[id]).filter(Boolean);
    const det = a.nivel === "rojo" ? (a.detonantes || []).map((id) => d.porId[id]).filter(Boolean) : [];
    const tecnicas = [...new Set(evs.flatMap((e) => e.tecnicas || []))];
    return `<li class="${a.nivel}">
      <div class="alerta-cab"><span class="insignia ${a.nivel}">${NIVEL_TXT[a.nivel]}</span>
      <span class="fecha">${fechaLarga(a.fecha)}${a.hasta ? " → " + fechaLarga(a.hasta) : ""}</span></div>
      <div>${esc(a.titulo)}</div>
      ${tecnicas.length ? `<div>${chipsMitre(tecnicas)}</div>` : ""}
      <details><summary>${a.nivel === "amarillo" ? plural(evs.length, "noticia detonante", "noticias detonantes") : plural(evs.length, "ataque", "ataques")}${det.length ? ` · ${plural(det.length, "detonante relacionado", "detonantes relacionados")}` : ""}</summary>
        <ul>${evs.slice(0, 30).map(itemEvento).join("")}</ul>
        ${det.length ? `<p style="margin:4px 0 0"><b>Contexto geopolítico (detonantes)</b></p><ul>${det.slice(0, 10).map(itemEvento).join("")}</ul>` : ""}
      </details></li>`;
  }).join("");
}

// ---------- tabla accesible ----------
function renderTabla() {
  const evs = eventosEnRango().slice().reverse().slice(0, 1500);
  $("tabla").querySelector("tbody").innerHTML = evs.map((e) => `<tr>
    <td style="white-space:nowrap">${e.dia}</td><td>${e.carril === "geo" ? "Geopolítico" : "Ataque"}</td>
    <td>${enlace(e.url, e.titulo)}</td><td>${esc(e.fuente)}<br><small>${ORIGEN_TXT[e.origen] || e.origen}</small></td>
    <td>${(e.tecnicas || []).join(", ")}</td><td>${celdaIA(e.ia)}</td></tr>`).join("") || `<tr><td colspan="6" class="vacio">Sin eventos en el periodo.</td></tr>`;
}

// ---------- fuentes, metodología e informe IA ----------
function renderFuentes() {
  const f = estado.datos.fuentes;
  if (!f || !f.fuentes) { $("fuentes").innerHTML = `<p class="vacio">Todavía no hay diagnóstico de fuentes.</p>`; return; }
  $("fuentes").innerHTML = `<p>Diagnóstico de la última revisión (${new Date(f.fecha).toLocaleString("es-AR")}):</p>
    <div class="tabla-scroll"><table><thead><tr><th>Fuente</th><th>Estado</th><th>Ítems</th><th>Detalle</th></tr></thead><tbody>
    ${f.fuentes.map((x) => `<tr><td>${esc(x.nombre)}<br><small>${esc(x.url)}</small></td>
      <td class="${x.ok ? "ok-txt" : "falla-txt"}">${x.ok ? "✔ OK" : "✖ Falla"}</td><td>${x.items}</td><td>${esc(x.detalle || "")}</td></tr>`).join("")}
    </tbody></table></div>`;
}
function renderMetodologia() {
  const p = estado.datos.parametros;
  const h = estado.datos.historico_gdelt || {};
  $("metodologia").innerHTML = `<p><b>Cómo se calcula el semáforo.</b> Una noticia es <i>geopolítica relevante</i> si menciona a Argentina
  y sus términos geopolíticos suman al menos ${p.umbral_puntaje_detonante} puntos. ${p.modo_detonantes === "automatico"
    ? `Un día es <i>detonante</i> cuando esas noticias aparecen en al menos ${p.min_fuentes_distintas_por_dia} fuentes distintas, o cuando hay un hecho clave cargado a mano.`
    : `Un día es <i>detonante</i> solo cuando hay un <b>hecho clave</b> revisado por el analista. Los días con noticias relevantes en al menos
      ${p.min_fuentes_distintas_por_dia} fuentes distintas se proponen como candidatos para que el analista los revise.`}
  La plataforma se centra en <b>LulzSec</b>: solo sus ataques cambian el semáforo. Cada detonante abre una
  <i>ventana de vigilancia</i> de ${p.ventana_vigilancia_dias} días (amarillo). Si dentro de la ventana aparece una noticia de ataque
  contra objetivos argentinos, el nivel pasa a rojo hasta que la ventana se cierre. Los ataques fuera de toda ventana se listan como
  alertas informativas para evaluar el modelo.</p>
  <p><b>Histórico de GDELT:</b> ${h.completo ? "completo" : "descarga en curso (avanza por partes en cada revisión)"} ·
  ${h.articulos || 0} artículos · ${h.tramos_descargados || 0} tramos descargados${h.tramos_saturados ? ` (${h.tramos_saturados} saturados: pueden faltar artículos)` : ""}.</p>
  <p>Clasificación por reglas de palabras clave. ${p.ia_activada
    ? `IA activada: <b>Claude Haiku 5.5</b> clasifica cada noticia nueva para compararla con las reglas (el semáforo no cambia) y
      <b>Claude Sonnet 5.5</b> redacta el informe de inteligencia cuando hay alerta.`
    : "IA no activada."}</p>`;
}
const CAT_IA = { geo: "Geopolítico", ataque: "Ataque", ninguna: "No relevante" };
function celdaIA(ia) {
  if (!ia) return `<span class="vacio">—</span>`;
  return `<span title="${esc(ia.justificacion)}">${CAT_IA[ia.categoria] || esc(ia.categoria)}${ia.es_detonante ? " · detonante" : ""}<br><small>confianza ${esc(ia.confianza)}</small></span>`;
}
// Cita "[3]" → enlace a la fuente 3 del informe.
function conCitas(texto, fuentes) {
  return esc(texto || "").replace(/\[(\d+)\]/g, (m, n) => {
    const f = fuentes.find((x) => x.n === Number(n));
    return f && f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer" title="${esc(f.titulo)}">[${n}]</a>` : m;
  });
}
function renderInforme() {
  const d = estado.datos;
  const inf = d.informe_ia;
  const comp = d.ia && d.ia.comparacion;
  if (!inf && !comp) return;
  $("informe-ia").hidden = false;
  let html = "";
  if (inf) {
    const f = inf.fuentes || [];
    const citadas = f.filter((x) => x.citada);
    html += `<div class="informe">
      <div class="alerta-cab"><span class="insignia ${esc(inf.nivel)}">${NIVEL_TXT[inf.nivel] || esc(inf.nivel)}</span>
        <span class="fecha">${fechaLarga(inf.fecha)} · ${esc(inf.modelo)} · confianza analítica ${esc(inf.confianza_analitica)}</span></div>
      <h3>${esc(inf.titulo)}</h3>
      <p class="bluf"><b>Resumen ejecutivo.</b> ${conCitas(inf.resumen_ejecutivo, f)}</p>
      <p><b>Contexto geopolítico.</b> ${conCitas(inf.contexto_geopolitico, f)}</p>
      <p><b>Actividad observada.</b> ${conCitas(inf.actividad_observada, f)}</p>
      ${(inf.tecnicas_mitre || []).length ? `<p><b>Técnicas MITRE ATT&amp;CK.</b> ${inf.tecnicas_mitre.map((t) =>
        `${esc(t.id)} · ${esc(t.nombre)} <small>(${t.observada ? "observada en la ventana" : "historial del actor"})</small>`).join("; ")}</p>` : ""}
      <p><b>Evaluación.</b> ${conCitas(inf.evaluacion, f)}</p>
      <p><small>Confianza ${esc(inf.confianza_analitica)}: ${esc(inf.motivo_confianza)}</small></p>
      ${(inf.recomendaciones || []).length ? `<p><b>Recomendaciones</b></p><ul>${inf.recomendaciones.map((r) => `<li>${conCitas(r, f)}</li>`).join("")}</ul>` : ""}
      <details><summary>Fuentes (${citadas.length} citadas de ${f.length} provistas)</summary>
        <ol>${f.map((x) => `<li value="${x.n}"${x.citada ? "" : ' class="vacio"'}>${enlace(x.url, x.titulo)} <small>· ${esc(x.fuente)} · ${esc(x.fecha)} · ${esc(x.tipo)}</small></li>`).join("")}</ol>
      </details>
      <p><small>Informe generado automáticamente con IA a partir de las fuentes listadas. Mide coincidencia temporal, no atribución; requiere revisión del analista.</small></p>
    </div>`;
  }
  if (comp && comp.clasificadas) {
    html += `<details${inf ? "" : " open"}><summary><b>Reglas vs. IA</b> · ${comp.clasificadas} noticias en vivo clasificadas · acuerdo ${comp.porcentaje_acuerdo} %</summary>
      <p>Coinciden en ${comp.coinciden}. Las reglas aceptan y la IA no: <b>${comp.solo_reglas}</b> (posibles falsos positivos de las reglas).
      La IA acepta y las reglas no: <b>${comp.solo_ia}</b> (posibles falsos negativos). Distinta categoría: ${comp.distinta_categoria}.</p>
      ${comp.discrepancias.length ? `<div class="tabla-scroll"><table><thead><tr><th>Fecha</th><th>Noticia</th><th>Reglas</th><th>IA</th><th>Justificación de la IA</th></tr></thead><tbody>
        ${comp.discrepancias.map((x) => `<tr><td style="white-space:nowrap">${esc(x.fecha)}</td><td>${enlace(x.url, x.titulo)}<br><small>${esc(x.fuente)}</small></td>
        <td>${CAT_IA[x.reglas] || esc(x.reglas)}</td><td>${CAT_IA[x.ia] || esc(x.ia)}<br><small>${esc(x.confianza)}</small></td><td>${esc(x.justificacion)}</td></tr>`).join("")}
      </tbody></table></div>` : ""}
    </details>`;
  }
  if (d.ia && d.ia.costo_usd_por_mes) {
    const meses = Object.entries(d.ia.costo_usd_por_mes);
    if (meses.length) html += `<p><small>Costo estimado de la IA: ${meses.map(([m, u]) => `${esc(m)}: USD ${Number(u).toFixed(2)}`).join(" · ")}</small></p>`;
  }
  $("informe-contenido").innerHTML = html;
}

iniciar();
