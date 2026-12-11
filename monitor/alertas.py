"""Fase 3: difusión. Envía alertas por Telegram cuando cambia la situación del semáforo.

Cierra el ciclo de inteligencia (recolección → procesamiento → análisis → DIFUSIÓN).

Cuándo se avisa (solo cuando algo CAMBIA respecto del último aviso guardado):
1. Se abre una ventana de vigilancia (pasa a AMARILLO): nuevo hecho clave detonante.
2. Un hecho clave nuevo extiende una ventana ya abierta.
3. Aparece un ataque de LulzSec dentro de la ventana (pasa a ROJO).
4. La IA redacta un informe de inteligencia nuevo (se envía su resumen ejecutivo).
5. La ventana se cierra y el semáforo vuelve a VERDE (si `avisar_cierre` es true).

Seguridad y costo:
- El token del bot y el chat se leen de los secretos TELEGRAM_BOT_TOKEN y TELEGRAM_CHAT_ID
  de GitHub, nunca del código. Si faltan, no se envía nada y la revisión sigue igual.
- La primera vez (sin estado guardado) solo se registra la situación actual, sin avisar,
  para no enviar avisos viejos.
- Un error de Telegram se informa en el registro y NUNCA detiene la revisión. Si el envío
  falla, el estado no se actualiza y el aviso se reintenta en la revisión siguiente.
"""
import html
import os
from datetime import datetime, timezone

import requests

from .config import DIR_DATOS, guardar_json, leer_json

ARCHIVO_ESTADO = DIR_DATOS / "alertas_estado.json"
URL_TELEGRAM = "https://api.telegram.org/bot{token}/sendMessage"
EMOJI = {"verde": "🟢", "amarillo": "🟡", "rojo": "🔴"}
MAX_HISTORIAL = 100


def _esc(s) -> str:
    return html.escape(str(s or ""), quote=False)


def _fecha(dia: str) -> str:
    """'2026-11-11' → '11/11/2026'."""
    return f"{dia[8:10]}/{dia[5:7]}/{dia[:4]}" if dia and len(dia) >= 10 else (dia or "")


def situacion(salida: dict) -> dict:
    """Resume la situación actual a partir de la salida de la revisión (web/datos.json)."""
    actual = salida["actual"]
    periodo = next((p for p in salida["periodos"] if p["id"] == actual.get("periodo")), None)
    informe = salida.get("informe_ia") or {}
    return {
        "nivel": actual["nivel"],
        "periodo": periodo["id"] if periodo else None,
        "fin": periodo["fin"] if periodo else None,
        "detonantes": list(periodo["eventos_detonantes"]) if periodo else [],
        "ataques": list(periodo["ataques"]) if periodo else [],
        "informe": informe.get("clave"),
    }


def decidir_avisos(anterior: dict | None, actual: dict, cfg: dict) -> list[str]:
    """Qué avisos corresponden al pasar de `anterior` a `actual`. Función pura (se prueba sola)."""
    if anterior is None:
        return []  # primera vez: se registra el estado sin avisar
    avisos = []
    if actual["periodo"] and actual["periodo"] != anterior.get("periodo"):
        avisos.append("apertura")
    elif actual["periodo"] and set(actual["detonantes"]) - set(anterior.get("detonantes", [])):
        avisos.append("extension")
    if set(actual["ataques"]) - set(anterior.get("ataques", []) if actual["periodo"] == anterior.get("periodo") else []):
        avisos.append("ataque")
    if actual["informe"] and actual["informe"] != anterior.get("informe") and cfg.get("avisar_informe", True):
        avisos.append("informe")
    if actual["nivel"] == "verde" and anterior.get("nivel") != "verde" and cfg.get("avisar_cierre", True):
        avisos.append("cierre")
    return avisos


def redactar(avisos: list[str], actual: dict, salida: dict, cfg: dict) -> str:
    """Arma un único mensaje (HTML de Telegram) con todos los avisos de esta revisión."""
    eventos = {e.get("id"): e for e in salida.get("eventos", [])}
    nivel = actual["nivel"]
    actor = (salida.get("alcance") or {}).get("actor_foco") or "el actor en foco"
    lineas = [f"{EMOJI.get(nivel, '')} <b>Monitor Ciber-Geopolítico · Argentina</b>",
              f"Semáforo: <b>{nivel.upper()}</b>"]

    if "apertura" in avisos or "extension" in avisos:
        titulo = "Se abrió una ventana de vigilancia" if "apertura" in avisos else "Un hecho nuevo extiende la ventana"
        lineas += ["", f"<b>{titulo}</b> hasta el {_fecha(actual['fin'])}.", "Hecho(s) clave detonante(s):"]
        for i in actual["detonantes"][-3:]:
            e = eventos.get(i, {})
            enlace = f' (<a href="{_esc(e["url"])}">fuente</a>)' if e.get("url") else ""
            lineas.append(f"• {_fecha(e.get('dia') or (e.get('fecha') or '')[:10])}: {_esc(e.get('titulo', i))}{enlace}")
        lineas.append(f"Durante la ventana se vigila la actividad de {_esc(actor)} contra objetivos argentinos.")

    if "ataque" in avisos:
        lineas += ["", f"<b>⚠️ Ataque de {_esc(actor)} dentro de la ventana</b>"]
        for i in actual["ataques"][-3:]:
            e = eventos.get(i, {})
            enlace = f' (<a href="{_esc(e["url"])}">fuente</a>)' if e.get("url") else ""
            lineas.append(f"• {_fecha(e.get('dia') or (e.get('fecha') or '')[:10])}: {_esc(e.get('titulo', i))}{enlace}")

    if "informe" in avisos:
        inf = salida.get("informe_ia") or {}
        lineas += ["", f"<b>Informe de inteligencia (IA):</b> {_esc(inf.get('titulo'))}",
                   _esc(inf.get("resumen_ejecutivo"))]
        if inf.get("confianza_analitica"):
            lineas.append(f"Confianza analítica: {_esc(inf['confianza_analitica'])}")

    if "cierre" in avisos:
        lineas += ["", "<b>La ventana de vigilancia se cerró</b> sin novedades pendientes. El semáforo vuelve a verde."]

    if cfg.get("url_web"):
        lineas += ["", f'<a href="{_esc(cfg["url_web"])}">Abrir el tablero</a>']
    texto = "\n".join(lineas)
    return texto[:4000]  # límite de Telegram: 4096 caracteres


def enviar_telegram(texto: str) -> bool:
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    chat = os.environ.get("TELEGRAM_CHAT_ID")
    r = requests.post(URL_TELEGRAM.format(token=token),
                      json={"chat_id": chat, "text": texto, "parse_mode": "HTML",
                            "disable_web_page_preview": True}, timeout=30)
    if r.status_code != 200:
        # No se imprime la URL: contiene el token.
        print(f"[Alertas] Telegram respondió HTTP {r.status_code}: {r.text[:200]}")
        return False
    return True


def faltan_secretos() -> bool:
    return not (os.environ.get("TELEGRAM_BOT_TOKEN") and os.environ.get("TELEGRAM_CHAT_ID"))


def procesar(salida: dict, config: dict) -> None:
    """Punto de entrada desde la revisión. Nunca lanza excepciones."""
    cfg = config.get("alertas", {})
    if not cfg.get("activadas"):
        return
    if faltan_secretos():
        print("[Alertas] Faltan los secretos TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID: no se envían avisos.")
        return
    try:
        estado = leer_json(ARCHIVO_ESTADO, {})
        actual = situacion(salida)
        avisos = decidir_avisos(estado.get("ultimo"), actual, cfg)
        ahora = datetime.now(timezone.utc).isoformat(timespec="seconds")
        if estado.get("ultimo") is None:
            print(f"[Alertas] Primera ejecución: se registra la situación actual ({actual['nivel']}) sin avisar.")
        elif not avisos:
            print("[Alertas] Sin cambios: no hay avisos que enviar.")
            return
        else:
            if not enviar_telegram(redactar(avisos, actual, salida, cfg)):
                return  # se reintenta en la revisión siguiente
            print(f"[Alertas] Aviso enviado por Telegram: {', '.join(avisos)}")
            estado.setdefault("enviadas", []).append({"fecha": ahora, "avisos": avisos, "nivel": actual["nivel"],
                                                      "periodo": actual["periodo"]})
            estado["enviadas"] = estado["enviadas"][-MAX_HISTORIAL:]
        estado["_nota"] = "Último estado avisado por Telegram (Fase 3). Borrar 'ultimo' reinicia los avisos sin enviar nada."
        estado["ultimo"] = {**actual, "fecha": ahora}
        guardar_json(ARCHIVO_ESTADO, estado)
    except Exception as e:  # las alertas nunca deben detener la revisión
        print(f"[Alertas] Error: {type(e).__name__}: {e}")


def enviar_prueba(config: dict) -> None:
    """`python -m monitor alerta-prueba`: envía un mensaje de prueba con la situación actual."""
    if faltan_secretos():
        print("[Alertas] Faltan los secretos TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID.")
        raise SystemExit(1)
    datos = leer_json(DIR_DATOS.parent / "web" / "datos.json", {})
    nivel = (datos.get("actual") or {}).get("nivel", "sin datos")
    url = config.get("alertas", {}).get("url_web", "")
    texto = (f"✅ <b>Prueba del Monitor Ciber-Geopolítico · Argentina</b>\n"
             f"Las alertas por Telegram están configuradas correctamente.\n"
             f"Semáforo actual: {EMOJI.get(nivel, '')} <b>{_esc(nivel).upper()}</b>"
             + (f'\n<a href="{_esc(url)}">Abrir el tablero</a>' if url else ""))
    if not enviar_telegram(texto):
        raise SystemExit(1)
    print("[Alertas] Mensaje de prueba enviado.")
