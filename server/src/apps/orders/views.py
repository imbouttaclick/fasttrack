import secrets
import uuid
from datetime import timedelta
from decimal import Decimal, InvalidOperation
from pathlib import Path

from django.conf import settings
from django.db import connection, transaction
from django.db.models import Avg, Count, Q, Sum
from django.http import JsonResponse
from django.utils import timezone
from django.utils.dateparse import parse_date, parse_datetime
from django.views.decorators.http import require_http_methods

from apps.accounts.models import AuditLog, CourierProfile, Role, User
from apps.accounts.security import (
    hash_password,
    json_error,
    log_audit,
    parse_json_body,
    require_auth,
    require_roles,
    try_attach_user,
)
from apps.accounts.views import EMAIL_RE, PHONE_RE
from apps.integrations.services import SmsRuClient, YandexMapsClient, YooKassaClient
from apps.orders.models import (
    Address,
    Notification,
    Order,
    Payment,
    Review,
    StatusHistory,
    Tariff,
)


def get_active_tariff(tariff_id=None) -> Tariff:
    if tariff_id:
        chosen = Tariff.objects.filter(id=tariff_id, is_active=True).first()
        if chosen:
            return chosen
    tariff = Tariff.objects.filter(is_active=True, name="Стандарт").first()
    if not tariff:
        tariff = Tariff.objects.filter(is_active=True).order_by("-valid_from", "-id").first()
    if not tariff:
        tariff = Tariff.objects.create(
            name="Стандарт",
            base_price=Decimal("150.00"),
            price_per_km=Decimal("50.00"),
            price_per_kg=Decimal("20.00"),
            is_active=True,
        )
    return tariff


def generate_track_number() -> str:
    date_part = timezone.now().strftime("%Y%m%d")
    for _ in range(10):
        candidate = f"FT-{date_part}-{secrets.token_hex(3).upper()}"
        if not Order.objects.filter(track_number=candidate).exists():
            return candidate
    return f"FT-{date_part}-{secrets.token_hex(5).upper()}"


def _parse_positive_decimal(
    value, min_val: Decimal, max_val: Decimal, label: str
) -> tuple[Decimal | None, str | None]:
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return None, f"Поле «{label}» должно быть числом"
    if not dec.is_finite() or dec < min_val or dec > max_val:
        return None, f"Поле «{label}» должно быть в диапазоне от {min_val} до {max_val}"
    return dec.quantize(Decimal("0.01")), None


def _send_order_notification(order: Order, message: str) -> None:
    send_sms = order.client.notify_sms if order.client else True
    send_email = order.client.notify_email if order.client else bool(order.client and order.client.email)
    recipient = order.client.email if order.client else order.sender_contact
    if send_sms:
        res = SmsRuClient.send_notification("SMS", order.client.phone or recipient if order.client else recipient, message)
        Notification.objects.create(
            order=order,
            channel=res["channel"],
            recipient=res["recipient"],
            status=res["status"],
        )
    if send_email and order.client:
        res_em = SmsRuClient.send_notification("EMAIL", order.client.email, message)
        Notification.objects.create(
            order=order,
            channel=res_em["channel"],
            recipient=res_em["recipient"],
            status=res_em["status"],
        )


def _validate_image_magic(raw: bytes, ext: str) -> bool:
    if ext in (".jpg", ".jpeg"):
        return raw.startswith(b"\xff\xd8\xff")
    if ext == ".png":
        return raw.startswith(b"\x89PNG\r\n\x1a\n")
    if ext == ".webp":
        return len(raw) >= 12 and raw[:4] == b"RIFF" and raw[8:12] == b"WEBP"
    return False


# ==================== ПУБЛИЧНЫЕ СПРАВОЧНИКИ И КАРТЫ ====================


@require_http_methods(["GET"])
def health_view(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
        cursor.fetchone()
    return JsonResponse({"status": "ok", "database": "ok"}, status=200)


@require_http_methods(["GET"])
def tariffs_public_view(request):
    tariffs = Tariff.objects.filter(is_active=True).order_by("base_price", "id")
    if not tariffs.exists():
        get_active_tariff()
        tariffs = Tariff.objects.filter(is_active=True).order_by("base_price", "id")
    return JsonResponse({"tariffs": [t.to_dict() for t in tariffs]}, status=200)


@require_http_methods(["GET"])
def maps_suggest_view(request):
    q = request.GET.get("q", "").strip()
    suggestions = YandexMapsClient.suggest_addresses(q, limit=6)
    return JsonResponse({"suggestions": suggestions}, status=200)


@require_http_methods(["POST"])
def calculate_order_view(request):
    data, err = parse_json_body(request)
    if err:
        return err

    pickup = str(data.get("pickup_address", "")).strip()
    delivery = str(data.get("delivery_address", "")).strip()
    fields = {}
    if len(pickup) < 3 or len(pickup) > 300:
        fields["pickup_address"] = "Адрес отправления должен содержать от 3 до 300 символов"
    if len(delivery) < 3 or len(delivery) > 300:
        fields["delivery_address"] = "Адрес доставки должен содержать от 3 до 300 символов"
    weight_kg, w_err = _parse_positive_decimal(
        data.get("weight_kg", "1.0"), Decimal("0.10"), Decimal("500.00"), "Вес (кг)"
    )
    if w_err:
        fields["weight_kg"] = w_err
    if fields:
        return json_error("Ошибка валидации параметров расчёта", status=400, fields=fields)

    route = YandexMapsClient.calculate_route(
        pickup,
        delivery,
        pickup_coords=data.get("pickup_coords"),
        delivery_coords=data.get("delivery_coords"),
    )
    tariff = get_active_tariff(data.get("tariff_id"))
    total_cost = tariff.calculate_cost(route["distance_km"], weight_kg)

    active_tariffs = list(Tariff.objects.filter(is_active=True).order_by("base_price", "id"))
    if not active_tariffs:
        active_tariffs = [tariff]
    tariff_quotes = [
        {
            **t.to_dict(),
            "total_cost": str(t.calculate_cost(route["distance_km"], weight_kg)),
        }
        for t in active_tariffs
    ]

    return JsonResponse(
        {
            "distance_km": str(route["distance_km"]),
            "eta_minutes": route["eta_minutes"],
            "weight_kg": str(weight_kg),
            "pickup_coords": list(route["pickup_coords"]),
            "delivery_coords": list(route["delivery_coords"]),
            "route_geometry": route["route_geometry"],
            "route_source": route["route_source"],
            "tariff": tariff.to_dict(),
            "total_cost": str(total_cost),
            "tariff_quotes": tariff_quotes,
        },
        status=200,
    )


# ==================== ЗАКАЗЫ И ЛИЧНЫЙ КАБИНЕТ КЛИЕНТА ====================


@require_http_methods(["GET", "POST"])
def orders_collection_view(request):
    if request.method == "GET":
        return _list_client_orders(request)
    return _create_order(request)


@require_auth
def _list_client_orders(request):
    user: User = request.current_user
    qs = (
        Order.objects.select_related(
            "tariff", "pickup_address", "delivery_address", "courier__user"
        )
        .prefetch_related("payments", "review")
        .filter(client=user)
    )

    status_filter = request.GET.get("status", "").strip().upper()
    if status_filter and status_filter in Order.VALID_STATUSES:
        qs = qs.filter(status=status_filter)

    search_q = (request.GET.get("search") or request.GET.get("track") or "").strip()
    if search_q:
        qs = qs.filter(
            Q(track_number__icontains=search_q)
            | Q(pickup_address__address_text__icontains=search_q)
            | Q(delivery_address__address_text__icontains=search_q)
        )

    date_from = parse_date(request.GET.get("date_from", "").strip())
    if date_from:
        qs = qs.filter(created_at__date__gte=date_from)

    date_to = parse_date(request.GET.get("date_to", "").strip())
    if date_to:
        qs = qs.filter(created_at__date__lte=date_to)

    orders = []
    for o in qs[:100]:
        item = o.to_dict()
        item["payments"] = [p.to_dict() for p in o.payments.all()]
        item["review"] = o.review.to_dict() if hasattr(o, "review") else None
        orders.append(item)

    return JsonResponse({"orders": orders}, status=200)


def _create_order(request):
    user = try_attach_user(request)
    data, err = parse_json_body(request)
    if err:
        return err

    idempotency_key = (
        request.META.get("HTTP_IDEMPOTENCY_KEY", "").strip()
        or str(data.get("idempotency_key", "")).strip()
    )[:64]

    if idempotency_key:
        existing = (
            Order.objects.select_related("tariff", "pickup_address", "delivery_address", "courier__user")
            .filter(idempotency_key=idempotency_key)
            .first()
        )
        if existing:
            return JsonResponse(
                {"order": existing.to_dict(), "idempotent_replay": True, "duplicate": True},
                status=200,
            )

    pickup = str(data.get("pickup_address", "")).strip()
    delivery = str(data.get("delivery_address", "")).strip()
    sender_contact = str(data.get("sender_contact", "")).strip()
    recipient_contact = str(data.get("recipient_contact", "")).strip()
    parcel_description = str(data.get("parcel_description", "")).strip()[:250]
    desired_raw = data.get("desired_delivery_at")
    pay_online = bool(data.get("pay_online", False))
    pay_method = str(data.get("payment_method", "card")).strip().lower()

    fields = {}
    if len(pickup) < 3 or len(pickup) > 300:
        fields["pickup_address"] = "Адрес отправления должен содержать от 3 до 300 символов"
    if len(delivery) < 3 or len(delivery) > 300:
        fields["delivery_address"] = "Адрес доставки должен содержать от 3 до 300 символов"
    if len(sender_contact) < 3 or len(sender_contact) > 150:
        fields["sender_contact"] = "Укажите контакт отправителя (3–150 символов)"
    if len(recipient_contact) < 3 or len(recipient_contact) > 150:
        fields["recipient_contact"] = "Укажите контакт получателя (3–150 символов)"

    weight_kg, w_err = _parse_positive_decimal(
        data.get("weight_kg"), Decimal("0.10"), Decimal("500.00"), "Вес (кг)"
    )
    if w_err:
        fields["weight_kg"] = w_err

    desired_dt = None
    if desired_raw:
        desired_dt = parse_datetime(str(desired_raw))
        if desired_dt is None:
            fields["desired_delivery_at"] = "Некорректная дата/время доставки (ISO-8601)"
        elif timezone.is_naive(desired_dt):
            desired_dt = timezone.make_aware(desired_dt, timezone.get_current_timezone())

    if fields:
        return json_error("Ошибка валидации заявки на доставку", status=400, fields=fields)

    route = YandexMapsClient.calculate_route(
        pickup,
        delivery,
        pickup_coords=data.get("pickup_coords"),
        delivery_coords=data.get("delivery_coords"),
    )
    tariff = get_active_tariff(data.get("tariff_id"))
    total_cost = tariff.calculate_cost(route["distance_km"], weight_kg)

    with transaction.atomic():
        p_addr = Address.objects.create(
            address_text=pickup,
            latitude=route["pickup_coords"][0],
            longitude=route["pickup_coords"][1],
        )
        d_addr = Address.objects.create(
            address_text=delivery,
            latitude=route["delivery_coords"][0],
            longitude=route["delivery_coords"][1],
        )
        order = Order.objects.create(
            client=user,
            tariff=tariff,
            pickup_address=p_addr,
            delivery_address=d_addr,
            track_number=generate_track_number(),
            sender_contact=sender_contact,
            recipient_contact=recipient_contact,
            parcel_description=parcel_description,
            weight_kg=weight_kg,
            distance_km=route["distance_km"],
            total_cost=total_cost,
            status=Order.STATUS_CREATED,
            desired_delivery_at=desired_dt,
            idempotency_key=idempotency_key or None,
        )
        StatusHistory.objects.create(
            order=order,
            changed_by=user,
            status=Order.STATUS_CREATED,
            comment="Заявка оформлена и помещена в пул свободных заказов",
        )
        payment_data = None
        if pay_online:
            yk = YooKassaClient.create_payment(order.track_number, order.total_cost, method=pay_method)
            payment = Payment.objects.create(
                order=order,
                provider=yk["provider"],
                external_id=yk["external_id"],
                amount=yk["amount"],
                status=yk["status"],
                paid_at=timezone.now() if yk["status"] == "SUCCEEDED" else None,
            )
            payment_data = payment.to_dict()
            payment_data["payment_url"] = yk["payment_url"]

        _send_order_notification(
            order,
            f"Заказ {order.track_number} создан (тариф «{tariff.name}»). Стоимость: {order.total_cost} руб.",
        )
        log_audit(user, "ORDER_CREATE", "ORDER", order.id)

    resp = {"order": order.to_dict()}
    if payment_data:
        resp["payment"] = payment_data
    return JsonResponse(resp, status=201)


@require_http_methods(["POST"])
@require_auth
def claim_guest_order_view(request):
    """Привязка гостевого заказа к личному кабинету клиента по трек-номеру и контакту."""
    user: User = request.current_user
    data, err = parse_json_body(request)
    if err:
        return err

    track = str(data.get("track_number", "")).strip().upper()
    contact = str(data.get("contact", "")).strip().lower()
    if not track:
        return json_error("Укажите трек-номер отправления", status=400)

    order = Order.objects.select_related("tariff", "pickup_address", "delivery_address").filter(
        track_number=track
    ).first()
    if not order:
        return json_error("Отправление с таким трек-номером не найдено", status=404)
    if order.client_id == user.id:
        return JsonResponse({"order": order.to_dict(), "already_claimed": True}, status=200)
    if order.client_id is not None:
        return json_error("Этот заказ уже привязан к другому аккаунту", status=403)

    sender_low = order.sender_contact.lower()
    phone_digits = "".join(ch for ch in user.phone if ch.isdigit())
    sender_digits = "".join(ch for ch in order.sender_contact if ch.isdigit())
    contact_digits = "".join(ch for ch in contact if ch.isdigit())

    matched = False
    if contact and (contact in sender_low or (len(contact_digits) >= 7 and contact_digits in sender_digits)):
        matched = True
    elif user.email.lower() in sender_low:
        matched = True
    elif len(phone_digits) >= 7 and phone_digits in sender_digits:
        matched = True

    if not matched:
        return json_error(
            "Контакт отправителя не совпадает с указанным при оформлении",
            status=403,
        )

    order.client = user
    order.save(update_fields=["client"])
    log_audit(user, "ORDER_CLAIMED", "ORDER", order.id)
    return JsonResponse({"order": order.to_dict()}, status=200)


@require_http_methods(["GET", "PATCH", "DELETE"])
@require_auth
def order_detail_view(request, order_id: int):
    user: User = request.current_user
    order = (
        Order.objects.select_related(
            "tariff", "pickup_address", "delivery_address", "courier__user", "client"
        )
        .filter(id=order_id)
        .first()
    )
    if not order:
        return json_error("Заказ не найден", status=404)

    is_admin = user.role.name == Role.ADMIN
    is_owner = order.client_id == user.id
    is_assigned_courier = order.courier_id == user.id

    if not (is_admin or is_owner or is_assigned_courier):
        log_audit(user, "IDOR_DENIED", "ORDER", order.id)
        return json_error("Доступ к чужому заказу запрещён", status=403)

    if request.method == "GET":
        payload = {
            "order": order.to_dict(),
            "history": [h.to_dict() for h in order.history.select_related("changed_by__role").all()],
            "payments": [p.to_dict() for p in order.payments.all()],
            "review": order.review.to_dict() if hasattr(order, "review") else None,
        }
        return JsonResponse(payload, status=200)

    if request.method == "PATCH":
        data, err = parse_json_body(request)
        if err:
            return err

        if is_admin:
            with transaction.atomic():
                if "courier_id" in data:
                    if order.status in (Order.STATUS_DELIVERED, Order.STATUS_CANCELLED):
                        return json_error(
                            "Нельзя менять курьера у завершённого или отменённого заказа",
                            status=400,
                        )
                    old_courier_id = order.courier_id
                    old_courier_name = order.courier.user.full_name if order.courier_id else None
                    cid = data["courier_id"]
                    if cid is None or cid == "":
                        order.courier = None
                        if old_courier_id is not None and order.status in (
                            Order.STATUS_ASSIGNED,
                            Order.STATUS_IN_TRANSIT,
                        ):
                            order.status = Order.STATUS_CREATED
                            StatusHistory.objects.create(
                                order=order,
                                changed_by=user,
                                status=Order.STATUS_CREATED,
                                comment=f"Курьер ({old_courier_name}) снят с заказа администратором",
                            )
                    else:
                        cp = (
                            CourierProfile.objects.select_related("user")
                            .filter(user_id=cid, user__is_active=True)
                            .first()
                        )
                        if not cp:
                            return json_error("Активный курьер не найден", status=400)
                        order.courier = cp
                        if order.status == Order.STATUS_CREATED:
                            order.status = Order.STATUS_ASSIGNED
                            StatusHistory.objects.create(
                                order=order,
                                changed_by=user,
                                status=Order.STATUS_ASSIGNED,
                                comment=f"Назначен курьер: {cp.user.full_name}",
                            )
                            _send_order_notification(
                                order,
                                f"На заказ {order.track_number} назначен курьер {cp.user.full_name}.",
                            )
                        elif old_courier_id != cp.user_id:
                            StatusHistory.objects.create(
                                order=order,
                                changed_by=user,
                                status="REASSIGNED",
                                comment=(
                                    f"Заказ переназначен другому курьеру: {old_courier_name} -> {cp.user.full_name}"
                                    if old_courier_name
                                    else f"Назначен курьер: {cp.user.full_name}"
                                ),
                            )
                            _send_order_notification(
                                order,
                                f"Заказ {order.track_number} переназначен курьеру {cp.user.full_name}.",
                            )
                if "status" in data:
                    new_st = str(data["status"]).strip().upper()
                    if new_st not in Order.VALID_STATUSES:
                        return json_error("Недопустимый статус заказа", status=400)
                    if new_st != order.status:
                        order.status = new_st
                        StatusHistory.objects.create(
                            order=order,
                            changed_by=user,
                            status=new_st,
                            comment=str(data.get("comment", "Обновлено администратором"))[:300],
                        )
                order.save()
                log_audit(user, "ORDER_ADMIN_UPDATE", "ORDER", order.id)
            return JsonResponse({"order": order.to_dict()}, status=200)

        if is_owner and str(data.get("status", "")).upper() == Order.STATUS_CANCELLED:
            return _perform_order_cancel(order, user, reason="Отменено клиентом")

        return json_error("Недостаточно прав для изменения заказа", status=403)

    if not is_admin and not (is_owner and order.status == Order.STATUS_CREATED):
        return json_error("Удалить можно только свой заказ в статусе CREATED", status=403)

    oid = order.id
    order.delete()
    log_audit(user, "ORDER_DELETE", "ORDER", oid)
    return JsonResponse({"message": "Заказ удалён"}, status=200)


def _perform_order_cancel(order: Order, actor: User, reason: str) -> JsonResponse:
    if order.status not in (Order.STATUS_CREATED, Order.STATUS_ASSIGNED):
        return json_error(
            "Отменить можно только заказ в статусе CREATED или ASSIGNED", status=400
        )

    with transaction.atomic():
        order.status = Order.STATUS_CANCELLED
        order.save(update_fields=["status"])
        StatusHistory.objects.create(
            order=order,
            changed_by=actor,
            status=Order.STATUS_CANCELLED,
            comment=reason[:300],
        )
        paid = order.payments.filter(status="SUCCEEDED").first()
        refund_info = None
        if paid:
            paid.status = "REFUNDED"
            paid.save(update_fields=["status"])
            ref = YooKassaClient.refund_payment(order.track_number, paid.amount)
            refund_payment = Payment.objects.create(
                order=order,
                provider=ref["provider"],
                external_id=ref["external_id"],
                amount=ref["amount"],
                status="REFUNDED",
                paid_at=timezone.now(),
            )
            refund_info = refund_payment.to_dict()

        _send_order_notification(
            order,
            f"Заказ {order.track_number} отменён."
            + (" Оформлен возврат средств." if refund_info else ""),
        )
        log_audit(actor, "ORDER_CANCEL", "ORDER", order.id)

    resp = {"order": order.to_dict()}
    if refund_info:
        resp["refund"] = refund_info
    return JsonResponse(resp, status=200)


@require_http_methods(["POST"])
@require_auth
def cancel_order_view(request, order_id: int):
    user: User = request.current_user
    order = Order.objects.select_related("tariff", "pickup_address", "delivery_address", "client").filter(
        id=order_id
    ).first()
    if not order:
        return json_error("Заказ не найден", status=404)

    is_admin = user.role.name == Role.ADMIN
    is_owner = order.client_id == user.id
    if not (is_admin or is_owner):
        log_audit(user, "IDOR_DENIED", "ORDER", order.id)
        return json_error("Недостаточно прав для отмены чужого заказа", status=403)

    data, _ = parse_json_body(request)
    reason = str((data or {}).get("reason", "")).strip()
    if not reason:
        reason = "Отменено администратором" if is_admin and not is_owner else "Отменено клиентом"
    return _perform_order_cancel(order, user, reason=reason)


@require_http_methods(["POST"])
@require_auth
def pay_order_view(request, order_id: int):
    user: User = request.current_user
    order = Order.objects.filter(id=order_id).first()
    if not order:
        return json_error("Заказ не найден", status=404)

    if user.role.name != Role.ADMIN and order.client_id != user.id:
        return json_error("Доступ к оплате чужого заказа запрещён", status=403)

    if order.status == Order.STATUS_CANCELLED:
        return json_error("Нельзя оплатить отменённый заказ", status=400)

    data, err = parse_json_body(request)
    if err:
        return err

    external_id = str(data.get("external_id", "")).strip()[:128] or None
    method = str(data.get("method", "card")).strip().lower()
    if external_id:
        dup = Payment.objects.filter(external_id=external_id).first()
        if dup:
            return JsonResponse({"payment": dup.to_dict(), "idempotent_replay": True}, status=200)

    already_paid = Payment.objects.filter(order=order, status="SUCCEEDED").first()
    if already_paid:
        return json_error("Заказ уже оплачен", status=409)

    yk = YooKassaClient.create_payment(
        order.track_number, order.total_cost, external_id=external_id, method=method
    )
    payment = Payment.objects.create(
        order=order,
        provider=yk["provider"],
        external_id=yk["external_id"],
        amount=yk["amount"],
        status=yk["status"],
        paid_at=timezone.now() if yk["status"] == "SUCCEEDED" else None,
    )
    _send_order_notification(order, f"Оплата по заказу {order.track_number} подтверждена ({order.total_cost} руб.).")
    log_audit(user, "ORDER_PAY", "PAYMENT", payment.id)
    return JsonResponse({"payment": payment.to_dict()}, status=201)


@require_http_methods(["POST"])
@require_auth
def review_order_view(request, order_id: int):
    user: User = request.current_user
    order = Order.objects.select_related("courier").filter(id=order_id).first()
    if not order:
        return json_error("Заказ не найден", status=404)

    if order.client_id != user.id and user.role.name != Role.ADMIN:
        return json_error("Отзыв может оставить только владелец заказа", status=403)

    if order.status != Order.STATUS_DELIVERED or not order.courier_id:
        return json_error("Отзыв доступен только после доставки заказа курьером", status=400)

    if Review.objects.filter(order=order).exists():
        return json_error("Отзыв по данному заказу уже оставлен", status=409)

    data, err = parse_json_body(request)
    if err:
        return err

    try:
        rating = int(data.get("rating", 0))
    except (TypeError, ValueError):
        rating = 0
    comment = str(data.get("comment", "")).strip()[:1000]

    if rating < 1 or rating > 5:
        return json_error("Оценка должна быть целым числом от 1 до 5", status=400)

    with transaction.atomic():
        review = Review.objects.create(
            order=order,
            courier=order.courier,
            rating=rating,
            comment=comment,
        )
        avg_val = Review.objects.filter(courier=order.courier).aggregate(avg=Avg("rating"))["avg"]
        if avg_val is not None:
            order.courier.rating = Decimal(str(round(float(avg_val), 2)))
            order.courier.save(update_fields=["rating"])
        log_audit(user, "REVIEW_CREATE", "REVIEW", review.id)

    return JsonResponse({"review": review.to_dict()}, status=201)


@require_http_methods(["GET"])
@require_auth
def client_notifications_view(request):
    user: User = request.current_user
    qs = Notification.objects.select_related("order").filter(order__client=user)[:30]
    items = [
        {
            "id": n.id,
            "track_number": n.order.track_number,
            "channel": n.channel,
            "recipient": n.recipient,
            "status": n.status,
            "sent_at": n.sent_at.isoformat(),
        }
        for n in qs
    ]
    return JsonResponse({"notifications": items}, status=200)


@require_http_methods(["GET"])
def tracking_view(request, track_number: str):
    """Публичный трекинг (read-only): без авторизации, без ПДн, с картой и позицией курьера."""
    clean_track = track_number.strip().upper()
    if not clean_track or len(clean_track) > 32:
        return json_error("Некорректный трек-номер", status=400)

    order = (
        Order.objects.select_related("pickup_address", "delivery_address", "tariff", "courier__user")
        .filter(track_number=clean_track)
        .first()
    )
    if not order:
        return json_error("Отправление с указанным трек-номером не найдено", status=404)

    p_coords = (
        [order.pickup_address.latitude, order.pickup_address.longitude]
        if order.pickup_address.latitude is not None and order.pickup_address.longitude is not None
        else None
    )
    d_coords = (
        [order.delivery_address.latitude, order.delivery_address.longitude]
        if order.delivery_address.latitude is not None and order.delivery_address.longitude is not None
        else None
    )
    route_info = YandexMapsClient.calculate_route(
        order.pickup_address.address_text,
        order.delivery_address.address_text,
        pickup_coords=p_coords,
        delivery_coords=d_coords,
    )

    courier_coords = None
    if (
        order.courier_id
        and order.status in (Order.STATUS_ASSIGNED, Order.STATUS_IN_TRANSIT)
        and order.courier.current_lat is not None
        and order.courier.current_lng is not None
    ):
        courier_coords = [order.courier.current_lat, order.courier.current_lng]

    history = [h.to_dict() for h in order.history.select_related("changed_by__role").all()]
    return JsonResponse(
        {
            "track_number": order.track_number,
            "status": order.status,
            "tariff_name": order.tariff.name,
            "distance_km": str(order.distance_km),
            "weight_kg": str(order.weight_kg),
            "total_cost": str(order.total_cost),
            "parcel_description": order.parcel_description,
            "pickup_address": order.pickup_address.address_text,
            "delivery_address": order.delivery_address.address_text,
            "pickup_coords": list(route_info["pickup_coords"]),
            "delivery_coords": list(route_info["delivery_coords"]),
            "route_geometry": route_info["route_geometry"],
            "eta_minutes": route_info["eta_minutes"],
            "courier_coords": courier_coords,
            "courier_name": order.courier.user.full_name if order.courier_id else None,
            "courier_vehicle": order.courier.vehicle_type if order.courier_id else None,
            "delivery_photo": order.delivery_photo or None,
            "created_at": order.created_at.isoformat(),
            "desired_delivery_at": (
                order.desired_delivery_at.isoformat() if order.desired_delivery_at else None
            ),
            "history": history,
        },
        status=200,
    )


# ==================== КАБИНЕТ КУРЬЕРА ====================


@require_http_methods(["GET"])
@require_roles(Role.COURIER, Role.ADMIN)
def courier_available_orders_view(request):
    qs = (
        Order.objects.select_related("tariff", "pickup_address", "delivery_address")
        .filter(status=Order.STATUS_CREATED, courier__isnull=True)
        .order_by("created_at")
    )
    search_q = request.GET.get("search", "").strip()
    if search_q:
        qs = qs.filter(
            Q(pickup_address__address_text__icontains=search_q)
            | Q(delivery_address__address_text__icontains=search_q)
            | Q(track_number__icontains=search_q)
        )
    date_filter = parse_date(request.GET.get("date", "").strip())
    if date_filter:
        qs = qs.filter(Q(desired_delivery_at__date=date_filter) | Q(created_at__date=date_filter))

    return JsonResponse({"orders": [o.to_dict() for o in qs[:100]]}, status=200)


@require_http_methods(["GET", "PATCH"])
@require_roles(Role.COURIER)
def courier_profile_view(request):
    user: User = request.current_user
    profile, _ = CourierProfile.objects.get_or_create(user=user)

    if request.method == "GET":
        reviews = [r.to_dict() for r in profile.reviews.select_related("order").all()[:50]]
        return JsonResponse(
            {
                "profile": {
                    "rating": str(profile.rating),
                    "is_available": profile.is_available,
                    "completed_orders": profile.completed_orders,
                    "vehicle_type": profile.vehicle_type,
                    "current_lat": profile.current_lat,
                    "current_lng": profile.current_lng,
                },
                "reviews": reviews,
            },
            status=200,
        )

    data, err = parse_json_body(request)
    if err:
        return err

    if "is_available" in data:
        profile.is_available = bool(data["is_available"])
    if "vehicle_type" in data:
        vt = str(data["vehicle_type"]).strip()[:50]
        if vt:
            profile.vehicle_type = vt
    if "current_lat" in data and "current_lng" in data:
        try:
            lat = float(data["current_lat"])
            lng = float(data["current_lng"])
            if not (-90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0):
                return json_error("Координаты вне допустимого диапазона", status=400)
            profile.current_lat = round(lat, 6)
            profile.current_lng = round(lng, 6)
        except (TypeError, ValueError):
            return json_error("Некорректные координаты геопозиции", status=400)

    profile.save()
    log_audit(user, "COURIER_PROFILE_UPDATE", "COURIER", user.id)
    return JsonResponse(
        {
            "profile": {
                "rating": str(profile.rating),
                "is_available": profile.is_available,
                "completed_orders": profile.completed_orders,
                "vehicle_type": profile.vehicle_type,
                "current_lat": profile.current_lat,
                "current_lng": profile.current_lng,
            }
        },
        status=200,
    )


@require_http_methods(["GET"])
@require_roles(Role.COURIER)
def courier_my_orders_view(request):
    user: User = request.current_user
    profile, _ = CourierProfile.objects.get_or_create(user=user)
    orders = (
        Order.objects.select_related("tariff", "pickup_address", "delivery_address", "courier__user")
        .prefetch_related("payments", "review")
        .filter(courier=profile)
        .order_by("-created_at")
    )
    reviews = [r.to_dict() for r in profile.reviews.select_related("order").all()[:50]]
    return JsonResponse(
        {
            "profile": {
                "rating": str(profile.rating),
                "is_available": profile.is_available,
                "completed_orders": profile.completed_orders,
                "vehicle_type": profile.vehicle_type,
                "current_lat": profile.current_lat,
                "current_lng": profile.current_lng,
            },
            "orders": [o.to_dict() for o in orders],
            "reviews": reviews,
        },
        status=200,
    )


@require_http_methods(["POST"])
@require_roles(Role.COURIER)
def courier_take_order_view(request, order_id: int):
    user: User = request.current_user
    profile, _ = CourierProfile.objects.get_or_create(user=user)

    with transaction.atomic():
        locked = Order.objects.select_for_update().filter(id=order_id).first()
        if not locked:
            return json_error("Заказ не найден", status=404)

        updated = Order.objects.filter(
            id=order_id, courier__isnull=True, status=Order.STATUS_CREATED
        ).update(courier=profile, status=Order.STATUS_ASSIGNED)

        if updated == 0:
            return json_error("Заказ уже взят другим курьером или недоступен", status=409)

        order = Order.objects.select_related(
            "tariff", "pickup_address", "delivery_address", "courier__user", "client"
        ).get(id=order_id)
        StatusHistory.objects.create(
            order=order,
            changed_by=user,
            status=Order.STATUS_ASSIGNED,
            comment=f"Заказ принят курьером ({user.full_name})",
        )
        _send_order_notification(order, f"Заказ {order.track_number} принят курьером {user.full_name}.")
        log_audit(user, "COURIER_TAKE_ORDER", "ORDER", order.id)

    return JsonResponse({"order": order.to_dict()}, status=200)


@require_http_methods(["PATCH"])
@require_roles(Role.COURIER)
def courier_update_status_view(request, order_id: int):
    user: User = request.current_user
    profile, _ = CourierProfile.objects.get_or_create(user=user)

    data, err = parse_json_body(request)
    if err:
        return err

    new_status = str(data.get("status", "")).strip().upper()
    comment = str(data.get("comment", "")).strip()[:300]

    allowed_transitions = {
        Order.STATUS_ASSIGNED: {Order.STATUS_IN_TRANSIT},
        Order.STATUS_IN_TRANSIT: {Order.STATUS_DELIVERED},
    }

    with transaction.atomic():
        order = (
            Order.objects.select_for_update(of=("self",))
            .select_related("tariff", "pickup_address", "delivery_address", "courier__user", "client")
            .filter(id=order_id)
            .first()
        )
        if not order:
            return json_error("Заказ не найден", status=404)
        if order.courier_id != profile.user_id:
            return json_error("Вы не назначены на данный заказ", status=403)
        if new_status not in allowed_transitions.get(order.status, set()):
            return json_error(
                f"Недопустимый переход статуса: {order.status} -> {new_status}",
                status=400,
            )

        order.status = new_status
        order.save(update_fields=["status"])

        if new_status == Order.STATUS_DELIVERED:
            profile.completed_orders += 1
            profile.save(update_fields=["completed_orders"])

        StatusHistory.objects.create(
            order=order,
            changed_by=user,
            status=new_status,
            comment=comment or f"Статус обновлён курьером: {new_status}",
        )
        _send_order_notification(order, f"Статус заказа {order.track_number}: {new_status}.")
        log_audit(user, "COURIER_STATUS_UPDATE", "ORDER", order.id)

    return JsonResponse({"order": order.to_dict()}, status=200)


@require_http_methods(["POST"])
@require_roles(Role.COURIER)
def courier_upload_photo_view(request, order_id: int):
    user: User = request.current_user
    order = Order.objects.select_related("tariff", "pickup_address", "delivery_address").filter(
        id=order_id
    ).first()
    if not order:
        return json_error("Заказ не найден", status=404)
    if order.courier_id != user.id:
        return json_error("Вы не назначены на данный заказ", status=403)

    upload = request.FILES.get("photo")
    if not upload:
        return json_error("Не передан файл изображения (поле photo)", status=400)

    if upload.size > 2 * 1024 * 1024:
        return json_error("Размер файла превышает 2 МБ", status=400)

    ext = Path(upload.name).suffix.lower()
    if ext not in (".jpg", ".jpeg", ".png", ".webp"):
        return json_error("Допустимы только изображения JPG, PNG или WEBP", status=400)

    raw_bytes = upload.read()
    if not _validate_image_magic(raw_bytes, ext):
        return json_error("Содержимое файла не соответствует изображению", status=400)

    deliveries_dir = Path(settings.MEDIA_ROOT) / "deliveries"
    deliveries_dir.mkdir(parents=True, exist_ok=True)
    filename = f"order_{order.id}_{uuid.uuid4().hex[:10]}{ext}"
    (deliveries_dir / filename).write_bytes(raw_bytes)

    order.delivery_photo = f"/media/deliveries/{filename}"
    order.save(update_fields=["delivery_photo"])
    log_audit(user, "DELIVERY_PHOTO_UPLOADED", "ORDER", order.id)
    return JsonResponse({"order": order.to_dict(), "delivery_photo": order.delivery_photo}, status=201)


# ==================== ПАНЕЛЬ АДМИНИСТРАТОРА ====================


@require_http_methods(["GET"])
@require_roles(Role.ADMIN)
def admin_stats_view(request):
    total_orders = Order.objects.count()
    by_status = {
        row["status"]: row["cnt"]
        for row in Order.objects.values("status").annotate(cnt=Count("id"))
    }
    revenue = (
        Payment.objects.filter(status="SUCCEEDED").aggregate(total=Sum("amount"))["total"]
        or Decimal("0.00")
    )
    avg_rating = Review.objects.aggregate(avg=Avg("rating"))["avg"]

    today = timezone.now().date()
    orders_by_day = []
    revenue_by_day = []
    for offset in range(13, -1, -1):
        day = today - timedelta(days=offset)
        day_label = day.strftime("%d.%m")
        cnt = Order.objects.filter(created_at__date=day).count()
        day_rev = (
            Payment.objects.filter(status="SUCCEEDED", created_at__date=day).aggregate(
                total=Sum("amount")
            )["total"]
            or Decimal("0.00")
        )
        orders_by_day.append({"date": day_label, "count": cnt})
        revenue_by_day.append({"date": day_label, "amount": float(day_rev)})

    couriers = [
        {
            "user_id": c.user_id,
            "full_name": c.user.full_name,
            "email": c.user.email,
            "is_available": c.is_available,
            "vehicle_type": c.vehicle_type,
            "rating": str(c.rating),
            "completed_orders": c.completed_orders,
            "active_orders": c.assigned_orders.exclude(
                status__in=[Order.STATUS_DELIVERED, Order.STATUS_CANCELLED]
            ).count(),
        }
        for c in CourierProfile.objects.select_related("user").all()
    ]
    return JsonResponse(
        {
            "total_orders": total_orders,
            "total_users": User.objects.count(),
            "revenue": str(revenue),
            "avg_rating": round(float(avg_rating), 2) if avg_rating is not None else 5.0,
            "by_status": by_status,
            "orders_by_day": orders_by_day,
            "revenue_by_day": revenue_by_day,
            "couriers": couriers,
        },
        status=200,
    )


@require_http_methods(["GET"])
@require_roles(Role.ADMIN)
def admin_orders_view(request):
    qs = (
        Order.objects.select_related(
            "tariff", "pickup_address", "delivery_address", "courier__user", "client"
        )
        .prefetch_related("payments", "review")
        .all()
    )
    status_filter = request.GET.get("status", "").strip().upper()
    if status_filter and status_filter in Order.VALID_STATUSES:
        qs = qs.filter(status=status_filter)

    search_q = request.GET.get("search", "").strip()
    if search_q:
        qs = qs.filter(
            Q(track_number__icontains=search_q)
            | Q(pickup_address__address_text__icontains=search_q)
            | Q(delivery_address__address_text__icontains=search_q)
            | Q(sender_contact__icontains=search_q)
        )
    return JsonResponse({"orders": [o.to_dict() for o in qs[:200]]}, status=200)


@require_http_methods(["GET", "POST"])
@require_roles(Role.ADMIN)
def admin_users_view(request):
    if request.method == "GET":
        users = User.objects.select_related("role").order_by("id")
        return JsonResponse({"users": [u.to_public_dict() for u in users]}, status=200)

    data, err = parse_json_body(request)
    if err:
        return err

    email = str(data.get("email", "")).strip().lower()
    password = str(data.get("password", ""))
    full_name = str(data.get("full_name", "")).strip()
    phone = str(data.get("phone", "")).strip()
    role_name = str(data.get("role", Role.CLIENT)).strip().upper()

    fields = {}
    if not email or len(email) > 254 or not EMAIL_RE.match(email):
        fields["email"] = "Укажите корректный email"
    if len(password) < 8 or len(password) > 128:
        fields["password"] = "Пароль должен содержать от 8 до 128 символов"
    if not full_name or len(full_name) > 150:
        fields["full_name"] = "Укажите ФИО"
    if phone and not PHONE_RE.match(phone):
        fields["phone"] = "Некорректный формат телефона"
    role_obj = Role.objects.filter(name=role_name).first()
    if not role_obj:
        fields["role"] = "Некорректная роль (CLIENT, COURIER, ADMIN)"
    if fields:
        return json_error("Ошибка валидации данных пользователя", status=400, fields=fields)

    if User.objects.filter(email=email).exists():
        return json_error("Пользователь с таким email уже существует", status=409)

    with transaction.atomic():
        user = User.objects.create(
            role=role_obj,
            email=email,
            password_hash=hash_password(password),
            full_name=full_name,
            phone=phone,
            is_active=True,
            pdn_consent_at=timezone.now(),
        )
        if role_name == Role.COURIER:
            CourierProfile.objects.get_or_create(
                user=user, defaults={"current_lat": 58.6035, "current_lng": 49.6680}
            )
        log_audit(request.current_user, "ADMIN_USER_CREATE", "USER", user.id)

    return JsonResponse({"user": user.to_public_dict()}, status=201)


@require_http_methods(["PATCH"])
@require_roles(Role.ADMIN)
def admin_user_detail_view(request, user_id: int):
    target = User.objects.select_related("role").filter(id=user_id).first()
    if not target:
        return json_error("Пользователь не найден", status=404)

    data, err = parse_json_body(request)
    if err:
        return err

    with transaction.atomic():
        if "full_name" in data:
            fn = str(data["full_name"]).strip()
            if not fn or len(fn) > 150:
                return json_error("ФИО должно содержать от 1 до 150 символов", status=400)
            target.full_name = fn
        if "phone" in data:
            ph = str(data["phone"]).strip()
            if ph and not PHONE_RE.match(ph):
                return json_error("Некорректный формат телефона", status=400)
            target.phone = ph
        if "is_active" in data:
            new_active = bool(data["is_active"])
            if target.id == request.current_user.id and not new_active:
                return json_error("Нельзя заблокировать собственную учётную запись", status=400)
            target.is_active = new_active
        if "role" in data:
            role_name = str(data["role"]).strip().upper()
            role_obj = Role.objects.filter(name=role_name).first()
            if not role_obj:
                return json_error("Некорректная роль", status=400)
            target.role = role_obj
            if role_name == Role.COURIER:
                CourierProfile.objects.get_or_create(
                    user=target, defaults={"current_lat": 58.6035, "current_lng": 49.6680}
                )
        if "reset_password" in data and str(data["reset_password"]).strip():
            new_pw = str(data["reset_password"])
            if len(new_pw) < 8 or len(new_pw) > 128:
                return json_error("Новый пароль должен содержать от 8 до 128 символов", status=400)
            target.password_hash = hash_password(new_pw)
            log_audit(request.current_user, "ADMIN_PASSWORD_RESET", "USER", target.id)

        target.save()
        log_audit(request.current_user, "ADMIN_USER_UPDATE", "USER", target.id)

    return JsonResponse({"user": target.to_public_dict()}, status=200)


@require_http_methods(["GET", "POST"])
@require_roles(Role.ADMIN)
def admin_tariffs_view(request):
    if request.method == "GET":
        return JsonResponse(
            {"tariffs": [t.to_dict() for t in Tariff.objects.all()[:50]]},
            status=200,
        )

    data, err = parse_json_body(request)
    if err:
        return err

    name = str(data.get("name", "")).strip()
    fields = {}
    if len(name) < 2 or len(name) > 80:
        fields["name"] = "Название тарифа должно содержать от 2 до 80 символов"
    base_price, e1 = _parse_positive_decimal(
        data.get("base_price"), Decimal("0.00"), Decimal("100000.00"), "Базовая цена"
    )
    price_km, e2 = _parse_positive_decimal(
        data.get("price_per_km"), Decimal("0.00"), Decimal("10000.00"), "Цена за км"
    )
    price_kg, e3 = _parse_positive_decimal(
        data.get("price_per_kg"), Decimal("0.00"), Decimal("10000.00"), "Цена за кг"
    )
    if e1:
        fields["base_price"] = e1
    if e2:
        fields["price_per_km"] = e2
    if e3:
        fields["price_per_kg"] = e3
    if fields:
        return json_error("Ошибка валидации тарифа", status=400, fields=fields)

    with transaction.atomic():
        if bool(data.get("deactivate_others", False)):
            Tariff.objects.filter(is_active=True).update(is_active=False)
        tariff = Tariff.objects.create(
            name=name,
            base_price=base_price,
            price_per_km=price_km,
            price_per_kg=price_kg,
            is_active=bool(data.get("is_active", True)),
        )
        log_audit(request.current_user, "TARIFF_CREATE", "TARIFF", tariff.id)

    return JsonResponse({"tariff": tariff.to_dict()}, status=201)


@require_http_methods(["PATCH"])
@require_roles(Role.ADMIN)
def admin_tariff_detail_view(request, tariff_id: int):
    tariff = Tariff.objects.filter(id=tariff_id).first()
    if not tariff:
        return json_error("Тариф не найден", status=404)
    data, err = parse_json_body(request)
    if err:
        return err
    if "is_active" in data:
        tariff.is_active = bool(data["is_active"])
    if "name" in data:
        nm = str(data["name"]).strip()
        if len(nm) >= 2:
            tariff.name = nm[:80]
    tariff.save()
    log_audit(request.current_user, "TARIFF_UPDATE", "TARIFF", tariff.id)
    return JsonResponse({"tariff": tariff.to_dict()}, status=200)


@require_http_methods(["GET"])
@require_roles(Role.ADMIN)
def admin_audit_view(request):
    logs = AuditLog.objects.select_related("actor").all()[:100]
    items = [
        {
            "id": l.id,
            "actor_email": l.actor.email if l.actor else "anonymous",
            "action": l.action,
            "entity_type": l.entity_type,
            "entity_id": l.entity_id,
            "created_at": l.created_at.isoformat(),
        }
        for l in logs
    ]
    return JsonResponse({"audit_logs": items}, status=200)
