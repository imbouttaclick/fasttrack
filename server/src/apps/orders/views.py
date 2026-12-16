import secrets
from decimal import Decimal, InvalidOperation
from django.db import connection, transaction
from django.db.models import Avg, Count, Sum
from django.utils import timezone
from django.utils.dateparse import parse_datetime
from django.views.decorators.http import require_http_methods
from django.http import JsonResponse

from apps.accounts.models import AuditLog, CourierProfile, Role, User
from apps.accounts.security import (
    json_error,
    log_audit,
    parse_json_body,
    require_auth,
    require_roles,
    try_attach_user,
)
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


def get_active_tariff() -> Tariff:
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


def _parse_positive_decimal(value, min_val: Decimal, max_val: Decimal, label: str) -> tuple[Decimal | None, str | None]:
    try:
        dec = Decimal(str(value))
    except (InvalidOperation, TypeError, ValueError):
        return None, f"Поле «{label}» должно быть числом"
    if not dec.is_finite() or dec < min_val or dec > max_val:
        return None, f"Поле «{label}» должно быть в диапазоне от {min_val} до {max_val}"
    return dec.quantize(Decimal("0.01")), None


def _send_order_notification(order: Order, message: str) -> None:
    recipient = order.client.email if order.client else order.sender_contact
    res = SmsRuClient.send_notification("SMS", recipient, message)
    Notification.objects.create(
        order=order,
        channel=res["channel"],
        recipient=res["recipient"],
        status=res["status"],
    )


@require_http_methods(["GET"])
def health_view(request):
    with connection.cursor() as cursor:
        cursor.execute("SELECT 1")
        cursor.fetchone()
    return JsonResponse({"status": "ok", "database": "ok"}, status=200)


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

    route = YandexMapsClient.calculate_route(pickup, delivery)
    tariff = get_active_tariff()
    total_cost = tariff.calculate_cost(route["distance_km"], weight_kg)

    return JsonResponse(
        {
            "distance_km": str(route["distance_km"]),
            "eta_minutes": route["eta_minutes"],
            "weight_kg": str(weight_kg),
            "tariff": tariff.to_dict(),
            "total_cost": str(total_cost),
        },
        status=200,
    )


@require_http_methods(["GET", "POST"])
def orders_collection_view(request):
    if request.method == "GET":
        return _list_client_orders(request)
    return _create_order(request)


@require_auth
def _list_client_orders(request):
    user: User = request.current_user
    qs = Order.objects.select_related(
        "tariff", "pickup_address", "delivery_address", "courier__user"
    ).filter(client=user)

    status_filter = request.GET.get("status", "").strip().upper()
    if status_filter and status_filter in Order.VALID_STATUSES:
        qs = qs.filter(status=status_filter)

    track_query = request.GET.get("track", "").strip()
    if track_query:
        qs = qs.filter(track_number__icontains=track_query)

    orders = []
    for o in qs[:100]:
        item = o.to_dict()
        item["is_paid"] = o.payments.filter(status="SUCCEEDED").exists()
        item["has_review"] = hasattr(o, "review")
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
                {"order": existing.to_dict(), "idempotent_replay": True},
                status=200,
            )

    pickup = str(data.get("pickup_address", "")).strip()
    delivery = str(data.get("delivery_address", "")).strip()
    sender_contact = str(data.get("sender_contact", "")).strip()
    recipient_contact = str(data.get("recipient_contact", "")).strip()
    desired_raw = data.get("desired_delivery_at")
    pay_online = bool(data.get("pay_online", False))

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

    route = YandexMapsClient.calculate_route(pickup, delivery)
    tariff = get_active_tariff()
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
            yk = YooKassaClient.create_payment(order.track_number, order.total_cost)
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

        _send_order_notification(order, f"Заказ {order.track_number} создан. Стоимость: {order.total_cost} руб.")
        log_audit(user, "ORDER_CREATE", "ORDER", order.id)

    resp = {"order": order.to_dict()}
    if payment_data:
        resp["payment"] = payment_data
    return JsonResponse(resp, status=201)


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
            "history": [h.to_dict() for h in order.history.all()],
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
                    cid = data["courier_id"]
                    if cid is None:
                        order.courier = None
                    else:
                        cp = CourierProfile.objects.filter(user_id=cid, user__is_active=True).first()
                        if not cp:
                            return json_error("Активный курьер не найден", status=400)
                        order.courier = cp
                        if order.status == Order.STATUS_CREATED:
                            order.status = Order.STATUS_ASSIGNED
                            StatusHistory.objects.create(
                                order=order,
                                changed_by=user,
                                status=Order.STATUS_ASSIGNED,
                                comment="Курьер назначен администратором",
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

        # Клиент может отменить только собственный не взятый заказ
        if is_owner and str(data.get("status", "")).upper() == Order.STATUS_CANCELLED:
            if order.status != Order.STATUS_CREATED:
                return json_error("Отменить можно только заказ в статусе CREATED", status=400)
            order.status = Order.STATUS_CANCELLED
            order.save(update_fields=["status"])
            StatusHistory.objects.create(
                order=order,
                changed_by=user,
                status=Order.STATUS_CANCELLED,
                comment="Отменено клиентом",
            )
            log_audit(user, "ORDER_CANCEL", "ORDER", order.id)
            return JsonResponse({"order": order.to_dict()}, status=200)

        return json_error("Недостаточно прав для изменения заказа", status=403)

    # DELETE
    if not is_admin and not (is_owner and order.status == Order.STATUS_CREATED):
        return json_error("Удалить можно только свой заказ в статусе CREATED", status=403)

    oid = order.id
    order.delete()
    log_audit(user, "ORDER_DELETE", "ORDER", oid)
    return JsonResponse({"message": "Заказ удалён"}, status=200)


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
    if external_id:
        dup = Payment.objects.filter(external_id=external_id).first()
        if dup:
            return JsonResponse({"payment": dup.to_dict(), "idempotent_replay": True}, status=200)

    already_paid = Payment.objects.filter(order=order, status="SUCCEEDED").first()
    if already_paid:
        return JsonResponse({"payment": already_paid.to_dict(), "idempotent_replay": True}, status=200)

    yk = YooKassaClient.create_payment(order.track_number, order.total_cost, external_id=external_id)
    payment = Payment.objects.create(
        order=order,
        provider=yk["provider"],
        external_id=yk["external_id"],
        amount=yk["amount"],
        status=yk["status"],
        paid_at=timezone.now() if yk["status"] == "SUCCEEDED" else None,
    )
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
def tracking_view(request, track_number: str):
    """Публичный трекинг (read-only): без авторизации, без ПДн, без дублирования событий."""
    clean_track = track_number.strip().upper()
    if not clean_track or len(clean_track) > 32:
        return json_error("Некорректный трек-номер", status=400)

    order = (
        Order.objects.select_related("pickup_address", "delivery_address", "tariff")
        .filter(track_number=clean_track)
        .first()
    )
    if not order:
        return json_error("Отправление с указанным трек-номером не найдено", status=404)

    history = [h.to_dict() for h in order.history.all()]
    return JsonResponse(
        {
            "track_number": order.track_number,
            "status": order.status,
            "distance_km": str(order.distance_km),
            "weight_kg": str(order.weight_kg),
            "total_cost": str(order.total_cost),
            "pickup_address": order.pickup_address.address_text,
            "delivery_address": order.delivery_address.address_text,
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
    return JsonResponse({"orders": [o.to_dict() for o in qs[:100]]}, status=200)


@require_http_methods(["GET"])
@require_roles(Role.COURIER)
def courier_my_orders_view(request):
    user: User = request.current_user
    profile, _ = CourierProfile.objects.get_or_create(user=user)
    orders = (
        Order.objects.select_related("tariff", "pickup_address", "delivery_address", "courier__user")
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
        # Блокировка строки при PostgreSQL + атомарный условный UPDATE (защита от гонок)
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
            Order.objects.select_for_update()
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


# ==================== ПАНЕЛЬ АДМИНИСТРАТОРА ====================


@require_http_methods(["GET"])
@require_roles(Role.ADMIN)
def admin_stats_view(request):
    total_orders = Order.objects.count()
    by_status = {
        row["status"]: row["cnt"]
        for row in Order.objects.values("status").annotate(cnt=Count("id"))
    }
    revenue = Payment.objects.filter(status="SUCCEEDED").aggregate(total=Sum("amount"))["total"] or Decimal("0.00")
    couriers = [
        {
            "user_id": c.user_id,
            "full_name": c.user.full_name,
            "email": c.user.email,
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
            "by_status": by_status,
            "couriers": couriers,
        },
        status=200,
    )


@require_http_methods(["GET"])
@require_roles(Role.ADMIN)
def admin_orders_view(request):
    qs = Order.objects.select_related(
        "tariff", "pickup_address", "delivery_address", "courier__user", "client"
    ).all()
    status_filter = request.GET.get("status", "").strip().upper()
    if status_filter and status_filter in Order.VALID_STATUSES:
        qs = qs.filter(status=status_filter)
    return JsonResponse({"orders": [o.to_dict() for o in qs[:200]]}, status=200)


@require_http_methods(["GET"])
@require_roles(Role.ADMIN)
def admin_users_view(request):
    users = User.objects.select_related("role").order_by("id")
    return JsonResponse({"users": [u.to_public_dict() for u in users]}, status=200)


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
        if "is_active" in data:
            target.is_active = bool(data["is_active"])
        if "role" in data:
            role_name = str(data["role"]).strip().upper()
            role_obj = Role.objects.filter(name=role_name).first()
            if not role_obj:
                return json_error("Некорректная роль", status=400)
            target.role = role_obj
            if role_name == Role.COURIER:
                CourierProfile.objects.get_or_create(user=target)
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
    base_price, e1 = _parse_positive_decimal(data.get("base_price"), Decimal("0.00"), Decimal("100000.00"), "Базовая цена")
    price_km, e2 = _parse_positive_decimal(data.get("price_per_km"), Decimal("0.00"), Decimal("10000.00"), "Цена за км")
    price_kg, e3 = _parse_positive_decimal(data.get("price_per_kg"), Decimal("0.00"), Decimal("10000.00"), "Цена за кг")
    if e1:
        fields["base_price"] = e1
    if e2:
        fields["price_per_km"] = e2
    if e3:
        fields["price_per_kg"] = e3
    if fields:
        return json_error("Ошибка валидации тарифа", status=400, fields=fields)

    with transaction.atomic():
        Tariff.objects.filter(is_active=True).update(is_active=False)
        tariff = Tariff.objects.create(
            name=name,
            base_price=base_price,
            price_per_km=price_km,
            price_per_kg=price_kg,
            is_active=True,
        )
        log_audit(request.current_user, "TARIFF_CREATE", "TARIFF", tariff.id)

    return JsonResponse({"tariff": tariff.to_dict()}, status=201)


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
