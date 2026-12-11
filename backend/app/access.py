"""Single-owner desktop access. Public shares do not grant access to originals."""
import ipaddress
import os
import secrets
from urllib.parse import urlsplit
from fastapi import APIRouter, Request, Response, HTTPException
from app.config import settings

router = APIRouter(prefix='/api/v1/session', tags=['Local owner session'])
_LOCAL_SESSION = secrets.token_urlsafe(48)


def is_loopback(host):
    try:
        return ipaddress.ip_address(host).is_loopback
    except ValueError:
        return False


def has_owner_token(request):
    configured = os.getenv('RESEARCHOS_OWNER_TOKEN', '')
    supplied = request.headers.get('authorization', '').removeprefix('Bearer ')
    return bool(configured and secrets.compare_digest(configured, supplied))


def require_workspace_owner(request: Request):
    cookie = request.cookies.get('researchos_owner', '')
    if not has_owner_token(request) and not (cookie and secrets.compare_digest(cookie, _LOCAL_SESSION)):
        raise HTTPException(401, 'An owner session is required to access original documents.')


@router.post('/local')
def local_session(request: Request, response: Response):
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
        secure=request.url.scheme == 'https', path='/api/v1', max_age=28800)
    return {'status': 'ok'}
