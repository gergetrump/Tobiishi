import os

import psycopg
from fastapi import Depends, FastAPI, HTTPException
from mangum import Mangum

from app.auth import access_claims
from app.db import connect
from app.routes.groups import invite_router, router as groups_router
from app.routes.profile import router as profile_router
from app.routes.materials import router as materials_router
from app.routes.material_uploads import router as material_uploads_router

app = FastAPI(title="Tobiishi API", docs_url=None, redoc_url=None, openapi_url=None)

app.include_router(groups_router)
app.include_router(invite_router)
app.include_router(profile_router)
app.include_router(material_uploads_router)
app.include_router(materials_router)


@app.get("/api/healthz")
def health() -> dict[str, str]:
    return {"status": "ok", "revision": os.environ.get("RELEASE_SHA", "local")}


@app.get("/api/readyz")
def readiness() -> dict[str, str]:
    try:
        with connect() as conn:
            conn.execute("SELECT size_bytes FROM material_uploads LIMIT 1")
    except (KeyError, psycopg.Error) as exc:
        raise HTTPException(status_code=503, detail="The database is not ready.") from exc
    return {"status": "ready"}


@app.get("/api/me")
def me(claims: dict = Depends(access_claims)) -> dict[str, str]:
    return {"sub": claims["sub"]}


handler = Mangum(app, lifespan="off")
