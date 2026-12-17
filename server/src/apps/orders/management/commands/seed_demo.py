from datetime import timedelta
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
    help = "Заполняет БД демонстрационными данными (роли, 3 тарифа, пользователи, 6 заказов)"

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

        def ensure_tariff(name: str, base: str, per_km: str, per_kg: str) -> Tariff:
            t = Tariff.objects.filter(name=name).first()
            if not t:
                t = Tariff.objects.create(
                    name=name,
                    base_price=Decimal(base),
                    price_per_km=Decimal(per_km),
                    price_per_kg=Decimal(per_kg),
                    is_active=True,
                )
            return t

        t_econ = ensure_tariff("Эконом", "100.00", "35.00", "15.00")
        t_std = ensure_tariff("Стандарт", "150.00", "50.00", "20.00")
        t_exp = ensure_tariff("Экспресс", "250.00", "70.00", "25.00")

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
                    pdn_consent_at=timezone.now(),
                )
            return u

        client1 = ensure_user("client1@fasttrack.local", "Client123!", r_client, "Иванов Алексей Сергеевич", "+79001112233")
        client2 = ensure_user("client2@fasttrack.local", "Client123!", r_client, "Смирнова Мария Павловна", "+79002223344")
        courier1_u = ensure_user("courier1@fasttrack.local", "Courier123!", r_courier, "Петров Дмитрий Олегович", "+79003334455")
        courier2_u = ensure_user("courier2@fasttrack.local", "Courier123!", r_courier, "Соколов Игорь Андреевич", "+79004445566")
        admin_u = ensure_user("admin@fasttrack.local", "Admin123!", r_admin, "Федоров Иван Алексеевич", "+79009990000")
        if admin_u.full_name == "Федоров Иван Александрович":
            admin_u.full_name = "Федоров Иван Алексеевич"
            admin_u.save(update_fields=["full_name"])

        cp1, _ = CourierProfile.objects.get_or_create(
            user=courier1_u,
            defaults={
                "rating": Decimal("4.95"),
                "completed_orders": 2,
                "vehicle_type": "Автомобиль",
                "current_lat": 58.6001,
                "current_lng": 49.6580,
            },
        )
        cp2, _ = CourierProfile.objects.get_or_create(
            user=courier2_u,
            defaults={
                "rating": Decimal("4.85"),
                "completed_orders": 1,
                "vehicle_type": "Велокурьер",
                "current_lat": 58.6025,
                "current_lng": 49.6535,
            },
        )

        if Order.objects.exists():
            StatusHistory.objects.filter(comment__icontains="Октябрьскому").update(
                comment="В пути к получателю"
            )
            demo2 = Order.objects.select_related("courier__user").filter(
                track_number="FT-20261215-DEMO02"
            ).first()
            if (
                demo2
                and demo2.courier_id
                and demo2.courier_id != courier2_u.id
                and not demo2.history.filter(status="REASSIGNED").exists()
            ):
                StatusHistory.objects.create(
                    order=demo2,
                    changed_by=admin_u,
                    status="REASSIGNED",
                    comment=f"Заказ переназначен другому курьеру: {courier2_u.full_name} -> {demo2.courier.user.full_name}",
                )
            self.stdout.write(self.style.SUCCESS("Демо-данные уже присутствуют в БД."))
            return

        now = timezone.now()

        # 1. Доставленный и оплаченный заказ с отзывом (client1 -> courier1)
        o1 = Order.objects.create(
            client=client1,
            courier=cp1,
            tariff=t_std,
            pickup_address=Address.objects.create(address_text="г. Киров, ул. Московская, д. 36 (ВятГУ)", latitude=58.6036, longitude=49.6642),
            delivery_address=Address.objects.create(address_text="г. Киров, ул. Воровского, д. 71 (ЦУМ)", latitude=58.5920, longitude=49.6410),
            track_number="FT-20261215-DEMO01",
            sender_contact="Иванов А.С., +79001112233",
            recipient_contact="Козлов П.В., +79005556677",
            parcel_description="Договор и пакет документов А4",
            weight_kg=Decimal("1.50"),
            distance_km=Decimal("3.20"),
            total_cost=t_std.calculate_cost(Decimal("3.20"), Decimal("1.50")),
            status=Order.STATUS_DELIVERED,
            created_at=now - timedelta(days=3),
        )
        for idx, (st, msg) in enumerate([
            (Order.STATUS_CREATED, "Заявка создана клиентом"),
            (Order.STATUS_ASSIGNED, "Заказ принят курьером (Петров Д.О.)"),
            (Order.STATUS_IN_TRANSIT, "Курьер забрал отправление и находится в пути"),
            (Order.STATUS_DELIVERED, "Отправление передано получателю лично в руки"),
        ]):
            StatusHistory.objects.create(
                order=o1, changed_by=courier1_u, status=st, comment=msg,
                created_at=now - timedelta(days=3) + timedelta(minutes=idx * 25),
            )
        Payment.objects.create(
            order=o1, provider="YooKassa (Карта)", external_id="yk_demo_0001",
            amount=o1.total_cost, status="SUCCEEDED", paid_at=now - timedelta(days=3),
            created_at=now - timedelta(days=3),
        )
        Review.objects.create(order=o1, courier=cp1, rating=5, comment="Быстрая и аккуратная доставка!")
        Notification.objects.create(order=o1, channel="SMS", recipient="+79001112233", status="SENT")

        # 2. Заказ в пути (client2 -> courier2) — с координатами курьера на карте
        o2 = Order.objects.create(
            client=client2,
            courier=cp2,
            tariff=t_exp,
            pickup_address=Address.objects.create(address_text="г. Киров, ул. Ленина, д. 80 (Театральная площадь)", latitude=58.5966, longitude=49.6601),
            delivery_address=Address.objects.create(address_text="г. Киров, Октябрьский пр-т, д. 120 (Цирк)", latitude=58.6085, longitude=49.6470),
            track_number="FT-20261215-DEMO02",
            sender_contact="Смирнова М.П., +79002223344",
            recipient_contact="Белова Е.А., +79007778899",
            parcel_description="Малогабаритная электроника в коробке",
            weight_kg=Decimal("2.00"),
            distance_km=Decimal("4.10"),
            total_cost=t_exp.calculate_cost(Decimal("4.10"), Decimal("2.00")),
            status=Order.STATUS_IN_TRANSIT,
            created_at=now - timedelta(days=1),
        )
        for idx, (st, msg) in enumerate([
            (Order.STATUS_CREATED, "Заявка оформлена"),
            (Order.STATUS_ASSIGNED, "Заказ принят курьером (Соколов И.А.)"),
            (Order.STATUS_IN_TRANSIT, "В пути к получателю"),
        ]):
            StatusHistory.objects.create(
                order=o2, changed_by=courier2_u, status=st, comment=msg,
                created_at=now - timedelta(hours=3) + timedelta(minutes=idx * 20),
            )
        Payment.objects.create(
            order=o2, provider="YooKassa (СБП)", external_id="yk_demo_0002",
            amount=o2.total_cost, status="SUCCEEDED", paid_at=now - timedelta(days=1),
            created_at=now - timedelta(days=1),
        )

        # 3. Свободный заказ в пуле для курьеров (client1)
        o3 = Order.objects.create(
            client=client1,
            courier=None,
            tariff=t_std,
            pickup_address=Address.objects.create(address_text="г. Киров, ул. Карла Маркса, д. 21", latitude=58.6012, longitude=49.6540),
            delivery_address=Address.objects.create(address_text="г. Киров, ул. Производственная, д. 24", latitude=58.5790, longitude=49.6050),
            track_number="FT-20261215-DEMO03",
            sender_contact="Иванов А.С., +79001112233",
            recipient_contact="ООО Вектор, +79008889900",
            parcel_description="Бухгалтерская отчётность, папка",
            weight_kg=Decimal("3.00"),
            distance_km=Decimal("5.40"),
            total_cost=t_std.calculate_cost(Decimal("5.40"), Decimal("3.00")),
            status=Order.STATUS_CREATED,
            created_at=now - timedelta(hours=4),
        )
        StatusHistory.objects.create(order=o3, changed_by=client1, status=Order.STATUS_CREATED, comment="Ожидает принятия курьером")

        # 4. Ещё один свободный заказ в пуле (client2)
        o4 = Order.objects.create(
            client=client2,
            courier=None,
            tariff=t_econ,
            pickup_address=Address.objects.create(address_text="г. Киров, ул. Спасская, д. 23 (Центр)", latitude=58.6032, longitude=49.6795),
            delivery_address=Address.objects.create(address_text="г. Киров, Студенческий проезд, д. 9", latitude=58.6035, longitude=49.6310),
            track_number="FT-20261216-DEMO04",
            sender_contact="Смирнова М.П., +79002223344",
            recipient_contact="Орлов К.М., +79006667788",
            parcel_description="Учебные материалы и книги",
            weight_kg=Decimal("4.20"),
            distance_km=Decimal("3.80"),
            total_cost=t_econ.calculate_cost(Decimal("3.80"), Decimal("4.20")),
            status=Order.STATUS_CREATED,
            created_at=now - timedelta(hours=2),
        )
        StatusHistory.objects.create(order=o4, changed_by=client2, status=Order.STATUS_CREATED, comment="Заявка создана и размещена в пуле")

        # 5. Назначенный заказ (client1 -> courier1)
        o5 = Order.objects.create(
            client=client1,
            courier=cp1,
            tariff=t_std,
            pickup_address=Address.objects.create(address_text="г. Киров, ул. Комсомольская, д. 42 (Ж/Д Вокзал)", latitude=58.5808, longitude=49.6347),
            delivery_address=Address.objects.create(address_text="г. Киров, ул. Ленина, д. 137 (Филармония)", latitude=58.5872, longitude=49.6730),
            track_number="FT-20261216-DEMO05",
            sender_contact="Иванов А.С., +79001112233",
            recipient_contact="Савина О.Л., +79003214567",
            parcel_description="Подарочная упаковка (хрупкое)",
            weight_kg=Decimal("1.10"),
            distance_km=Decimal("3.50"),
            total_cost=t_std.calculate_cost(Decimal("3.50"), Decimal("1.10")),
            status=Order.STATUS_ASSIGNED,
            created_at=now - timedelta(days=2),
        )
        StatusHistory.objects.create(order=o5, changed_by=client1, status=Order.STATUS_CREATED, comment="Заявка создана")
        StatusHistory.objects.create(order=o5, changed_by=courier1_u, status=Order.STATUS_ASSIGNED, comment="Назначен курьер Петров Д.О.")
        Payment.objects.create(
            order=o5, provider="YooKassa (Карта)", external_id="yk_demo_0005",
            amount=o5.total_cost, status="SUCCEEDED", paid_at=now - timedelta(days=2),
            created_at=now - timedelta(days=2),
        )

        # 6. Гостевой заказ (для проверки привязки к кабинету /api/orders/claim)
        o6 = Order.objects.create(
            client=None,
            courier=None,
            tariff=t_std,
            pickup_address=Address.objects.create(address_text="г. Киров, ул. Воровского, д. 135 (ТЦ Глобус)", latitude=58.5882, longitude=49.6078),
            delivery_address=Address.objects.create(address_text="г. Киров, ул. Менделеева, д. 21", latitude=58.5968, longitude=49.6089),
            track_number="FT-20261216-GUEST1",
            sender_contact="Гость +79001112233",
            recipient_contact="Николаев В.Д., +79009876543",
            parcel_description="Запчасти компактные",
            weight_kg=Decimal("2.50"),
            distance_km=Decimal("2.10"),
            total_cost=t_std.calculate_cost(Decimal("2.10"), Decimal("2.50")),
            status=Order.STATUS_CREATED,
            created_at=now - timedelta(hours=1),
        )
        StatusHistory.objects.create(order=o6, changed_by=None, status=Order.STATUS_CREATED, comment="Гостевая заявка оформлена")

        log_audit(admin_u, "SEED_DEMO_DATA", "SYSTEM", None)
        self.stdout.write(self.style.SUCCESS("Демо-данные FastTrack v2.0 успешно созданы."))
