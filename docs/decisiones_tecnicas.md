# Decisiones técnicas

Registro de las decisiones de diseño de la plataforma, con su motivo y las alternativas descartadas. Sirve como base para el capítulo de metodología e implementación de la memoria del TFM.

Formato de cada decisión: **contexto → decisión → motivo → alternativas descartadas / consecuencias**.

---

## A. Arquitectura

### D1. Arquitectura sin servidor: GitHub Actions + GitHub Pages
- **Contexto:** la plataforma debe funcionar sin infraestructura propia, sin costo y sin instalar nada en la computadora del autor.
- **Decisión:** GitHub Actions ejecuta el proceso de recolección y análisis cada 6 horas, y GitHub Pages publica una web estática que lee el resultado (`web/datos.json`).
- **Motivo:** el servicio es gratuito para repositorios públicos, no requiere mantener un servidor, el proceso queda auditable (cada ejecución deja un registro en *Actions*) y el repositorio sirve también como portfolio.
- **Descartado:** un servidor propio o un VPS (costo y mantenimiento), funciones *serverless* de nube comercial (requieren cuenta y tarjeta) y bases de datos externas.
- **Consecuencias:** la frecuencia mínima razonable es de horas, no de minutos, porque GitHub puede retrasar los *cron* programados. Para alerta temprana de hacktivismo, una resolución de 6 horas es adecuada.

### D2. Los datos se guardan en el propio repositorio (git como base de datos)
- **Decisión:** después de cada ejecución, el *workflow* hace un *commit* de `datos/` y `web/datos.json`.
- **Motivo:** queda un historial versionado y reproducible de lo que la plataforma "sabía" en cada momento. Esto es útil para la evaluación del TFM y como trazabilidad de inteligencia. No requiere servicios externos.
- **Consecuencias:** se guardan solo las noticias potencialmente relevantes (ver D10) para que el repositorio no crezca de forma descontrolada.

### D3. Python con dos dependencias mínimas
- **Decisión:** Python 3.12 con `requests` (HTTP) y `feedparser` (RSS/Atom), con versiones fijadas en `requirements.txt`.
- **Motivo:** es el lenguaje estándar en CTI, legible para no programadores y con pocas dependencias, lo que reduce la superficie de ataque de la cadena de suministro y simplifica la replicación.

### D4. La web es HTML/CSS/JavaScript sin librerías ni CDN
- **Decisión:** la línea de tiempo se dibuja con SVG generado a mano en `web/app.js`.
- **Motivo:** no hay dependencias externas que puedan romperse o rastrear al visitante, carga rápido y funciona igual en GitHub Pages que abriendo el archivo localmente. Incluye modo oscuro, diseño adaptable a celular y una tabla accesible con todos los eventos.

### D5. Toda la lógica de alertas se calcula en Python, no en el navegador
- **Decisión:** Python precalcula la **serie diaria de niveles**, los periodos de vigilancia y las alertas. La web solo filtra por fechas y muestra los datos.
- **Motivo:** hay una única fuente de verdad, con la misma lógica probada por los tests (`tests/test_reglas.py`). El modo histórico y el modo en vivo usan exactamente el mismo algoritmo.
- **Consecuencia:** al cambiar un parámetro en `config.json` hay que recalcular. El *workflow* lo hace automáticamente al detectar cambios en `config/` o en los CSV.

### D6. Configuración externa en JSON
- **Decisión:** las palabras clave, los pesos, las fuentes, los umbrales y la ventana de vigilancia están en `config/config.json`. Las reglas MITRE están en `config/mitre_mapeo.json`.
- **Motivo:** el analista puede ajustar el modelo desde la web de GitHub sin tocar el código. Además, separa el "conocimiento de dominio" del "código".

---

## B. Fuentes

### D7. Selección y validación de las fuentes RSS
- **Prueba realizada:** el 12/10/2026, desde los servidores de GitHub Actions.
- **Resultado:** los seis feeds solicitados funcionan. Para WeLiveSecurity (ESET) la dirección correcta es `https://www.welivesecurity.com/es/rss/feed/` (`/es/feed/` responde 404). Para Infobae, la dirección correcta es `/arc/outboundfeeds/rss/` (`/feeds/rss/` responde 404).
- **Decisión:** se usan los seis feeds. Cada revisión registra el estado de cada uno (`datos/estado_fuentes.json`) y la web lo muestra. Si un feed se cae, el resto sigue funcionando.
- **Combinación de fuentes:** los medios especializados en ciberseguridad (en inglés) detectan campañas reportadas internacionalmente. Los medios argentinos (en español) detectan hechos geopolíticos locales y ataques a organismos nacionales que no llegan a la prensa internacional.

### D8. GDELT DOC 2.0 API como fuente geopolítica con historial
- **Prueba realizada:** la API devuelve artículos de 2023–2024 consultando por rango de fechas (`startdatetime`/`enddatetime`). Por ejemplo, se obtuvieron 250 artículos para el 1–15 de febrero de 2024. El modo `TimelineVolRaw` devuelve el volumen diario de todo el periodo en una sola consulta.
- **Limitación detectada (medida en la verificación del 12/10/2026):** GDELT admite una consulta cada 5 segundos por IP, pero los servidores de GitHub son compartidos y se reciben muchos HTTP 429. En la práctica salió **una consulta exitosa cada 20 segundos a 3,5 minutos**. Un mes de histórico con tramos de 3 días y 4 consultas superó los 30 minutos sin terminar.
- **Decisión:**
  - Unir las consultas en español e inglés en **una consulta geopolítica** y **una consulta ciber**, para hacer la mitad de pedidos.
  - Ante un 429, reintentar con espera creciente (20, 40 s). Si una consulta falla, la revisión continúa y el error queda en el diagnóstico de fuentes.
  - Pedir los artículos **ordenados por relevancia** (`sort=HybridRel`). Como la API corta en 250, conviene que esos 250 sean los más pertinentes y no simplemente los más recientes.

### D8b. En el modo en vivo, los feeds RSS son la fuente principal y GDELT es complementario
- **Diagnóstico (12/10/2026, comando `python -m monitor diagnostico`):** de 5 consultas de prueba a GDELT desde GitHub Actions, 3 fueron rechazadas por exceso de uso (HTTP 429), aun con 10 segundos entre consultas. Las que respondieron devolvieron pocos artículos en las últimas 24 horas y 7 días. En la misma ejecución, los 6 feeds RSS respondieron sin errores.
- **Decisión:** el semáforo en vivo se apoya en los RSS. GDELT se consulta en cada revisión con un solo reintento, para no demorarla. Si falla, el error queda en el diagnóstico de fuentes y la revisión continúa.
- **Consecuencia para la memoria:** GDELT resulta mucho más valioso para el análisis **histórico** (cobertura global y retrospectiva) que para la **alerta en tiempo real**, donde su límite de uso desde infraestructura compartida lo hace poco fiable.

### D9. El histórico de GDELT se descarga por partes y de forma reanudable
- **Medición:** las consultas geopolíticas llegan al tope de 250 artículos incluso en tramos de 3 días alrededor de hechos clave (febrero de 2024). Las consultas ciber traen entre 0 y 4 artículos por tramo.
- **Decisión:**
  - **Tramos distintos por tipo:** 2 días para la geopolítica y 30 días para la ciber. Son 196 consultas para el año del caso de estudio.
  - **Descarga reanudable:** `datos/gdelt_historico.json` registra los tramos ya descargados. Cada ejecución continúa donde quedó la anterior, con un **presupuesto de 40 minutos**, y se detiene antes si GDELT rechaza 3 consultas seguidas.
  - **Workflow propio** (`historico.yml`) cada hora. Cuando el histórico está completo, termina en segundos sin hacer consultas.
- **Motivo:** cumplir con los límites de un servicio gratuito, no perder progreso si una ejecución se corta y no bloquear la revisión en vivo, que sigue en su propio *workflow* cada 6 horas.
- **Descartado:** descargar todo en una sola ejecución (no termina dentro de los límites de tiempo) y usar los archivos crudos de eventos de GDELT 1.0/2.0 (gigabytes de descarga, sin titulares).
- **Transparencia:** los tramos que llegan al tope se marcan `saturado: true`, y la web informa si el histórico está completo.

### D10. Archivo propio de noticias en vivo
- **Contexto:** los feeds RSS solo muestran las últimas 5–100 noticias; lo anterior desaparece.
- **Decisión:** cada revisión agrega a `datos/noticias_vivo.json` las noticias nuevas que mencionan a Argentina **y** contienen algún término geopolítico o cibernético. Se conservan 400 días.
- **Motivo:** la plataforma construye su propio historial desde el día en que empieza a funcionar. Se guardan también noticias con puntaje bajo, para poder recalcular si se cambian los umbrales.
- **Descartado:** guardar todas las noticias (decenas de MB por año en el repositorio).

### D11. Carga manual de incidentes y hechos clave (CSV)
- **Contexto:** los ataques hacktivistas se anuncian sobre todo en Telegram y X, y la prensa no recoge todos. No existe un registro público y estructurado de los incidentes del caso de estudio.
- **Decisión:** `datos/incidentes_historicos.csv` (ataques) y `datos/hechos_clave.csv` (hechos geopolíticos de referencia), editables desde la web de GitHub. Las columnas siguen campos habituales en CTI: actor, objetivo, sector, TTP (MITRE), fuente, **confianza** y **verificado**.
- **Regla:** un hecho clave abre una ventana de vigilancia por sí solo, porque es un hecho verificado por el analista. Un incidente cargado cuenta siempre como ataque.
- **Nota de integridad:** los hechos clave incluidos se cargaron con fecha y descripción, pero sin URL de fuente y con `verificado = no`. El autor debe completarlos y verificarlos. El CSV de incidentes se entrega solo con una fila de ejemplo, que se ignora; no se inventaron incidentes.

---

## C. Clasificación (Fase 1)

### D12. Normalización y búsqueda por palabra completa
- **Decisión:** el texto se pasa a minúsculas, sin tildes ni HTML, y los términos se buscan como **palabras completas**. Por ejemplo, "iran" no coincide con "Irán" dentro de "tirano".
- **Motivo:** reduce los falsos positivos por coincidencias parciales y permite escribir las palabras clave sin preocuparse por tildes o mayúsculas.

### D13. Puntaje geopolítico ponderado + mención obligatoria de Argentina
- **Decisión:** cada término geopolítico tiene un peso (1 o 2). Una noticia es relevante si **menciona a Argentina** y suma ≥ 2 (umbral configurable).
- **Motivo:** "Argentina" e "Israel" aparecen juntas en muchas noticias irrelevantes (deportes, comercio). Los términos con más carga de conflicto (Hamás, Irán, AMIA, Hezbolá) pesan 2. Los términos de contexto (Israel, Palestina, embajada, ONU) pesan 1 y necesitan otro término para disparar.
- **Clasificación sobre título y resumen:** en GDELT solo se dispone del título. La consulta a GDELT funciona como prefiltro (busca en el texto completo), pero la regla se aplica sobre el título para evitar que cualquier noticia de Medio Oriente publicada por un medio argentino active la alerta.

### D14. Corroboración: al menos 2 fuentes distintas por día
- **Decisión:** un día es detonante solo si las noticias relevantes provienen de **≥ 2 fuentes distintas** (configurable).
- **Motivo:** es un principio básico de inteligencia (corroboración independiente). Evita que una sola nota, o un mismo medio que publica varias notas, abra una ventana.

### D15. Detección de ataques: término cibernético + Argentina
- **Decisión:** una noticia es "ataque" si contiene un término cibernético y menciona a Argentina (o un dominio `.gob.ar`). Si una noticia es a la vez geopolítica y de ataque, se clasifica como **ataque**, y sus términos geopolíticos se conservan como contexto.
- **Términos genéricos excluidos:** se descartaron "filtración" y "leaked" a secas porque en la prensa argentina se usan mucho para filtraciones políticas (audios, documentos). Se usan frases más específicas ("filtración de datos", "datos filtrados").

### D16. "REM" solo en mayúsculas
- **Decisión:** las siglas ambiguas (`terminos_sensibles_mayusculas`) solo cuentan si aparecen escritas en MAYÚSCULAS como palabra aislada.
- **Motivo:** "rem" en minúsculas aparece en otros contextos (por ejemplo, "fase REM" del sueño en notas de salud, o fragmentos de palabras).

### D17. Mapeo a MITRE ATT&CK por reglas
- **Decisión:** `config/mitre_mapeo.json` asocia expresiones con técnicas Enterprise ATT&CK:
  - defacement → **T1491.002** External Defacement
  - DDoS / sitio caído → **T1498** Network DoS, **T1499** Endpoint DoS
  - filtración de datos → **T1213** Data from Information Repositories, **T1567** Exfiltration Over Web Service
  - explotación → **T1190**, credenciales → **T1078**, ransomware → **T1486**, phishing → **T1566**
- Los nombres y enlaces oficiales se descargan en cada ejecución del paquete STIX de MITRE (`github.com/mitre/cti`), con una copia local por si falla la descarga.
- **Motivo:** el hacktivismo del caso de estudio usa sobre todo defacement, DDoS y filtraciones. Mapear a ATT&CK permite comparar con otros informes de CTI.
- **Limitación:** el mapeo es indicativo, porque se basa en cómo la prensa describe el ataque.

---

## D. Semáforo

### D18. Ventana de vigilancia de 7 días, configurable, con fusión de ventanas
- **Decisión:** cada día detonante abre una ventana `[día, día + 7]`. Si un detonante cae dentro de una ventana abierta, la ventana se **extiende** y se forma un único "periodo de vigilancia".
- **Motivo:** los hechos geopolíticos suelen llegar en racimos (anuncio, reacciones, viaje), y fusionarlos evita alertas amarillas duplicadas. Los 7 días son un valor inicial razonable para campañas hacktivistas de respuesta rápida, y la memoria puede analizar la sensibilidad a 3, 7 y 14 días cambiando `ventana_vigilancia_dias`.

### D19. Rojo persistente hasta el cierre de la ventana
- **Decisión:** después del primer ataque dentro de un periodo, el nivel queda en **rojo** hasta que el periodo termina.
- **Motivo:** la campaña sigue activa mientras dure la ventana. Bajar a amarillo al día siguiente del ataque transmitiría una falsa sensación de seguridad.

### D20. Alertas informativas para ataques sin detonante
- **Decisión:** los ataques fuera de cualquier ventana no cambian el semáforo, pero se listan como alertas "info".
- **Motivo:** permiten **evaluar el modelo**. Un ataque sin detonante previo puede indicar un detonante no detectado (falso negativo del carril geopolítico) o actividad no ligada a la geopolítica. Para la memoria se puede calcular qué proporción de ataques cayó dentro de ventanas, que funciona como una medida de capacidad de anticipación.

---

## E. Automatización y calidad

### D21. Horario: cada 6 horas, en el minuto 17
- **Decisión:** `cron: "17 */6 * * *"`.
- **Motivo:** GitHub recomienda evitar el minuto 0, porque concentra la carga y produce retrasos.

### D22. Workflows separados para producción, histórico y verificación
- `actualizar.yml` (rama principal): se ejecuta por programación, manualmente o al cambiar la configuración. Guarda los datos y publica la web.
- `historico.yml`: cada hora, hasta completar el histórico de GDELT (ver D9). Comparte con `actualizar.yml` un grupo de concurrencia, así que nunca escriben datos a la vez.
- `verificar.yml` (ramas de desarrollo y *pull requests*): ejecuta los tests y una revisión real contra las fuentes **sin guardar nada**. Deja la web resultante como *artifact* descargable.
- **Motivo:** probar los cambios con datos reales antes de que afecten a la plataforma publicada.

### D23. Tests automáticos de las reglas
- `tests/test_reglas.py` comprueba la clasificación (geo, ataque, REM, técnicas MITRE) y el semáforo (verde, amarillo, rojo, corroboración, fusión de ventanas, ventana configurable). Se ejecutan en cada *workflow* antes de procesar datos.

### D24. Secretos
- Ninguna credencial va en el código. La Fase 2 leerá `ANTHROPIC_API_KEY` desde los **secretos de GitHub Actions**, que se inyectan como variable de entorno y GitHub oculta en los registros.

---

## E2. Evaluación (agregado el 14/10/2026)

### D26. Grupo de comparación por tipo de actor
- **Contexto:** el autor decidió incluir ataques contra el Estado argentino **vinculados o no** a conflictos geopolíticos.
- **Decisión:** cada incidente lleva `tipo_actor` (hacktivista / cibercriminal / estatal / desconocido). El módulo `monitor/evaluacion.py` compara, para cada tipo, el porcentaje de ataques dentro de las ventanas con la **cobertura** (porcentaje de días cubiertos por ventanas, es decir, lo esperable por azar). La métrica principal es la **razón** entre ambos.
- **Motivo:** sin grupo de comparación el análisis queda sesgado (solo se mirarían los casos que confirman la hipótesis). Si los hacktivistas tienen una razón claramente mayor que 1 y los cibercriminales cercana a 1, el contexto geopolítico anticipa el hacktivismo.
- **Sensibilidad:** se evalúan ventanas de 3, 7, 14 y 21 días (`evaluacion.ventanas_sensibilidad`).

### D27. Incidentes con fecha desconocida
- **Decisión:** la columna `fecha_precision` (dia / mes / aproximada / desconocida) acompaña a cada incidente. Los de fecha **desconocida** se listan en la página, pero **no** entran a la línea de tiempo ni al semáforo ni a la evaluación.
- **Motivo:** asignarles una fecha arbitraria distorsionaría los resultados. Las fechas por mes se ubican el día 1 y se señalan en la página como imprecisas.

### D28. Extensión del período histórico hasta la actualidad
- **Decisión (del autor, 14/10/2026):** el período histórico pasa a ser **01/08/2023 – 11/10/2026**, el día anterior al inicio del monitoreo en vivo. El caso de estudio original (ago 2023 – jul 2024) se conserva como período predefinido en la web.
- **Motivo:** la búsqueda de incidentes mostró varios ataques de LulzSec Muslims en agosto de 2024, inmediatamente después del período original.
- **Implementación:** la descarga por partes de GDELT conserva lo ya descargado y solo agrega los tramos nuevos. Un tramo que antes terminaba en el límite anterior se vuelve a descargar completo. Pasa de 196 a unos 620 tramos, por lo que el histórico tardará varios días más en completarse.

### D29. Robustez: evaluación con y sin los incidentes de confianza baja
- **Contexto:** la segunda lista de candidatos (agosto 2024 – hoy) incluye varias reivindicaciones de grupos de ransomware sin confirmación oficial.
- **Decisión (del autor, 14/10/2026):** cargar **todos** los candidatos, igual que en la primera lista, y calcular la evaluación en dos variantes: con todos los incidentes y solo con los de confianza media o alta. La web permite alternar entre ambas.
- **Motivo:** mantener el mismo criterio en todo el período y no vaciar el grupo de comparación (la mayoría de los incidentes de confianza baja son cibercriminales), sin resignar rigor. Si las conclusiones se mantienen en ambas variantes, el resultado es más robusto.

### D30. Verificación del analista y confianza derivada del Código Almirantazgo
- **Contexto:** el autor verificó 10 incidentes (18/10/2026) y asignó a cada uno un código del Almirantazgo (fiabilidad de la fuente A–F y credibilidad de la información 1–6).
- **Decisión:** esos incidentes se marcan `verificado = si`, el código se guarda en `codigo_almirantazgo` y la **confianza** pasa a derivarse del código: **alta** si la fuente es A o B y la credibilidad 1 o 2; **media** si la fuente es A, B o C y la credibilidad hasta 3; **baja** en el resto. La evaluación suma una tercera variante, **"Solo verificados"**.
- **Motivo:** el análisis del autor reemplaza la estimación inicial hecha durante la búsqueda automática, con una regla explícita y reproducible.

### D31. Una noticia de ataque por día en el grupo detectado automáticamente
- **Contexto:** al avanzar la descarga de GDELT aparecieron cinco artículos italianos sobre la misma filtración (licencias de conducir, 17/04/2024), contados como cinco ataques.
- **Decisión:** en el grupo "detectado en noticias" de la evaluación se cuenta **un solo evento por día**. Los incidentes cargados a mano no se agrupan.
- **Limitación detectada:** el clasificador por palabras clave tomó como ataque una nota sobre la detención de personas que amenazaron con bombas, que no es un ciberataque: es un falso positivo a tratar en la Fase 2 (IA).

### D32. Los resultados cambian a medida que se completa el histórico
- Con más noticias de GDELT hay más días detonantes y las ventanas cubren más días (con 21 días, la cobertura pasó de cerca del 30 % a cerca del 36 %). Las razones se recalculan solas y no deben citarse como definitivas hasta que el histórico esté completo. Si la cobertura sigue creciendo, habrá que **recalibrar el umbral de detonante** (por ejemplo, exigir 3 fuentes por día) para que las ventanas sigan siendo selectivas.

### D33. Incidentes descartados por el analista
- **Contexto:** al verificar, el autor determinó que INC-001 (Cyber Dragonz, Biblioteca del Congreso) , INC-003 (REM, credenciales de la AMIA y milei.com.ar) e INC-022 (hackers de origen egipcio contra la AFA) **no guardan relación con el Estado argentino**, que es el objeto del estudio.
- **Decisión:** se marcan `decision = descartado` con su motivo. No se borran: se listan en la página con el motivo (trazabilidad), pero no entran a la línea de tiempo, al semáforo ni a la evaluación.
- **Observación metodológica:** 4 de los 5 hacktivistas verificados tienen fuentes de fiabilidad **D** (no siempre fiable). La variante "solo verificados" muestra la mayor diferencia entre hacktivistas y cibercriminales, pero se apoya en fuentes débiles. La variante "confianza media o alta" casi no conserva hacktivistas. Para la discusión, el resultado es **indicativo, no concluyente**, y la limitación principal es la escasez de fuentes fiables sobre hacktivismo (que se anuncia sobre todo en Telegram y X).

### D34. Monitoreo de los canales públicos de Telegram de los grupos
- **Contexto:** el hacktivismo se anuncia sobre todo en Telegram (D33) y el autor identificó los canales de LulzSec Muslims y LulzSec Black, además de un grupo privado.
- **Decisión (del autor, 30/10/2026):** "camino A": leer solo los **canales públicos** a través de su vista web (`t.me/s/<canal>`), cada 6 horas junto con las demás fuentes y sin cuenta ni claves. El grupo privado queda fuera: requeriría entrar con una cuenta (API de Telegram y una clave de sesión guardada como secreto) y publicar en un repositorio público contenido de un espacio cerrado.
- **Regla:** un mensaje es ataque **reclamado** si menciona a Argentina, un dominio `.ar` o la bandera 🇦🇷 y tiene una señal de ataque (término cibernético, dominio `.ar` o una palabra de `palabras_clave.senales_reclamo`, como "down" o "check-host"). Así, una proclama política que solo nombra a Argentina no se toma como ataque.
- **Valoración:** son fuentes primarias del **reclamo**, no prueba del ataque. Se muestran como "reclamo del grupo, sin verificar" y forman un grupo aparte en la evaluación ("Reclamos en Telegram", un evento por día). Para pasar a `incidentes_historicos.csv` deben pasar por la verificación del autor (Código Almirantazgo).
- **Ética:** solo se guarda el texto recortado del mensaje y su enlace; nunca archivos, imágenes ni enlaces de descarga.
- **Limitaciones:** cada lectura ve las últimas páginas del canal (unos 60 mensajes); si el canal desactiva la vista pública o es cerrado, la fuente deja de funcionar (se ve en "Estado de las fuentes").

### D35. Detonantes curados, ventana de 21 días y validación por tramos
- **Contexto (diagnóstico del autor, 30/10/2026):** con la regla automática había 227 días detonantes (agosto 2023 – hoy), porque cualquier noticia que mencionara a Argentina y sumara 2 puntos (por ejemplo, solo "AMIA" o "Irán") abría una ventana. Las ventanas se encadenaban, el semáforo cubría el 51,6 % de los días y la razón de los hacktivistas era 1,16, casi el azar. Al seguir avanzando GDELT, los días detonantes pasaron a 277 y la cobertura, con 7 días, al 63 %.
- **Decisión (del autor):**
  1. `semaforo.modo_detonantes = "curado"`: solo abren ventana los hechos de `datos/hechos_clave.csv`. El modo `"automatico"` (comportamiento anterior) queda disponible.
  2. Las noticias que en modo automático serían detonantes se agregan a `datos/candidatos_hechos_clave.csv` para que el autor las revise: **una fila por día** (elegido por el autor frente a una fila por noticia, que daba unas 1.850 filas), con la noticia de mayor puntaje y la cantidad de noticias y fuentes. Sin duplicar: se omite un día que ya tiene candidato o hecho clave, o una noticia ya listada; los conteos de los candidatos pendientes se actualizan a medida que se completa GDELT.
  3. `ventana_vigilancia_dias` pasa de 7 a 21. Se mantiene la fusión de ventanas solapadas.
  4. La evaluación compara ambos modos con ventanas de 3, 7, 14, 21 y 30 días, separada en **calibración** (01/08/2023 – 31/12/2024), **validación** (01/01/2025 – hoy) y total. La web y la memoria muestran esa tabla.
- **Verificación:** la simulación del autor (16 hechos clave, 5 hacktivistas verificados) dio, para el período completo, 10,2 % / 0 de 5 (7 días), 17,6 % / 1 de 5 (14), 23,3 % / 4 de 5 con razón 3,4 (21) y 29,4 % / 5 de 5 con razón 3,4 (30). La evaluación de la plataforma reproduce esos valores (diferencias de una décima por la fecha de corte).
- **Consecuencias y límites:**
  - El semáforo en vivo ya no se enciende solo: depende de que el autor cargue hechos clave. La lista de candidatos es la bandeja de entrada.
  - Todo el resultado depende de los 16 hechos clave, que **todavía no están verificados**.
  - El tamaño de la ventana se eligió mirando todo el período. Los 4 ataques de LulzSec son de 2024 (calibración): el tramo de validación no tiene ningún ataque de LulzSec, así que todavía no hay validación fuera de muestra.

### D36. Plataforma centrada en LulzSec; los demás actores, solo como comparación
- **Decisión del autor (30/10/2026):** la plataforma se dedica a LulzSec (`alcance.actor_foco`). En la línea de tiempo, el semáforo, las alertas y las listas de incidentes sin fecha y descartados solo aparecen ataques de este actor: incidentes cuyo grupo lo nombra, reclamos de sus canales de Telegram y noticias que lo mencionan (`alcance.terminos_actor`).
- **Comparación:** a propuesta del asistente, y con acuerdo del autor, los ataques de otros actores no se borran: se usan en la evaluación como **grupo de comparación** (otros hacktivistas, cibercriminales, desconocidos). Sin él no se puede distinguir una razón alta de la casualidad.
- **Consecuencia:** el grupo foco tiene 4 ataques verificados (INC-002, INC-004, INC-005 e INC-006, LulzSec Muslims, todos de 2024). INC-020 (campaña hacktivista sin nombre contra la Cancillería) pasa al grupo "otros hacktivistas".

## F. Fase 2 (implementada el 28/11/2026)

### D25. Modelos y contrato de datos de la IA
- **Clasificación:** Claude Haiku 5.5 (`claude-haiku-5-5`), por su bajo costo y latencia, para procesar todas las noticias en cada revisión. Devolverá los mismos campos que el clasificador de reglas (`carril`, `puntaje`, `tecnicas`, `grupos`), más `confianza` y `justificacion`. Así se puede **comparar** con las reglas (evaluación A/B en la memoria) y el semáforo no cambia.
- **Informe:** Claude Sonnet 5.5 (`claude-sonnet-5-5`), solo cuando el nivel es rojo (configurable), para controlar el costo. Tendrá la estructura de un informe de inteligencia: BLUF, contexto, actividad observada, TTP, evaluación con lenguaje probabilístico estimativo, recomendaciones y fuentes.
- **Punto de integración único:** `monitor/ia/integracion.py`. Si `ia.activada` es `false`, o falta el secreto, la plataforma funciona exactamente igual que en la Fase 1.

### D37. Implementación de la Fase 2
- **Qué clasifica Haiku:** el almacén del modo en vivo (`datos/noticias_vivo.json`), que incluye noticias que las reglas luego descartan. Así la comparación mide posibles falsos positivos y falsos negativos de las reglas. Cada noticia se clasifica una sola vez (caché por URL).
- **Salida estructurada:** *tool use* forzado con esquema JSON; las respuestas se validan y normalizan.
- **Informe en amarillo y rojo:** el diseño original (D25) preveía solo rojo. Se extendió al amarillo para que la alerta temprana tenga su informe. El informe se guarda con una clave (periodo + nivel + detonantes + ataques) y no se vuelve a pedir mientras no cambie, así que el costo casi no varía. Configurable con `generar_informe_solo_en_rojo`. **Aprobado por el autor el 28/11/2026.**
- **Modo de llamada de Sonnet 5.5:** este modelo rechaza `tool_choice` forzado (`tool`/`any`), con un error HTTP 400. Para el informe se usa `tool_choice: auto` con la herramienta en modo `strict` (`additionalProperties: false` en cada objeto) y el pedido explícito de usarla, con esfuerzo `medium`. Haiku 5.5 sigue con el uso forzado.
- **Anti-alucinación:** fuentes numeradas, citas obligatorias por número, lista de fuentes armada desde los datos propios (nunca enlaces del modelo) y descarte de citas a números inexistentes.
- **Tolerancia a fallas:** cualquier error de la API se registra y la revisión continúa; lo no clasificado se reintenta en la siguiente revisión.
- **Costo:** se registran los tokens de cada llamada (`datos/ia_uso.json`) y la web muestra el costo estimado del mes.


### D38. Rediseño de la página (28/11/2026)
- **Pedido del autor:** pantalla principal con lo esencial, el resto en solapas; mapa de la República Argentina; informe de inteligencia en una ventana aparte, descargable.
- **Solapas con dirección propia** (`#resumen`, `#mapa`, …) para compartir enlaces directos; el selector de fechas solo aparece donde se usa.
- **Mapa:** contorno de Natural Earth (dominio público), simplificado e incluido en `web/mapa_ar.js` (sin conexión externa), con las Islas Malvinas. La provincia de cada incidente se deduce del objetivo (`monitor/provincias.py`); los organismos nacionales se ubican en CABA, sede del Gobierno nacional, marcados como "ubicación inferida". Es solo visual: no entra en ningún cálculo. Escala de color por tramos para que CABA no oculte al resto.
- **Informe:** ventana modal con el informe completo; descarga como HTML autónomo (tema claro) e impresión / PDF desde el navegador, sin librerías externas.

### D39. Fase 3: alertas por Telegram (11/12/2026)
- **Motivo:** completar el ciclo de inteligencia con la **difusión**. Hasta ahora la plataforma recolectaba, procesaba y analizaba, pero había que entrar a la página para enterarse de un cambio.
- **Canal: Telegram** (elegido por el autor frente al correo): llega al celular al instante y solo requiere crear un bot, sin contraseñas de correo.
- **Avisar solo cambios:** apertura o extensión de una ventana, ataque del actor en foco dentro de la ventana, informe nuevo de la IA y cierre. Se compara con el último estado avisado (`datos/alertas_estado.json`), así una situación que se mantiene no genera avisos repetidos cada 6 horas.
- **Primera ejecución sin aviso:** solo registra el estado actual, para no disparar avisos de situaciones viejas al configurar el bot.
- **Robustez:** si faltan los secretos no se envía nada; si Telegram falla, el estado no se marca como avisado y se reintenta en la revisión siguiente; un error nunca detiene la revisión.
- **Seguridad:** el token y el chat se leen de los secretos `TELEGRAM_BOT_TOKEN` y `TELEGRAM_CHAT_ID`; el registro nunca imprime la dirección de Telegram porque contiene el token.
- **Prueba manual:** workflow *Probar alerta de Telegram* (`python -m monitor alerta-prueba`), para que el autor compruebe la configuración desde GitHub.

---

## G. Limitaciones y consideraciones éticas

- El sistema mide **coincidencia temporal**, no atribución. Una alerta roja no prueba que el ataque fuera motivado por el hecho geopolítico.
- Las palabras clave tienen sesgo de idioma (español/inglés) y de cobertura mediática: los ataques a organismos pequeños pueden no llegar a la prensa.
- Solo se usan fuentes abiertas (OSINT). No se accede a canales cerrados ni se interactúa con actores.
- Por respeto a los derechos de los medios, se almacena solo el título, un resumen breve y el enlace de cada noticia.
