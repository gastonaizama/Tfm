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
function haceCuanto(iso) {
  const min = Math.round((Date.now() - new Date(iso)) / 60000);
  if (min < 1) return "recién";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60); if (h < 24) return `hace ${h} h`;
  const dd = Math.round(h / 24); return dd < 31 ? `hace ${plural(dd, "día", "días")}` : fechaLarga(iso.slice(0, 10));
}
const esCurado = (e) => e.origen === "hecho_clave" || e.origen === "incidente_csv";

// ---------- carga ----------
const SOLAPAS = ["resumen", "linea", "alertas", "actor", "mapa", "evaluacion", "ia", "eventos", "fuentes"];
const CON_PERIODO = new Set(["linea", "alertas", "eventos"]);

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
  $("actualizado").innerHTML = `<span class="punto"></span><b>EN VIVO</b> revisado ${esc(haceCuanto(d.generado))}`;
  $("actualizado").title = "Última revisión: " + new Date(d.generado).toLocaleString("es-AR", { dateStyle: "medium", timeStyle: "short" });

  $("btn-vivo").onclick = () => modoVivo();
  $("btn-hist").onclick = () => modoHistorico();
  const presets = d.parametros.periodos_web || [];
  $("presets").innerHTML = presets.map((p, i) => `<button type="button" data-i="${i}">${esc(p.nombre)}</button>`).join("");
  $("presets").querySelectorAll("button").forEach((b) => (b.onclick = () => modoHistorico(presets[+b.dataset.i])));
  $("desde").onchange = $("hasta").onchange = () => {
    estado.desde = $("desde").value; estado.hasta = $("hasta").value;
    if (estado.desde > estado.hasta) [estado.desde, estado.hasta] = [estado.hasta, estado.desde];
    marcarModo(estado.hasta >= sumarDias(hoyISO(), -1) ? "vivo" : "historico");
    render();
  };
  $("ver-info").onchange = renderAlertas;
  let t; window.addEventListener("resize", () => { clearTimeout(t); t = setTimeout(() => { if (estado.solapa === "linea") dibujarLinea(); }, 150); });

  // Solapas
  document.querySelectorAll(".solapas button").forEach((b) => (b.onclick = () => irA(b.dataset.tab)));
  document.querySelectorAll("[data-ir]").forEach((b) => (b.onclick = () => irA(b.dataset.ir)));
  window.addEventListener("hashchange", () => irA(location.hash.slice(1), false));

  // Informe de inteligencia (ventana)
  if (d.informe_ia?.nivel) $("btn-informe").dataset.nivel = d.informe_ia.nivel;
  $("btn-informe").onclick = abrirInforme;
  $("inf-cerrar").onclick = () => $("dlg-informe").close();
  $("dlg-informe").addEventListener("click", (ev) => { if (ev.target === $("dlg-informe")) $("dlg-informe").close(); });
  $("inf-descargar").onclick = descargarInforme;
  $("inf-imprimir").onclick = imprimirInforme;

  // Mapa: todos los actores o solo LulzSec
  estado.mapaFoco = false;
  $("mapa-foco").onclick = () => { estado.mapaFoco = true; renderMapaGrande(); };
  $("mapa-todos").onclick = () => { estado.mapaFoco = false; renderMapaGrande(); };

  estado.solapa = "resumen";
  renderResumen(); renderFuentes(); renderMetodologia(); renderIA(); renderPerfil(); renderEvaluacion(); renderSinFecha(); renderMapaGrande();
  modoVivo();
  irA(SOLAPAS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "resumen", false);
}

function irA(tab, conHash = true) {
  if (!SOLAPAS.includes(tab)) tab = "resumen";
  estado.solapa = tab;
  document.querySelectorAll(".solapas button").forEach((b) => b.setAttribute("aria-selected", b.dataset.tab === tab));
  SOLAPAS.forEach((s) => ($("panel-" + s).hidden = s !== tab));
  $("controles").hidden = !CON_PERIODO.has(tab);
  $("aviso-hist").hidden = !CON_PERIODO.has(tab) || estado.modo !== "historico" || !!(estado.datos.historico_gdelt || {}).completo;
  if (tab === "linea") dibujarLinea();
  if (conHash && location.hash !== "#" + tab) history.replaceState(null, "", "#" + tab);
  window.scrollTo({ top: 0 });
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
  $("aviso-hist").hidden = !!h.completo || !CON_PERIODO.has(estado.solapa);
  const presets = estado.datos.parametros.periodos_web || [];
  const p = preset || presets[presets.length - 1] || estado.datos.parametros.historico;
  estado.desde = p.inicio;
  estado.hasta = p.fin;
  render();
}

function render() {
  $("desde").value = estado.desde; $("hasta").value = estado.hasta;
  estado.diaSel = null; $("detalle-dia").hidden = true;
  renderSemaforo(); renderAlertas(); renderTabla();
  if (estado.solapa === "linea") dibujarLinea();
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
  const todos = eventosEnRango();
  const evs = todos.slice().reverse().slice(0, 1500);
  $("contador-eventos").textContent = `${plural(todos.length, "evento", "eventos")} · ${fechaLarga(estado.desde)} – ${fechaLarga(estado.hasta)}` +
    (todos.length > 1500 ? " · se muestran los 1.500 más recientes" : "");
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

// ---------- RESUMEN: KPI, últimos eventos y mapa ----------
const enUltimos = (e, dias, hasta = hoyISO()) => e.dia > sumarDias(hasta, -dias) && e.dia <= hasta;
function variacion(ahora, antes, subeEsMalo = true) {
  if (!antes && !ahora) return `<small class="var-igual">= 0</small>`;
  if (!antes) return `<small class="${subeEsMalo ? "var-sube" : "var-baja"}">nuevo</small>`;
  const p = Math.round(((ahora - antes) / antes) * 100);
  if (p === 0) return `<small class="var-igual">= 0 %</small>`;
  const sube = p > 0;
  return `<small class="${sube === subeEsMalo ? "var-sube" : "var-baja"}">${sube ? "▲ +" : "▼ "}${p} %</small>`;
}
function sparkline(valores, color = "var(--acento)") {
  const W = 200, H = 40, n = valores.length, max = Math.max(1, ...valores);
  const pts = valores.map((v, i) => [(i / Math.max(1, n - 1)) * W, H - 4 - (v / max) * (H - 10)]);
  const linea = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const ult = pts[pts.length - 1];
  return `<svg class="spark" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true">
    <path d="${linea}L${W},${H}L0,${H}Z" fill="${color}" opacity=".12"/>
    <path d="${linea}" fill="none" stroke="${color}" stroke-width="1.8" vector-effect="non-scaling-stroke"/>
    <circle cx="${ult[0]}" cy="${ult[1]}" r="3" fill="${color}"/></svg>`;
}
const barra = (etq, valor, total, mal = false, frac = null) =>
  `<div class="barra${mal ? " mal" : ""}"><span>${etq}</span><i style="--p:${Math.round((frac ?? (total ? valor / total : 0)) * 100)}%"></i><b>${valor}</b></div>`;

function renderResumen() {
  const d = estado.datos, hoy = d.actual.fecha;
  const a = d.actual, per = a.periodo;
  const geo = d.eventos.filter((e) => e.carril === "geo" && !esCurado(e));
  const atq = d.eventos.filter((e) => e.carril === "ataque");
  const hechos = d.eventos.filter((e) => e.origen === "hecho_clave").sort((x, y) => x.dia.localeCompare(y.dia));
  const ultHecho = hechos[hechos.length - 1];
  const atqOrden = atq.slice().sort((x, y) => x.dia.localeCompare(y.dia));
  const ultAtq = atqOrden[atqOrden.length - 1];

  // Serie diaria de noticias geopolíticas (30 días)
  const serie = [];
  for (let i = 29; i >= 0; i--) { const dia = sumarDias(hoy, -i); serie.push(geo.filter((e) => e.dia === dia).length); }
  const geo30 = geo.filter((e) => enUltimos(e, 30, hoy)).length;
  const geo30a = geo.filter((e) => enUltimos(e, 30, sumarDias(hoy, -30))).length;
  const atq30 = atq.filter((e) => enUltimos(e, 30, hoy)).length;
  const atq30a = atq.filter((e) => enUltimos(e, 30, sumarDias(hoy, -30))).length;
  const hc12 = hechos.filter((e) => enUltimos(e, 365, hoy)).length;
  const hc12a = hechos.filter((e) => enUltimos(e, 365, sumarDias(hoy, -365))).length;

  const ventana = d.parametros.ventana_vigilancia_dias;
  const transcurridos = per ? difDias(per.inicio, hoy) + 1 : 0;
  const total = per ? difDias(per.inicio, per.fin) + 1 : ventana;
  const quedan = per ? difDias(hoy, per.fin) : 0;

  const fu = (d.fuentes && d.fuentes.fuentes) || [];
  const tipoFuente = (x) => /telegram|t\.me/i.test(x.nombre + x.url) ? "Telegram" : /gdelt/i.test(x.nombre) ? "GDELT" : "RSS";
  const grupoF = (t) => { const l = fu.filter((x) => tipoFuente(x) === t); return [l.filter((x) => x.ok).length, l.length]; };
  const okF = fu.filter((x) => x.ok).length;

  const ico = (t) => `<span class="kpi-ico" aria-hidden="true">${t}</span>`;
  $("kpis").innerHTML = `
    <article class="kpi nivel-${a.nivel}">
      <div class="kpi-cab">Nivel actual ${ico("◉")}</div>
      <div class="kpi-valor"><span class="mini-semaforo" data-nivel="${a.nivel}"><span class="v"></span><span class="a"></span><span class="r"></span></span>
        <span class="nivel-txt-${a.nivel}">${NIVEL_TXT[a.nivel]}</span></div>
      <p class="kpi-nota">${per ? `Ventana abierta el ${fechaLarga(per.inicio)} · cierra el ${fechaLarga(per.fin)}` : "Sin ventana de vigilancia abierta"}</p>
      <div class="barras">${per ? barra("Día", `${transcurridos}/${total}`, 0, a.nivel === "rojo", transcurridos / total) + `<div class="kpi-nota">${quedan > 0 ? `quedan ${plural(quedan, "día", "días")}` : "último día"} · ${plural(per.ataques.length, "ataque", "ataques")} en la ventana</div>` : `<div class="kpi-nota">Se enciende con un hecho clave</div>`}</div>
    </article>
    <article class="kpi">
      <div class="kpi-cab">Noticias geopolíticas · 30 días ${ico("◎")}</div>
      <div class="kpi-valor">${geo30} ${variacion(geo30, geo30a, false)}</div>
      <p class="kpi-nota">frente a los 30 días anteriores (${geo30a})</p>
      ${sparkline(serie)}
    </article>
    <article class="kpi">
      <div class="kpi-cab">Ataques de LulzSec · 30 días ${ico("⚑")}</div>
      <div class="kpi-valor">${atq30} ${variacion(atq30, atq30a)}</div>
      <p class="kpi-nota">${plural(atq.length, "ataque registrado", "ataques registrados")} en total</p>
      <div class="barras"><div class="kpi-nota">Último: ${ultAtq ? `${fechaLarga(ultAtq.dia)}` : "—"}</div></div>
    </article>
    <article class="kpi">
      <div class="kpi-cab">Hechos clave ${ico("◆")}</div>
      <div class="kpi-valor">${hechos.length}</div>
      <p class="kpi-nota">Último: ${ultHecho ? fechaLarga(ultHecho.dia) : "—"}</p>
      <div class="barras">${barra("Últ. año", hc12, Math.max(hc12, hc12a))}${barra("Año ant.", hc12a, Math.max(hc12, hc12a))}</div>
    </article>
    <article class="kpi">
      <div class="kpi-cab">Fuentes en línea ${ico("⌁")}</div>
      <div class="kpi-valor">${okF}<span style="font-size:1rem;color:var(--texto-2)">/ ${fu.length}</span></div>
      <p class="kpi-nota">en la última revisión</p>
      <div class="barras">${["RSS", "GDELT", "Telegram"].map((t) => { const [o, n] = grupoF(t); return n ? barra(t, o, n, o < n) : ""; }).join("")}</div>
    </article>`;

  const hist = d.historico_gdelt || {};
  $("bajada").innerHTML = `Base de datos: <b>${(geo.length).toLocaleString("es-AR")}</b> noticias geopolíticas, <b>${hechos.length}</b> hechos clave y
    <b>${(d.incidentes_mapa || atq).length}</b> incidentes cargados desde ${fechaLarga(d.parametros.historico?.inicio || "2023-08-01")}.
    ${hist.completo === false ? "El histórico de GDELT sigue completándose." : ""}`;

  // Últimos eventos (los más recientes, de todos los orígenes)
  const ult = d.eventos.slice().sort((x, y) => (y.fecha || y.dia).localeCompare(x.fecha || x.dia)).slice(0, 7);
  const AV = (e) => e.origen === "hecho_clave" ? ["HC", "curado"] : e.origen === "incidente_csv" ? ["INC", "ataque"] : e.carril === "ataque" ? ["ATQ", "ataque"] : ["GEO", ""];
  $("ultimos").innerHTML = ult.map((e) => {
    const [txt, cls] = AV(e);
    const cuando = e.fecha && e.fecha.length > 10 ? haceCuanto(e.fecha) : fechaLarga(e.dia);
    return `<li><span class="avatar ${cls}">${txt}</span>
      <div><div class="t">${enlace(e.url, e.titulo)}</div>
        <div class="m"><span class="etq ${e.carril}">${e.carril === "geo" ? "geopolítico" : "ataque"}</span>
          <span>${esc(e.fuente || "")}</span><span>· ${esc(ORIGEN_TXT[e.origen] || e.origen)}</span>
          ${e.ia ? `<span class="etq" title="${esc(e.ia.justificacion)}">IA: ${esc(CAT_IA[e.ia.categoria] || e.ia.categoria)}</span>` : ""}</div></div>
      <span class="hace">${esc(cuando)}</span></li>`;
  }).join("") || `<li class="vacio">Sin eventos.</li>`;

  dibujarMapa($("mapa-mini"), { soloFoco: false, mini: true });
}

// ---------- MAPA DE ARGENTINA ----------
// Escala por tramos (no lineal): CABA concentra los organismos nacionales y aplastaría al resto.
const ESCALA = ["#10201e", "#1f6b55", "#25936f", "#2ab889", "#3be0ad"];
const TRAMOS = [[0, 0, "0"], [1, 1, "1"], [2, 3, "2–3"], [4, 9, "4–9"], [10, Infinity, "10+"]];
const CABA = "Ciudad Autónoma de Buenos Aires";
function conteoProvincias(soloFoco) {
  const inc = (estado.datos.incidentes_mapa || []).filter((x) => !soloFoco || x.en_foco);
  const c = {};
  for (const x of inc) (c[x.provincia] ||= []).push(x);
  return { inc, c };
}
function colorPara(n) {
  return ESCALA[TRAMOS.findIndex(([a, b]) => n >= a && n <= b)];
}
function dibujarMapa(cont, { soloFoco, mini, sel } = {}) {
  if (typeof MAPA_AR === "undefined") { cont.innerHTML = `<p class="vacio">Mapa no disponible.</p>`; return; }
  const { inc, c } = conteoProvincias(soloFoco);
  const M = MAPA_AR;
  const caba = M.provincias.find((p) => p.nombre === CABA);
  const p = [`<svg viewBox="-6 -6 ${M.ancho + 12} ${M.alto + 12}" role="img" aria-label="Mapa de Argentina con incidentes por provincia">`];
  for (const pr of M.provincias) {
    const n = (c[pr.nombre] || []).length;
    const nombre = pr.nombre === "Islas Malvinas" ? "Islas Malvinas (Tierra del Fuego, AeIAS)" : pr.nombre;
    p.push(`<path class="prov${sel === pr.nombre ? " sel" : ""}" data-prov="${esc(pr.nombre)}" d="${pr.d}" fill="${colorPara(n)}"><title>${esc(nombre)}: ${plural(n, "incidente", "incidentes")}</title></path>`);
  }
  // CABA es diminuta: se marca con un círculo y su número.
  if (caba) {
    const n = (c[CABA] || []).length;
    p.push(`<circle class="marca-caba" cx="${caba.cx}" cy="${caba.cy}" r="${mini ? 9 : 8}"/>`);
    if (n) p.push(`<circle cx="${caba.cx}" cy="${caba.cy}" r="5.5" fill="${colorPara(n)}"><title>CABA: ${plural(n, "incidente", "incidentes")}</title></circle>
      <text class="rotulo" x="${caba.cx + 13}" y="${caba.cy + 5}">CABA · ${n}</text>`);
  }
  // Etiquetas de cantidad sobre las provincias con incidentes (salvo CABA).
  for (const pr of M.provincias) {
    const n = (c[pr.nombre] || []).length;
    if (n && pr.nombre !== CABA) p.push(`<text class="rotulo" x="${pr.cx}" y="${pr.cy + 5}" text-anchor="middle">${n}</text>`);
  }
  p.push("</svg>");
  const inferidos = inc.filter((x) => x.provincia_inferida).length;
  cont.innerHTML = p.join("") + `<div class="mapa-leyenda"><span class="escala">${ESCALA.map((col, i) => `<span><i style="background:${col}"></i>${TRAMOS[i][2]}</span>`).join("")}</span>
    <span>· ${plural(inc.length, "incidente", "incidentes")}${soloFoco ? " de LulzSec" : " de todos los actores"}</span>
    ${inferidos ? `<span title="Organismos nacionales sin provincia en el texto: se ubican en la sede del Gobierno nacional">· ${inferidos} ubicados en CABA por ser organismos nacionales</span>` : ""}</div>`;
  cont.querySelectorAll("path.prov").forEach((el) => (el.onclick = () => {
    estado.mapaSel = el.dataset.prov;
    if (mini) irA("mapa");
    renderMapaGrande();
  }));
}
function renderMapaGrande() {
  const foco = !!estado.mapaFoco;
  $("mapa-foco").classList.toggle("activo", foco); $("mapa-foco").setAttribute("aria-pressed", foco);
  $("mapa-todos").classList.toggle("activo", !foco); $("mapa-todos").setAttribute("aria-pressed", !foco);
  dibujarMapa($("mapa-grande"), { soloFoco: foco, sel: estado.mapaSel });
  const { c } = conteoProvincias(foco);
  const filas = Object.entries(c).sort((a, b) => b[1].length - a[1].length);
  const sel = estado.mapaSel && c[estado.mapaSel] ? estado.mapaSel : null;
  const lista = sel ? c[sel] : [];
  $("mapa-lista").innerHTML = `
    <table><thead><tr><th>Provincia</th><th>Incidentes</th></tr></thead><tbody>
      ${filas.map(([prov, l]) => `<tr class="${prov === sel ? "sel" : ""}"><td><a href="#mapa" data-prov="${esc(prov)}">${esc(prov)}</a></td><td>${l.length}</td></tr>`).join("") || `<tr><td colspan="2" class="vacio">Sin incidentes.</td></tr>`}
    </tbody></table>
    ${sel ? `<h3>${esc(sel)}</h3><ul>${lista.sort((a, b) => b.dia.localeCompare(a.dia)).map((x) => `<li>${enlace(x.url, x.titulo)} <span class="fecha">— ${fechaLarga(x.dia)}${x.provincia_inferida ? " · ubicación inferida (organismo nacional)" : ""}</span></li>`).join("")}</ul>` : `<p class="metodologia">Elegí una provincia en el mapa o en la tabla para ver sus incidentes.</p>`}
    <p class="metodologia">La provincia se deduce del objetivo atacado. Los organismos nacionales (ministerios, Fuerzas Armadas, RENAPER…) se ubican en la Ciudad Autónoma de Buenos Aires, sede del Gobierno nacional. Es una aproximación visual: no entra en ningún cálculo.</p>`;
  $("mapa-lista").querySelectorAll("a[data-prov]").forEach((a) => (a.onclick = (ev) => { ev.preventDefault(); estado.mapaSel = a.dataset.prov; renderMapaGrande(); }));
}

// ---------- SOLAPA IA: reglas vs. IA ----------
function renderIA() {
  const d = estado.datos;
  const comp = d.ia && d.ia.comparacion;
  if (!d.parametros.ia_activada || !comp || !comp.clasificadas) {
    $("ia-contenido").innerHTML = `<p class="vacio">Todavía no hay noticias clasificadas por la IA.</p>`; return;
  }
  const costo = Object.entries(d.ia.costo_usd_por_mes || {});
  $("ia-contenido").innerHTML = `
    <div class="ia-kpis">
      <div><b>${comp.clasificadas}</b><span>noticias en vivo clasificadas</span></div>
      <div><b>${comp.porcentaje_acuerdo} %</b><span>de acuerdo con las reglas</span></div>
      <div><b>${comp.solo_reglas}</b><span>posibles falsos positivos de las reglas</span></div>
      <div><b>${comp.solo_ia}</b><span>posibles falsos negativos de las reglas</span></div>
    </div>
    <p class="metodologia">Claude Haiku 5.5 lee cada noticia del modo en vivo (incluidas las que las reglas descartan) y la clasifica como geopolítica, ataque o no relevante.
    La tabla muestra solo las <b>discrepancias</b> con las reglas de palabras clave, con la justificación de la IA. El semáforo no cambia con esta clasificación:
    las discrepancias son material para revisar y ajustar las reglas. Distinta categoría (geopolítico frente a ataque): ${comp.distinta_categoria}.</p>
    ${comp.discrepancias.length ? `<div class="tabla-scroll alta"><table><thead><tr><th>Fecha</th><th>Noticia</th><th>Reglas</th><th>IA</th><th>Justificación de la IA</th></tr></thead><tbody>
      ${comp.discrepancias.map((x) => `<tr><td style="white-space:nowrap">${esc(x.fecha)}</td><td>${enlace(x.url, x.titulo)}<br><small>${esc(x.fuente)}</small></td>
      <td>${CAT_IA[x.reglas] || esc(x.reglas)}</td><td>${CAT_IA[x.ia] || esc(x.ia)}<br><small>${esc(x.confianza)}</small></td><td>${esc(x.justificacion)}</td></tr>`).join("")}
    </tbody></table></div>` : ""}
    ${costo.length ? `<p class="metodologia">Costo estimado de la IA: ${costo.map(([m, u]) => `${esc(m)}: USD ${Number(u).toFixed(2)}`).join(" · ")}.</p>` : ""}`;
}

// ---------- INFORME DE INTELIGENCIA (ventana) ----------
// Cita "[3]" → enlace a la fuente 3 del informe.
function conCitas(texto, fuentes) {
  return esc(texto || "").replace(/\[(\d+)\]/g, (m, n) => {
    const f = fuentes.find((x) => x.n === Number(n));
    return f && f.url ? `<a href="${esc(f.url)}" target="_blank" rel="noopener noreferrer" title="${esc(f.titulo)}">[${n}]</a>` : m;
  });
}
function htmlInforme(inf) {
  const f = inf.fuentes || [];
  const citadas = f.filter((x) => x.citada);
  const sec = (t) => `<p class="seccion">${t}</p>`;
  return `<article class="informe">
    <div class="alerta-cab"><span class="insignia ${esc(inf.nivel)}">${NIVEL_TXT[inf.nivel] || esc(inf.nivel)}</span>
      <span class="fecha">${fechaLarga(inf.fecha)} · ${esc(inf.modelo)} · confianza analítica ${esc(inf.confianza_analitica)}</span></div>
    <h3>${esc(inf.titulo)}</h3>
    ${sec("Resumen ejecutivo")}<p class="bluf">${conCitas(inf.resumen_ejecutivo, f)}</p>
    ${sec("Contexto geopolítico")}<p>${conCitas(inf.contexto_geopolitico, f)}</p>
    ${sec("Actividad observada")}<p>${conCitas(inf.actividad_observada, f)}</p>
    ${(inf.tecnicas_mitre || []).length ? `${sec("Técnicas MITRE ATT&amp;CK")}<ul>${inf.tecnicas_mitre.map((t) =>
      `<li><b>${esc(t.id)}</b> · ${esc(t.nombre)} <small>(${t.observada ? "observada en la ventana" : "historial del actor"})</small></li>`).join("")}</ul>` : ""}
    ${sec("Evaluación")}<p>${conCitas(inf.evaluacion, f)}</p>
    <p><b>Confianza ${esc(inf.confianza_analitica)}:</b> ${esc(inf.motivo_confianza)}</p>
    ${(inf.recomendaciones || []).length ? `${sec("Recomendaciones")}<ul>${inf.recomendaciones.map((r) => `<li>${conCitas(r, f)}</li>`).join("")}</ul>` : ""}
    ${sec(`Fuentes (${citadas.length} citadas de ${f.length} provistas)`)}
    <ol>${f.map((x) => `<li value="${x.n}"${x.citada ? "" : ' class="vacio"'}>${enlace(x.url, x.titulo)} <small>· ${esc(x.fuente)} · ${esc(x.fecha)} · ${esc(x.tipo)}</small></li>`).join("")}</ol>
    <p class="pie">Informe generado automáticamente con IA a partir de las fuentes listadas. Mide coincidencia temporal, no atribución; requiere revisión del analista.
    Monitor Ciber-Geopolítico · Argentina (TFM, Máster en Cyber Threat Intelligence, KSchool). Periodo de vigilancia: ${esc(inf.periodo || "—")}.</p>
  </article>`;
}
function abrirInforme() {
  const inf = estado.datos.informe_ia;
  $("inf-descargar").disabled = $("inf-imprimir").disabled = !inf;
  $("informe-contenido").innerHTML = inf ? htmlInforme(inf)
    : `<p class="vacio">No hay un informe vigente. Sonnet redacta el informe cuando el semáforo está en amarillo o rojo; hoy el nivel es ${NIVEL_TXT[estado.datos.actual.nivel].toLowerCase()}.</p>`;
  $("dlg-informe").showModal();
  $("informe-contenido").scrollTop = 0;
}
// Documento autónomo (tema claro, listo para imprimir) para descargar o imprimir.
function documentoInforme() {
  const inf = estado.datos.informe_ia;
  const css = `body{font:15px/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111;max-width:780px;margin:32px auto;padding:0 20px}
    h1{font-size:13px;letter-spacing:.14em;color:#0b7a5c;margin:0 0 4px;text-transform:uppercase}
    h3{font-size:22px;line-height:1.3;margin:8px 0 12px}.seccion{font-size:11px;letter-spacing:.14em;color:#0b7a5c;text-transform:uppercase;margin:20px 0 2px;font-weight:700}
    .bluf{background:#eef8f4;border-left:3px solid #0b7a5c;padding:10px 14px}.insignia{font-size:11px;font-weight:800;padding:1px 9px;border-radius:99px;border:1px solid #111;text-transform:uppercase}
    .fecha{color:#555;font-size:13px}.vacio{color:#777}.pie{color:#666;font-size:12px;border-top:1px solid #ddd;padding-top:10px;margin-top:20px}a{color:#0b5fa5}small{color:#555}
    @media print{body{margin:0}a{color:#111}}`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>${esc(inf.titulo)}</title><style>${css}</style></head>
    <body><h1>Informe de inteligencia · Monitor Ciber-Geopolítico AR</h1>${htmlInforme(inf)}</body></html>`;
}
function descargarInforme() {
  const inf = estado.datos.informe_ia; if (!inf) return;
  const blob = new Blob([documentoInforme()], { type: "text/html;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `informe_inteligencia_${inf.fecha}_${inf.nivel}.html`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function imprimirInforme() {
  if (!estado.datos.informe_ia) return;
  const fr = document.createElement("iframe");
  fr.style.cssText = "position:fixed;width:0;height:0;border:0;right:0;bottom:0";
  document.body.appendChild(fr);
  fr.srcdoc = documentoInforme();
  fr.onload = () => { fr.contentWindow.focus(); fr.contentWindow.print(); setTimeout(() => fr.remove(), 1000); };
}

iniciar();
