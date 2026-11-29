"""FASE 2 – Informe de inteligencia con Claude Sonnet 5.5.

Se genera solo cuando hay alerta (amarillo o rojo; con `generar_informe_solo_en_rojo`, solo en rojo).
Para controlar el costo, el informe se guarda y NO se vuelve a pedir mientras la situación no
cambie: la "clave" es el periodo + el nivel + los detonantes y ataques del periodo. Si aparece un
ataque nuevo o un nuevo hecho clave, se redacta un informe nuevo.

Anti-alucinación: las fuentes se envían numeradas y el modelo solo puede citarlas por número.
La lista de fuentes del informe se arma desde nuestros propios datos (títulos y enlaces reales),
nunca con enlaces escritos por el modelo.

Archivo: datos/ia_informes.json (todos los informes generados, para la memoria del TFM).
"""
from datetime import datetime, timezone
from pathlib import Path

from ..config import DIR_DATOS, guardar_json, leer_json
from .api import ErrorIA, llamar_herramienta

ARCHIVO_INFORMES = DIR_DATOS / "ia_informes.json"
PROMPT = Path(__file__).parent / "prompts" / "informe.md"
MAX_NOTICIAS_GEO = 25

HERRAMIENTA = {
    "name": "registrar_informe",
    "description": "Registra el informe de inteligencia. Citar las fuentes con su número entre corchetes.",
    "input_schema": {
        "type": "object",
        "properties": {
            "titulo": {"type": "string", "description": "Título breve del informe"},
            "resumen_ejecutivo": {"type": "string", "description": "BLUF: lo más importante en 2 o 3 frases"},
            "contexto_geopolitico": {"type": "string"},
            "actividad_observada": {"type": "string", "description": "Ataques y reclamos en la ventana; si no hay, decirlo"},
            "tecnicas_mitre": {"type": "array", "items": {"type": "object", "properties": {
                "id": {"type": "string"}, "nombre": {"type": "string"}, "observada": {"type": "boolean",
                "description": "true si se observó en esta ventana; false si es del historial del actor"}},
                "required": ["id", "nombre", "observada"]}},
            "evaluacion": {"type": "string", "description": "Con lenguaje probabilístico estimativo"},
            "confianza_analitica": {"type": "string", "enum": ["alta", "media", "baja"]},
            "motivo_confianza": {"type": "string"},
            "recomendaciones": {"type": "array", "items": {"type": "string"}},
            "fuentes_citadas": {"type": "array", "items": {"type": "integer"}},
        },
        "required": ["titulo", "resumen_ejecutivo", "contexto_geopolitico", "actividad_observada", "tecnicas_mitre",
                     "evaluacion", "confianza_analitica", "motivo_confianza", "recomendaciones", "fuentes_citadas"],
    },
}


def _clave(resultado: dict) -> str | None:
    p = resultado["actual"].get("periodo")
    if not p:
        return None
    return "|".join([p["id"], resultado["actual"]["nivel"], ",".join(sorted(p.get("eventos_detonantes", []))),
                     ",".join(sorted(p.get("ataques", [])))])


def _fuentes(eventos: list[dict], resultado: dict, clasif: dict) -> list[dict]:
    """Arma la lista numerada de fuentes: detonantes, ataques de la ventana, noticias geo y el historial del actor."""
    p = resultado["actual"]["periodo"]
    por_id = {e["id"]: e for e in eventos}
    en_ventana = lambda e: p["inicio"] <= e["dia"] <= p["fin"]
    detonantes = [por_id[i] for i in p.get("eventos_detonantes", []) if i in por_id]
    ataques = [por_id[i] for i in p.get("ataques", []) if i in por_id]
    ya = {e["id"] for e in detonantes + ataques}
    geo = [e for e in eventos if e["carril"] == "geo" and en_ventana(e) and e["id"] not in ya
           and e.get("origen") != "gdelt_historico"]
    # Si la IA ya clasificó la noticia, se priorizan las que considera detonantes.
    geo.sort(key=lambda e: (not (clasif.get(e.get("url"), {}).get("es_detonante")), e["dia"]))
    historial = [e for e in eventos if e.get("origen") == "incidente_csv" and e.get("en_foco") and e["id"] not in ya]
    filas = []
    for tipo, lista in (("hecho clave (detonante)", detonantes), ("ataque en la ventana", ataques),
                        ("noticia geopolítica en la ventana", geo[:MAX_NOTICIAS_GEO]),
                        ("historial del actor (ataque anterior)", historial)):
        for e in lista:
            filas.append({"tipo": tipo, "fecha": e["dia"], "titulo": e.get("titulo", ""),
                          "detalle": (e.get("descripcion") or e.get("resumen") or "")[:400],
                          "fuente": e.get("fuente_nombre") or e.get("fuente", ""),
                          "url": e.get("fuente_url") or e.get("url", ""),
                          "tecnicas": e.get("tecnicas", []), "grupos": e.get("grupos", [])})
    for i, f in enumerate(filas, 1):
        f["n"] = i
    return filas


def _mensaje(resultado: dict, fuentes: list[dict], catalogo_mitre: dict, actor: str) -> str:
    a = resultado["actual"]
    p = a["periodo"]
    tecnicas = sorted({t for f in fuentes for t in f["tecnicas"]})
    nombres = "; ".join(f"{t}: {catalogo_mitre.get(t, {}).get('nombre', '')}" for t in tecnicas) or "ninguna"
    lineas = [
        f"Fecha del informe: {a['fecha']}",
        f"Actor foco del monitor: {actor}",
        f"Nivel del semáforo: {a['nivel'].upper()}",
        f"Ventana de vigilancia: del {p['inicio']} al {p['fin']}",
        f"Ataques del actor registrados en la ventana: {len(p.get('ataques', []))}",
        f"Técnicas MITRE presentes en las fuentes: {nombres}",
        "",
        "FUENTES NUMERADAS:",
    ]
    for f in fuentes:
        extra = []
        if f["grupos"]:
            extra.append("grupos: " + ", ".join(f["grupos"]))
        if f["tecnicas"]:
            extra.append("MITRE: " + ", ".join(f["tecnicas"]))
        lineas.append(f"[{f['n']}] ({f['tipo']}, {f['fecha']}, {f['fuente']}) {f['titulo']}"
                      + (f" — {f['detalle']}" if f["detalle"] else "") + (f" [{'; '.join(extra)}]" if extra else ""))
    return "\n".join(lineas)


def informe_vigente(config_ia: dict, eventos: list[dict], resultado: dict, clasif: dict,
                    catalogo_mitre: dict, actor: str) -> dict | None:
    """Devuelve el informe para la situación actual, generándolo solo si cambió algo."""
    nivel = resultado["actual"]["nivel"]
    solo_rojo = config_ia.get("generar_informe_solo_en_rojo", True)
    if nivel == "verde" or (solo_rojo and nivel != "rojo"):
        return None
    clave = _clave(resultado)
    archivo = leer_json(ARCHIVO_INFORMES, {"_nota": "Informes de inteligencia generados por la IA.", "informes": []})
    previo = next((i for i in archivo["informes"] if i.get("clave") == clave), None)
    if previo:
        return previo
    fuentes = _fuentes(eventos, resultado, clasif)
    modelo = config_ia["modelo_informe"]
    try:
        r = llamar_herramienta(modelo, PROMPT.read_text(encoding="utf-8"),
                               _mensaje(resultado, fuentes, catalogo_mitre, actor)
                               + "\n\nRedactá el informe y entregalo llamando a la herramienta registrar_informe.",
                               HERRAMIENTA, max_tokens=12000, tarea="informe", forzar=False, esfuerzo="medium")
    except ErrorIA as e:
        print(f"[IA] No se pudo generar el informe: {e}. Se reintentará en la próxima revisión.")
        # Se muestra el último informe del mismo periodo, si existe.
        pid = resultado["actual"]["periodo"]["id"]
        return next((i for i in reversed(archivo["informes"]) if i.get("periodo") == pid), None)
    citadas = {n for n in r.get("fuentes_citadas", []) if isinstance(n, int)}
    informe = {
        "clave": clave,
        "generado": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "modelo": modelo,
        "fecha": resultado["actual"]["fecha"],
        "nivel": nivel,
        "periodo": resultado["actual"]["periodo"]["id"],
        **{k: r.get(k) for k in ("titulo", "resumen_ejecutivo", "contexto_geopolitico", "actividad_observada",
                                 "tecnicas_mitre", "evaluacion", "confianza_analitica", "motivo_confianza",
                                 "recomendaciones")},
        # Fuentes desde NUESTROS datos (nunca enlaces escritos por el modelo).
        "fuentes": [{"n": f["n"], "tipo": f["tipo"], "fecha": f["fecha"], "titulo": f["titulo"],
                     "fuente": f["fuente"], "url": f["url"], "citada": f["n"] in citadas} for f in fuentes],
    }
    archivo["informes"].append(informe)
    guardar_json(ARCHIVO_INFORMES, archivo)
    print(f"[IA] Sonnet redactó un informe nuevo ({nivel}, periodo {informe['periodo']}).")
    return informe
