from django.db import models
from django.utils import timezone


class Role(models.Model):
    """Роль пользователя в системе (CLIENT, COURIER, ADMIN)."""

    CLIENT = "CLIENT"
    COURIER = "COURIER"
    ADMIN = "ADMIN"

    name = models.CharField(max_length=30, unique=True)
    description = models.TextField(blank=True, default="")

    class Meta:
        db_table = "roles"

    def __str__(self) -> str:
        return self.name


class User(models.Model):
    """Учётная запись пользователя FastTrack."""

    role = models.ForeignKey(Role, on_delete=models.RESTRICT, related_name="users")
    email = models.CharField(max_length=254, unique=True)
    password_hash = models.TextField()
    full_name = models.CharField(max_length=150, blank=True, default="")
    phone = models.CharField(max_length=20, blank=True, default="")
    is_active = models.BooleanField(default=True)
    notify_sms = models.BooleanField(default=True)
    notify_email = models.BooleanField(default=True)
    pdn_consent_at = models.DateTimeField(null=True, blank=True)
    pdn_consent_version = models.CharField(max_length=20, blank=True, default="1.0")
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "users"

    def to_public_dict(self) -> dict:
        return {
            "id": self.id,
            "email": self.email,
            "full_name": self.full_name,
            "phone": self.phone,
            "role": self.role.name,
            "is_active": self.is_active,
            "notify_sms": self.notify_sms,
            "notify_email": self.notify_email,
            "pdn_consent_at": self.pdn_consent_at.isoformat() if self.pdn_consent_at else None,
            "pdn_consent_version": self.pdn_consent_version,
            "created_at": self.created_at.isoformat(),
        }

    def __str__(self) -> str:
        return f"{self.email} ({self.role.name})"


class CourierProfile(models.Model):
    """Профиль курьера (связь 1:0..1 с User)."""

    user = models.OneToOneField(
        User,
        on_delete=models.CASCADE,
        primary_key=True,
        related_name="courier_profile",
        db_column="user_id",
    )
    rating = models.DecimalField(max_digits=3, decimal_places=2, default=5.00)
    is_available = models.BooleanField(default=True)
    completed_orders = models.IntegerField(default=0)
    vehicle_type = models.CharField(max_length=50, blank=True, default="Пеший / Вело")
    current_lat = models.FloatField(null=True, blank=True)
    current_lng = models.FloatField(null=True, blank=True)

    class Meta:
        db_table = "couriers"

    def __str__(self) -> str:
        return f"Courier<{self.user.email}> rating={self.rating}"


class AuditLog(models.Model):
    """Журнал событий безопасности и действий администратора."""

    actor = models.ForeignKey(
        User,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="audit_events",
    )
    action = models.CharField(max_length=64)
    entity_type = models.CharField(max_length=50)
    entity_id = models.BigIntegerField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = "audit_logs"
        ordering = ["-created_at", "-id"]

    def __str__(self) -> str:
        return f"{self.action} {self.entity_type}#{self.entity_id}"
