import json
import logging
import time
from collections import defaultdict
from datetime import datetime, timedelta, timezone as dt_timezone
from functools import wraps

import jwt
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError, InvalidHashError
from django.conf import settings
from django.http import JsonResponse

from apps.accounts.models import AuditLog, User

security_logger = logging.getLogger("fasttrack.security")
_ph = PasswordHasher()

# In-memory rate limiter for failed logins (key -> list[timestamps])
_FAILED_LOGINS: dict[str, list[float]] = defaultdict(list)
MAX_FAILED_ATTEMPTS = 5
LOCK_WINDOW_SECONDS = 300


def reset_rate_limiter() -> None:
    _FAILED_LOGINS.clear()


def _rate_key(ip: str, email: str) -> str:
    return f"{ip}:{email.lower()}"


def is_login_rate_limited(ip: str, email: str) -> bool:
    key = _rate_key(ip, email)
    now = time.monotonic()
    recent = [ts for ts in _FAILED_LOGINS.get(key, []) if now - ts < LOCK_WINDOW_SECONDS]
    _FAILED_LOGINS[key] = recent
    return len(recent) >= MAX_FAILED_ATTEMPTS


def record_failed_login(ip: str, email: str) -> None:
    key = _rate_key(ip, email)
    now = time.monotonic()
    recent = [ts for ts in _FAILED_LOGINS.get(key, []) if now - ts < LOCK_WINDOW_SECONDS]
    recent.append(now)
    _FAILED_LOGINS[key] = recent


def clear_failed_logins(ip: str, email: str) -> None:
    _FAILED_LOGINS.pop(_rate_key(ip, email), None)


def get_client_ip(request) -> str:
    xff = request.META.get("HTTP_X_FORWARDED_FOR", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.META.get("REMOTE_ADDR", "127.0.0.1")


def hash_password(raw_password: str) -> str:
    return _ph.hash(raw_password)


def verify_password(password_hash: str, raw_password: str) -> bool:
    try:
        return _ph.verify(password_hash, raw_password)
    except (VerifyMismatchError, InvalidHashError):
        return False


def create_access_token(user: User, ttl_minutes: int | None = None) -> str:
    now = datetime.now(dt_timezone.utc)
    ttl = ttl_minutes if ttl_minutes is not None else settings.JWT_ACCESS_TTL_MINUTES
    payload = {
        "sub": str(user.id),
        "email": user.email,
        "role": user.role.name,
        "type": "access",
        "iat": now,
        "exp": now + timedelta(minutes=ttl),
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def create_refresh_token(user: User, ttl_days: int | None = None) -> str:
    now = datetime.now(dt_timezone.utc)
    ttl = ttl_days if ttl_days is not None else settings.JWT_REFRESH_TTL_DAYS
    payload = {
        "sub": str(user.id),
        "type": "refresh",
        "iat": now,
        "exp": now + timedelta(days=ttl),
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def create_reset_token(user: User, ttl_minutes: int = 15) -> str:
    now = datetime.now(dt_timezone.utc)
    payload = {
        "sub": str(user.id),
        "type": "password_reset",
        "iat": now,
        "exp": now + timedelta(minutes=ttl_minutes),
    }
    return jwt.encode(payload, settings.JWT_SECRET, algorithm=settings.JWT_ALGORITHM)


def decode_token(token: str, expected_type: str = "access") -> dict:
    payload = jwt.decode(
        token,
        settings.JWT_SECRET,
        algorithms=[settings.JWT_ALGORITHM],
        options={"require": ["exp", "sub", "type"]},
    )
    if payload.get("type") != expected_type:
        raise jwt.InvalidTokenError("Invalid token type")
    return payload


def json_error(message: str, status: int = 400, fields: dict | None = None) -> JsonResponse:
    body: dict = {"error": message}
    if fields:
        body["fields"] = fields
    return JsonResponse(body, status=status)


def parse_json_body(request) -> tuple[dict | None, JsonResponse | None]:
    if not request.body:
        return {}, None
    try:
        data = json.loads(request.body.decode("utf-8"))
        if not isinstance(data, dict):
            return None, json_error("Ожидается JSON-объект", status=400)
        return data, None
    except (UnicodeDecodeError, json.JSONDecodeError):
        return None, json_error("Некорректный формат JSON", status=400)


def log_audit(actor: User | None, action: str, entity_type: str, entity_id: int | None = None) -> None:
    AuditLog.objects.create(
        actor=actor,
        action=action[:64],
        entity_type=entity_type[:50],
        entity_id=entity_id,
    )
    actor_label = actor.email if actor else "anonymous"
    security_logger.info("AUDIT actor=%s action=%s entity=%s:%s", actor_label, action, entity_type, entity_id)


def authenticate_request(request) -> User | None:
    """Извлекает пользователя только из заголовка Authorization: Bearer <token>."""
    auth_header = request.META.get("HTTP_AUTHORIZATION", "")
    if not auth_header.startswith("Bearer "):
        return None
    token = auth_header[7:].strip()
    if not token:
        return None
    payload = decode_token(token, expected_type="access")
    user_id = int(payload["sub"])
    user = User.objects.select_related("role").filter(id=user_id).first()
    if not user or not user.is_active:
        return None
    return user


def try_attach_user(request) -> User | None:
    """Мягкая аутентификация для публичных/гостевых эндпоинтов."""
    try:
        user = authenticate_request(request)
    except Exception:
        user = None
    request.current_user = user
    return user


def require_auth(view_func):
    @wraps(view_func)
    def wrapper(request, *args, **kwargs):
        auth_header = request.META.get("HTTP_AUTHORIZATION", "")
        if not auth_header.startswith("Bearer "):
            return json_error("Требуется авторизация (заголовок Authorization: Bearer)", status=401)
        try:
            user = authenticate_request(request)
        except jwt.ExpiredSignatureError:
            return json_error("Срок действия токена истёк", status=401)
        except (jwt.InvalidTokenError, ValueError):
            return json_error("Недействительный токен авторизации", status=401)
        if not user:
            return json_error("Учётная запись не найдена или заблокирована", status=401)
        request.current_user = user
        return view_func(request, *args, **kwargs)

    return wrapper


def require_roles(*allowed_roles: str):
    def decorator(view_func):
        @wraps(view_func)
        @require_auth
        def wrapper(request, *args, **kwargs):
            if request.current_user.role.name not in allowed_roles:
                log_audit(
                    request.current_user,
                    "FORBIDDEN_ACCESS",
                    "ENDPOINT",
                    None,
                )
                return json_error("Недостаточно прав для выполнения операции", status=403)
            return view_func(request, *args, **kwargs)

        return wrapper

    return decorator
