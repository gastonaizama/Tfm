"""FASE 2 (activa desde el 28/11/2026): integración con la API de Claude.

- clasificador_haiku.py: Claude Haiku 5.5 clasifica cada noticia nueva del modo en vivo
  (una sola vez, con caché) para compararla con las reglas de monitor/clasificador.py.
- informe_sonnet.py: Claude Sonnet 5.5 redacta un informe de inteligencia cuando hay alerta,
  y solo vuelve a hacerlo si cambia la situación.
- api.py: cliente mínimo de la API y registro de tokens usados (datos/ia_uso.json).
- La API key se lee de la variable de entorno ANTHROPIC_API_KEY, que GitHub
  Actions completa a partir de un *secreto* del repositorio. Nunca va en el código.
"""
