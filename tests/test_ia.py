"""Pruebas de la Fase 2 (IA) con la API simulada: no hacen llamadas reales ni gastan crédito."""
import os
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from monitor.ia import api, clasificador_haiku as ch, informe_sonnet as inf, integracion


def noticia(url, titulo, fecha="2026-11-20T10:00:00+00:00", origen="rss"):
    return {"url": url, "titulo": titulo, "resumen": "", "fecha": fecha, "fuente": "medio.ar", "origen": origen}


class BaseTmp(unittest.TestCase):
    """Redirige los archivos de la IA a una carpeta temporal."""
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        d = Path(self.tmp.name)
        self.parches = [mock.patch.object(ch, "ARCHIVO_CACHE", d / "cache.json"),
                        mock.patch.object(inf, "ARCHIVO_INFORMES", d / "informes.json"),
                        mock.patch.object(api, "ARCHIVO_USO", d / "uso.json")]
        for p in self.parches:
            p.start()

    def tearDown(self):
        for p in self.parches:
            p.stop()
        self.tmp.cleanup()


class TestClasificacion(BaseTmp):
    def test_clasifica_una_sola_vez_y_compara(self):
        notis = [noticia("u1", "Hackean el sitio de un municipio argentino"),
                 noticia("u2", "Detienen a dos personas por amenazas de bomba en Buenos Aires")]
        respuesta = {"noticias": [
            {"n": 1, "categoria": "ataque", "es_detonante": False, "es_ataque_contra_argentina": True, "grupos": [],
             "tecnicas_mitre": ["t1491.002"], "confianza": "alta", "justificacion": "Defacement de un sitio argentino."},
            {"n": 2, "categoria": "ninguna", "es_detonante": False, "es_ataque_contra_argentina": False, "grupos": [],
             "tecnicas_mitre": [], "confianza": "alta", "justificacion": "No es un ciberataque."}]}
        with mock.patch.object(ch, "llamar_herramienta", return_value=respuesta) as m:
            cache = ch.clasificar_noticias(notis, "claude-haiku-5-5")
            ch.clasificar_noticias(notis, "claude-haiku-5-5")  # segunda revisión: nada nuevo
        self.assertEqual(m.call_count, 1)
        self.assertEqual(cache["u1"]["tecnicas"], ["T1491.002"])
        comp = ch.comparar_con_reglas(notis, cache, {"u1": "ataque", "u2": "ataque"})
        self.assertEqual((comp["coinciden"], comp["solo_reglas"], comp["solo_ia"]), (1, 1, 0))

    def test_valores_fuera_del_esquema_se_normalizan(self):
        v = ch._validar({"categoria": "otra", "confianza": "altisima", "tecnicas_mitre": ["xx", "T1498"]})
        self.assertEqual((v["categoria"], v["confianza"], v["tecnicas"]), ("ninguna", "baja", ["T1498"]))

    def test_falla_de_api_no_detiene_nada(self):
        with mock.patch.object(ch, "llamar_herramienta", side_effect=api.ErrorIA("HTTP 500")):
            cache = ch.clasificar_noticias([noticia("u1", "x")], "m")
        self.assertEqual(cache, {})


def resultado_amarillo():
    periodo = {"id": "P009", "inicio": "2026-11-11", "fin": "2026-12-02", "eventos_detonantes": ["hc-1"], "ataques": []}
    return {"actual": {"fecha": "2026-11-28", "nivel": "amarillo", "periodo": periodo}}


EVENTOS = [
    {"id": "hc-1", "carril": "geo", "dia": "2026-11-11", "titulo": "Irán declara terroristas a la Armada", "resumen": "",
     "url": "https://ejemplo/hc", "fuente": "BA Times", "origen": "hecho_clave", "tecnicas": [], "grupos": []},
    {"id": "inc-1", "carril": "ataque", "dia": "2024-02-22", "titulo": "LulzSec ataca al Ejército", "resumen": "",
     "url": "https://ejemplo/inc", "fuente": "X", "origen": "incidente_csv", "en_foco": True,
     "tecnicas": ["T1213"], "grupos": ["LulzSec Muslims"]},
]
INFORME = {"titulo": "T", "resumen_ejecutivo": "Hecho [1].", "contexto_geopolitico": "c", "actividad_observada": "Sin ataques.",
           "tecnicas_mitre": [], "evaluacion": "Posible [2].", "confianza_analitica": "media", "motivo_confianza": "m",
           "recomendaciones": ["r"], "fuentes_citadas": [1, 99]}


class TestInforme(BaseTmp):
    CFG = {"modelo_informe": "claude-sonnet-5-5", "generar_informe_solo_en_rojo": False}

    def test_informe_se_genera_una_vez_y_fuentes_propias(self):
        with mock.patch.object(inf, "llamar_herramienta", return_value=INFORME) as m:
            a = inf.informe_vigente(self.CFG, EVENTOS, resultado_amarillo(), {}, {}, "LulzSec")
            b = inf.informe_vigente(self.CFG, EVENTOS, resultado_amarillo(), {}, {}, "LulzSec")
        self.assertEqual(m.call_count, 1)  # misma situación: se reutiliza
        self.assertEqual(a["clave"], b["clave"])
        urls = [f["url"] for f in a["fuentes"]]
        self.assertEqual(urls, ["https://ejemplo/hc", "https://ejemplo/inc"])  # nunca enlaces del modelo
        self.assertEqual([f["citada"] for f in a["fuentes"]], [True, False])  # la cita 99 no existe: se ignora

    def test_sonnet_sin_uso_forzado(self):
        # Sonnet 5.5 rechaza tool_choice "tool"/"any": se usa "auto" con herramienta strict.
        with mock.patch.object(inf, "llamar_herramienta", return_value=INFORME) as m:
            inf.informe_vigente(self.CFG, EVENTOS, resultado_amarillo(), {}, {}, "LulzSec")
        self.assertIs(m.call_args.kwargs["forzar"], False)

    def test_esquema_strict(self):
        e = api._estricta(inf.HERRAMIENTA["input_schema"])
        self.assertIs(e["additionalProperties"], False)
        self.assertIs(e["properties"]["tecnicas_mitre"]["items"]["additionalProperties"], False)

    def test_solo_en_rojo(self):
        cfg = {**self.CFG, "generar_informe_solo_en_rojo": True}
        with mock.patch.object(inf, "llamar_herramienta") as m:
            self.assertIsNone(inf.informe_vigente(cfg, EVENTOS, resultado_amarillo(), {}, {}, "LulzSec"))
        m.assert_not_called()

    def test_verde_sin_informe(self):
        r = {"actual": {"fecha": "2026-11-28", "nivel": "verde", "periodo": None}}
        self.assertIsNone(inf.informe_vigente(self.CFG, EVENTOS, r, {}, {}, "LulzSec"))


class TestIntegracion(BaseTmp):
    def test_desactivada_o_sin_clave(self):
        self.assertIsNone(integracion.procesar_si_esta_activada({"ia": {"activada": False}}, [], [], {}, {}))
        with mock.patch.dict(os.environ, {}, clear=True):
            self.assertIsNone(integracion.procesar_si_esta_activada({"ia": {"activada": True}}, [], [], {}, {}))

    def test_costo(self):
        api.registrar_uso("claude-haiku-5-5", {"input_tokens": 1_000_000, "output_tokens": 100_000}, "clasificacion")
        c = api.costo_usd({"claude-haiku-5-5": {"entrada": 0.10, "salida": 0.50}})
        self.assertAlmostEqual(next(iter(c.values()))["usd"], 0.15)


if __name__ == "__main__":
    unittest.main()
