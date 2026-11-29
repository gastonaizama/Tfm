"""FASE 2 – Clasificación de noticias con Claude Haiku 5.5.

Qué clasifica: las noticias del modo en vivo (datos/noticias_vivo.json). Ese archivo guarda
toda noticia que menciona a Argentina y algún término geopolítico o cibernético, es decir,
también las que las reglas después descartan. Así se pueden medir las discrepancias en
ambos sentidos: lo que las reglas aceptan y la IA no (posible falso positivo de las reglas)
y lo que la IA acepta y las reglas no (posible falso negativo).

Caché: cada noticia se clasifica UNA sola vez (datos/ia_clasificaciones.json, por URL).
En cada revisión solo se envían las noticias nuevas, lo que mantiene el costo muy bajo.

El semáforo NO cambia con esta clasificación (decisión D25): se usa para la comparación
reglas vs. IA. Cambiar eso sería una decisión del autor.
"""
from datetime import datetime, timezone
from pathlib import Path

from ..config import DIR_DATOS, guardar_json, leer_json
from .api import ErrorIA, llamar_herramienta

ARCHIVO_CACHE = DIR_DATOS / "ia_clasificaciones.json"
PROMPT = Path(__file__).parent / "prompts" / "clasificacion.md"
TAMANO_LOTE = 20

HERRAMIENTA = {
    "name": "registrar_clasificacion",
    "description": "Registra la clasificación de cada noticia del lote, en el mismo orden y con su número.",
    "input_schema": {
        "type": "object",
        "properties": {
            "noticias": {
                "type": "array",
                "items": {
                    "type": "object",
                    "properties": {
                        "n": {"type": "integer", "description": "Número de la noticia en el lote"},
                        "categoria": {"type": "string", "enum": ["geo", "ataque", "ninguna"]},
                        "es_detonante": {"type": "boolean"},
                        "es_ataque_contra_argentina": {"type": "boolean"},
                        "grupos": {"type": "array", "items": {"type": "string"}},
                        "tecnicas_mitre": {"type": "array", "items": {"type": "string"}},
                        "confianza": {"type": "string", "enum": ["alta", "media", "baja"]},
                        "justificacion": {"type": "string"},
                    },
                    "required": ["n", "categoria", "es_detonante", "es_ataque_contra_argentina",
                                 "grupos", "tecnicas_mitre", "confianza", "justificacion"],
                },
            }
        },
        "required": ["noticias"],
    },
}


def _texto_lote(lote: list[dict]) -> str:
    partes = []
    for i, n in enumerate(lote, 1):
        origen = "canal de Telegram del grupo (reclamo)" if n.get("origen") == "telegram" else n.get("fuente", "")
        partes.append(f"[{i}] Fecha: {n.get('fecha', '')[:10]} | Fuente: {origen}\n"
                      f"Título: {n.get('titulo', '')}\nResumen: {(n.get('resumen') or '')[:500]}")
    return "Clasificá estas noticias:\n\n" + "\n\n".join(partes)


def _validar(item: dict) -> dict:
    """Normaliza la respuesta de un ítem (por si el modelo devuelve algo fuera de lo esperado)."""
    cat = item.get("categoria") if item.get("categoria") in ("geo", "ataque", "ninguna") else "ninguna"
    conf = item.get("confianza") if item.get("confianza") in ("alta", "media", "baja") else "baja"
    tecnicas = [t.strip().upper() for t in item.get("tecnicas_mitre", []) if isinstance(t, str)
                and t.strip().upper().startswith("T")][:6]
    return {
        "categoria": cat,
        "es_detonante": bool(item.get("es_detonante")),
        "es_ataque_contra_argentina": bool(item.get("es_ataque_contra_argentina")),
        "grupos": [g for g in item.get("grupos", []) if isinstance(g, str)][:5],
        "tecnicas": tecnicas,
        "confianza": conf,
        "justificacion": str(item.get("justificacion", ""))[:300],
    }


def clasificar_noticias(noticias: list[dict], modelo: str) -> dict:
    """Clasifica las noticias nuevas y devuelve la caché completa {url: clasificación}."""
    cache = leer_json(ARCHIVO_CACHE, {})
    pendientes = [n for n in noticias if n.get("url") and n["url"] not in cache]
    if pendientes:
        sistema = PROMPT.read_text(encoding="utf-8")
        ahora = datetime.now(timezone.utc).isoformat(timespec="seconds")
        clasificadas = 0
        for i in range(0, len(pendientes), TAMANO_LOTE):
            lote = pendientes[i:i + TAMANO_LOTE]
            try:
                r = llamar_herramienta(modelo, sistema, _texto_lote(lote), HERRAMIENTA,
                                       max_tokens=4000, tarea="clasificacion")
            except ErrorIA as e:
                print(f"[IA] Falla al clasificar un lote ({len(lote)} noticias): {e}. Se reintentará en la próxima revisión.")
                break
            for item in r.get("noticias", []):
                try:
                    n = lote[int(item.get("n", 0)) - 1]
                except (ValueError, IndexError):
                    continue
                cache[n["url"]] = {**_validar(item), "modelo": modelo, "fecha_clasificacion": ahora}
                clasificadas += 1
        print(f"[IA] Haiku clasificó {clasificadas} de {len(pendientes)} noticias nuevas.")
    # Se conservan solo las noticias que siguen en el almacén del modo en vivo.
    vigentes = {n["url"] for n in noticias}
    cache = {u: c for u, c in cache.items() if u in vigentes}
    guardar_json(ARCHIVO_CACHE, cache)
    return cache


def comparar_con_reglas(noticias: list[dict], cache: dict, carril_reglas: dict) -> dict:
    """Compara la categoría de la IA con la de las reglas, noticia por noticia."""
    filas, coinciden = [], 0
    for n in noticias:
        c = cache.get(n.get("url"))
        if not c:
            continue
        reglas = carril_reglas.get(n["url"]) or "ninguna"
        ia = c["categoria"]
        if reglas == ia:
            coinciden += 1
            continue
        filas.append({"fecha": n.get("fecha", "")[:10], "titulo": n.get("titulo", ""), "url": n["url"],
                      "fuente": n.get("fuente", ""), "reglas": reglas, "ia": ia,
                      "confianza": c["confianza"], "justificacion": c["justificacion"]})
    total = coinciden + len(filas)
    filas.sort(key=lambda f: f["fecha"], reverse=True)
    return {
        "clasificadas": total,
        "coinciden": coinciden,
        "porcentaje_acuerdo": round(100 * coinciden / total, 1) if total else None,
        # Las reglas la aceptan y la IA no: posible falso positivo de las reglas.
        "solo_reglas": sum(1 for f in filas if f["ia"] == "ninguna"),
        # La IA la acepta y las reglas no: posible falso negativo de las reglas.
        "solo_ia": sum(1 for f in filas if f["reglas"] == "ninguna"),
        "distinta_categoria": sum(1 for f in filas if "ninguna" not in (f["ia"], f["reglas"])),
        "discrepancias": filas[:50],
    }
