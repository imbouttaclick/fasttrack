import json
from decimal import Decimal
import jwt
import pytest
from django.test import Client

from apps.accounts.models import AuditLog, Role, User
from apps.accounts.security import (
    create_access_token,
    decode_token,
    hash_password,
    verify_password,
)
from apps.orders.models import Notification, Order, Payment, StatusHistory, Tariff
from apps.orders.views import generate_track_number


def _json(resp):
    return json.loads(resp.content.decode("utf-8"))


def _login(client: Client, email: str, password: str) -> dict:
    resp = client.post(
        "/api/auth/login",
        data=json.dumps({"email": email, "password": password}),
        content_type="application/json",
    )
    assert resp.status_code == 200
    return _json(resp)


# ==================== 1. МОДУЛЬНЫЕ ТЕСТЫ (UNIT) ====================


@pytest.mark.django_db
def test_unit_tariff_cost_calculation():
    tariff = Tariff(
        name="Тест 50",
        base_price=Decimal("0.00"),
        price_per_km=Decimal("50.00"),
        price_per_kg=Decimal("0.00"),
    )
    assert tariff.calculate_cost(Decimal("10.00"), Decimal("2.00")) == Decimal("500.00")


def test_unit_argon2id_password_hashing():
    raw = "StrongPass#2026"
    hashed = hash_password(raw)
    assert hashed.startswith("$argon2id$")
    assert raw not in hashed
    assert verify_password(hashed, raw) is True
    assert verify_password(hashed, "wrong-pass") is False


@pytest.mark.django_db
def test_unit_jwt_issue_and_expiration(seeded_db):
    user = User.objects.select_related("role").get(email="client1@fasttrack.local")
    valid_token = create_access_token(user, ttl_minutes=5)
    payload = decode_token(valid_token, expected_type="access")
    assert payload["sub"] == str(user.id)
    assert payload["role"] == "CLIENT"

    expired_token = create_access_token(user, ttl_minutes=-1)
    with pytest.raises(jwt.ExpiredSignatureError):
        decode_token(expired_token, expected_type="access")


@pytest.mark.django_db
def test_unit_unique_track_number_format(seeded_db):
    t1 = generate_track_number()
    t2 = generate_track_number()
    assert t1.startswith("FT-")
    assert t1 != t2


# ==================== 2. ИНТЕГРАЦИОННЫЕ ТЕСТЫ ====================


@pytest.mark.django_db
def test_integration_register_duplicate_login_and_pdn_erasure(seeded_db):
    c = Client()
    reg = c.post(
        "/api/auth/register",
        data=json.dumps(
            {
                "email": "newclient@fasttrack.local",
                "password": "Password123!",
                "full_name": "Новиков Тест Тестович",
                "phone": "+79001230000",
            }
        ),
        content_type="application/json",
    )
    assert reg.status_code == 201
    tokens = _json(reg)
    assert "password_hash" not in tokens["user"]

    dup = c.post(
        "/api/auth/register",
        data=json.dumps(
            {
                "email": "newclient@fasttrack.local",
                "password": "Password123!",
                "full_name": "Дубль",
            }
        ),
        content_type="application/json",
    )
    assert dup.status_code == 409

    # Обезличивание и удаление ПДн (152-ФЗ)
    erase = c.delete(
        "/api/auth/me",
        HTTP_AUTHORIZATION=f"Bearer {tokens['access_token']}",
    )
    assert erase.status_code == 200

    # После удаления доступ по прежнему токену и повторный вход невозможны
    me_after = c.get("/api/auth/me", HTTP_AUTHORIZATION=f"Bearer {tokens['access_token']}")
    assert me_after.status_code == 401


@pytest.mark.django_db
def test_integration_guest_order_and_idempotency(seeded_db):
    c = Client()
    calc = c.post(
        "/api/orders/calculate",
        data=json.dumps(
            {
                "pickup_address": "г. Киров, ул. Московская, д. 36",
                "delivery_address": "г. Киров, ул. Воровского, д. 71",
                "weight_kg": "2.5",
            }
        ),
        content_type="application/json",
    )
    assert calc.status_code == 200
    assert Decimal(_json(calc)["total_cost"]) > 0

    body = json.dumps(
        {
            "pickup_address": "г. Киров, ул. Московская, д. 36",
            "delivery_address": "г. Киров, ул. Воровского, д. 71",
            "sender_contact": "Гость Иван, +79001110011",
            "recipient_contact": "Получатель Анна, +79002220022",
            "weight_kg": "2.5",
            "pay_online": True,
        }
    )
    r1 = c.post("/api/orders", data=body, content_type="application/json", HTTP_IDEMPOTENCY_KEY="idem-key-1")
    assert r1.status_code == 201
    o1 = _json(r1)["order"]

    r2 = c.post("/api/orders", data=body, content_type="application/json", HTTP_IDEMPOTENCY_KEY="idem-key-1")
    assert r2.status_code == 200
    assert _json(r2)["idempotent_replay"] is True
    assert _json(r2)["order"]["id"] == o1["id"]
    assert Order.objects.filter(track_number=o1["track_number"]).count() == 1


@pytest.mark.django_db
def test_integration_public_tracking_readonly_and_no_pdn(seeded_db):
    c = Client()
    order = Order.objects.get(track_number="FT-20261215-DEMO01")
    hist_before = StatusHistory.objects.filter(order=order).count()
    notif_before = Notification.objects.filter(order=order).count()

    r = c.get("/api/tracking/FT-20261215-DEMO01")
    assert r.status_code == 200
    data = _json(r)
    assert data["track_number"] == "FT-20261215-DEMO01"
    assert "sender_contact" not in data
    assert "recipient_contact" not in data
    assert StatusHistory.objects.filter(order=order).count() == hist_before
    assert Notification.objects.filter(order=order).count() == notif_before

    r404 = c.get("/api/tracking/FT-NOT-EXISTS")
    assert r404.status_code == 404


@pytest.mark.django_db
def test_integration_courier_pool_concurrency_and_delivery_flow(seeded_db):
    c = Client()
    c1_tok = _login(c, "courier1@fasttrack.local", "Courier123!")["access_token"]
    c2_tok = _login(c, "courier2@fasttrack.local", "Courier123!")["access_token"]
    cl_tok = _login(c, "client1@fasttrack.local", "Client123!")["access_token"]

    free_order = Order.objects.get(track_number="FT-20261215-DEMO03")

    take1 = c.post(f"/api/courier/orders/{free_order.id}/take", HTTP_AUTHORIZATION=f"Bearer {c1_tok}")
    assert take1.status_code == 200
    assert _json(take1)["order"]["status"] == "ASSIGNED"

    # Второй курьер не может взять тот же заказ
    take2 = c.post(f"/api/courier/orders/{free_order.id}/take", HTTP_AUTHORIZATION=f"Bearer {c2_tok}")
    assert take2.status_code == 409

    # Обновление статусов доставки
    s1 = c.patch(
        f"/api/courier/orders/{free_order.id}/status",
        data=json.dumps({"status": "IN_TRANSIT"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {c1_tok}",
    )
    assert s1.status_code == 200

    s2 = c.patch(
        f"/api/courier/orders/{free_order.id}/status",
        data=json.dumps({"status": "DELIVERED"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {c1_tok}",
    )
    assert s2.status_code == 200

    # Клиент оставляет отзыв (повторный отзыв отклонён с 409)
    rev1 = c.post(
        f"/api/orders/{free_order.id}/review",
        data=json.dumps({"rating": 5, "comment": "Отлично!"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {cl_tok}",
    )
    assert rev1.status_code == 201
    rev2 = c.post(
        f"/api/orders/{free_order.id}/review",
        data=json.dumps({"rating": 4, "comment": "Повтор"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {cl_tok}",
    )
    assert rev2.status_code == 409


@pytest.mark.django_db
def test_integration_idor_and_rbac_isolation(seeded_db):
    c = Client()
    cl1_tok = _login(c, "client1@fasttrack.local", "Client123!")["access_token"]
    cl2_tok = _login(c, "client2@fasttrack.local", "Client123!")["access_token"]
    cur_tok = _login(c, "courier1@fasttrack.local", "Courier123!")["access_token"]

    order_cl1 = Order.objects.get(track_number="FT-20261215-DEMO01")
    # Клиент 2 не может получить заказ Клиента 1
    r_idor = c.get(f"/api/orders/{order_cl1.id}", HTTP_AUTHORIZATION=f"Bearer {cl2_tok}")
    assert r_idor.status_code == 403

    # Клиент и курьер получают отказ на админ-API
    assert c.get("/api/admin/stats", HTTP_AUTHORIZATION=f"Bearer {cl1_tok}").status_code == 403
    assert c.get("/api/admin/users", HTTP_AUTHORIZATION=f"Bearer {cur_tok}").status_code == 403


@pytest.mark.django_db
def test_integration_tariff_change_preserves_existing_orders_and_payment_idempotency(seeded_db):
    c = Client()
    adm_tok = _login(c, "admin@fasttrack.local", "Admin123!")["access_token"]
    cl_tok = _login(c, "client1@fasttrack.local", "Client123!")["access_token"]

    existing = Order.objects.get(track_number="FT-20261215-DEMO03")
    old_cost = existing.total_cost

    t_resp = c.post(
        "/api/admin/tariffs",
        data=json.dumps(
            {
                "name": "Экспресс 2027",
                "base_price": "500.00",
                "price_per_km": "100.00",
                "price_per_kg": "50.00",
            }
        ),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {adm_tok}",
    )
    assert t_resp.status_code == 201
    existing.refresh_from_db()
    assert existing.total_cost == old_cost

    # Идемпотентная оплата по external_id
    p1 = c.post(
        f"/api/orders/{existing.id}/pay",
        data=json.dumps({"external_id": "yk_ext_unique_777"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {cl_tok}",
    )
    assert p1.status_code == 201
    p2 = c.post(
        f"/api/orders/{existing.id}/pay",
        data=json.dumps({"external_id": "yk_ext_unique_777"}),
        content_type="application/json",
        HTTP_AUTHORIZATION=f"Bearer {cl_tok}",
    )
    assert p2.status_code == 200
    assert Payment.objects.filter(external_id="yk_ext_unique_777").count() == 1
    assert AuditLog.objects.filter(action="TARIFF_CREATE").exists()


# ==================== 3. ТЕСТЫ ВАЛИДАЦИИ И ИБ ====================


@pytest.mark.django_db
def test_security_validation_sqli_token_in_url_and_rate_limit(seeded_db):
    c = Client()
    # Пустые поля и отрицательный вес
    bad = c.post(
        "/api/orders",
        data=json.dumps(
            {
                "pickup_address": "",
                "delivery_address": "а",
                "sender_contact": "",
                "recipient_contact": "",
                "weight_kg": "-5",
            }
        ),
        content_type="application/json",
    )
    assert bad.status_code == 400
    assert "fields" in _json(bad)

    # SQL-инъекция в трек-номере не вызывает 500 и не обходит запрос
    sqli = c.get("/api/tracking/' OR 1=1 --")
    assert sqli.status_code == 404

    # Токен в URL без заголовка Authorization отклоняется с 401
    cl_tok = _login(c, "client1@fasttrack.local", "Client123!")["access_token"]
    url_tok = c.get(f"/api/auth/me?token={cl_tok}")
    assert url_tok.status_code == 401

    # Ограничение попыток входа (rate limiting)
    for _ in range(5):
        r = c.post(
            "/api/auth/login",
            data=json.dumps({"email": "client1@fasttrack.local", "password": "Wrong!"}),
            content_type="application/json",
        )
        assert r.status_code == 401
    blocked = c.post(
        "/api/auth/login",
        data=json.dumps({"email": "client1@fasttrack.local", "password": "Client123!"}),
        content_type="application/json",
    )
    assert blocked.status_code == 429
