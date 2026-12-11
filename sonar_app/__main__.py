"""`python -m sonar_app` — run the server (SONAR_MOCK=1 for local development)."""

import uvicorn

from sonar_app import config

if __name__ == "__main__":
    uvicorn.run("sonar_app.main:app", host="0.0.0.0", port=config.PORT)
