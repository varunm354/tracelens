"""Read-only demo gate for public deployments."""

from collections.abc import Awaitable, Callable

from fastapi import Request, Response
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from app.config import get_settings

WRITE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})
DEMO_READ_ONLY_MESSAGE = "Public demo is read-only"


class DemoReadOnlyMiddleware(BaseHTTPMiddleware):
    """Reject mutating HTTP methods when TRACELENS_DEMO_READ_ONLY is enabled."""

    async def dispatch(
        self,
        request: Request,
        call_next: Callable[[Request], Awaitable[Response]],
    ) -> Response:
        if (
            get_settings().tracelens_demo_read_only
            and request.method in WRITE_METHODS
        ):
            return JSONResponse(
                status_code=403,
                content={"detail": DEMO_READ_ONLY_MESSAGE},
            )
        return await call_next(request)