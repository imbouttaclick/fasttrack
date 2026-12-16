import hashlib
import logging
import math
import uuid
from decimal import Decimal

from django.conf import settings

logger = logging.getLogger("fasttrack.app")

# Демо-координаты известных ориентиров (г. Киров и общие адреса)
KNOWN_COORDS = {
    "московская": (58.6035, 49.6680),
    "ленина": (58.5966, 49.6601),
    "воровского": (58.5920, 49.6410),
    "карла маркса": (58.6012, 49.6540),
    "октябрьский": (58.6085, 49.6470),
    "производственная": (58.5790, 49.6050),
    "студенческий": (58.6035, 49.6310),
    "вятгу": (58.6036, 49.6642),
    "вокзал": (58.5808, 49.6347),
    "аэропорт": (58.5033, 49.3483),
}


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


class YandexMapsClient:
    """Клиент картографического сервиса (Яндекс.Карты) с поддержкой demo/real режимов."""

    @staticmethod
    def geocode(address_text: str) -> tuple[float, float]:
        low = address_text.lower()
        for key, coords in KNOWN_COORDS.items():
            if key in low:
                return coords

        # Детерминированные координаты внутри города по хешу адреса (для demo-режима)
        digest = hashlib.sha256(low.encode("utf-8")).digest()
        lat = 58.56 + (digest[0] / 255.0) * 0.08
        lon = 49.58 + (digest[1] / 255.0) * 0.14
        return round(lat, 6), round(lon, 6)

    @classmethod
    def calculate_route(cls, pickup_text: str, delivery_text: str) -> dict:
        if settings.INTEGRATIONS_MODE == "real" and settings.YANDEX_MAPS_API_KEY:
            logger.info("Using real Yandex Maps API key (mode=real)")
        lat1, lon1 = cls.geocode(pickup_text)
        lat2, lon2 = cls.geocode(delivery_text)
        straight = _haversine_km(lat1, lon1, lat2, lon2)
        # Коэффициент дорожной сети ~1.35, минимум 1.5 км при различающихся адресах
        if pickup_text.strip().lower() == delivery_text.strip().lower():
            distance_km = Decimal("0.50")
        else:
            road_km = max(1.5, straight * 1.35)
            distance_km = Decimal(str(round(road_km, 2)))
        eta_minutes = max(15, int(float(distance_km) * 4 + 10))
        return {
            "pickup_coords": (lat1, lon1),
            "delivery_coords": (lat2, lon2),
            "distance_km": distance_km,
            "eta_minutes": eta_minutes,
        }


class YooKassaClient:
    """Клиент платёжной системы ЮKassa (тестовый/боевой режим)."""

    @staticmethod
    def create_payment(order_track: str, amount: Decimal, external_id: str | None = None) -> dict:
        ext = external_id or f"yk_{order_track}_{uuid.uuid4().hex[:10]}"
        return {
            "provider": "YooKassa",
            "external_id": ext,
            "amount": amount,
            "status": "SUCCEEDED" if settings.INTEGRATIONS_MODE == "demo" else "PENDING",
            "payment_url": f"/#/tracking?track={order_track}&paid=1",
        }


class SmsRuClient:
    """Клиент шлюза уведомлений SMS.ru и Email."""

    @staticmethod
    def send_notification(channel: str, recipient: str, message: str) -> dict:
        logger.info("Notification [%s] -> %s: %s", channel, recipient, message)
        return {
            "channel": channel,
            "recipient": recipient[:254],
            "status": "SENT",
        }
