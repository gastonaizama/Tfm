"""Cliente mínimo de la API de Claude (Messages API), sin dependencias nuevas.

- La clave se lee de la variable de entorno ANTHROPIC_API_KEY (secreto de GitHub Actions).
- Se usa "tool use" forzado: Claude debe responder llenando una herramienta con un esquema
  JSON fijo. Así la salida es siempre estructurada y se puede validar.
- Cada llamada registra los tokens usados en datos/ia_uso.json, para conocer el costo real.
"""
import os
import time
from datetime import datetime, timezone

import requests

from ..config import DIR_DATOS, guardar_json, leer_json

URL = "https://api.anthropic.com/v1/messages"
VERSION_API = "2023-06-01"
ARCHIVO_USO = DIR_DATOS / "ia_uso.json"


class ErrorIA(Exception):
    """Falla de la API (sin clave, error HTTP, respuesta inesperada)."""


def _estricta(esquema):
    """Marca cada objeto del esquema con additionalProperties: false (requisito de las herramientas strict)."""
    if isinstance(esquema, dict):
        esquema = {k: _estricta(v) for k, v in esquema.items()}
        if esquema.get("type") == "object":
            esquema["additionalProperties"] = False
    elif isinstance(esquema, list):
        esquema = [_estricta(v) for v in esquema]
    return esquema


def llamar_herramienta(modelo: str, sistema: str, mensaje: str, herramienta: dict,
                       max_tokens: int = 4000, tarea: str = "", reintentos: int = 2,
                       forzar: bool = True, esfuerzo: str | None = None) -> dict:
    """Envía un mensaje y devuelve el JSON con el que Claude llenó la herramienta.

    forzar=True: tool_choice forzado (Haiku 5.5). Sonnet 5.5 rechaza el uso forzado de
    herramientas: con forzar=False se usa tool_choice "auto" con la herramienta en modo
    strict (el esquema se cumple siempre) y el pedido explícito de usarla en el mensaje.
    """
    clave = os.environ.get("ANTHROPIC_API_KEY")
    if not clave:
        raise ErrorIA("falta ANTHROPIC_API_KEY")
    cuerpo = {
        "model": modelo,
        "max_tokens": max_tokens,
        "system": sistema,
        "messages": [{"role": "user", "content": mensaje}],
        "tools": [herramienta],
        "tool_choice": {"type": "tool", "name": herramienta["name"]},
    }
    if not forzar:
        cuerpo["tools"] = [{**herramienta, "strict": True, "input_schema": _estricta(herramienta["input_schema"])}]
        cuerpo["tool_choice"] = {"type": "auto"}
    if esfuerzo:
        cuerpo["output_config"] = {"effort": esfuerzo}
    cabeceras = {"x-api-key": clave, "anthropic-version": VERSION_API, "content-type": "application/json"}
    ultimo = None
    for intento in range(reintentos + 1):
        try:
            r = requests.post(URL, json=cuerpo, headers=cabeceras, timeout=180)
        except requests.RequestException as e:
            ultimo = f"{type(e).__name__}: {e}"
        else:
            if r.status_code == 200:
                datos = r.json()
                registrar_uso(modelo, datos.get("usage", {}), tarea)
                for bloque in datos.get("content", []):
                    if bloque.get("type") == "tool_use" and bloque.get("name") == herramienta["name"]:
                        return bloque.get("input", {})
                raise ErrorIA(f"la respuesta no trae la herramienta esperada (stop_reason: {datos.get('stop_reason')})")
            ultimo = f"HTTP {r.status_code}: {r.text[:300]}"
            # 429 (límite), 5xx y 529 (sobrecarga) se reintentan; el resto es un error definitivo.
            if r.status_code not in (429, 500, 502, 503, 504, 529):
                break
        if intento < reintentos:
            time.sleep(10 * (intento + 1))
    raise ErrorIA(ultimo or "error desconocido")


def registrar_uso(modelo: str, uso: dict, tarea: str) -> None:
    """Acumula los tokens por mes y por modelo (para calcular el costo en la memoria)."""
    mes = datetime.now(timezone.utc).strftime("%Y-%m")
    registro = leer_json(ARCHIVO_USO, {"_nota": "Tokens usados por la IA, por mes y modelo.", "meses": {}})
    m = registro.setdefault("meses", {}).setdefault(mes, {}).setdefault(modelo, {
        "llamadas": 0, "tokens_entrada": 0, "tokens_salida": 0, "por_tarea": {}})
    m["llamadas"] += 1
    m["tokens_entrada"] += int(uso.get("input_tokens", 0)) + int(uso.get("cache_read_input_tokens", 0) or 0) \
        + int(uso.get("cache_creation_input_tokens", 0) or 0)
    m["tokens_salida"] += int(uso.get("output_tokens", 0))
    if tarea:
        m["por_tarea"][tarea] = m["por_tarea"].get(tarea, 0) + 1
    guardar_json(ARCHIVO_USO, registro)


def costo_usd(precios: dict) -> dict:
    """Costo estimado por mes en USD, con los precios por millón de tokens de config/config.json."""
    registro = leer_json(ARCHIVO_USO, {"meses": {}})
    salida = {}
    for mes, modelos in registro.get("meses", {}).items():
        total = 0.0
        for modelo, m in modelos.items():
            p = precios.get(modelo, {})
            total += m["tokens_entrada"] / 1e6 * p.get("entrada", 0) + m["tokens_salida"] / 1e6 * p.get("salida", 0)
        salida[mes] = {"usd": round(total, 4), "modelos": modelos}
    return salida
