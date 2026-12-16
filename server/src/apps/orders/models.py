from decimal import Decimal, ROUND_HALF_UP
from django.db import models
from django.utils import timezone

from apps.accounts.models import CourierProfile, User


class Tariff(models.Model):
    """Тариф расчёта стоимости доставки."""

    name = models.CharField(max_length=80)
    base_price = models.DecimalField(max_digits=10, decimal_places=2)
    price_per_km = models.DecimalField(max_digits=10, decimal_places=2)
    price_per_kg = models.DecimalField(max_digits=10, decimal_places=2)
    is_active = models.BooleanField(default=True)
    valid_from = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "tariffs"
        ordering = ["-valid_from", "-id"]

    def calculate_cost(self, distance_km: Decimal, weight_kg: Decimal) -> Decimal:
        raw = self.base_price + (distance_km * self.price_per_km) + (weight_kg * self.price_per_kg)
        return raw.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "base_price": str(self.base_price),
            "price_per_km": str(self.price_per_km),
            "price_per_kg": str(self.price_per_kg),
            "is_active": self.is_active,
            "valid_from": self.valid_from.isoformat(),
        }


class Address(models.Model):
    """Адрес отправления или доставки с координатами."""

    address_text = models.TextField()
    latitude = models.FloatField(null=True, blank=True)
    longitude = models.FloatField(null=True, blank=True)

    class Meta:
        db_table = "addresses"


class Order(models.Model):
    """Заказ на курьерскую доставку."""

    STATUS_CREATED = "CREATED"
    STATUS_ASSIGNED = "ASSIGNED"
    STATUS_IN_TRANSIT = "IN_TRANSIT"
    STATUS_DELIVERED = "DELIVERED"
    STATUS_CANCELLED = "CANCELLED"

    VALID_STATUSES = {
        STATUS_CREATED,
        STATUS_ASSIGNED,
        STATUS_IN_TRANSIT,
        STATUS_DELIVERED,
        STATUS_CANCELLED,
    }

    client = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="client_orders",
    )
    courier = models.ForeignKey(
        CourierProfile,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="assigned_orders",
        db_column="courier_id",
    )
    tariff = models.ForeignKey(Tariff, on_delete=models.RESTRICT, related_name="orders")
    pickup_address = models.ForeignKey(
        Address, on_delete=models.RESTRICT, related_name="pickup_orders"
    )
    delivery_address = models.ForeignKey(
        Address, on_delete=models.RESTRICT, related_name="delivery_orders"
    )
    track_number = models.CharField(max_length=32, unique=True)
    sender_contact = models.CharField(max_length=150)
    recipient_contact = models.CharField(max_length=150)
    weight_kg = models.DecimalField(max_digits=6, decimal_places=2)
    distance_km = models.DecimalField(max_digits=6, decimal_places=2)
    total_cost = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=30, default=STATUS_CREATED)
    parcel_description = models.CharField(max_length=250, blank=True, default="")
    delivery_photo = models.CharField(max_length=255, blank=True, default="")
    desired_delivery_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    idempotency_key = models.CharField(max_length=64, null=True, blank=True, unique=True)

    class Meta:
        db_table = "orders"
        ordering = ["-created_at", "-id"]

    def to_dict(self, include_contacts: bool = True) -> dict:
        pickup_coords = (
            [self.pickup_address.latitude, self.pickup_address.longitude]
            if self.pickup_address.latitude is not None and self.pickup_address.longitude is not None
            else None
        )
        delivery_coords = (
            [self.delivery_address.latitude, self.delivery_address.longitude]
            if self.delivery_address.latitude is not None and self.delivery_address.longitude is not None
            else None
        )
        data = {
            "id": self.id,
            "track_number": self.track_number,
            "status": self.status,
            "weight_kg": str(self.weight_kg),
            "distance_km": str(self.distance_km),
            "total_cost": str(self.total_cost),
            "tariff_id": self.tariff_id,
            "tariff_name": self.tariff.name,
            "pickup_address": self.pickup_address.address_text,
            "delivery_address": self.delivery_address.address_text,
            "pickup_coords": pickup_coords,
            "delivery_coords": delivery_coords,
            "parcel_description": self.parcel_description,
            "delivery_photo": self.delivery_photo or None,
            "courier_id": self.courier_id,
            "courier_name": self.courier.user.full_name if self.courier_id else None,
            "client_id": self.client_id,
            "is_paid": self.payments.filter(status="SUCCEEDED").exists(),
            "has_review": hasattr(self, "review"),
            "desired_delivery_at": (
                self.desired_delivery_at.isoformat() if self.desired_delivery_at else None
            ),
            "created_at": self.created_at.isoformat(),
        }
        if include_contacts:
            data["sender_contact"] = self.sender_contact
            data["recipient_contact"] = self.recipient_contact
        return data


class StatusHistory(models.Model):
    """Хронология изменений статусов заказа."""

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="history")
    changed_by = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="status_changes",
    )
    status = models.CharField(max_length=30)
    comment = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "status_history"
        ordering = ["created_at", "id"]

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "status": self.status,
            "comment": self.comment,
            "changed_by_role": self.changed_by.role.name if self.changed_by_id and self.changed_by else None,
            "created_at": self.created_at.isoformat(),
        }


class Payment(models.Model):
    """Платёж по заказу."""

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="payments")
    provider = models.CharField(max_length=30)
    external_id = models.CharField(max_length=128, unique=True)
    amount = models.DecimalField(max_digits=10, decimal_places=2)
    status = models.CharField(max_length=20)
    paid_at = models.DateTimeField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "payments"
        ordering = ["-created_at", "-id"]

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "order_id": self.order_id,
            "provider": self.provider,
            "external_id": self.external_id,
            "amount": str(self.amount),
            "status": self.status,
            "paid_at": self.paid_at.isoformat() if self.paid_at else None,
            "created_at": self.created_at.isoformat(),
        }


class Notification(models.Model):
    """Журнал отправленных SMS и Email уведомлений."""

    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="notifications")
    channel = models.CharField(max_length=16)
    recipient = models.CharField(max_length=254)
    status = models.CharField(max_length=20)
    sent_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "notifications"
        ordering = ["-sent_at", "-id"]


class Review(models.Model):
    """Отзыв клиента о доставленном заказе (не более 1 на заказ)."""

    order = models.OneToOneField(Order, on_delete=models.CASCADE, related_name="review")
    courier = models.ForeignKey(
        CourierProfile, on_delete=models.CASCADE, related_name="reviews"
    )
    rating = models.SmallIntegerField()
    comment = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "reviews"
        ordering = ["-created_at", "-id"]

    def to_dict(self) -> dict:
        return {
            "id": self.id,
            "order_id": self.order_id,
            "track_number": self.order.track_number,
            "rating": self.rating,
            "comment": self.comment,
            "created_at": self.created_at.isoformat(),
        }
