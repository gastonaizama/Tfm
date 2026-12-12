// Genera memoria/Memoria_TFM.docx a partir de este script, bitacora.json, la configuración
// del proyecto y las capturas de memoria/capturas/.  Uso:  node memoria/generar_memoria.js
const fs = require("fs");
const path = require("path");
const {
  Document, Packer, Paragraph, TextRun, HeadingLevel, AlignmentType, Table, TableRow, TableCell,
  WidthType, ShadingType, BorderStyle, ImageRun, PageBreak, TableOfContents, Footer, Header,
  PageNumber, LevelFormat, ExternalHyperlink,
} = require("docx");

const DIR = __dirname;
const RAIZ = path.join(DIR, "..");
const bitacora = JSON.parse(fs.readFileSync(path.join(DIR, "bitacora.json"), "utf8"));
const config = JSON.parse(fs.readFileSync(path.join(RAIZ, "config", "config.json"), "utf8"));
const mapeo = JSON.parse(fs.readFileSync(path.join(RAIZ, "config", "mitre_mapeo.json"), "utf8"));
const mitre = JSON.parse(fs.readFileSync(path.join(RAIZ, "datos", "mitre_tecnicas.json"), "utf8"));
const version = bitacora.versiones[bitacora.versiones.length - 1];

// ---------------------------------------------------------------- estilos y ayudas
const FUENTE = "Calibri";
const ANCHO = 9638; // ancho útil A4 con márgenes de 2 cm (DXA)
const GRIS = "F2F1EE", AZUL = "1F4E79", BORDE = "BFBFBF";

// Texto con **negritas** y `código`
function runs(texto, base = {}) {
  const partes = texto.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return partes.map((p) => {
    if (p.startsWith("**")) return new TextRun({ ...base, text: p.slice(2, -2), bold: true });
    if (p.startsWith("`")) return new TextRun({ ...base, text: p.slice(1, -1), font: "Consolas", size: 19 });
    return new TextRun({ ...base, text: p });
  });
}
const P = (t, o = {}) => new Paragraph({ children: runs(t), spacing: { after: 120, line: 290 }, ...o });
const H1 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun(t)], pageBreakBefore: true });
const H2 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun(t)] });
const H3 = (t) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun(t)] });
const V = (t) => new Paragraph({ numbering: { reference: "vinetas", level: 0 }, children: runs(t), spacing: { after: 60 } });
const N = (t, ref = "numeros") => new Paragraph({ numbering: { reference: ref, level: 0 }, children: runs(t), spacing: { after: 60 } });
const nota = (t) => new Paragraph({
  children: runs(t), spacing: { before: 120, after: 160 }, indent: { left: 200, right: 200 },
  shading: { type: ShadingType.CLEAR, fill: "EAF1FB" },
  border: { left: { style: BorderStyle.SINGLE, size: 18, color: "2A78D6", space: 8 } },
});
const codigo = (lineas) => lineas.map((l, i) => new Paragraph({
  children: [new TextRun({ text: l || " ", font: "Consolas", size: 18 })],
  shading: { type: ShadingType.CLEAR, fill: GRIS }, spacing: { after: 0, before: i === 0 ? 80 : 0 },
  indent: { left: 200 },
}));

function tabla(encabezados, filas, anchos) {
  const total = anchos.reduce((a, b) => a + b, 0);
  const borde = { style: BorderStyle.SINGLE, size: 4, color: BORDE };
  const bordes = { top: borde, bottom: borde, left: borde, right: borde };
  const celda = (t, i, cab) => new TableCell({
    width: { size: anchos[i], type: WidthType.DXA }, borders: bordes,
    shading: cab ? { type: ShadingType.CLEAR, fill: AZUL } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: String(t).split("\n").map((linea) => new Paragraph({
      children: runs(linea, cab ? { bold: true, color: "FFFFFF", size: 19 } : { size: 19 }), spacing: { after: 20 },
    })),
  });
  return new Table({
    width: { size: total, type: WidthType.DXA }, columnWidths: anchos,
    rows: [
      new TableRow({ tableHeader: true, children: encabezados.map((h, i) => celda(h, i, true)) }),
      ...filas.map((f) => new TableRow({ children: f.map((c, i) => celda(c, i, false)) })),
    ],
  });
}
// Título que no aparece en el índice
const titulo = (t, salto = false) => new Paragraph({ pageBreakBefore: salto, spacing: { before: 240, after: 200 },
  children: [new TextRun({ text: t, bold: true, size: 34, color: AZUL })] });
const espacio = () => new Paragraph({ children: [], spacing: { after: 120 } });

// Imágenes con epígrafe numerado
let nFigura = 0;
function dimensionesPNG(buf) { return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; }
function figura(archivo, epigrafe, anchoPx = 600) {
  const buf = fs.readFileSync(path.join(DIR, "capturas", archivo));
  const { w, h } = dimensionesPNG(buf);
  const ancho = Math.min(anchoPx, 620);
  let alto = Math.round((h / w) * ancho);
  const maxAlto = 820;
  const escala = alto > maxAlto ? maxAlto / alto : 1;
  nFigura += 1;
  return [
    new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { before: 120, after: 60 }, keepNext: true,
      children: [new ImageRun({ type: "png", data: buf, transformation: { width: Math.round(ancho * escala), height: Math.round(alto * escala) },
        altText: { title: `Figura ${nFigura}`, description: epigrafe, name: archivo } })],
    }),
    new Paragraph({
      alignment: AlignmentType.CENTER, spacing: { after: 200 },
      children: [new TextRun({ text: `Figura ${nFigura}. `, bold: true, size: 18, color: "52514E" }),
        new TextRun({ text: epigrafe, italics: true, size: 18, color: "52514E" })],
    }),
  ];
}

// ---------------------------------------------------------------- contenido
const contenido = [];
const add = (...x) => contenido.push(...x.flat());

// Portada
add(
  new Paragraph({ children: [], spacing: { before: 2200 } }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "MÁSTER EN CYBER THREAT INTELLIGENCE · KSCHOOL", size: 22, color: "52514E", bold: true })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 400, after: 200 }, children: [new TextRun({ text: "Memoria de trabajo del TFM", size: 30, color: "52514E" })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Monitor Ciber-Geopolítico · Argentina", size: 52, bold: true, color: AZUL })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200, after: 600 }, children: [new TextRun({ text: "Plataforma de alerta temprana que relaciona hechos geopolíticos con ciberataques hacktivistas contra Argentina", size: 26, italics: true })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Caso de estudio: hacktivismo pro-Palestina tras el acercamiento de Argentina a Israel (agosto 2023 – julio 2024)", size: 22 })] }),
  new Paragraph({ children: [], spacing: { before: 1600 } }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Autor: [completar nombre y apellido]", size: 22 })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, children: [new TextRun({ text: "Repositorio: github.com/gastonaizama/Tfm  ·  Web: gastonaizama.github.io/Tfm", size: 20, color: "52514E" })] }),
  new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 200 }, children: [new TextRun({ text: `Versión ${version.version} · ${version.fecha}`, size: 20, color: "52514E" })] }),
  new Paragraph({ children: [new PageBreak()] }),
);

// Control de versiones e índice
add(
  titulo("Control de versiones"),
  P("Esta memoria se genera automáticamente desde el repositorio del proyecto (`memoria/generar_memoria.js`) y se actualiza con cada avance. La bitácora completa está en el Anexo A."),
  tabla(["Versión", "Fecha", "Cambios"], bitacora.versiones.map((v) => [v.version, v.fecha, v.cambios]), [1100, 1400, 7138]),
  espacio(),
  nota("**Cómo actualizar el índice en Word:** al abrir el documento, si Word pregunta si desea actualizar los campos, responda «Sí». También puede hacer clic derecho sobre el índice y elegir «Actualizar campos»."),
  titulo("Índice", true),
  new TableOfContents("Índice", { hyperlink: true, headingStyleRange: "1-2" }),
);

// 1. Introducción
add(
  H1("1. Introducción"),
  H2("1.1. Contexto"),
  P("A partir de 2023, el gobierno argentino profundizó su alineamiento con Israel: el presidente electo anunció su intención de trasladar la embajada a Jerusalén, viajó a Israel en febrero de 2024 y, en paralelo, la justicia argentina atribuyó a Irán la responsabilidad por el atentado a la AMIA. En ese mismo período, distintos grupos hacktivistas pro-Palestina reivindicaron ataques contra sitios y organismos argentinos."),
  P("La hipótesis de trabajo es que **los hechos geopolíticos funcionan como detonantes**: tras ellos, durante algunos días, aumenta la probabilidad de ataques hacktivistas contra objetivos argentinos. Si esto es así, monitorear la agenda geopolítica permite emitir **alertas tempranas** antes de que los ataques ocurran."),
  H2("1.2. Objetivos"),
  N("Construir una plataforma web, pública y gratuita, que monitoree de forma automática noticias y feeds de ciberseguridad y geopolítica."),
  N("Detectar hechos geopolíticos detonantes y ataques contra objetivos argentinos mediante reglas de palabras clave (Fase 1)."),
  N("Emitir un semáforo de riesgo (verde, amarillo, rojo) con una ventana de vigilancia configurable."),
  N("Reconstruir el período de estudio (agosto 2023 – julio 2024) en un modo histórico para evaluar la hipótesis."),
  N("Clasificar los ataques según la matriz MITRE ATT&CK."),
  N("Dejar preparada la integración con inteligencia artificial (Fase 2: Claude Haiku 5.5 para clasificar y Claude Sonnet 5.5 para redactar informes)."),
  H2("1.3. Alcance de esta memoria"),
  P("Este documento registra **todo el trabajo realizado**: requisitos, decisiones, desarrollo, problemas encontrados y cómo se resolvieron, pruebas y estado actual. Está pensado como base para redactar la memoria final del TFM y como evidencia del proceso."),
);

// 2. Metodología
add(
  H1("2. Metodología de trabajo"),
  H2("2.1. Enfoque"),
  P("El proyecto se desarrolló con un enfoque **iterativo y verificable**: cada componente se construyó, se probó con datos reales en el mismo entorno donde funciona la plataforma (GitHub Actions) y se ajustó según los resultados medidos."),
  H2("2.2. Desarrollo asistido por inteligencia artificial"),
  P("El autor no tiene formación previa en programación. El desarrollo se realizó con **Claude Code** (asistente de programación de Anthropic) ejecutándose en un entorno en la nube, de modo que **no fue necesario instalar nada** en la computadora del autor. La división de roles fue la siguiente:"),
  tabla(["Rol", "Responsabilidades"], [
    ["Autor (analista)", "Definir requisitos y caso de estudio; aprobar el plan; tomar decisiones; configurar GitHub (permisos, Pages, rama principal); revisar y aprobar cambios (Pull Requests); investigar y cargar incidentes y hechos clave."],
    ["Asistente (Claude Code)", "Proponer el plan; escribir el código, las pruebas y la documentación; ejecutar verificaciones en GitHub Actions; diagnosticar problemas; explicar cada paso en lenguaje simple."],
  ], [2400, 7238]),
  espacio(),
  P("Toda acción con efectos externos (crear ramas, abrir Pull Requests, cambiar configuraciones) se realizó **con autorización explícita del autor**."),
  H2("2.3. Herramientas"),
  tabla(["Herramienta", "Uso en el proyecto"], [
    ["GitHub (repositorio público)", "Código, datos, documentación e historial de cambios. Forma parte del portfolio del autor."],
    ["GitHub Actions", "Ejecuta automáticamente la recolección y el análisis (cada 6 horas) y la descarga del histórico (cada hora)."],
    ["GitHub Pages", "Publica la página web: https://gastonaizama.github.io/Tfm/"],
    ["Python 3.12", "Lenguaje del programa de monitoreo (librerías: requests y feedparser)."],
    ["HTML, CSS y JavaScript", "Página web sin librerías externas."],
    ["Claude Code", "Asistente de desarrollo (ver 2.2)."],
  ], [2800, 6838]),
);

// 3. Requisitos
add(
  H1("3. Requisitos de la plataforma"),
  P("Los requisitos fueron definidos por el autor al inicio del proyecto:"),
  tabla(["Área", "Requisito"], [
    ["Tecnología", "Repositorio público en GitHub; GitHub Actions cada 6 horas; publicación con GitHub Pages; sin instalaciones locales."],
    ["Fuentes", "GDELT (API de documentos, con historial); RSS de The Record, BleepingComputer, The Hacker News, WeLiveSecurity (ESET), Infobae y La Nación; MITRE ATT&CK."],
    ["Palabras clave geopolíticas", "Argentina junto con Israel, Palestina, Hamás, Irán, embajada, AMIA, ONU."],
    ["Palabras clave cibernéticas", "hackeo, filtración de datos, ataque a sitio web, sitio caído, hacktivistas, gob.ar, Cyber Dragonz, LulzSec Muslims, REM."],
    ["Semáforo", "Verde: sin detonantes. Amarillo: hecho detonante, ventana de 7 días (configurable). Rojo: ataques contra objetivos argentinos dentro de la ventana. (Desde el 30/10/2026: ventana de 21 días, detonantes curados y foco en LulzSec; ver capítulo 7.)"],
    ["Pantalla", "Una sola página: semáforo arriba, línea de tiempo con dos carriles en el centro, lista de alertas abajo, selector de fechas (vivo / histórico)."],
    ["Modo histórico", "Agosto 2023 – julio 2024 con GDELT + archivo de incidentes cargados a mano."],
    ["Fases", "Fase 1 sin IA (reglas). Fase 2: Claude Haiku 5.5 clasifica y Claude Sonnet 5.5 redacta un informe solo con alerta; API key como secreto de GitHub."],
    ["Documentación", "README en español (anexo del TFM) y registro de decisiones técnicas."],
  ], [2600, 7038]),
);

// 4. Arquitectura
add(
  H1("4. Arquitectura"),
  P("La plataforma no usa servidores ni bases de datos propias. Todo funciona sobre servicios gratuitos de GitHub:"),
  ...figura("arquitectura.png", "Arquitectura general de la plataforma en la Fase 1."),
  N("**Recolección:** se leen los feeds RSS y se consulta GDELT. Las noticias potencialmente relevantes se acumulan en un archivo propio (`datos/noticias_vivo.json`), porque los feeds RSS no guardan noticias antiguas.", "numeros2"),
  N("**Clasificación:** cada noticia se analiza con reglas de palabras clave y se le asignan técnicas MITRE ATT&CK.", "numeros2"),
  N("**Semáforo:** se calculan los días detonantes, las ventanas de vigilancia, el nivel de cada día y las alertas.", "numeros2"),
  N("**Resultados:** todo se guarda en `web/datos.json` y se registra en el repositorio (historial versionado).", "numeros2"),
  N("**Publicación:** GitHub Pages muestra la página, que lee ese archivo.", "numeros2"),
  H2("4.1. Organización del repositorio"),
  ...codigo([
    "Tfm/",
    "├── config/config.json          palabras clave, fuentes, umbrales, ventana",
    "├── config/mitre_mapeo.json     reglas palabra → técnica MITRE ATT&CK",
    "├── datos/                      incidentes y hechos clave (CSV), histórico GDELT,",
    "│                               noticias acumuladas, diagnóstico de fuentes",
    "├── monitor/                    programa en Python (fuentes, clasificador,",
    "│                               semáforo, histórico, MITRE, ia/ para la Fase 2)",
    "├── web/                        página (index.html, app.js, estilo.css, datos.json)",
    "├── tests/                      pruebas automáticas de las reglas",
    "├── docs/decisiones_tecnicas.md decisiones de diseño justificadas",
    "├── memoria/                    esta memoria (generador, bitácora, capturas)",
    "└── .github/workflows/          actualizar.yml · historico.yml · verificar.yml",
  ]),
);

// 5. Fuentes
add(
  H1("5. Fuentes de datos"),
  H2("5.1. Validación de las fuentes"),
  P("Las fuentes se probaron el 12/10/2026 **desde los servidores de GitHub Actions**, que es donde la plataforma funciona. Resultado:"),
  tabla(["Fuente", "Tipo", "Resultado de la prueba"], [
    ["The Record", "Ciberseguridad (EN)", "Funciona (5 ítems por lectura)"],
    ["BleepingComputer", "Ciberseguridad (EN)", "Funciona (15 ítems)"],
    ["The Hacker News", "Ciberseguridad (EN)", "Funciona (50 ítems)"],
    ["WeLiveSecurity (ESET)", "Ciberseguridad (ES)", "Funciona con /es/rss/feed/ (100 ítems). La URL /es/feed/ da error 404."],
    ["Infobae", "Medio argentino", "Funciona con /arc/outboundfeeds/rss/ (100 ítems). La URL /feeds/rss/ da error 404."],
    ["La Nación", "Medio argentino", "Funciona (88–89 ítems)"],
    ["GDELT DOC 2.0 API", "Noticias mundiales", "Funciona y tiene historial 2023–2024, pero con límite de uso estricto (HTTP 429 frecuentes)."],
    ["MITRE ATT&CK (STIX)", "Catálogo de técnicas", "Funciona (descarga oficial desde github.com/mitre/cti)."],
    ["Telegram: LulzSec Muslims y LulzSec Black", "Canales públicos de los grupos (reclamos)", "Agregados el 30/10/2026 (decisión D34); se leen desde la vista web pública, sin cuenta."],
  ], [2300, 2000, 5338]),
  espacio(),
  P("Ninguna fuente tuvo que descartarse. Las direcciones que fallaron se reemplazaron por las alternativas que sí funcionan."),
  H2("5.2. GDELT: el principal desafío técnico"),
  P("GDELT admite aproximadamente una consulta cada 5 segundos por dirección IP. Como los servidores de GitHub son compartidos con muchos otros usuarios, en la práctica se midió **una consulta exitosa cada 20 segundos a 3,5 minutos**, con muchos rechazos (HTTP 429). Además, las consultas geopolíticas alcanzaban el máximo de 250 artículos incluso en tramos de 3 días."),
  P("Para resolverlo se rediseñó la descarga del histórico:"),
  V("Una sola consulta geopolítica y una sola consulta ciber (español e inglés combinados)."),
  V("Artículos ordenados por **relevancia**, para que, si se llega al máximo de 250, se conserven los más pertinentes."),
  V("Tramos de **2 días** para la consulta geopolítica y de **30 días** para la ciber: 196 consultas en total."),
  V("**Descarga por partes y reanudable:** cada ejecución trabaja como máximo 40 minutos, guarda el progreso y se detiene antes si GDELT rechaza 3 consultas seguidas. Un workflow dedicado la repite cada hora hasta completarla."),
  P("Un diagnóstico posterior confirmó que, para el monitoreo **en vivo**, los feeds RSS son la fuente principal y GDELT es complementario. GDELT aporta su mayor valor en el **análisis histórico**."),
  H2("5.3. Canales de Telegram de los grupos"),
  P("Como el hacktivismo se anuncia sobre todo en Telegram, el autor identificó tres espacios: los canales públicos de **LulzSec Muslims** y **LulzSec Black**, y un grupo privado. Se eligió monitorear solo los **canales públicos**, leyendo su vista web (t.me/s/<canal>), la misma que ve cualquier persona sin iniciar sesión. El grupo privado quedó fuera porque exigiría entrar con una cuenta y publicar en un repositorio público contenido de un espacio cerrado (decisión D34)."),
  V("Un mensaje cuenta como **ataque reclamado** si menciona a Argentina, un dominio .ar o la bandera argentina, y además tiene una señal de ataque (por ejemplo \"down\", un enlace a check-host o un término cibernético)."),
  V("Es la palabra del propio grupo: se muestra como **reclamo sin verificar** y forma un grupo aparte en la evaluación. Para usarlo como incidente debe pasar por la verificación del autor."),
  V("Solo se guarda el texto recortado y el enlace al mensaje; nunca archivos ni enlaces de descarga."),
  H2("5.4. Archivos de carga manual"),
  P("Dado que los grupos hacktivistas anuncian sus ataques mayormente en Telegram o X (fuera del alcance de la Fase 1), se crearon dos archivos CSV editables desde GitHub:"),
  V("`datos/hechos_clave.csv`: 8 hechos geopolíticos de referencia (7 de octubre de 2023, balotaje, asunción presidencial, visita a Israel y anuncio sobre la embajada, fallo AMIA, ataque iraní a Israel, declaración de Hamás como organización terrorista, 30.º aniversario de la AMIA). Están marcados como **no verificados** hasta que el autor confirme fechas y fuentes."),
  V("`datos/incidentes_historicos.csv`: ataques conocidos. Se entregó solo con una fila de ejemplo (que se ignora); **no se inventaron incidentes**. Su carga es la próxima tarea del autor."),
  tabla(["Columna", "Contenido"], [
    ["id, fecha", "Identificador único y fecha del ataque (AAAA-MM-DD)"],
    ["grupo, objetivo, dominio_objetivo, sector", "Quién atacó, a quién, qué sitio y de qué sector"],
    ["tipo_ataque, tecnicas_mitre", "defacement / ddos / filtracion / otro y técnicas ATT&CK"],
    ["descripcion, motivacion_declarada", "Resumen y motivación reivindicada por el grupo"],
    ["fuente_nombre, fuente_url", "Origen del dato"],
    ["confianza, verificado", "Alta/media/baja y si fue verificado (práctica estándar de CTI)"],
  ], [3600, 6038]),
);

// 5.4 Búsqueda inicial de incidentes
add(
  H2("5.5. Búsqueda inicial de incidentes (pendiente de validación)"),
  P("El 13/10/2026 se realizó una búsqueda inicial en fuentes abiertas para identificar ataques del período de estudio. Se consultaron medios argentinos, sitios especializados en inteligencia de amenazas e informes de empresas de seguridad (Radware, Check Point, Group-IB, entre otros). Los resultados son **candidatos**: ninguno se cargó en el archivo de incidentes hasta que el autor los valide."),
  tabla(["Fecha", "Grupo", "Objetivo / tipo", "Fuentes encontradas", "Observaciones"], [
    ["Agosto 2023 (día sin precisar)", "Cyber Dragonz", "Biblioteca del Congreso de la Nación · defacement", "C5N, que cita a mefiltraron.com", "Señalado como el primer ataque al país vinculado al conflicto Israel–Palestina. Fuente secundaria: falta la fecha exacta."],
    ["≈ 22 feb 2024", "LulzSec Muslims", "Fuerzas Armadas / Ejército Argentino · filtración de datos (reivindicada)", "Zona Militar (22/02/2024), CyberShafarat, C5N, AGC News", "Reivindicación del grupo, sin confirmación oficial. Motivación declarada: apoyo de Milei a Israel. Ocurre 16 días después de la visita a Israel."],
    ["2024 (fecha a confirmar)", "REM", "Cuentas de la AMIA y credenciales de milei.com.ar · filtración", "C5N, que cita un aviso de Birmingham Cyber Arms", "Mensaje hostil a Milei por su vínculo con Israel. Falta la fecha."],
    ["≈ 5 ago 2024 (fuera del período)", "LulzSec Muslims", "Medio de noticias y Ministerio de Salud", "Publicación de Daily Dark Web en X", "Reivindicación «en apoyo a Palestina». Posterior al aniversario de la AMIA."],
    ["Ago 2024 (fuera del período)", "LulzSec Muslims", "Servidor de la Fuerza Aérea Argentina", "Daily Dark Web", "Reivindicación, motivación declarada: Gaza."],
  ], [1500, 1400, 2200, 2100, 2438]),
  espacio(),
  P("**Descartados por no corresponder al caso:** el hackeo de argentina.gob.ar y Mi Argentina (diciembre de 2024, sin motivación pro-Palestina), los ataques del individuo «gov.eth» (2024–2025) y el ataque de Chronus Team (2026)."),
  P("**Observaciones metodológicas:**"),
  V("La cobertura en prensa es escasa: la mayoría de los datos proviene de **reivindicaciones** de los propios grupos difundidas por sitios de monitoreo de la dark web. Por eso son importantes las columnas `confianza` y `verificado`."),
  V("El ataque de LulzSec Muslims de febrero de 2024 queda **16 días** después del hecho detonante: con la ventana de 7 días aparecería como alerta informativa, y con una ventana de 14 o 21 días, como roja. Esto refuerza la necesidad del análisis de sensibilidad de la ventana."),
  V("Varias reivindicaciones se concentran en agosto de 2024, justo después del cierre del período. Conviene evaluar si se extiende el período del caso de estudio."),
);

// 6. Clasificación
const geo = Object.entries(config.palabras_clave.geopoliticas);
const porPeso = (w) => geo.filter(([, p]) => p === w).map(([t]) => t).join(", ");
add(
  H1("6. Clasificación por reglas (Fase 1)"),
  H2("6.1. Noticias geopolíticas"),
  P(`Una noticia es **geopolítica relevante** si menciona a Argentina y la suma de los pesos de sus términos geopolíticos alcanza el umbral (**${config.semaforo.umbral_puntaje_detonante} puntos**). Los términos se buscan sin tildes, sin distinguir mayúsculas y como palabras completas.`),
  tabla(["Peso", "Términos (español e inglés)"], [
    ["2 puntos", porPeso(2)],
    ["1 punto", porPeso(1)],
  ], [1400, 8238]),
  espacio(),
  P("Ejemplos: «Argentina e Israel firman un acuerdo comercial» suma 1 punto y **no** se considera relevante. «Milei anunció que trasladará la embajada argentina a Jerusalén» suma 2 (embajada + Jerusalén) y **sí** se considera relevante."),
  H2("6.2. Noticias de ataque"),
  P("Una noticia es de **ataque** si contiene al menos un término cibernético **y** menciona a Argentina (o un dominio `.gob.ar`). Entre los términos están: hackeo, hackers, ciberataque, filtración de datos, defacement, sitio caído, DDoS, hacktivistas, ransomware, gob.ar y los nombres de los grupos (Cyber Dragonz, LulzSec Muslims, REM, Ripper Sec, Anonymous Sudan, Mysterious Team, Team Insane PK)."),
  V("La sigla **REM** solo cuenta si aparece en MAYÚSCULAS, para evitar falsos positivos (por ejemplo, la «fase REM» del sueño)."),
  V("Se descartaron términos demasiado genéricos como «filtración» a secas, que en la prensa argentina se usa mucho para filtraciones políticas."),
  V("Para los **mensajes de los canales de Telegram de los grupos** rige una regla propia: alcanza con que mencionen a Argentina, un dominio .ar o la bandera y tengan una señal de reclamo (como «down», «leak» o un enlace a check-host), porque el canal ya es el contexto cibernético (sección 5.3)."),
  H2("6.3. Mapeo a MITRE ATT&CK"),
  P("A cada noticia de ataque se le asignan técnicas de la matriz Enterprise ATT&CK según las expresiones que contiene. Los nombres oficiales se descargan de MITRE en cada ejecución."),
  tabla(["Categoría", "Técnicas asignadas"], mapeo.reglas.map((r) => [r.categoria,
    r.tecnicas.map((t) => `${t}${mitre[t] ? " · " + mitre[t].nombre : ""}`).join("\n")]), [3600, 6038]),
);

// 7. Semáforo
const S = config.semaforo;
add(
  H1("7. El semáforo de alertas"),
  H2("7.1. Reglas"),
  N(`**Día detonante (modo «${S.modo_detonantes}»):** solo abren ventana los **hechos clave** de \`datos/hechos_clave.csv\`, revisados por el analista. Las noticias geopolíticas que antes abrían ventana por sí solas (al menos ${S.min_fuentes_distintas_por_dia} fuentes distintas el mismo día) ahora se proponen como **candidatos**: una fila por día en \`datos/candidatos_hechos_clave.csv\`, con la noticia de mayor puntaje y la cantidad de noticias y fuentes. El autor las revisa y, si corresponde, las pasa a mano a los hechos clave (decisión D35).`, "numeros3"),
  N(`**Ventana de vigilancia:** cada día detonante abre una ventana de **${S.ventana_vigilancia_dias} días**. Si aparece otro detonante con la ventana abierta, la ventana se extiende.`, "numeros3"),
  N("**Amarillo:** el día está dentro de una ventana y todavía no hubo ataques.", "numeros3"),
  N("**Rojo:** dentro de la ventana apareció al menos un ataque contra objetivos argentinos. El nivel se mantiene en rojo hasta que la ventana se cierra.", "numeros3"),
  N("**Verde:** el día no está dentro de ninguna ventana.", "numeros3"),
  N("**Alerta informativa:** un ataque fuera de toda ventana no cambia el semáforo, pero se informa, porque sirve para evaluar el modelo (posibles detonantes no detectados).", "numeros3"),
  N("**Alcance:** desde el 30/10/2026 la plataforma se centra en **LulzSec**. En la línea de tiempo, el semáforo y las alertas solo cuentan los ataques de este actor (incidentes que lo nombran, reclamos de sus canales de Telegram y noticias que lo mencionan). Los ataques de otros actores no se muestran, pero se conservan como **grupo de comparación** de la evaluación (decisión D36).", "numeros3"),
  P("**Por qué se pasó a detonantes curados.** Con la regla automática, al avanzar la descarga de GDELT, casi cualquier noticia que mencionara a Argentina junto con AMIA o Irán abría una ventana: las ventanas se encadenaban y llegaron a cubrir más de la mitad de los días, con lo que una alerta dejaba de informar algo (la razón de los hacktivistas quedó cerca de 1, es decir, del azar). Con los hechos clave curados, la cobertura baja a menos de un cuarto de los días (sección 15.5)."),
  P("**Consecuencia para el monitoreo en vivo:** el semáforo ya no se enciende solo con las noticias; se pone en amarillo cuando el analista carga un hecho clave. La lista de candidatos funciona como bandeja de entrada de la alerta temprana."),
  P("**Primer resultado en vivo (12/10 – 28/11/2026):** durante las primeras siete semanas de monitoreo el semáforo se mantuvo siempre en **verde**, porque la última ventana de un hecho clave había cerrado el 10/05/2026. En ese período la plataforma propuso 3 candidatos. El 28/11/2026 el autor confirmó el del 12/11 y lo cargó como **HC-017**, con la fecha real del anuncio (11/11/2026): Irán declaró organizaciones terroristas a la Armada y la Fuerza Aérea argentinas, en represalia por la designación de la Guardia Revolucionaria. Con ese hecho se abre la primera ventana de vigilancia del período en vivo y el semáforo pasa a **amarillo**. El caso ilustra el equilibrio del modo curado: evita falsas alarmas, pero la alerta temprana depende de que el analista revise la bandeja de candidatos a tiempo."),
  H2("7.2. Ejemplo"),
  tabla(["Fecha", "Qué ocurre", "Nivel"], [
    ["6 feb 2024", "Visita de Milei a Israel y anuncio sobre la embajada (hecho clave)", "Amarillo — ventana de 21 días, hasta el 27 feb"],
    ["7–21 feb", "Sin ataques de LulzSec registrados", "Amarillo"],
    ["22 feb", "LulzSec Muslims reivindica un ataque a las Fuerzas Armadas (INC-002, verificado D3)", "Rojo"],
    ["23–27 feb", "Ventana todavía abierta", "Rojo"],
    ["28 feb", "La ventana se cierra", "Verde"],
  ], [1600, 5238, 2800]),
  espacio(),
  P("Este comportamiento está cubierto por las pruebas automáticas del proyecto (ver capítulo 10)."),
  H2("7.3. Parámetros configurables"),
  tabla(["Parámetro (config.json)", "Valor actual", "Qué controla"], [
    ["modo_detonantes", String(S.modo_detonantes), "«curado»: solo hechos clave abren ventana; «automatico»: también las noticias de varias fuentes"],
    ["ventana_vigilancia_dias", String(S.ventana_vigilancia_dias), "Duración de la ventana de vigilancia (antes 7; 21 desde el 30/10/2026)"],
    ["umbral_puntaje_detonante", String(S.umbral_puntaje_detonante), "Puntaje mínimo para que una noticia sea geopolítica relevante"],
    ["min_fuentes_distintas_por_dia", String(S.min_fuentes_distintas_por_dia), "Corroboración: fuentes distintas para proponer un día como candidato (o detonante en modo automático)"],
    ["dias_modo_vivo", String(S.dias_modo_vivo), "Días que muestra el modo en vivo"],
  ], [3200, 1400, 5038]),
);

// 8. Web
add(
  H1("8. La página web"),
  P("Hasta el 28/11/2026 la página tenía una sola pantalla, como se pidió en los requisitos iniciales. Ese día el autor pidió un rediseño (sección 8.2): un tablero oscuro organizado en **solapas**, con lo más importante en la pantalla principal, un **mapa de la República Argentina** y el informe de inteligencia en una **ventana aparte**. Funciona en computadora y en celular y no depende de librerías externas. Las secciones 8.1 y siguientes describen los componentes, que se conservan dentro de las solapas."),
  ...figura("web_vivo.png", "Modo en vivo (últimos 30 días): semáforo, línea de tiempo y alertas. Datos reales de la primera revisión, 12/10/2026."),
  H2("8.1. Componentes (primera versión)"),
  V("**Semáforo:** nivel actual (o el nivel en la fecha final del rango, en modo histórico) y resumen del período: cantidad de hechos, ataques, días en amarillo y en rojo, y nivel máximo."),
  V("**Perfil del actor:** ficha de LulzSec Muslims (desde el 31/10/2026) con quién es, motivación declarada, objetivos en Argentina y técnicas MITRE ATT&CK. Incluye el historial de ataques contra Argentina, generado desde los incidentes cargados, con el hecho clave previo y los días transcurridos; el resultado de la evaluación con la ventana del semáforo; y las limitaciones y el método de recolección."),
  ...figura("web_perfil_actor.png", "Sección «Perfil del actor» (31/10/2026): 3 de los 4 ataques de LulzSec Muslims ocurrieron dentro de los 21 días posteriores a un hecho clave."),
  V("**Línea de tiempo:** carril superior con hechos geopolíticos (barras por día) y carril inferior con ataques. Los rombos marcan datos cargados a mano; las bandas sombreadas son las ventanas de vigilancia; la franja central muestra el nivel de cada día. Al pasar el mouse por un día se ve un resumen, y con un clic se ven todas sus noticias."),
  V("**Alertas:** lista con nivel, fechas, noticias relacionadas, grupos detectados y técnicas MITRE, con enlaces a la fuente y a ATT&CK. Un interruptor muestra u oculta las alertas informativas."),
  V("**Selector de fechas:** permite pasar del modo en vivo al histórico; dos botones cargan el caso de estudio (ago 2023 – jul 2024) y el período completo (ago 2023 – hoy)."),
  V("**Evaluación del modelo:** tabla por tipo de actor y tamaño de ventana (capítulo 15)."),
  V("**Tabla de eventos** (accesible) y **estado de las fuentes y metodología**."),
  ...figura("web_historico.png", "Modo histórico del caso de estudio con los 8 hechos clave. Todavía sin ataques cargados: 6 alertas amarillas y ninguna roja.", 520),
  ...figura("web_alertas_info.png", "Alerta informativa real detectada automáticamente: el ciberataque a la Asociación del Fútbol Argentino (fuente: WeLiveSecurity)."),
  ...figura("web_fuentes.png", "Diagnóstico de fuentes de la última revisión y explicación de la metodología, visibles en la propia página."),
  ...figura("web_movil.png", "Vista en celular.", 260),
  H2("8.2. Rediseño: tablero con solapas (28/11/2026)"),
  P("A pedido del autor, tomando como referencia el estilo de los tableros de monitoreo de amenazas, la página se reorganizó para que la pantalla principal muestre solo lo esencial y el resto quede en solapas que el usuario elige."),
  V("**Cabecera fija:** nombre del monitor, indicador «en vivo» con el tiempo desde la última revisión y el botón **«Informe de inteligencia»**, que se resalta en amarillo o rojo según el nivel del informe vigente."),
  V("**Solapas:** Resumen, Línea de tiempo, Alertas, Actor: LulzSec, Mapa, Evaluación, Reglas vs. IA, Eventos, y Fuentes y método. Cada solapa tiene su propia dirección (por ejemplo `#mapa`), así que se puede compartir un enlace directo. El selector de fechas aparece solo en las solapas que lo usan (línea de tiempo, alertas y eventos)."),
  V("**Resumen (pantalla principal):** cinco indicadores (nivel actual con el avance de la ventana de vigilancia; noticias geopolíticas de los últimos 30 días con su variación y una minigráfica diaria; ataques de LulzSec en 30 días; hechos clave del último año frente al anterior; fuentes en línea por tipo), los últimos eventos con la opinión de la IA, y el mapa."),
  V("**Mapa de la República Argentina:** incidentes cargados por provincia, con la opción de ver solo LulzSec o todos los actores; al elegir una provincia se listan sus incidentes. El contorno proviene de Natural Earth (dominio público), simplificado e incluido en la propia página, e incluye las Islas Malvinas. La provincia se deduce del objetivo atacado (`monitor/provincias.py`); los organismos nacionales se ubican en la Ciudad Autónoma de Buenos Aires, sede del Gobierno nacional. Es una aproximación visual y no entra en ningún cálculo (decisión D38). La escala de colores es por tramos (0, 1, 2–3, 4–9, 10 o más) para que CABA, que concentra los organismos nacionales, no oculte al resto."),
  V("**Ventana del informe de inteligencia:** muestra el informe completo de Sonnet, con secciones, citas enlazadas y la lista de fuentes. Permite **descargarlo** como archivo HTML autónomo (tema claro, listo para imprimir) o **imprimirlo / guardarlo como PDF** desde el navegador."),
  ...figura("web_resumen.png", "Pantalla principal rediseñada (28/11/2026): indicadores, últimos eventos y mapa de incidentes por provincia, con el semáforo en amarillo."),
  ...figura("web_mapa.png", "Solapa «Mapa»: incidentes por provincia de todos los actores, con su tabla. 14 de los 19 incidentes con fecha corresponden a organismos nacionales y se ubican en CABA."),
  ...figura("web_informe_ventana.png", "Ventana del informe de inteligencia, con los botones para descargarlo o imprimirlo."),
);

// 9. Automatización y puesta en marcha
add(
  H1("9. Automatización y puesta en marcha"),
  H2("9.1. Workflows de GitHub Actions"),
  tabla(["Workflow", "Cuándo se ejecuta", "Qué hace"], [
    ["Actualizar monitor (actualizar.yml)", "Cada 6 horas (00:17, 06:17, 12:17, 18:17 UTC), manualmente o al cambiar la configuración o los CSV", "Ejecuta las pruebas, recolecta, clasifica, calcula el semáforo, guarda los datos y publica la web."],
    ["Completar histórico (historico.yml)", "Cada hora, hasta completar el histórico", "Descarga por partes el histórico de GDELT; cuando está completo, termina en segundos."],
    ["Verificar cambios (verificar.yml)", "En cada cambio de la rama de desarrollo y en los Pull Requests", "Prueba los cambios con datos reales sin modificar la plataforma publicada."],
  ], [2700, 3000, 3938]),
  H2("9.2. Configuración realizada por el autor"),
  P("La puesta en marcha requirió cinco acciones del autor en la web de GitHub, guiadas paso a paso:"),
  N("Autorizar a la aplicación de Claude a escribir en el repositorio (resolvió el error 403).", "numeros4"),
  N("Activar GitHub Pages con el origen «GitHub Actions».", "numeros4"),
  N("Dar permisos de lectura y escritura a los workflows.", "numeros4"),
  N("Marcar la rama `main` como rama principal.", "numeros4"),
  N("Autorizar a `main` a publicar en el entorno `github-pages`.", "numeros4"),
  ...figura("github_pages_origen.png", "Configuración de GitHub Pages antes del cambio (origen «Deploy from a branch»)."),
  ...figura("github_pages_menu.png", "Selección del origen «GitHub Actions» para GitHub Pages."),
  H2("9.3. Flujo de cambios con Pull Requests"),
  P("Los cambios se desarrollan en una rama de trabajo y llegan a `main` mediante un **Pull Request** que el autor revisa y aprueba. El primero (#1) incorporó la decisión técnica sobre GDELT."),
  ...figura("pull_request.png", "Pull Request #1 en GitHub (interfaz traducida automáticamente al español por el navegador)."),
  ...figura("pull_request_fusion.png", "Fusión del Pull Request: se mantiene la opción «Crear una confirmación de fusión»."),
);

// 10. Pruebas
add(
  H1("10. Pruebas y verificación"),
  H2("10.1. Pruebas automáticas"),
  P("El archivo `tests/test_reglas.py` contiene 19 pruebas que se ejecutan antes de cada revisión. Si alguna falla, la revisión se detiene y la web publicada no cambia."),
  tabla(["Prueba", "Qué comprueba"], [
    ["Hecho geopolítico", "«embajada argentina a Jerusalén» se clasifica como geopolítico"],
    ["Geo débil", "«Argentina votó en la ONU…» (1 punto) se descarta"],
    ["Sin Argentina", "Noticias de Hamás o Irán sin Argentina no suman puntos"],
    ["Defacement", "Se detecta como ataque y se asigna T1491.002"],
    ["DDoS gob.ar", "Se detecta el grupo Cyber Dragonz y se asigna T1498"],
    ["REM", "Solo cuenta en mayúsculas"],
    ["Ciber sin Argentina", "Un ransomware en Alemania no es ataque contra Argentina"],
    ["Verde", "Un ataque sin detonante genera solo una alerta informativa"],
    ["Corroboración", "Una sola fuente no alcanza para un día detonante"],
    ["Amarillo → rojo → verde", "Secuencia completa de niveles"],
    ["Hecho clave", "Un hecho clave abre la ventana por sí solo"],
    ["Fusión de ventanas", "Detonantes cercanos forman un único período"],
    ["Ventana configurable", "Con 3 días, la ventana se cierra antes"],
    ["Evaluación", "Cálculo de cobertura, razón y anticipación por tipo de actor"],
    ["Incidentes sin fecha", "No entran al cálculo ni a la línea de tiempo"],
    ["Filtro por confianza", "La variante media/alta excluye los incidentes de confianza baja"],
  ], [2600, 7038]),
  H2("10.2. Verificaciones con datos reales"),
  tabla(["Ejecución", "Resultado", "Observación"], [
    ["Prueba de fuentes", "Éxito", "6 RSS operativos; GDELT con historial y límite de uso"],
    ["Verificación 1 y 2", "Cortadas a los 30 min", "Midieron la lentitud de GDELT y motivaron el rediseño del histórico"],
    ["Verificación 3", "Éxito", "Detención controlada ante rechazos de GDELT; detección del ataque a la AFA"],
    ["Diagnóstico GDELT", "Éxito", "3 de 5 consultas rechazadas; GDELT pasa a ser complementario en vivo"],
    ["Primera revisión oficial", "Revisión OK; publicación rechazada", "Regla del entorno github-pages (resuelta)"],
    ["Segunda revisión oficial", "Éxito", "Plataforma publicada"],
  ], [2600, 2400, 4638]),
);

// 11. Problemas
add(
  H1("11. Problemas encontrados y soluciones"),
  tabla(["Problema", "Causa", "Solución"], [
    ["El entorno de desarrollo no accede a los feeds", "Red restringida del entorno en la nube", "Probar y ejecutar todo desde GitHub Actions"],
    ["Error 403 al subir el código", "La app de Claude no tenía permiso sobre el repositorio", "El autor instaló o reconectó la Claude GitHub App"],
    ["URLs de feeds con error 404", "Rutas antiguas de WeLiveSecurity e Infobae", "Se usaron las rutas vigentes"],
    ["GDELT rechaza consultas (HTTP 429)", "Límite de uso por IP en servidores compartidos", "Reintentos con espera, consultas unificadas y descarga por partes"],
    ["Verificaciones cortadas a los 30 minutos", "Descarga del histórico demasiado lenta", "Presupuesto de tiempo, progreso reanudable y workflow horario"],
    ["Mensajes del programa invisibles en GitHub", "Salida de Python con búfer", "Variable PYTHONUNBUFFERED=1"],
    ["La rama principal era la de desarrollo", "El repositorio estaba vacío al empezar", "Se creó main y el autor la marcó como principal"],
    ["Publicación de la web rechazada", "El entorno github-pages solo autorizaba la rama original", "El autor agregó main a las reglas del entorno"],
    ["Confusión entre configuración de cuenta y de repositorio", "Hay dos menús «Settings» distintos en GitHub", "Enlaces directos a cada pantalla"],
  ], [3000, 3200, 3438]),
);

// 12. Decisiones
add(
  H1("12. Decisiones técnicas"),
  P("Las decisiones completas, con alternativas descartadas y consecuencias, están en `docs/decisiones_tecnicas.md`. Resumen:"),
  tabla(["Id", "Decisión", "Motivo principal"], [
    ["D1", "GitHub Actions + Pages, sin servidores", "Costo cero, sin mantenimiento, auditable"],
    ["D2", "Datos versionados en el propio repositorio", "Trazabilidad y reproducibilidad"],
    ["D3", "Python con solo dos dependencias", "Simplicidad y menor superficie de ataque"],
    ["D4", "Web sin librerías ni CDN", "Robustez y privacidad del visitante"],
    ["D5", "Lógica de alertas solo en Python", "Una única fuente de verdad, probada"],
    ["D6", "Configuración en JSON", "El analista ajusta el modelo sin programar"],
    ["D7", "Seis feeds validados con diagnóstico", "Detectar caídas de fuentes"],
    ["D8", "GDELT con reintentos y orden por relevancia", "Límite de uso estricto"],
    ["D8b", "RSS como fuente principal en vivo", "Resultado del diagnóstico de GDELT"],
    ["D9", "Histórico por partes y reanudable", "Cumplir límites sin perder progreso"],
    ["D10", "Archivo propio de noticias en vivo", "Los RSS no guardan historia"],
    ["D11", "Carga manual de incidentes y hechos clave", "Telegram/X fuera de alcance; sin datos inventados"],
    ["D12–D16", "Normalización, puntaje, corroboración, reglas de ataque, REM", "Reducir falsos positivos"],
    ["D17", "Mapeo MITRE por reglas", "Comparabilidad con informes de CTI"],
    ["D18–D20", "Ventanas fusionables, rojo persistente, alertas informativas", "Coherencia operativa y evaluación del modelo"],
    ["D21–D24", "Horarios, workflows separados, pruebas, secretos", "Calidad y seguridad"],
    ["D25", "Diseño de la Fase 2 (Haiku clasifica, Sonnet informa)", "Comparar IA con reglas y controlar el costo"],
    ["D26", "Grupo de comparación por tipo de actor", "Evitar sesgo de confirmación"],
    ["D27", "Incidentes sin fecha fuera del cálculo", "No distorsionar la evaluación"],
    ["D28", "Período extendido hasta la actualidad", "Incluir la ola de ataques de agosto de 2024"],
    ["D29", "Evaluación con y sin incidentes de confianza baja", "Robustez de las conclusiones"],
    ["D30", "Verificación del autor y confianza derivada del código", "El análisis del autor reemplaza la estimación inicial"],
    ["D31", "Un evento por día en noticias detectadas", "Evitar contar varias veces el mismo ataque"],
    ["D32", "Resultados que cambian con el histórico", "Interpretación prudente y recalibración"],
    ["D33", "Incidentes descartados con motivo, fuera del cálculo", "Trazabilidad del análisis"],
    ["D34", "Canales públicos de Telegram de los grupos como fuente de reclamos", "El hacktivismo se anuncia en Telegram"],
    ["D35", "Detonantes curados, ventana de 21 días y validación por tramos", "Reducir el ruido de las ventanas encadenadas"],
    ["D36", "Plataforma centrada en LulzSec; otros actores solo como comparación", "Decisión del autor sobre el alcance"],
    ["D37", "Informe de la IA también en amarillo, con caché por situación", "Alerta temprana con informe, sin multiplicar el costo"],
    ["D38", "Rediseño en solapas, mapa de Argentina e informe en ventana", "Pedido del autor: pantalla principal con lo esencial"],
  ], [1100, 4600, 3938]),
);

// 13. Estado actual
add(
  H1("13. Estado actual y próximos pasos"),
  H2("13.1. Estado"),
  V("**Fase 1 completa y en producción** en https://gastonaizama.github.io/Tfm/."),
  V("Revisión automática cada 6 horas; histórico de GDELT descargándose por partes."),
  V("**Fase 2 activada el 28/11/2026** (capítulo 16): Claude Haiku 5.5 clasifica las noticias en vivo y Claude Sonnet 5.5 redacta el informe de inteligencia cuando hay alerta. Primer informe real: 28/11/2026, nivel amarillo."),
  V("**Fase 3 implementada el 11/12/2026** (capítulo 17): avisos por Telegram cuando cambia la situación del semáforo. Activa desde el 11/12/2026: el autor creó el bot, guardó los dos secretos en GitHub y la prueba llegó correctamente."),
  H2("13.2. Tareas pendientes del autor"),
  N("**Cargar los ataques conocidos**: **hecho el 14/10/2026** (13 incidentes en `datos/incidentes_historicos.csv`). Queda ampliarlo para el período extendido.", "numeros5"),
  N("**Verificar los 8 hechos clave:** confirmar fechas, completar `fuente_url` y marcar `verificado = si`.", "numeros5"),
  N("Completar el nombre del autor en la portada de esta memoria.", "numeros5"),
  N("**Completar la verificación:** quedan 6 incidentes (entre ellos INC-013, Stucx Team, sin fecha) y los 17 hechos clave (sección 14.6). Todos los hacktivistas con fecha ya están verificados.", "numeros5"),
  N("**Verificar los 17 hechos clave**, que desde el 30/10/2026 son los únicos detonantes del semáforo, y **revisar los candidatos** propuestos automáticamente en `datos/candidatos_hechos_clave.csv` (una fila por día).", "numeros5"),
  H2("13.3. Próximos pasos propuestos"),
  V("**Evaluación del modelo:** proporción de ataques ocurridos dentro de ventanas de vigilancia, días de anticipación entre detonante y ataque, y alertas sin ataques posteriores."),
  V("**Análisis de sensibilidad:** hecho (ventanas de 3 a 30 días, detonantes automáticos frente a curados, tramos de calibración y validación; sección 15.5). Queda repetirlo cuando aparezcan ataques de LulzSec en el tramo de validación."),
  V("**Fase 2:** analizar la comparación reglas vs. IA cuando haya un volumen suficiente de noticias clasificadas y revisar manualmente las discrepancias (capítulo 16)."),
);

// 14. Incidentes candidatos
const candidatos = (() => {
  const txt = fs.readFileSync(path.join(RAIZ, "datos", "candidatos_incidentes.csv"), "utf8").trim().split(/\r?\n/);
  const parse = (l) => { const out = []; let cur = "", q = false;
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; }
    out.push(cur); return out; };
  const cab = parse(txt[0]);
  return txt.slice(1).map((l) => Object.fromEntries(parse(l).map((v, i) => [cab[i], v])));
})();
const fechaCand = (c) => c.fecha_precision === "desconocida" ? "sin fecha" : c.fecha_precision === "mes" ? c.fecha.slice(0, 7) : c.fecha;
add(
  H1("14. Búsqueda de incidentes y diseño de la evaluación"),
  H2("14.1. Por qué hace falta cargar incidentes"),
  P("Los feeds RSS no guardan noticias antiguas y la consulta ciber de GDELT devuelve muy pocos resultados. Además, los grupos hacktivistas anuncian sus ataques sobre todo en Telegram y X. Por eso, sin una carga manual de incidentes, el modo histórico solo muestra alertas amarillas (detonantes) y no puede evaluar si a los hechos geopolíticos les siguieron ataques."),
  H2("14.2. Grupo de comparación"),
  P("A pedido del autor, la búsqueda incluyó ataques contra el Estado argentino **vinculados o no** a conflictos geopolíticos. Esto no le quita sentido al análisis de contexto; lo fortalece: los ataques sin motivación geopolítica (por ejemplo, ransomware con fines económicos) funcionan como **grupo de comparación**."),
  nota("**Pregunta de evaluación:** ¿los ataques **hacktivistas** caen dentro de las ventanas de vigilancia con más frecuencia que los ataques **cibercriminales**? Si es así, el contexto geopolítico anticipa el hacktivismo. Si ambos caen por igual, el semáforo solo reflejaría que hay ataques todo el tiempo."),
  P("Para ello se propone etiquetar cada incidente con su **tipo de actor** (hacktivista, cibercriminal, estatal o desconocido)."),
  H2("14.3. Incidentes cargados"),
  P(`La búsqueda inicial (14/10/2026) identificó 13 candidatos (\`datos/candidatos_incidentes.csv\`). El autor decidió **cargarlos todos** en \`datos/incidentes_historicos.csv\`, marcados como **no verificados**. Varias fuentes son secundarias o recogen reivindicaciones de los propios grupos, por lo que la verificación sigue pendiente. Los dos incidentes **sin fecha conocida** (REM y Stucx Team) se muestran en la página, pero no entran al cálculo.`),
  tabla(["Fecha", "Actor", "Tipo", "Objetivo", "Ataque", "Confianza"],
    candidatos.slice(0, 13).map((c) => [fechaCand(c), c.grupo, c.tipo_actor, c.objetivo, c.tipo_ataque, c.confianza]),
    [1200, 1500, 1350, 3188, 1250, 1150]),
  espacio(),
  H2("14.4. Primeras observaciones"),
  V("La reivindicación de **LulzSec Muslims** contra datos de las Fuerzas Armadas (aprox. 22/02/2024) ocurre **16 días** después de la visita a Israel (06/02/2024): queda **fuera** de una ventana de 7 días, pero **dentro** de una de 14 o 21. Es un caso útil para el análisis de sensibilidad de la ventana."),
  V("Varios ataques de LulzSec Muslims se concentran en **agosto de 2024**, poco después de la declaración de Hamás como organización terrorista (12/07/2024) y del 30.º aniversario de la AMIA (18/07/2024). Conviene evaluar si se extiende el período de estudio hasta agosto de 2024."),
  V("El ataque al Gobierno de Río Negro (05/02/2024) ocurre un día antes de la visita a Israel, sin relación aparente: ejemplo de **coincidencia temporal sin causalidad**, importante para la discusión de resultados."),
);

// 14.5 Segunda lista
const hechosCand = (() => {
  const txt = fs.readFileSync(path.join(RAIZ, "datos", "candidatos_hechos_clave.csv"), "utf8").trim().split(/\r?\n/);
  const parse = (l) => { const out = []; let cur = "", q = false;
    for (const ch of l) { if (ch === '"') q = !q; else if (ch === "," && !q) { out.push(cur); cur = ""; } else cur += ch; }
    out.push(cur); return out; };
  const cab = parse(txt[0]);
  return txt.slice(1).map((l) => Object.fromEntries(parse(l).map((v, i) => [cab[i], v])));
})();
const pendientes = candidatos.slice(13);
add(
  H2("14.5. Segunda lista de candidatos (agosto 2024 – hoy)"),
  P(`Al extender el período hasta la actualidad, se realizó una segunda búsqueda. Se identificaron **${hechosCand.length} hechos clave** y **10 incidentes** candidatos (\`datos/candidatos_hechos_clave.csv\` y \`datos/candidatos_incidentes.csv\`). El autor decidió **cargarlos todos**, sin verificar, y evaluar el modelo también sin los incidentes de confianza baja (decisión D29).`),
  H3("Hechos clave candidatos"),
  tabla(["Fecha", "Hecho", "Confianza"], hechosCand.map((h) => [h.fecha, h.titulo, h.confianza]), [1300, 7038, 1300]),
  espacio(),
  H3("Incidentes candidatos"),
  tabla(["Fecha", "Actor", "Tipo", "Objetivo", "Ataque", "Confianza"],
    pendientes.map((c) => [fechaCand(c), c.grupo, c.tipo_actor, c.objetivo, c.tipo_ataque, c.confianza]),
    [1200, 1500, 1350, 3188, 1250, 1150]),
  espacio(),
  V("El **intento de DDoS contra la Cancillería (05/02/2026)** es el caso más claro de la segunda lista: la propia SIDE lo atribuyó a una campaña hacktivista contra los países del Board of Peace, y ocurre **19 días** después del anuncio de ingreso de Argentina (17/01/2026). Vuelve a quedar fuera de una ventana de 7 días y dentro de una de 21."),
  V("Varios incidentes de la segunda lista son **reivindicaciones de grupos de ransomware** recogidas por agregadores (ransomware.live, SOCRadar), sin confirmación oficial: deben tratarse con confianza baja."),
);

// 14.6 Metodología de verificación
add(
  H2("14.6. Metodología de verificación"),
  P("Todos los incidentes y hechos clave se cargaron como **no verificados**. La verificación la realiza el autor con un método estándar de inteligencia, apoyado en una planilla (\`datos/verificacion/planilla_verificacion.xlsx\`):"),
  N("**Fuente:** comprobar que la fuente existe y describe ese hecho.", "numeros6"),
  N("**Fecha real:** distinguir la fecha del hecho de la fecha de publicación de la nota.", "numeros6"),
  N("**Actor y objetivo:** confirmar quién atacó y a quién.", "numeros6"),
  N("**Corroboración:** buscar al menos una segunda fuente independiente (que no copie a la primera).", "numeros6"),
  N("**Evidencia técnica:** Wayback Machine o Zone-H para defacements, ransomware.live para ransomware y filtraciones, comunicados oficiales para DDoS.", "numeros6"),
  N("**Calificación con el Código Almirantazgo (OTAN):** una letra para la fiabilidad de la fuente (A totalmente fiable … F no se puede juzgar) y un número para la credibilidad de la información (1 confirmada … 6 no se puede juzgar).", "numeros6"),
  N("**Decisión:** confirmado, reivindicado sin confirmar o descartado.", "numeros6"),
  tabla(["Fiabilidad de la fuente", "Credibilidad de la información"], [
    ["A — Totalmente fiable (organismo oficial, el afectado)", "1 — Confirmada por fuentes independientes"],
    ["B — Normalmente fiable (medio serio, empresa de seguridad)", "2 — Probablemente cierta"],
    ["C — Bastante fiable (medio menor, investigador)", "3 — Posiblemente cierta"],
    ["D — No siempre fiable (blog, agregador, redes)", "4 — Dudosa"],
    ["E — Poco fiable (el propio atacante)", "5 — Improbable"],
    ["F — No se puede juzgar", "6 — No se puede juzgar"],
  ], [4819, 4819]),
  espacio(),
  P("La planilla ordena los incidentes del más reciente al más antiguo (los de fecha desconocida, al final) e indica una prioridad: los hacktivistas y los de fecha desconocida son los que más influyen en la evaluación del modelo."),
);

// 15. Evaluación y extensión del período
const datosWeb = JSON.parse(fs.readFileSync(path.join(RAIZ, "web", "datos.json"), "utf8"));
const evTodas = datosWeb.evaluacion.todos || datosWeb.evaluacion;
const evFiltro = datosWeb.evaluacion.confianza_media_alta;
const ev = evTodas;
// Tabla «antes / después»: detonantes automáticos frente a curados, por tramo (solo verificados).
function comparacionModos() {
  const comp = (datosWeb.comparacion_modos || {}).verificados;
  if (!comp) return [];
  const c2 = (x) => !x || !x.n ? "—" : `${x.dentro}/${x.n}` + (x.razon !== null ? ` · ${x.razon}` : "");
  const tablaTramo = (t) => {
    const a = comp.automatico[t], c = comp.curado[t];
    return [H3(`${c.nombre} (${c.inicio} a ${c.fin}) · días detonantes: ${a.detonantes} automáticos → ${c.detonantes} curados`),
      tabla(["Ventana", "Cobertura antes", "LulzSec antes", "Cibercrim. antes", "Cobertura ahora", "LulzSec ahora", "Cibercrim. ahora"],
        c.ventanas.map((vc, i) => { const va = a.ventanas[i];
          return [`${vc.ventana_dias} días`, `${va.cobertura_pct} %`, c2(va.grupos.lulzsec), c2(va.grupos.cibercriminal),
                  `${vc.cobertura_pct} %`, c2(vc.grupos.lulzsec), c2(vc.grupos.cibercriminal)]; }),
        [1100, 1350, 1400, 1400, 1350, 1400, 1638]),
      espacio()];
  };
  return [
    H2("15.5. Detonantes curados: antes y después"),
    P("El 30/10/2026 el autor pidió cambiar la definición de día detonante (decisión D35). La tabla compara, con los incidentes **verificados**, la regla anterior (**automática**: noticias de 2 o más fuentes el mismo día, o un hecho clave) con la nueva (**curada**: solo los hechos clave). Cada celda muestra ataques dentro de una ventana / total · razón. Se separan dos tramos: la **calibración** (agosto 2023 – diciembre 2024, el período con el que se ajustaron las reglas) y la **validación** (2025 – hoy, datos que no se usaron para ajustarlas)."),
    ...["total", "calibracion", "validacion"].filter((t) => comp.curado[t]).flatMap(tablaTramo),
    P("**Lectura:**"),
    V("Con la regla automática las ventanas cubrían entre la mitad y casi todo el período, y la razón de LulzSec quedaba cerca de 1: la alerta no se distinguía del azar. Con los hechos clave curados, la cobertura baja a un cuarto de los días y, con ventanas de 21 y 30 días, LulzSec cae dentro en 3 y 4 de sus 4 ataques (razón cercana a 3), mientras los cibercriminales quedan por debajo de 1."),
    V("Con ventanas de 3 y 7 días ningún ataque de LulzSec cae dentro: los ataques ocurren **entre dos y cuatro semanas** después del hecho. Por eso el semáforo pasó a 21 días."),
    V("El autor hizo antes una simulación propia con los 5 hacktivistas verificados (los 4 de LulzSec e INC-020): 7 días, cobertura 10,2 % y 0 de 5; 14 días, 17,6 % y 1 de 5; 21 días, 23,3 % y 4 de 5 (razón 3,4); 30 días, 29,4 % y 5 de 5 (razón 3,4). La evaluación de la plataforma reproduce esos valores; las diferencias de una décima se deben a que el período llega a una fecha posterior."),
    V("**Límites de la validación:** los 4 ataques de LulzSec son de 2024, es decir, del tramo de calibración. En el tramo de validación **no hay ningún ataque de LulzSec**, de modo que la hipótesis no puede validarse todavía fuera de los datos con los que se ajustó. Además, el tamaño de la ventana (21 días) se eligió mirando todo el período, y los 16 hechos clave todavía **no están verificados** por el autor: todo el resultado depende de esa lista."),
    nota("Resultado indicativo con muy pocos casos (4 ataques de LulzSec verificados). Sirve para mostrar el método y su mejora frente a la regla automática, no para afirmar una relación causal."),
  ];
}

const celdaEv = (x) => !x || !x.n ? "—" : `${x.dentro}/${x.n} (${x.pct_dentro} %)` + (x.razon !== null ? `\nrazón ${x.razon}` : "");
add(
  H1("15. Evaluación del modelo"),
  H2("15.1. Método"),
  P("Para cada tamaño de ventana y cada tipo de actor se calcula cuántos ataques ocurrieron **dentro** de una ventana de vigilancia. Ese porcentaje se compara con la **cobertura**, es decir, el porcentaje de días del período cubiertos por ventanas: es lo que se esperaría si los ataques ocurrieran al azar. La **razón** entre ambos resume el resultado:"),
  V("**Razón mayor que 1:** ese tipo de actor ataca dentro de las ventanas más de lo esperable por azar (evidencia a favor de la hipótesis)."),
  V("**Razón cercana a 1:** no hay relación con los hechos detonantes. Es lo esperado para el grupo de comparación (cibercriminales)."),
  P(`Se evalúan ventanas de ${config.evaluacion.ventanas_sensibilidad.join(", ")} días (**análisis de sensibilidad**). La de ${S.ventana_vigilancia_dias} días es la que usa el semáforo.`),
  P("Desde el 30/10/2026 el grupo foco es **LulzSec**. Los ataques de otros actores (otros hacktivistas, cibercriminales, desconocidos) no se muestran en la plataforma, pero se mantienen aquí como **grupo de comparación**: sin él no se podría saber si la razón de LulzSec supera al azar por algo más que casualidad."),
  H2("15.2. Resultados preliminares"),
  P(`Período evaluado: ${ev.inicio} a ${ev.fin} (${ev.dias} días, ${ev.detonantes} días detonantes). Datos al ${datosWeb.generado.slice(0, 10)}.`),
  ...[["todos", "Con todos los incidentes"], ["confianza_media_alta", "Solo incidentes de confianza media o alta (robustez)"], ["verificados", "Solo incidentes verificados por el autor"]]
    .filter(([k]) => datosWeb.evaluacion[k]).flatMap(([k, titulo]) => [
      H3(titulo),
      tabla(["Ventana", "Cobertura", "LulzSec (foco)", "Otros hacktivistas", "Cibercriminal", "Desconocido"],
        datosWeb.evaluacion[k].ventanas.map((v) => [`${v.ventana_dias} días`, `${v.cobertura_pct} %`, celdaEv(v.grupos.lulzsec), celdaEv(v.grupos.hacktivista), celdaEv(v.grupos.cibercriminal), celdaEv(v.grupos.desconocido)]),
        [1200, 1200, 1900, 1800, 1769, 1769]),
      espacio(),
    ]),
  ...figura("web_evaluacion.png", "Sección «Evaluación del modelo» en la página (30/10/2026): LulzSec como grupo foco, los demás actores como comparación y la tabla «antes y después» de los detonantes curados."),
  H2("15.3. Lectura de los resultados"),
  P("Los resultados **cambian a medida que se completa el histórico de GDELT** (decisión D32). Conviene leerlos como una foto de cada momento:"),
  tabla(["Fecha", "Datos", "Hacktivistas (21 días)", "Cibercriminales (21 días)"], [
    ["14/10/2026", "~199 eventos geopolíticos; 23 incidentes", "razón 1,92 (todos) · 1,68 (media/alta)", "razón 0,75 · 0,84"],
    ["18/10/2026 (mañana)", "~691 eventos geopolíticos; 10 incidentes verificados", "razón 1,57 (todos) · 1,38 (media/alta)", "razón 0,92 · 1,38"],
    ["18/10/2026 (tarde)", "16 verificados, 3 descartados", "razón 1,83 (todos) · 2,20 (solo verificados)", "razón 0,92 · 0,46"],
    ["24/10/2026", "~2.000 eventos geopolíticos; 227 días detonantes automáticos (ventana de 7 días)", "razón 1,16 (cobertura 51,6 %)", "razón 1,29 (verificados)"],
    ["30/10/2026", "Detonantes curados (16 hechos clave), ventana de 21 días, foco LulzSec", "LulzSec 3 de 4 · razón 3,24 (cobertura 23,2 %)", "razón 0,72 (verificados)"],
  ], [1400, 3000, 2700, 2538]),
  espacio(),
  V("Con más noticias detonantes, las ventanas cubren más días (con 21 días, cerca del 36 % del período). Así la ventaja de los hacktivistas se achica y, con confianza media o alta, se iguala a la de los cibercriminales. **La hipótesis no puede confirmarse con los datos actuales.**"),
  V("Con solo los incidentes **verificados** (tras descartar 3 que no guardaban relación con el Estado argentino: Cyber Dragonz, REM y el ataque a la AFA), los hacktivistas caen dentro de las ventanas de 21 días en 4 de 5 casos (razón 2,20), frente a 1 de 6 de los cibercriminales (razón 0,46). Es la diferencia más clara obtenida hasta ahora."),
  V("**Pero** 4 de esos 5 hacktivistas se apoyan en fuentes de fiabilidad **D** (no siempre fiable): por eso, con la variante de confianza media o alta casi no quedan hacktivistas para comparar. El resultado es **indicativo, no concluyente**, y muestra la limitación central del tema: hay pocas fuentes fiables sobre hacktivismo, que se anuncia sobre todo en Telegram y X (decisión D33)."),
  V("Dos casos siguen ilustrando una posible reacción a las **dos o tres semanas**: LulzSec Muslims (16 días después de la visita a Israel de 2024) y el intento de DDoS a la Cancillería (19 días después del ingreso al Board of Peace)."),
  V("Si la cobertura sigue creciendo al completarse el histórico, habrá que **recalibrar el umbral de detonante** (por ejemplo, exigir 3 fuentes distintas por día) para que las ventanas sigan siendo selectivas."),
  V("**Falsos positivos observados:** el defacement de argentina.gob.ar (19/10/2023), de motivación interna, dentro de la ventana posterior al 7 de octubre; y una noticia sobre la detención de personas que amenazaron con bombas, clasificada como ataque por las palabras clave."),
  nota("**Advertencia:** son muy pocos incidentes y casi todos sin verificar. Estos números ilustran el **método**; no permiten conclusiones. Al completarse el histórico de GDELT y verificarse los incidentes, la tabla se recalcula sola."),
  ...comparacionModos(),
  H2("15.4. Extensión del período hasta la actualidad"),
  P("A pedido del autor, el período histórico se extendió a **01/08/2023 – 11/10/2026** (el día anterior al inicio del monitoreo en vivo). El caso de estudio original se mantiene como período predefinido en la página. La descarga de GDELT conserva lo ya obtenido y pasa de 196 a 623 tramos, por lo que tardará varios días más en completarse."),
  ...figura("web_periodo_completo.png", "Vista del período completo (agosto 2023 – hoy) con los incidentes cargados y la descarga de GDELT todavía en curso."),
  ...figura("web_linea_caso.png", "Línea de tiempo del caso de estudio (ago 2023 – jul 2024): ventanas amarillas, períodos en rojo e incidentes cargados (rombos)."),
);

// 16. Fase 2: inteligencia artificial
add(
  H1("16. Fase 2: inteligencia artificial"),
  P("El 28/11/2026, con el crédito de la API de Claude cargado por el autor (USD 5, sin recarga automática) y la clave guardada como secreto de GitHub (`ANTHROPIC_API_KEY`), se implementó y activó la Fase 2. La integración tiene dos piezas, conectadas por un único punto (`monitor/ia/integracion.py`): si la IA está desactivada, falta la clave o la API falla, la revisión continúa igual que en la Fase 1."),
  H2("16.1. Clasificación con Claude Haiku 5.5"),
  V("**Qué clasifica:** todas las noticias del modo en vivo que mencionan a Argentina y algún término geopolítico o cibernético, **incluidas las que las reglas descartan**. Así se miden discrepancias en los dos sentidos."),
  V("**Categorías:** geopolítico, ataque o no relevante; además, si es un hecho detonante, si informa un ataque contra Argentina, grupos, técnicas MITRE, confianza y una justificación breve."),
  V("**Salida estructurada:** el modelo responde llenando una herramienta con un esquema JSON fijo (*tool use* forzado), que luego se valida. Sonnet 5.5 no admite el uso forzado de herramientas: para el informe se usa la herramienta en modo *strict* (el esquema se cumple siempre) con la indicación explícita de usarla (sección 16.5)."),
  V("**Costo controlado:** cada noticia se clasifica una sola vez (caché en `datos/ia_clasificaciones.json`), en lotes de 20."),
  V("**El semáforo no cambia** con la IA (decisión D25): la clasificación se usa para la comparación **reglas vs. IA**, que la página muestra con el porcentaje de acuerdo, los posibles falsos positivos y falsos negativos de las reglas, y la justificación de cada discrepancia."),
  H2("16.2. Informe de inteligencia con Claude Sonnet 5.5"),
  V("**Cuándo:** con el semáforo en amarillo o rojo (decisión D37). El diseño original preveía solo rojo; se extendió al amarillo para que la alerta temprana venga acompañada de su informe (cambio aprobado por el autor el 28/11/2026), y como el informe se reutiliza mientras la situación no cambie, el costo apenas varía. Se vuelve a redactar solo si cambia la situación (un nuevo detonante o un nuevo ataque). Para volver a «solo rojo» basta con poner `generar_informe_solo_en_rojo` en `true`."),
  V("**Estructura:** título, resumen ejecutivo (BLUF), contexto geopolítico, actividad observada, técnicas MITRE (observadas o del historial del actor), evaluación con lenguaje probabilístico estimativo, confianza analítica y su motivo, y recomendaciones."),
  V("**Control de alucinaciones (prompt engineering):** el modelo recibe una lista **numerada** de fuentes (hechos clave, ataques de la ventana, noticias geopolíticas e historial del actor) y debe citar cada afirmación con su número. La lista de fuentes del informe se arma desde los datos propios de la plataforma, **nunca con enlaces escritos por el modelo**, y las citas a números inexistentes se descartan. Las instrucciones exigen usar solo la información provista, decir explícitamente si no hay ataques y recordar que el monitor mide coincidencia temporal, no atribución."),
  V("Todos los informes quedan archivados en `datos/ia_informes.json` para su análisis en esta memoria."),
  H2("16.3. Costo"),
  P("Cada llamada registra los tokens usados (`datos/ia_uso.json`) y la página muestra el costo estimado del mes con los precios oficiales (Haiku 5.5: USD 0,10 por millón de tokens de entrada y USD 0,50 de salida; Sonnet 5.5: USD 2 y USD 10). La estimación previa era de **menos de USD 2 por mes**; una simulación con las 62 noticias del almacén en vivo y un informe dio unos **USD 0,03** para la primera revisión, que es la más cara porque clasifica todo lo acumulado."),
  H2("16.4. Pruebas"),
  P("Se agregaron 10 pruebas automáticas (`tests/test_ia.py`) con la API **simulada**, sin llamadas reales ni costo: caché de la clasificación, normalización de respuestas fuera del esquema, tolerancia a fallas de la API, reutilización del informe cuando la situación no cambia, fuentes tomadas solo de los datos propios, regla «solo en rojo», modo de llamada de Sonnet (sin uso forzado, esquema *strict*) y cálculo del costo."),
  H2("16.5. Primeros resultados"),
  P("La primera revisión con la IA activa se ejecutó el 28/11/2026, dentro de la ventana abierta por el hecho clave HC-017 (11/11 – 2/12/2026)."),
  tabla(["Medida", "Resultado"], [
    ["Noticias en vivo clasificadas por Haiku", "62"],
    ["Coinciden con las reglas", "39 (62,9 %)"],
    ["Las reglas las aceptan y la IA no (posibles falsos positivos de las reglas)", "6"],
    ["La IA las acepta y las reglas no (posibles falsos negativos de las reglas)", "17"],
    ["Clasificadas en distinta categoría (geo frente a ataque)", "0"],
    ["Costo de la primera clasificación completa (4 llamadas a Haiku)", "USD 0,006"],
  ], [6500, 3138]),
  V("**Falsos positivos de las reglas:** son sobre todo columnas de opinión o notas de perfil que nombran a la AMIA o a Irán sin un hecho nuevo (por ejemplo, una columna sobre la causa AMIA o el perfil de una influencer iraní)."),
  V("**Falsos negativos de las reglas:** la IA reconoce hechos geopolíticos que no alcanzan el puntaje de las palabras clave, como la firma de un memorándum de Defensa para comprar armamento israelí (6/11/2026) o el reconocimiento israelí a las víctimas de los atentados en Buenos Aires (26/11/2026). También marca como geopolíticas noticias dudosas para el caso (por ejemplo, las votaciones de la ONU para secretario general), lo que muestra que sus discrepancias deben revisarse una por una."),
  V("**Informe de Sonnet:** la primera llamada falló con un error de la API (HTTP 400): Sonnet 5.5 no admite el uso forzado de herramientas. La falla quedó registrada, la revisión siguió sin interrupciones y se corrigió el modo de llamada (sección 16.1)."),
  P("**Primer informe de inteligencia (28/11/2026, nivel amarillo).** Tras la corrección, Sonnet redactó el primer informe real (figura). Puntos a destacar para la evaluación:"),
  V("**Citas:** 19 de las 21 fuentes provistas aparecen citadas; todas las afirmaciones sobre hechos llevan su número y los enlaces provienen de los datos de la plataforma."),
  V("**Sin invenciones sobre la actividad:** el informe dice explícitamente que no hay ataques ni reclamos de LulzSec en la ventana y marca las técnicas MITRE como «historial del actor», no como observadas."),
  V("**Criterio analítico:** usa lenguaje estimativo («es posible», «poco probable»), asigna confianza **baja** y la justifica (sin actividad en la ventana, historial limitado a 2024 con reivindicaciones no confirmadas), recuerda que el monitor mide coincidencia temporal y no atribución, y señala como irrelevantes dos notas (una columna de opinión y un perfil) que la IA de clasificación también había descartado."),
  V("**Costo:** una llamada a Sonnet (unos 4.000 tokens de entrada y 1.800 de salida, USD 0,026). El total de la IA en noviembre de 2026 fue de **USD 0,03**."),
  ...figura("web_informe_ia.png", "Primer informe de inteligencia generado por Claude Sonnet 5.5 (28/11/2026, semáforo amarillo), con las citas enlazadas a sus fuentes y la comparación reglas vs. IA.", 520),
  nota("**Lectura:** la comparación es preliminar (62 noticias de siete semanas). Ninguna discrepancia es de categoría (geo frente a ataque): todas son sobre si la noticia es relevante o no. El semáforo no cambia con la IA; estas discrepancias son material para ajustar las palabras clave y para la discusión de la memoria."),
);

// Anexo A: bitácora
add(
  H1("Anexo A. Bitácora del proyecto"),
  P("Registro cronológico de todo lo realizado. Se actualiza con cada avance."),
  tabla(["Fecha", "Tipo", "Hito", "Detalle"], bitacora.eventos.map((e) => [e.fecha, e.tipo, e.titulo, e.detalle]), [1250, 1650, 2300, 4438]),
);

// 17. Fase 3: difusión
add(
  H1("17. Fase 3: difusión de alertas por Telegram"),
  P("El 11/12/2026 se implementó la **difusión**, la última etapa del ciclo de inteligencia. Hasta entonces la plataforma recolectaba, procesaba y analizaba, pero para enterarse de un cambio había que entrar a la página. Ahora, cuando cambia la situación, la plataforma envía un aviso por **Telegram** (canal elegido por el autor frente al correo, decisión D39)."),
  H2("17.1. Cuándo se envía un aviso"),
  V("**Apertura o extensión de una ventana:** un hecho clave nuevo pone el semáforo en amarillo o alarga la ventana vigente. El aviso incluye el hecho, su fuente y la fecha de cierre de la ventana."),
  V("**Ataque del actor en foco:** aparece un ataque de LulzSec dentro de la ventana y el semáforo pasa a rojo."),
  V("**Informe de inteligencia nuevo:** la IA redactó un informe (capítulo 16); se envía su título, el resumen ejecutivo y la confianza analítica."),
  V("**Cierre:** la ventana termina y el semáforo vuelve a verde."),
  P("Solo se avisa lo que **cambió** desde el último aviso, guardado en `datos/alertas_estado.json`: una situación que se mantiene no genera mensajes repetidos en cada revisión. La primera vez solo se registra el estado, sin avisar, para no enviar avisos de situaciones viejas."),
  H2("17.2. Seguridad y robustez"),
  V("El token del bot y el chat se guardan como secretos de GitHub (`TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID`), nunca en el código; el registro no muestra la dirección de Telegram porque contiene el token."),
  V("Si faltan los secretos no se envía nada; si Telegram falla, el aviso se reintenta en la revisión siguiente; un error nunca detiene la revisión."),
  V("**Prueba manual:** el workflow *Probar alerta de Telegram* envía un mensaje de prueba para comprobar la configuración. El autor la ejecutó el 11/12/2026 y el mensaje llegó correctamente (figura siguiente)."),
  ...figura("telegram_prueba_alerta.png", "Mensaje de prueba recibido en Telegram el 11/12/2026: las alertas quedaron configuradas, con el semáforo en verde."),
  V("14 pruebas automáticas nuevas (`tests/test_alertas.py`) cubren cada tipo de aviso, la primera ejecución, la falta de secretos y las fallas de envío, con Telegram simulado."),
  H2("17.3. Ejemplo de aviso"),
  P("Con los datos reales del 11/11/2026 (Irán declara organizaciones terroristas a la Armada y la Fuerza Aérea argentinas), el aviso habría sido: «🟡 Semáforo AMARILLO. Se abrió una ventana de vigilancia hasta el 02/12/2026. Hecho clave detonante: 11/11/2026, Irán declara organizaciones terroristas a la Armada y la Fuerza Aérea argentinas (fuente). Durante la ventana se vigila la actividad de LulzSec contra objetivos argentinos», seguido del resumen del informe de la IA y el enlace al tablero."),
);

// Anexo B: glosario
add(
  H1("Anexo B. Glosario"),
  tabla(["Término", "Significado"], [
    ["API", "Interfaz que permite a un programa pedir datos a otro servicio (por ejemplo, GDELT)."],
    ["Commit", "Registro de un conjunto de cambios en el repositorio, con fecha y descripción."],
    ["CSV", "Archivo de texto con datos en columnas separadas por comas; se abre con Excel."],
    ["CTI", "Cyber Threat Intelligence: inteligencia sobre amenazas cibernéticas."],
    ["Cron", "Forma de indicar cada cuánto se ejecuta una tarea programada."],
    ["DDoS", "Ataque de denegación de servicio distribuido: satura un sitio hasta dejarlo inaccesible."],
    ["Defacement", "Modificación no autorizada de la apariencia de un sitio web."],
    ["GDELT", "Proyecto que indexa noticias de todo el mundo y ofrece una API pública."],
    ["GitHub Actions", "Servicio de GitHub que ejecuta programas automáticamente en sus servidores."],
    ["GitHub Pages", "Servicio de GitHub que publica páginas web gratuitas."],
    ["Hacktivismo", "Ciberataques con motivación política o ideológica."],
    ["HTTP 403 / 404 / 429", "Respuestas de un servidor: acceso denegado / no encontrado / demasiadas consultas."],
    ["JSON", "Formato de texto para guardar datos estructurados."],
    ["MITRE ATT&CK", "Matriz pública que cataloga tácticas y técnicas de ataque."],
    ["OSINT", "Inteligencia de fuentes abiertas (información pública)."],
    ["Pull Request", "Propuesta de cambios que se revisa y aprueba antes de incorporarla a la rama principal."],
    ["Rama (branch)", "Línea de trabajo paralela dentro de un repositorio; main es la principal."],
    ["Repositorio", "Carpeta en GitHub con el código, los datos y su historial."],
    ["RSS", "Formato con el que los medios publican sus últimas noticias para ser leídas automáticamente."],
    ["Secreto (GitHub)", "Valor confidencial (por ejemplo, una API key) que GitHub guarda cifrado y no muestra."],
    ["TTP", "Tácticas, técnicas y procedimientos de un actor de amenazas."],
    ["Workflow", "Tarea automática definida en GitHub Actions."],
  ], [2400, 7238]),
);

// ---------------------------------------------------------------- documento
const doc = new Document({
  creator: "TFM Máster CTI - KSchool",
  title: "Memoria de trabajo del TFM - Monitor Ciber-Geopolítico Argentina",
  features: { updateFields: true },
  styles: {
    default: { document: { run: { font: FUENTE, size: 22 } } },
    paragraphStyles: [
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 34, bold: true, font: FUENTE, color: AZUL }, paragraph: { spacing: { before: 240, after: 200 }, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 27, bold: true, font: FUENTE, color: "2E2E2B" }, paragraph: { spacing: { before: 280, after: 120 }, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true,
        run: { size: 24, bold: true, font: FUENTE }, paragraph: { spacing: { before: 200, after: 100 }, outlineLevel: 2 } },
    ],
  },
  numbering: {
    config: [
      { reference: "vinetas", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] },
      ...["numeros", "numeros2", "numeros3", "numeros4", "numeros5", "numeros6"].map((ref) => ({
        reference: ref, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1.", alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }],
      })),
    ],
  },
  sections: [{
    properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 } } },
    headers: { default: new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT,
      children: [new TextRun({ text: "Memoria de trabajo · Monitor Ciber-Geopolítico Argentina", size: 16, color: "8F8E86" })] })] }) },
    footers: { default: new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER,
      children: [new TextRun({ text: "Página ", size: 16, color: "8F8E86" }), new TextRun({ children: [PageNumber.CURRENT], size: 16, color: "8F8E86" }),
        new TextRun({ text: ` · Versión ${version.version} (${version.fecha})`, size: 16, color: "8F8E86" })] })] }) },
    children: contenido,
  }],
});

Packer.toBuffer(doc).then((buf) => {
  const salida = path.join(DIR, "Memoria_TFM.docx");
  fs.writeFileSync(salida, buf);
  console.log(`Memoria generada: ${salida} (versión ${version.version}, ${nFigura} figuras)`);
});
