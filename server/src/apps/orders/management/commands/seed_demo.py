from decimal import Decimal
from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils import timezone

from apps.accounts.models import CourierProfile, Role, User
from apps.accounts.security import hash_password, log_audit
from apps.orders.models import (
    Address,
    Notification,
    Order,
    Payment,
    Review,
    StatusHistory,
    Tariff,
)


class Command(BaseCommand):
    help = "Заполняет БД демонстрационными данными (роли, тариф, пользователи, заказы)"

    @transaction.atomic
    def handle(self, *args, **options):
        r_client, _ = Role.objects.get_or_create(
            name=Role.CLIENT, defaults={"description": "Клиент службы доставки"}
        )
        r_courier, _ = Role.objects.get_or_create(
            name=Role.COURIER, defaults={"description": "Курьер-исполнитель"}
        )
        r_admin, _ = Role.objects.get_or_create(
            name=Role.ADMIN, defaults={"description": "Администратор системы"}
        )

        tariff = Tariff.objects.filter(is_active=True).first()
        if not tariff:
            tariff = Tariff.objects.create(
                name="Стандарт",
                base_price=Decimal("150.00"),
                price_per_km=Decimal("50.00"),
                price_per_kg=Decimal("20.00"),
                is_active=True,
            )

        def ensure_user(email: str, password: str, role: Role, full_name: str, phone: str) -> User:
            u = User.objects.filter(email=email).first()
            if not u:
                u = User.objects.create(
                    role=role,
                    email=email,
                    password_hash=hash_password(password),
                    full_name=full_name,
                    phone=phone,
                    is_active=True,
                )
            return u

        client1 = ensure_user("client1@fasttrack.local", "Client123!", r_client, "Иванов Алексей Сергеевич", "+79001112233")
        client2 = ensure_user("client2@fasttrack.local", "Client123!", r_client, "Смирнова Мария Павловна", "+79002223344")
        courier1_u = ensure_user("courier1@fasttrack.local", "Courier123!", r_courier, "Петров Дмитрий Олегович", "+79003334455")
        courier2_u = ensure_user("courier2@fasttrack.local", "Courier123!", r_courier, "Соколов Игорь Андреевич", "+79004445566")
        admin_u = ensure_user("admin@fasttrack.local", "Admin123!", r_admin, "Федоров Иван Александрович", "+79009990000")

        cp1, _ = CourierProfile.objects.get_or_create(
            user=courier1_u, defaults={"rating": Decimal("4.90"), "completed_orders": 1}
        )
        cp2, _ = CourierProfile.objects.get_or_create(
            user=courier2_u, defaults={"rating": Decimal("5.00"), "completed_orders": 0}
        )

        if Order.objects.exists():
            self.stdout.write(self.style.SUCCESS("Демо-данные уже присутствуют в БД."))
            return

        # 1. Доставленный и оплаченный заказ с отзывом (client1 -> courier1)
        a1_p = Address.objects.create(address_text="г. Киров, ул. Московская, д. 36 (ВятГУ)", latitude=58.6036, longitude=49.6642)
        a1_d = Address.objects.create(address_text="г. Киров, ул. Воровского, д. 71", latitude=58.5920, longitude=49.6410)
        o1 = Order.objects.create(
            client=client1,
            courier=cp1,
            tariff=tariff,
            pickup_address=a1_p,
            delivery_address=a1_d,
            track_number="FT-20261215-DEMO01",
            sender_contact="Иванов А.С., +79001112233",
            recipient_contact="Козлов П.В., +79005556677",
            weight_kg=Decimal("1.50"),
            distance_km=Decimal("3.20"),
            total_cost=tariff.calculate_cost(Decimal("3.20"), Decimal("1.50")),
            status=Order.STATUS_DELIVERED,
        )
        for st, msg in [
            (Order.STATUS_CREATED, "Заявка создана клиентом"),
            (Order.STATUS_ASSIGNED, "Заказ принят курьером (Петров Д.О.)"),
            (Order.STATUS_IN_TRANSIT, "Курьер забрал отправление и находится в пути"),
            (Order.STATUS_DELIVERED, "Отправление передано получателю"),
        ]:
            StatusHistory.objects.create(order=o1, changed_by=courier1_u, status=st, comment=msg)
        Payment.objects.create(
            order=o1,
            provider="YooKassa",
            external_id="yk_demo_0001",
            amount=o1.total_cost,
            status="SUCCEEDED",
            paid_at=timezone.now(),
        )
        Review.objects.create(order=o1, courier=cp1, rating=5, comment="Быстрая и аккуратная доставка!")
        Notification.objects.create(order=o1, channel="SMS", recipient=client1.email, status="SENT")

        # 2. Заказ в пути (client2 -> courier2)
        a2_p = Address.objects.create(address_text="г. Киров, ул. Ленина, д. 80", latitude=58.5966, longitude=49.6601)
        a2_d = Address.objects.create(address_text="г. Киров, Октябрьский пр-т, д. 120", latitude=58.6085, longitude=49.6470)
        o2 = Order.objects.create(
            client=client2,
            courier=cp2,
            tariff=tariff,
            pickup_address=a2_p,
            delivery_address=a2_d,
            track_number="FT-20261215-DEMO02",
            sender_contact="Смирнова М.П., +79002223344",
            recipient_contact="Белова Е.А., +79007778899",
            weight_kg=Decimal("2.00"),
            distance_km=Decimal("4.10"),
            total_cost=tariff.calculate_cost(Decimal("4.10"), Decimal("2.00")),
            status=Order.STATUS_IN_TRANSIT,
        )
        for st, msg in [
            (Order.STATUS_CREATED, "Заявка оформлена"),
            (Order.STATUS_ASSIGNED, "Заказ принят курьером (Соколов И.А.)"),
            (Order.STATUS_IN_TRANSIT, "В пути к получателю"),
        ]:
            StatusHistory.objects.create(order=o2, changed_by=courier2_u, status=st, comment=msg)

        # 3. Свободный заказ в пуле для курьеров (client1)
        a3_p = Address.objects.create(address_text="г. Киров, ул. Карла Маркса, д. 21", latitude=58.6012, longitude=49.6540)
        a3_d = Address.objects.create(address_text="г. Киров, ул. Производственная, д. 24", latitude=58.5790, longitude=49.6050)
        o3 = Order.objects.create(
            client=client1,
            courier=None,
            tariff=tariff,
            pickup_address=a3_p,
            delivery_address=a3_d,
            track_number="FT-20261215-DEMO03",
            sender_contact="Иванов А.С., +79001112233",
            recipient_contact="ООО Вектор, +79008889900",
            weight_kg=Decimal("3.00"),
            distance_km=Decimal("5.40"),
            total_cost=tariff.calculate_cost(Decimal("5.40"), Decimal("3.00")),
            status=Order.STATUS_CREATED,
        )
        StatusHistory.objects.create(order=o3, changed_by=client1, status=Order.STATUS_CREATED, comment="Ожидает принятия курьером")

        log_audit(admin_u, "SEED_DEMO_DATA", "SYSTEM", None)
        self.stdout.write(self.style.SUCCESS("Демо-данные FastTrack успешно созданы."))
