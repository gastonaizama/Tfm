"""Ubicación de cada incidente en el mapa de la República Argentina.

Los incidentes no traen provincia. Se infiere del texto del objetivo con reglas simples:
1. Si el objetivo nombra una provincia o una ciudad conocida, se usa esa provincia.
2. Si no (organismos nacionales: ministerios, Fuerzas Armadas, RENAPER, etc.), se ubica en
   la sede del Gobierno nacional, la Ciudad Autónoma de Buenos Aires, y se marca como
   "inferida" para que la página lo aclare.
Es una aproximación visual, no un dato verificado; no entra en ningún cálculo.
"""
from .texto import buscar_terminos, normalizar

CABA = "Ciudad Autónoma de Buenos Aires"

# Provincia → términos que la identifican (se comparan sin tildes ni mayúsculas).
REGLAS = [
    (CABA, ["ciudad de buenos aires", "ciudad autonoma de buenos aires", "caba", "porteno", "portena"]),
    ("Buenos Aires", ["provincia de buenos aires", "pba", "tigre", "la plata", "mar del plata", "bahia blanca",
                      "quilmes", "lanus", "la matanza", "moron", "tandil"]),
    ("Catamarca", ["catamarca"]), ("Chaco", ["chaco", "resistencia"]), ("Chubut", ["chubut", "comodoro rivadavia", "trelew"]),
    ("Córdoba", ["cordoba"]), ("Corrientes", ["corrientes"]), ("Entre Ríos", ["entre rios", "parana"]),
    ("Formosa", ["formosa"]), ("Jujuy", ["jujuy"]), ("La Pampa", ["la pampa", "santa rosa"]),
    ("La Rioja", ["la rioja"]), ("Mendoza", ["mendoza"]), ("Misiones", ["misiones", "posadas"]),
    ("Neuquén", ["neuquen"]), ("Río Negro", ["rio negro", "bariloche", "viedma", "ingeniero huergo"]),
    ("Salta", ["salta"]), ("San Juan", ["san juan"]), ("San Luis", ["san luis"]),
    ("Santa Cruz", ["santa cruz", "rio gallegos"]), ("Santa Fe", ["santa fe", "rosario"]),
    ("Santiago del Estero", ["santiago del estero"]), ("Tierra del Fuego", ["tierra del fuego", "ushuaia", "rio grande"]),
    ("Tucumán", ["tucuman"]),
]


def provincia_de(texto: str) -> tuple[str, bool]:
    """Devuelve (provincia, inferida). inferida=True cuando se asume la sede nacional (CABA)."""
    t = normalizar(texto or "")
    for provincia, terminos in REGLAS:
        if buscar_terminos(t, terminos):
            return provincia, False
    return CABA, True


def incidentes_para_mapa(eventos: list[dict]) -> list[dict]:
    """Lista compacta de los incidentes cargados (de todos los actores) con su provincia."""
    salida = []
    for e in eventos:
        if e.get("origen") != "incidente_csv":
            continue
        objetivo = (e.get("titulo") or "").split("→", 1)[-1]
        prov, inferida = provincia_de(objetivo)
        salida.append({"id": e["id"], "dia": e["dia"], "titulo": e.get("titulo", ""), "url": e.get("url", ""),
                       "grupos": e.get("grupos", []), "tipo_actor": e.get("tipo_actor"),
                       "en_foco": bool(e.get("en_foco")), "provincia": prov, "provincia_inferida": inferida})
    return salida
