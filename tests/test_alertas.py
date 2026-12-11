"""Pruebas de la Fase 3 (alertas por Telegram). No envían nada: Telegram se simula."""
import os
import unittest
from unittest import mock

from monitor import alertas

CFG = {"activadas": True, "avisar_informe": True, "avisar_cierre": True, "url_web": "https://ejemplo.org/"}


def sit(nivel="verde", periodo=None, fin=None, detonantes=(), ataques=(), informe=None):
    return {"nivel": nivel, "periodo": periodo, "fin": fin, "detonantes": list(detonantes),
            "ataques": list(ataques), "informe": informe}


def salida(nivel="amarillo", ataques=(), detonantes=("hc-HC-017",), informe=None):
    periodo = None if nivel == "verde" else {"id": "P009", "fin": "2026-12-02", "eventos_detonantes": list(detonantes),
                                             "ataques": list(ataques)}
    return {
        "actual": {"nivel": nivel, "periodo": periodo and "P009"},
        "periodos": [periodo] if periodo else [],
        "eventos": [{"id": "hc-HC-017", "dia": "2026-11-11", "titulo": "Irán declara <terroristas> a la Armada",
                     "url": "https://ejemplo.org/a?x=1&y=2"},
                    {"id": "inc-INC-099", "dia": "2026-11-20", "titulo": "LulzSec Muslims → Ejército (filtracion)",
                     "url": "https://ejemplo.org/b"}],
        "alcance": {"actor_foco": "LulzSec"},
        "informe_ia": informe,
    }


class DecidirAvisos(unittest.TestCase):
    def test_primera_vez_no_avisa(self):
        self.assertEqual(alertas.decidir_avisos(None, sit("amarillo", "P1", detonantes=["a"]), CFG), [])

    def test_sin_cambios_no_avisa(self):
        s = sit("amarillo", "P1", detonantes=["a"], informe="k1")
        self.assertEqual(alertas.decidir_avisos(dict(s), s, CFG), [])

    def test_apertura(self):
        self.assertEqual(alertas.decidir_avisos(sit(), sit("amarillo", "P1", detonantes=["a"]), CFG), ["apertura"])

    def test_extension(self):
        antes = sit("amarillo", "P1", detonantes=["a"])
        self.assertEqual(alertas.decidir_avisos(antes, sit("amarillo", "P1", detonantes=["a", "b"]), CFG), ["extension"])

    def test_ataque_en_ventana_abierta(self):
        antes = sit("amarillo", "P1", detonantes=["a"])
        ahora = sit("rojo", "P1", detonantes=["a"], ataques=["x"])
        self.assertEqual(alertas.decidir_avisos(antes, ahora, CFG), ["ataque"])

    def test_apertura_con_ataque_en_el_mismo_paso(self):
        ahora = sit("rojo", "P2", detonantes=["a"], ataques=["x"])
        self.assertEqual(alertas.decidir_avisos(sit(), ahora, CFG), ["apertura", "ataque"])

    def test_informe_nuevo(self):
        antes = sit("amarillo", "P1", detonantes=["a"], informe="k1")
        ahora = sit("amarillo", "P1", detonantes=["a"], informe="k2")
        self.assertEqual(alertas.decidir_avisos(antes, ahora, CFG), ["informe"])
        self.assertEqual(alertas.decidir_avisos(antes, ahora, {**CFG, "avisar_informe": False}), [])

    def test_cierre(self):
        antes = sit("amarillo", "P1", detonantes=["a"])
        self.assertEqual(alertas.decidir_avisos(antes, sit(), CFG), ["cierre"])
        self.assertEqual(alertas.decidir_avisos(antes, sit(), {**CFG, "avisar_cierre": False}), [])


class Redactar(unittest.TestCase):
    def test_mensaje_de_apertura_y_ataque(self):
        s = salida("rojo", ataques=["inc-INC-099"])
        texto = alertas.redactar(["apertura", "ataque"], alertas.situacion(s), s, CFG)
        self.assertIn("ROJO", texto)
        self.assertIn("hasta el 02/12/2026", texto)
        self.assertIn("&lt;terroristas&gt;", texto)          # se escapa el HTML
        self.assertIn("Ataque de LulzSec", texto)
        self.assertIn('href="https://ejemplo.org/"', texto)
        self.assertLessEqual(len(texto), 4000)

    def test_mensaje_de_informe(self):
        inf = {"clave": "k", "titulo": "Alerta temprana", "resumen_ejecutivo": "Sin ataques.", "confianza_analitica": "baja"}
        s = salida(informe=inf)
        texto = alertas.redactar(["informe"], alertas.situacion(s), s, CFG)
        self.assertIn("Alerta temprana", texto)
        self.assertIn("Confianza analítica: baja", texto)


class Procesar(unittest.TestCase):
    def setUp(self):
        self.estado = {}
        p1 = mock.patch.object(alertas, "leer_json", side_effect=lambda *_a, **_k: dict(self.estado))
        p2 = mock.patch.object(alertas, "guardar_json", side_effect=lambda _r, d, **_k: self.estado.update(d))
        p1.start(); p2.start()
        self.addCleanup(mock.patch.stopall)

    @mock.patch.dict(os.environ, {}, clear=True)
    def test_sin_secretos_no_hace_nada(self):
        with mock.patch.object(alertas, "enviar_telegram") as env:
            alertas.procesar(salida(), {"alertas": CFG})
        env.assert_not_called()
        self.assertEqual(self.estado, {})

    @mock.patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "t", "TELEGRAM_CHAT_ID": "1"})
    def test_primera_vez_registra_y_luego_avisa_el_ataque(self):
        with mock.patch.object(alertas, "enviar_telegram", return_value=True) as env:
            alertas.procesar(salida("amarillo"), {"alertas": CFG})
            env.assert_not_called()
            self.assertEqual(self.estado["ultimo"]["nivel"], "amarillo")
            alertas.procesar(salida("rojo", ataques=["inc-INC-099"]), {"alertas": CFG})
            env.assert_called_once()
        self.assertEqual(self.estado["enviadas"][-1]["avisos"], ["ataque"])

    @mock.patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "t", "TELEGRAM_CHAT_ID": "1"})
    def test_si_falla_el_envio_se_reintenta(self):
        self.estado = {"ultimo": sit()}
        with mock.patch.object(alertas, "enviar_telegram", return_value=False):
            alertas.procesar(salida("amarillo"), {"alertas": CFG})
        self.assertEqual(self.estado["ultimo"]["nivel"], "verde")  # no se marcó como avisado

    @mock.patch.dict(os.environ, {"TELEGRAM_BOT_TOKEN": "t", "TELEGRAM_CHAT_ID": "1"})
    def test_un_error_no_detiene_la_revision(self):
        self.estado = {"ultimo": sit()}
        with mock.patch.object(alertas, "enviar_telegram", side_effect=RuntimeError("caída")):
            alertas.procesar(salida("amarillo"), {"alertas": CFG})  # no debe lanzar


if __name__ == "__main__":
    unittest.main()
