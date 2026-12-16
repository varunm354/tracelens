from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.db import create_tables
from app.middleware.demo_read_only import DemoReadOnlyMiddleware
from app.routes import evaluations, health, rag, spans, traces

settings = get_settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    create_tables()
    yield


app = FastAPI(
    title="TraceLens API",
    description="Observability and evaluation platform for RAG and AI agent systems.",
    version="0.1.0",
    docs_url="/docs",
    redoc_url="/redoc",
    lifespan=lifespan,
)

# Demo gate is registered first so CORSMiddleware wraps it (last added = outermost).
# CORS must see demo 403 responses to attach Access-Control-Allow-Origin.
app.add_middleware(DemoReadOnlyMiddleware)
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(health.router)
app.include_router(traces.router)
app.include_router(spans.router)
app.include_router(evaluations.router)
app.include_router(rag.router)
