import re
import jwt
from django.conf import settings
from django.db import transaction
from django.utils import timezone
from django.views.decorators.http import require_http_methods
from django.http import JsonResponse

from apps.accounts.models import Role, User
from apps.accounts.security import (
    clear_failed_logins,
    create_access_token,
    create_refresh_token,
    create_reset_token,
    decode_token,
    get_client_ip,
    hash_password,
    is_login_rate_limited,
    json_error,
    log_audit,
    parse_json_body,
    record_failed_login,
    require_auth,
    verify_password,
)

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHONE_RE = re.compile(r"^[+\d\s()\-]{7,20}$")


@require_http_methods(["POST"])
def register_view(request):
    data, err = parse_json_body(request)
    if err:
        return err

    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    full_name = str(data.get("full_name", "")).strip()
    phone = str(data.get("phone", "")).strip()

    fields = {}
    if not email or len(email) > 254 or not EMAIL_RE.match(email):
        fields["email"] = "Укажите корректный адрес электронной почты"
    if len(password) < 8 or len(password) > 128:
        fields["password"] = "Пароль должен содержать от 8 до 128 символов"
    if not full_name or len(full_name) > 150:
        fields["full_name"] = "Укажите ФИО (до 150 символов)"
    if phone and not PHONE_RE.match(phone):
        fields["phone"] = "Некорректный формат телефона"
    if fields:
        return json_error("Ошибка валидации данных регистрации", status=400, fields=fields)

    if User.objects.filter(email=email).exists():
        return json_error("Пользователь с таким email уже зарегистрирован", status=409)

    client_role, _ = Role.objects.get_or_create(
        name=Role.CLIENT, defaults={"description": "Клиент службы доставки"}
    )
    user = User.objects.create(
        role=client_role,
        email=email,
        password_hash=hash_password(password),
        full_name=full_name,
        phone=phone,
        is_active=True,
        pdn_consent_at=timezone.now(),
        pdn_consent_version="1.0",
    )
    log_audit(user, "USER_REGISTER", "USER", user.id)
    return JsonResponse(
        {
            "user": user.to_public_dict(),
            "access_token": create_access_token(user),
            "refresh_token": create_refresh_token(user),
        },
        status=201,
    )


@require_http_methods(["POST"])
def login_view(request):
    data, err = parse_json_body(request)
    if err:
        return err

    ip = get_client_ip(request)
    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))

    if not email or not password:
        return json_error("Укажите email и пароль", status=400)

    if is_login_rate_limited(ip, email):
        log_audit(None, "LOGIN_RATE_LIMITED", "USER", None)
        return json_error("Слишком много неудачных попыток входа. Повторите позже", status=429)

    user = User.objects.select_related("role").filter(email=email).first()
    if not user or not verify_password(user.password_hash, password):
        record_failed_login(ip, email)
        log_audit(user if user else None, "LOGIN_FAILED", "USER", user.id if user else None)
        return json_error("Неверный email или пароль", status=401)

    if not user.is_active:
        log_audit(user, "LOGIN_BLOCKED_INACTIVE", "USER", user.id)
        return json_error("Учётная запись заблокирована", status=403)

    clear_failed_logins(ip, email)
    log_audit(user, "LOGIN_SUCCESS", "USER", user.id)
    return JsonResponse(
        {
            "user": user.to_public_dict(),
            "access_token": create_access_token(user),
            "refresh_token": create_refresh_token(user),
        },
        status=200,
    )


@require_http_methods(["POST"])
def refresh_view(request):
    data, err = parse_json_body(request)
    if err:
        return err

    token = str(data.get("refresh_token", "")).strip()
    if not token:
        return json_error("Не передан refresh_token", status=400)

    try:
        payload = decode_token(token, expected_type="refresh")
        user_id = int(payload["sub"])
    except jwt.ExpiredSignatureError:
        return json_error("Срок действия refresh_token истёк", status=401)
    except (jwt.InvalidTokenError, ValueError):
        return json_error("Недействительный refresh_token", status=401)

    user = User.objects.select_related("role").filter(id=user_id, is_active=True).first()
    if not user:
        return json_error("Пользователь не найден или заблокирован", status=401)

    return JsonResponse({"access_token": create_access_token(user)}, status=200)


@require_http_methods(["GET", "PATCH", "DELETE"])
@require_auth
def me_view(request):
    user: User = request.current_user

    if request.method == "GET":
        return JsonResponse({"user": user.to_public_dict()}, status=200)

    if request.method == "PATCH":
        data, err = parse_json_body(request)
        if err:
            return err
        fields = {}
        if "full_name" in data:
            full_name = str(data["full_name"]).strip()
            if not full_name or len(full_name) > 150:
                fields["full_name"] = "ФИО должно содержать от 1 до 150 символов"
            else:
                user.full_name = full_name
        if "phone" in data:
            phone = str(data["phone"]).strip()
            if phone and not PHONE_RE.match(phone):
                fields["phone"] = "Некорректный формат телефона"
            else:
                user.phone = phone
        if "notify_sms" in data:
            user.notify_sms = bool(data["notify_sms"])
        if "notify_email" in data:
            user.notify_email = bool(data["notify_email"])
        if fields:
            return json_error("Ошибка валидации профиля", status=400, fields=fields)
        user.save(update_fields=["full_name", "phone", "notify_sms", "notify_email"])
        log_audit(user, "PROFILE_UPDATE", "USER", user.id)
        return JsonResponse({"user": user.to_public_dict()}, status=200)

    # DELETE /api/auth/me — очистка / обезличивание персональных данных по 152-ФЗ (ФСТЭК п. 7)
    with transaction.atomic():
        user.email = f"deleted_{user.id}@anonymized.local"
        user.full_name = "Удалённый пользователь"
        user.phone = ""
        user.notify_sms = False
        user.notify_email = False
        user.password_hash = hash_password(f"deleted-{user.id}-locked")
        user.is_active = False
        user.save()
        log_audit(user, "USER_PDN_ERASED", "USER", user.id)
    return JsonResponse({"message": "Персональные данные удалены, учётная запись деактивирована"}, status=200)


@require_http_methods(["POST"])
@require_auth
def change_password_view(request):
    user: User = request.current_user
    data, err = parse_json_body(request)
    if err:
        return err

    old_password = str(data.get("old_password", ""))
    new_password = str(data.get("new_password", ""))
    fields = {}
    if not old_password:
        fields["old_password"] = "Укажите текущий пароль"
    if len(new_password) < 8 or len(new_password) > 128:
        fields["new_password"] = "Новый пароль должен содержать от 8 до 128 символов"
    if fields:
        return json_error("Ошибка валидации смены пароля", status=400, fields=fields)

    if not verify_password(user.password_hash, old_password):
        return json_error("Неверный текущий пароль", status=400)

    user.password_hash = hash_password(new_password)
    user.save(update_fields=["password_hash"])
    log_audit(user, "PASSWORD_CHANGED", "USER", user.id)
    return JsonResponse({"message": "Пароль успешно изменён"}, status=200)


@require_http_methods(["POST"])
def password_reset_request_view(request):
    data, err = parse_json_body(request)
    if err:
        return err

    email = str(data.get("email", "")).strip().lower()
    if not email or not EMAIL_RE.match(email):
        return json_error("Укажите корректный email", status=400)

    resp: dict = {
        "message": "Если учётная запись существует, инструкция по сбросу пароля сформирована."
    }
    user = User.objects.filter(email=email, is_active=True).first()
    if user:
        token = create_reset_token(user, ttl_minutes=15)
        log_audit(user, "PASSWORD_RESET_REQUESTED", "USER", user.id)
        if settings.INTEGRATIONS_MODE == "demo":
            resp["demo_reset_token"] = token
    return JsonResponse(resp, status=200)


@require_http_methods(["POST"])
def password_reset_confirm_view(request):
    data, err = parse_json_body(request)
    if err:
        return err

    token = str(data.get("token", "")).strip()
    new_password = str(data.get("new_password", ""))
    if not token:
        return json_error("Укажите токен сброса пароля", status=400)
    if len(new_password) < 8 or len(new_password) > 128:
        return json_error("Новый пароль должен содержать от 8 до 128 символов", status=400)

    try:
        payload = decode_token(token, expected_type="password_reset")
        user_id = int(payload["sub"])
    except jwt.ExpiredSignatureError:
        return json_error("Срок действия токена сброса истёк", status=400)
    except (jwt.InvalidTokenError, ValueError):
        return json_error("Недействительный токен сброса пароля", status=400)

    user = User.objects.filter(id=user_id, is_active=True).first()
    if not user:
        return json_error("Пользователь не найден или заблокирован", status=404)

    user.password_hash = hash_password(new_password)
    user.save(update_fields=["password_hash"])
    log_audit(user, "PASSWORD_RESET_CONFIRMED", "USER", user.id)
    return JsonResponse({"message": "Пароль успешно восстановлен. Теперь можно войти."}, status=200)
