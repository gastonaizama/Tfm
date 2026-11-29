"""Pruebas de la ubicación de incidentes en el mapa (monitor/provincias.py)."""
import unittest

from monitor.provincias import CABA, incidentes_para_mapa, provincia_de


class TestProvincias(unittest.TestCase):
    def test_provincia_o_ciudad_en_el_objetivo(self):
        self.assertEqual(provincia_de("Gobierno de Río Negro - Hospital de Ingeniero Huergo"), ("Río Negro", False))
        self.assertEqual(provincia_de("Municipio de Tigre"), ("Buenos Aires", False))
        self.assertEqual(provincia_de("IBR-CONICET (Rosario)"), ("Santa Fe", False))

    def test_organismo_nacional_va_a_caba_inferido(self):
        self.assertEqual(provincia_de("Fuerza Aérea Argentina"), (CABA, True))

    def test_solo_incidentes_y_usa_el_objetivo(self):
        evs = [{"id": "i1", "origen": "incidente_csv", "dia": "2024-01-01", "titulo": "Grupo X → Gobierno de Formosa (ddos)"},
               {"id": "g1", "origen": "rss", "dia": "2024-01-01", "titulo": "Noticia de Formosa"}]
        r = incidentes_para_mapa(evs)
        self.assertEqual([(x["id"], x["provincia"]) for x in r], [("i1", "Formosa")])


if __name__ == "__main__":
    unittest.main()
