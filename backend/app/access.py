"""Single-owner sessions for the desktop and managed deployments."""
import hashlib
import hmac
import ipaddress
import os
import secrets
import time
from urllib.parse import urlsplit
from fastapi import APIRouter, Request, Response, HTTPException
from fastapi.responses import JSONResponse
from app.config import settings

router = APIRouter(prefix='/api/v1/session', tags=['Local owner session'])
_LOCAL_SESSION = secrets.token_urlsafe(48)
_SESSION_MAX_AGE = 8 * 60 * 60


def _owner_secret():
    return os.getenv('RESEARCHOS_OWNER_TOKEN', '').encode()


def _sign_expiry(expiry):
    return hmac.new(_owner_secret(), f'researchos-owner:{expiry}'.encode(), hashlib.sha256).hexdigest()


def is_loopback(host):
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def has_owner_token(request):
    scheme, _, supplied = request.headers.get('authorization', '').partition(' ')
    configured = _owner_secret()
    return bool(configured and scheme.lower() == 'bearer' and secrets.compare_digest(configured, supplied.encode()))


def _has_owner_session(request):
    cookie = request.cookies.get('researchos_owner', '')
    if not settings.RESEARCHOS_MANAGED:
        return secrets.compare_digest(cookie.encode(), _LOCAL_SESSION.encode())
    expires, _, signature = cookie.partition('.')
    return (
        bool(_owner_secret()) and len(expires) == 10 and expires.isascii() and expires.isdigit()
        and int(expires) > time.time()
        and secrets.compare_digest(signature.encode(), _sign_expiry(expires).encode())
    )


def require_workspace_owner(request: Request):
    if not has_owner_token(request) and not _has_owner_session(request):
        raise HTTPException(401, 'An owner session is required to access original documents.')


@router.get('/owner')
def owner_session_status(request: Request):
    return {'required': settings.RESEARCHOS_MANAGED, 'authenticated': _has_owner_session(request)}


@router.post('/local')
def local_session(request: Request, response: Response):
    if settings.RESEARCHOS_MANAGED:
        require_workspace_owner(request)
        expiry = str(int(time.time()) + _SESSION_MAX_AGE)
        response.set_cookie('researchos_owner', f'{expiry}.{_sign_expiry(expiry)}', httponly=True,
            samesite='strict', secure=True, path='/api/v1', max_age=_SESSION_MAX_AGE)
        return {'status': 'ok'}

    origin = request.headers.get('origin', '')
    hostname = urlsplit(origin).hostname or ''
    allowed = origin in settings.CORS_ORIGINS and (hostname == 'localhost' or is_loopback(hostname))
    request_host = request.url.hostname or ''
    if not has_owner_token(request) and not (
        request.client and is_loopback(request.client.host) and allowed
        and (request_host == 'localhost' or is_loopback(request_host))
    ):
        raise HTTPException(403, 'Open ResearchOS from its local desktop address to establish an owner session.')
    response.set_cookie('researchos_owner', _LOCAL_SESSION, httponly=True, samesite='strict',
        secure=request.url.scheme == 'https', path='/api/v1', max_age=_SESSION_MAX_AGE)
    return {'status': 'ok'}


def install_managed_access(app):
    if len(_owner_secret()) < 32:
        raise RuntimeError('Managed deployment requires a random RESEARCHOS_OWNER_TOKEN of at least 32 characters.')

    @app.middleware('http')
    async def protect_managed_api(request, call_next):
        public_paths = {
            ('GET', '/api/v1/health'),
            ('GET', '/api/v1/session/owner'),
            ('POST', '/api/v1/session/local'),
        }
        if (request.method, request.url.path) not in public_paths and not (
            has_owner_token(request) or _has_owner_session(request)
        ):
            return JSONResponse({'detail': 'ResearchOS owner sign-in is required.'}, status_code=401,
                                headers={'Cache-Control': 'no-store'})
        response = await call_next(request)
        response.headers['Cache-Control'] = 'no-store'
        return response
