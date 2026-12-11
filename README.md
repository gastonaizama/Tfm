# Monitor Ciber-Geopolítico · Argentina

**Plataforma de alerta temprana que relaciona hechos geopolíticos con ciberataques contra Argentina.**
Trabajo Final del Máster en Cyber Threat Intelligence (KSchool).

🌐 **Página publicada:** https://gastonaizama.github.io/Tfm/

---

## 1. ¿Qué hace?

La plataforma revisa noticias y feeds **cada 6 horas** y busca dos tipos de señales:

| Señal | Ejemplo | Dónde aparece |
|---|---|---|
| **Hecho geopolítico detonante** | Argentina anuncia el traslado de su embajada a Jerusalén | carril superior de la línea de tiempo |
| **Ataque contra objetivos argentinos** | Hacktivistas reivindican la caída de sitios `gob.ar` | carril inferior de la línea de tiempo |

Con el cruce de ambas señales calcula un **semáforo de riesgo**:

- 🟢 **Verde**: no hay hechos detonantes recientes.
- 🟡 **Amarillo**: se detectó un hecho geopolítico detonante y se abre una **ventana de vigilancia de 7 días**. La duración se puede cambiar.
- 🔴 **Rojo**: dentro de esa ventana aparecen noticias de ataques contra objetivos argentinos.

**Caso de estudio:** el hacktivismo pro-Palestina contra Argentina tras su acercamiento a Israel, entre agosto de 2023 y julio de 2024.

La página es un tablero organizado en **solapas** (rediseño del 28/11/2026):
1. **Resumen** (pantalla principal): nivel actual del semáforo, indicadores clave, últimos eventos y un **mapa de la República Argentina** con los incidentes por provincia.
2. **Línea de tiempo**: el semáforo del periodo y la línea con dos carriles (hechos geopolíticos arriba, ataques abajo), con las ventanas de vigilancia sombreadas. Al pasar el mouse por un día se ve un resumen y con un clic, todas sus noticias.
3. **Alertas**, **Actor: LulzSec**, **Mapa**, **Evaluación**, **Reglas vs. IA**, **Eventos** y **Fuentes y método**.
4. **Selector de fechas** (en las solapas que lo usan): modo **en vivo** (últimos 30 días) o **histórico** (cualquier rango; botones para el caso de estudio y el período completo).
5. Botón **«Informe de inteligencia»**: abre el informe de la IA en una ventana, con opción de descargarlo (HTML) o imprimirlo / guardarlo como PDF.

El mapa usa contornos de [Natural Earth](https://www.naturalearthdata.com/) (dominio público), incluidos en `web/mapa_ar.js`. La provincia de cada incidente se deduce del objetivo atacado; los organismos nacionales se ubican en CABA.

---

## 2. ¿Cómo funciona?

```
           cada 6 horas (GitHub Actions)
                      │
   ┌──────────────────┼───────────────────────┐
   ▼                  ▼                        ▼
Feeds RSS        GDELT DOC API          Archivos manuales (CSV)
(6 medios)       (noticias mundiales)   hechos clave + incidentes
   └──────────────────┼───────────────────────┘
                      ▼
        Clasificador por palabras clave
   (geopolítica + Argentina / ciber + Argentina)
                      │
                      ├──► MITRE ATT&CK (técnicas del ataque)
                      ▼
              Motor del semáforo
     (días detonantes → ventanas → nivel diario)
                      ▼
               web/datos.json ──► GitHub Pages (la página)
```

No hay servidores ni bases de datos. Todo funciona con dos servicios gratuitos de GitHub:
- **GitHub Actions** ejecuta el programa en Python cada 6 horas y guarda los resultados en el propio repositorio.
- **GitHub Pages** publica la página web, que lee esos resultados.

### Reglas de la Fase 1 (sin inteligencia artificial)

**Alcance (desde el 30/10/2026):** la plataforma se centra en **LulzSec**. La línea de tiempo, el semáforo y las alertas solo muestran ataques de este actor (incidentes que lo nombran, reclamos de sus canales de Telegram y noticias que lo mencionan). Los ataques de otros actores no se muestran, pero se usan como **grupo de comparación** en la evaluación.

1. **Noticia geopolítica relevante**: menciona a Argentina y sus términos geopolíticos suman **2 puntos o más**. Valen 2 puntos Hamás, Irán, AMIA y Hezbolá; valen 1 punto Israel, Palestina, Gaza, Jerusalén, embajada y ONU. Así, "Argentina e Israel" sola no alcanza, pero "embajada argentina en Jerusalén" sí.
2. **Día detonante** (`semaforo.modo_detonantes`):
   - **`curado`** (por defecto): solo abren ventana los **hechos clave** de [`datos/hechos_clave.csv`](datos/hechos_clave.csv), revisados por el analista. Las noticias que antes abrían ventana (relevantes en **al menos 2 fuentes distintas** el mismo día) se proponen como **candidatos** en [`datos/candidatos_hechos_clave.csv`](datos/candidatos_hechos_clave.csv): **una fila por día**, con la noticia de mayor puntaje, su fuente, enlace y puntaje, y la cantidad de noticias y de fuentes. No se repiten días ni noticias, y no se proponen días que ya tienen un hecho clave. El analista los revisa y, si corresponde, los pasa a mano a `hechos_clave.csv`.
   - **`automatico`**: el comportamiento anterior; también abren ventana los días con noticias relevantes de 2 o más fuentes.
   - **Motivo del cambio:** con la regla automática, a medida que se completaba GDELT, casi cualquier mención de Argentina junto con AMIA o Irán abría una ventana; las ventanas se encadenaban, cubrían más de la mitad de los días y la razón de los hacktivistas quedaba cerca de 1 (azar). Ver la decisión D35.
   - **Consecuencia:** en vivo, el semáforo pasa a amarillo cuando el analista carga un hecho clave; la lista de candidatos es la bandeja de entrada de la alerta temprana.
3. **Ventana de vigilancia**: cada día detonante abre una ventana de **21 días** (antes, 7). Si llega otro detonante con la ventana todavía abierta, la ventana se extiende.
4. **Noticia de ataque**: contiene un término cibernético (hackeo, filtración de datos, DDoS, hacktivistas, gob.ar, Cyber Dragonz, LulzSec Muslims, REM, etc.) **y** menciona a Argentina.
5. **Reclamo en Telegram**: un mensaje de los canales públicos de los grupos (LulzSec Muslims, LulzSec Black) cuenta como ataque reclamado si menciona a Argentina, un dominio `.ar` o la bandera 🇦🇷, **y** tiene una señal de ataque (término cibernético, un dominio `.ar`, "down", un enlace a check-host, "leak", etc.). Es lo que el grupo **dice** que hizo: se muestra como "reclamo del grupo, sin verificar".
6. **Rojo**: aparece un ataque de LulzSec dentro de una ventana abierta. Los ataques fuera de cualquier ventana se muestran como alertas **informativas**, porque sirven para evaluar el modelo.

Todos los números se pueden cambiar en [`config/config.json`](config/config.json).

---

## 3. Fuentes

| Fuente | Tipo | Estado (prueba del 12/10/2026) |
|---|---|---|
| [The Record](https://therecord.media/feed) | Ciberseguridad (EN) | ✅ |
| [BleepingComputer](https://www.bleepingcomputer.com/feed/) | Ciberseguridad (EN) | ✅ |
| [The Hacker News](https://feeds.feedburner.com/TheHackersNews) | Ciberseguridad (EN) | ✅ |
| [WeLiveSecurity – ESET](https://www.welivesecurity.com/es/rss/feed/) | Ciberseguridad (ES) | ✅ (la dirección `/es/feed/` da error 404) |
| [Infobae](https://www.infobae.com/arc/outboundfeeds/rss/) | Medio argentino | ✅ |
| [La Nación](https://www.lanacion.com.ar/arc/outboundfeeds/rss/?outputType=xml) | Medio argentino | ✅ |
| [GDELT DOC 2.0 API](https://blog.gdeltproject.org/gdelt-doc-2-0-api-debuts/) | Noticias mundiales, con historial | ✅ (con límite de uso estricto; ver limitaciones) |
| [MITRE ATT&CK](https://github.com/mitre/cti) | Catálogo de técnicas | ✅ |
| Telegram: [LulzSec Muslims](https://t.me/s/Luls_sec_muslims) y [LulzSec Black](https://t.me/s/LulzSecBlack) | Canales públicos de los propios grupos (reclamos) | agregado el 30/10/2026, en prueba |

**Telegram.** Se lee la vista web pública de cada canal (`t.me/s/<canal>`), la misma que se ve en el navegador sin iniciar sesión: no se usa ninguna cuenta ni clave. Solo se guarda el texto del mensaje (recortado) y el enlace; nunca archivos, imágenes ni enlaces de descarga, para no republicar datos filtrados. Los grupos privados (enlaces `t.me/+…`) no tienen vista web y **no** se monitorean. Lo que un grupo publica es un reclamo: sirve para fechar el ataque y conocer la motivación declarada, pero no prueba que haya ocurrido.

La página muestra en cada revisión el estado de cada fuente, en la sección "Estado de las fuentes y metodología".

---

## 4. Organización del repositorio

```
Tfm/
├── config/
│   ├── config.json            ← palabras clave, fuentes, días de la ventana, umbrales
│   └── mitre_mapeo.json       ← reglas palabra → técnica MITRE ATT&CK
├── datos/
│   ├── incidentes_historicos.csv  ← ATAQUES conocidos (carga manual)
│   ├── hechos_clave.csv           ← HECHOS geopolíticos de referencia (carga manual)
│   ├── gdelt_historico.json       ← noticias GDELT ago-2023 → jul-2024 (se completa solo, por partes)
│   ├── noticias_vivo.json         ← archivo propio de noticias relevantes vistas en vivo
│   ├── mitre_tecnicas.json        ← nombres oficiales de las técnicas usadas
│   └── estado_fuentes.json        ← diagnóstico de la última revisión
├── monitor/                   ← programa en Python
│   ├── fuentes/rss.py, gdelt.py   ← conectores
│   ├── clasificador.py            ← reglas de palabras clave
│   ├── semaforo.py                ← lógica verde / amarillo / rojo
│   ├── historico.py               ← modo histórico
│   ├── mitre.py                   ← catálogo ATT&CK
│   ├── procesar.py                ← proceso completo
│   └── ia/                        ← FASE 2 (IA: Haiku clasifica, Sonnet informa)
├── web/                       ← la página (HTML + CSS + JavaScript, sin librerías; mapa_ar.js = mapa)
│   └── datos.json                 ← resultado que lee la página (se genera solo)
├── tests/test_reglas.py       ← pruebas automáticas de las reglas
├── docs/decisiones_tecnicas.md← decisiones de diseño (para la memoria del TFM)
├── memoria/Memoria_TFM.docx   ← memoria de trabajo en Word (se actualiza con cada avance)
└── .github/workflows/
    ├── actualizar.yml         ← cada 6 h: recolecta, calcula, guarda y publica
    ├── historico.yml          ← cada hora, hasta completarlo: descarga el histórico de GDELT
    └── verificar.yml          ← prueba los cambios antes de unirlos a main
```

---

## 5. Modo histórico y carga manual de incidentes

Los feeds RSS solo muestran las últimas noticias, así que el período histórico (**agosto 2023 – 11/10/2026**, extendido desde el caso de estudio original ago 2023 – jul 2024) se arma con tres fuentes:

1. **GDELT**: se descarga automáticamente **por partes**. La tarea *Completar histórico* corre cada hora, avanza lo que GDELT permite y guarda el progreso en `datos/gdelt_historico.json`. En total son unas 200 consultas; según cuánto limite GDELT, el histórico tarda entre unas horas y un par de días en completarse. Mientras tanto, la página muestra un aviso.
2. **`datos/hechos_clave.csv`**: hechos geopolíticos de referencia (7 de octubre de 2023, anuncio del traslado de la embajada, fallo AMIA, etc.). Cada uno abre una ventana por sí solo. ⚠️ Están marcados como `verificado = no`: revisá las fechas y completá la columna `fuente_url`.
3. **`datos/incidentes_historicos.csv`**: los ataques conocidos que documentes en tu investigación.

### Columnas de `incidentes_historicos.csv`

| Columna | Qué poner | Ejemplo |
|---|---|---|
| `id` | identificador único | `INC-001` |
| `fecha` | fecha del ataque, formato AAAA-MM-DD | `2024-02-08` |
| `fecha_precision` | dia / mes / aproximada / desconocida (las desconocidas no entran al cálculo) | `dia` |
| `grupo` | actor que lo reivindica | `Cyber Dragonz` |
| `tipo_actor` | hacktivista / cibercriminal / estatal / desconocido (grupo de comparación) | `hacktivista` |
| `objetivo` | organización atacada | `Municipalidad de X` |
| `dominio_objetivo` | sitio web afectado | `x.gob.ar` |
| `sector` | gobierno, salud, educación, finanzas, medios… | `gobierno` |
| `tipo_ataque` | defacement, ddos, filtracion, otro | `ddos` |
| `tecnicas_mitre` | IDs ATT&CK separados por `;` | `T1498;T1499` |
| `descripcion` | resumen breve | |
| `motivacion_declarada` | lo que dice el grupo | `respuesta al traslado de la embajada` |
| `fuente_nombre` / `fuente_url` | de dónde sale el dato | medio, Telegram, X… |
| `confianza` | alta / media / baja | `media` |
| `verificado` | si / no | `si` |
| `nota` | observaciones de la revisión | |

**Cómo editarlo sin instalar nada:** en GitHub abrí el archivo, pulsá el ícono del lápiz ✏️, agregá una fila por incidente y pulsá **Commit changes**. La página se actualiza sola en unos minutos. Las filas cuyo `id` empieza con `EJEMPLO` se ignoran.

> Consejo: si usás Excel o Google Sheets, guardá como **CSV UTF-8** para no perder las tildes.

---

### Evaluación del modelo
La página incluye una tabla **"Evaluación del modelo"** que responde: *¿los ataques caen dentro de las ventanas de vigilancia más de lo esperable por azar?* Para cada tamaño de ventana (3, 7, 14 y 21 días) y cada tipo de actor muestra cuántos ataques cayeron dentro, la **cobertura** (porcentaje de días cubiertos por ventanas = lo esperable por azar) y la **razón** entre ambos (mayor que 1 = a favor de la hipótesis). Los cibercriminales funcionan como grupo de comparación.

## 6. Cómo replicar la plataforma (sin instalar nada)

1. **Copiá el repositorio**: en GitHub pulsá **Fork**, o creá un repositorio nuevo y subí estos archivos.
2. **Activá GitHub Pages**: *Settings → Pages → Build and deployment → Source:* **GitHub Actions**.
3. **Dale permiso de escritura a Actions**: *Settings → Actions → General → Workflow permissions:* **Read and write permissions** → *Save*.
4. **Hacé la primera ejecución**: pestaña *Actions → Actualizar monitor → Run workflow*. Tarda unos 2–5 minutos. El histórico de GDELT se completa solo en segundo plano (*Actions → Completar histórico*, cada hora).
5. Abrí `https://<tu-usuario>.github.io/<repositorio>/`.

A partir de ahí la revisión corre sola cada 6 horas (00:17, 06:17, 12:17 y 18:17 UTC).

**Opciones del botón *Run workflow*:**
- `actualizar`: revisión normal.
- `recalcular`: recalcula el semáforo sin descargar noticias. Sirve después de cambiar `config.json`.
- `historico`: borra el histórico de GDELT y vuelve a empezar la descarga, que sigue por partes.

### Probarlo en una computadora (opcional)
```bash
pip install -r requirements.txt
python -m unittest -v              # pruebas
python -m monitor actualizar       # revisión completa
python -m http.server -d web 8000  # abrir http://localhost:8000
```

---

## 7. Fase 2: inteligencia artificial (activa desde el 28/11/2026)

El código está en `monitor/ia/`:
- **Claude Haiku 5.5** (`claude-haiku-5-5`) clasifica cada noticia nueva del modo en vivo (una sola vez, en lotes de 20). **No cambia el semáforo**: se usa para comparar con las reglas. La página muestra el porcentaje de acuerdo y cada discrepancia con la justificación de la IA.
- **Claude Sonnet 5.5** (`claude-sonnet-5-5`) redacta un informe de inteligencia cuando hay alerta (amarillo o rojo). Solo vuelve a redactarlo si cambia la situación (un nuevo detonante o ataque). Cada afirmación cita una fuente numerada; los enlaces salen siempre de los datos de la plataforma, nunca del modelo.
- Archivos que genera: `datos/ia_clasificaciones.json` (caché), `datos/ia_informes.json` (todos los informes) y `datos/ia_uso.json` (tokens usados; la página muestra el costo estimado del mes).

Configuración (`config/config.json` → `ia`):
- `activada`: interruptor general.
- `generar_informe_solo_en_rojo`: `false` = informe en amarillo y rojo; `true` = solo en rojo.

Para replicarlo:
1. Crear una API key en la Claude Console y cargar crédito.
2. *Settings → Secrets and variables → Actions → New repository secret*, con nombre `ANTHROPIC_API_KEY` y como valor la clave. **La clave nunca se escribe en el código.**
3. Si falta la clave o la API falla, la revisión continúa igual que en la Fase 1.

---

## 8. Fase 3: alertas por Telegram (difusión)

Cierra el ciclo de inteligencia: cuando cambia la situación, la plataforma envía un aviso a Telegram. El código está en `monitor/alertas.py`.

**Cuándo avisa** (solo si algo cambió desde el último aviso):
- Se abre una ventana de vigilancia (amarillo) o un hecho clave nuevo la extiende.
- Aparece un ataque del actor en foco dentro de la ventana (rojo).
- La IA redacta un informe de inteligencia nuevo (se envía su resumen ejecutivo).
- La ventana se cierra y el semáforo vuelve a verde.

El último estado avisado se guarda en `datos/alertas_estado.json`. La primera vez solo se registra la situación, sin avisar, para no enviar avisos viejos. Si Telegram falla, el aviso se reintenta en la revisión siguiente y la revisión nunca se detiene.

Configuración (`config/config.json` → `alertas`): `activadas`, `avisar_informe`, `avisar_cierre` y `url_web`.

Para replicarlo:
1. En Telegram, hablar con **@BotFather**, enviar `/newbot` y seguir los pasos: entrega el **token** del bot.
2. Enviarle cualquier mensaje al bot nuevo y abrir `https://api.telegram.org/bot<TOKEN>/getUpdates`: el número de `"chat":{"id": ...}` es el **chat id**.
3. *Settings → Secrets and variables → Actions → New repository secret*: crear `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID`. **Nunca se escriben en el código.**
4. *Actions → Probar alerta de Telegram → Run workflow*: llega un mensaje de prueba. Si no llega, el registro de esa ejecución dice el motivo.

---

## 9. Limitaciones conocidas

- **Palabras clave**: hay falsos positivos (noticias que mencionan los términos sin relación real) y falsos negativos (ataques descritos con otras palabras). La Fase 2 busca reducir ambos.
- Solo se analizan el **título y el resumen** de cada noticia, no el texto completo.
- La DOC API de GDELT devuelve como máximo 250 artículos por consulta. Se piden ordenados por relevancia, y los tramos que llegan a ese máximo quedan marcados como "saturados" en `gdelt_historico.json`. En los días de mucha cobertura (por ejemplo, la visita a Israel en febrero de 2024) puede faltar parte de los artículos.
- GDELT limita la frecuencia de consultas y los servidores de GitHub son compartidos, así que muchas consultas se rechazan y se reintentan más tarde.
- Los grupos hacktivistas suelen anunciar sus ataques en Telegram o X, fuentes que esta fase no monitorea. Por eso existe la carga manual de incidentes.
- El semáforo indica **correlación temporal**, no atribución.

---

## 10. Créditos y licencias de los datos

- [The GDELT Project](https://www.gdeltproject.org/): uso libre con atribución.
- [MITRE ATT&CK®](https://attack.mitre.org/): © The MITRE Corporation, usado según sus [términos de uso](https://attack.mitre.org/resources/legal-and-branding/terms-of-use/).
- Los titulares y enlaces pertenecen a sus medios. La plataforma solo guarda el título, un resumen breve y el enlace.

Las decisiones técnicas y su justificación están en [`docs/decisiones_tecnicas.md`](docs/decisiones_tecnicas.md).
