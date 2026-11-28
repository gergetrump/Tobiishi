import os

from fastapi import Depends, FastAPI
from mangum import Mangum

from app.auth import access_claims

app = FastAPI(title="Tobiishi API", docs_url=None, redoc_url=None, openapi_url=None)


@app.get("/api/healthz")
def health() -> dict[str, str]:
    return {"status": "ok", "revision": os.environ.get("RELEASE_SHA", "local")}


@app.get("/api/me")
def me(claims: dict = Depends(access_claims)) -> dict[str, str]:
    return {"sub": claims["sub"]}


handler = Mangum(app, lifespan="off")
