import logging
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from . import models  # noqa: F401  (registers tables)
from .config import settings
from .database import engine
from .migrate import upgrade
from .routes_agent import router as agent_router
from .routes_auth import router as auth_router
from .routes_crm import router as crm_router
from .routes_products import router as product_router
from .routes_team import router as team_router

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("agentcrm")


@asynccontextmanager
async def lifespan(_):
    upgrade()  # applies any pending database migrations
    from .agent import mode
    log.info("AgentCRM ready · database=%s · agent=%s", engine.dialect.name, mode())
    yield


app = FastAPI(title="AgentCRM API", version="3.0", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                   allow_methods=["*"], allow_headers=["*"])


@app.middleware("http")
async def security_headers(request, call_next):
    resp = await call_next(request)
    resp.headers.setdefault("X-Content-Type-Options", "nosniff")
    resp.headers.setdefault("X-Frame-Options", "DENY")
    resp.headers.setdefault("Referrer-Policy", "same-origin")
    p = request.url.path
    if not p.startswith(("/api", "/docs", "/redoc", "/openapi")):  # the app shell. Swagger UI needs a CDN, so it is excluded.
        resp.headers.setdefault("Content-Security-Policy",
                                "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; "
                                "script-src 'self'; connect-src 'self'; font-src 'self' data:; frame-ancestors 'none'")
    return resp


app.include_router(auth_router)
app.include_router(crm_router)
app.include_router(agent_router)
app.include_router(product_router)
app.include_router(team_router)

# Serve the built React app from the same origin (production). In dev, Vite serves it and proxies /api here.
DIST = Path(settings.frontend_dist)
if (DIST / "index.html").exists():
    if (DIST / "assets").exists():
        app.mount("/assets", StaticFiles(directory=DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            raise HTTPException(404, "Not found")
        f = (DIST / path).resolve()
        if path and f.is_file() and DIST.resolve() in f.parents:
            return FileResponse(f)
        return FileResponse(DIST / "index.html")
