"""Punto único de conexión entre el proceso principal y la IA (Fase 2).

Si `ia.activada` es false, o falta el secreto ANTHROPIC_API_KEY, devuelve None y la
plataforma funciona exactamente igual que en la Fase 1. Cualquier falla de la IA se
informa en el registro y NUNCA detiene la revisión.
"""
import os

from . import api
from .clasificador_haiku import clasificar_noticias, comparar_con_reglas
from .informe_sonnet import informe_vigente


def procesar_si_esta_activada(config: dict, noticias_vivo: list[dict], eventos: list[dict],
                              resultado: dict, catalogo_mitre: dict) -> dict | None:
    cfg = config.get("ia", {})
    if not cfg.get("activada"):
        return None
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("[IA] 'ia.activada' es true pero falta el secreto ANTHROPIC_API_KEY: se omite la IA.")
        return None
    salida = {"modelo_clasificador": cfg["modelo_clasificador"], "modelo_informe": cfg["modelo_informe"]}
    try:
        cache = clasificar_noticias(noticias_vivo, cfg["modelo_clasificador"])
        # Se adjunta la opinión de la IA a cada evento (la web la muestra junto a la noticia).
        for e in eventos:
            c = cache.get(e.get("url"))
            if c:
                e["ia"] = {k: c[k] for k in ("categoria", "es_detonante", "confianza", "justificacion")}
        carril_reglas = {e["url"]: e["carril"] for e in eventos if e.get("url")}
        salida["comparacion"] = comparar_con_reglas(noticias_vivo, cache, carril_reglas)
    except Exception as e:  # la IA nunca debe detener la revisión
        print(f"[IA] Error en la clasificación: {type(e).__name__}: {e}")
        cache = {}
    try:
        salida["informe"] = informe_vigente(cfg, eventos, resultado, cache, catalogo_mitre,
                                            config.get("alcance", {}).get("actor_foco", ""))
    except Exception as e:
        print(f"[IA] Error en el informe: {type(e).__name__}: {e}")
        salida["informe"] = None
    salida["costo_usd_por_mes"] = {m: v["usd"] for m, v in api.costo_usd(cfg.get("precios_usd_por_mtok", {})).items()}
    return salida
