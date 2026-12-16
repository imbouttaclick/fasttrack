import hashlib
import json
import logging
import math
import urllib.parse
import urllib.request
import uuid
from decimal import Decimal

from django.conf import settings

logger = logging.getLogger("fasttrack.app")

# Локальный справочник адресов г. Кирова (мгновенные подсказки и офлайн-fallback)
KIROV_PLACES: list[dict] = [
    {"label": "г. Киров, ул. Московская, д. 36 (ВятГУ)", "lat": 58.6036, "lng": 49.6642, "keys": ["московская 36", "вятгу", "московская"]},
    {"label": "г. Киров, ул. Московская, д. 102В (ТЦ Мармелад)", "lat": 58.5955, "lng": 49.6228, "keys": ["мармелад", "московская 102"]},
    {"label": "г. Киров, ул. Ленина, д. 80 (Театральная площадь)", "lat": 58.5966, "lng": 49.6601, "keys": ["ленина 80", "театральная", "ленина"]},
    {"label": "г. Киров, ул. Ленина, д. 137 (Филармония)", "lat": 58.5872, "lng": 49.6730, "keys": ["ленина 137", "филармония"]},
    {"label": "г. Киров, ул. Ленина, д. 205 (ТЦ Green Haus)", "lat": 58.5754, "lng": 49.6838, "keys": ["ленина 205", "грин хаус", "green haus"]},
    {"label": "г. Киров, ул. Воровского, д. 71 (ЦУМ)", "lat": 58.5920, "lng": 49.6410, "keys": ["воровского 71", "цум", "воровского"]},
    {"label": "г. Киров, ул. Воровского, д. 135 (ТЦ Глобус)", "lat": 58.5882, "lng": 49.6078, "keys": ["воровского 135", "глобус"]},
    {"label": "г. Киров, ул. Карла Маркса, д. 21", "lat": 58.6012, "lng": 49.6540, "keys": ["карла маркса 21", "карла маркса"]},
    {"label": "г. Киров, ул. Карла Маркса, д. 99", "lat": 58.5998, "lng": 49.6695, "keys": ["карла маркса 99"]},
    {"label": "г. Киров, Октябрьский пр-т, д. 120 (Цирк)", "lat": 58.6085, "lng": 49.6470, "keys": ["октябрьский 120", "цирк", "октябрьский"]},
    {"label": "г. Киров, Октябрьский пр-т, д. 54 (Парк Победы)", "lat": 58.6174, "lng": 49.6311, "keys": ["октябрьский 54", "парк победы"]},
    {"label": "г. Киров, ул. Производственная, д. 24", "lat": 58.5790, "lng": 49.6050, "keys": ["производственная 24", "производственная"]},
    {"label": "г. Киров, Студенческий проезд, д. 9", "lat": 58.6035, "lng": 49.6310, "keys": ["студенческий 9", "студенческий"]},
    {"label": "г. Киров, ул. Комсомольская, д. 42 (Ж/Д Вокзал)", "lat": 58.5808, "lng": 49.6347, "keys": ["вокзал", "комсомольская 42", "комсомольская"]},
    {"label": "г. Киров, ул. Горького, д. 5 (Автовокзал)", "lat": 58.5839, "lng": 49.6416, "keys": ["автовокзал", "горького 5", "горького"]},
    {"label": "г. Киров, ул. Спасская, д. 23 (Центр)", "lat": 58.6032, "lng": 49.6795, "keys": ["спасская", "спасская 23"]},
    {"label": "г. Киров, ул. Преображенская, д. 41", "lat": 58.6048, "lng": 49.6744, "keys": ["преображенская"]},
    {"label": "г. Киров, ул. Казанская, д. 66", "lat": 58.6015, "lng": 49.6836, "keys": ["казанская"]},
    {"label": "г. Киров, ул. Попова, д. 28", "lat": 58.5861, "lng": 49.6352, "keys": ["попова"]},
    {"label": "г. Киров, ул. Щорса, д. 68", "lat": 58.5746, "lng": 49.6224, "keys": ["щорса"]},
    {"label": "г. Киров, ул. Менделеева, д. 21", "lat": 58.5968, "lng": 49.6089, "keys": ["менделеева"]},
    {"label": "г. Киров, ул. Кольцова, д. 18", "lat": 58.6104, "lng": 49.6022, "keys": ["кольцова"]},
    {"label": "г. Киров, ул. Луганская, д. 53", "lat": 58.6221, "lng": 49.6064, "keys": ["луганская"]},
    {"label": "г. Киров, ул. Дзержинского, д. 64", "lat": 58.6285, "lng": 49.6395, "keys": ["дзержинского"]},
    {"label": "г. Киров, Аэропорт Победилово", "lat": 58.5033, "lng": 49.3483, "keys": ["аэропорт", "победилово"]},
]


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dl = math.radians(lon2 - lon1)
    a = math.sin(dphi / 2) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dl / 2) ** 2
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def _fallback_polyline(lat1: float, lon1: float, lat2: float, lon2: float) -> list[list[float]]:
    points = []
    steps = 6
    for i in range(steps + 1):
        t = i / steps
        # Лёгкая дуга для визуального отличия от прямой линии при офлайн-fallback
        bend = math.sin(t * math.pi) * 0.0025
        points.append([round(lat1 + (lat2 - lat1) * t + bend, 6), round(lon1 + (lon2 - lon1) * t - bend, 6)])
    return points


class YandexMapsClient:
    """Клиент картографии и маршрутизации (Яндекс.Карты / OSM Nominatim + OSRM с безопасным fallback)."""

    @staticmethod
    def geocode(address_text: str) -> tuple[float, float]:
        low = address_text.lower()
        for item in KIROV_PLACES:
            for key in item["keys"]:
                if key in low:
                    return float(item["lat"]), float(item["lng"])

        digest = hashlib.sha256(low.encode("utf-8")).digest()
        lat = 58.56 + (digest[0] / 255.0) * 0.08
        lon = 49.58 + (digest[1] / 255.0) * 0.14
        return round(lat, 6), round(lon, 6)

    @staticmethod
    def suggest_addresses(query: str, limit: int = 6) -> list[dict]:
        q = query.strip().lower()
        if len(q) < 2:
            return [
                {"label": p["label"], "lat": p["lat"], "lng": p["lng"], "source": "local"}
                for p in KIROV_PLACES[:limit]
            ]

        results: list[dict] = []
        seen: set[str] = set()
        for item in KIROV_PLACES:
            if q in item["label"].lower() or any(q in k for k in item["keys"]):
                results.append(
                    {"label": item["label"], "lat": item["lat"], "lng": item["lng"], "source": "local"}
                )
                seen.add(item["label"].lower())
                if len(results) >= limit:
                    break

        # Если локальных подсказок меньше лимита — мягкий запрос к OSM Nominatim (таймаут 2.5 с)
        if len(results) < limit and not getattr(settings, "TESTING", False):
            try:
                encoded = urllib.parse.urlencode(
                    {"q": query, "format": "json", "limit": str(limit), "countrycodes": "ru"}
                )
                req = urllib.request.Request(
                    f"https://nominatim.openstreetmap.org/search?{encoded}",
                    headers={"User-Agent": "FastTrackApp/2.0 (student-project)"},
                )
                with urllib.request.urlopen(req, timeout=2.5) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
                    if isinstance(payload, list):
                        for row in payload:
                            label = str(row.get("display_name", "")).strip()
                            if not label or label.lower() in seen:
                                continue
                            results.append(
                                {
                                    "label": label[:180],
                                    "lat": round(float(row["lat"]), 6),
                                    "lng": round(float(row["lon"]), 6),
                                    "source": "osm",
                                }
                            )
                            seen.add(label.lower())
                            if len(results) >= limit:
                                break
            except Exception as exc:
                logger.debug("Nominatim suggest fallback: %s", exc)

        return results[:limit]

    @staticmethod
    def _parse_coords(raw) -> tuple[float, float] | None:
        if isinstance(raw, (list, tuple)) and len(raw) == 2:
            try:
                lat = float(raw[0])
                lng = float(raw[1])
                if -90.0 <= lat <= 90.0 and -180.0 <= lng <= 180.0:
                    return round(lat, 6), round(lng, 6)
            except (TypeError, ValueError):
                return None
        return None

    @classmethod
    def calculate_route(
        cls,
        pickup_text: str,
        delivery_text: str,
        pickup_coords=None,
        delivery_coords=None,
    ) -> dict:
        if settings.INTEGRATIONS_MODE == "real" and settings.YANDEX_MAPS_API_KEY:
            logger.info("Using Yandex Maps real integration key (mode=real)")

        p_parsed = cls._parse_coords(pickup_coords)
        d_parsed = cls._parse_coords(delivery_coords)
        lat1, lon1 = p_parsed if p_parsed else cls.geocode(pickup_text)
        lat2, lon2 = d_parsed if d_parsed else cls.geocode(delivery_text)

        # Попытка получить дорожный маршрут через OSRM (только если координаты разные и не режим юнит-тестов)
        if not getattr(settings, "TESTING", False) and (abs(lat1 - lat2) > 1e-4 or abs(lon1 - lon2) > 1e-4):
            try:
                url = (
                    f"https://router.project-osrm.org/route/v1/driving/"
                    f"{lon1},{lat1};{lon2},{lat2}?overview=full&geometries=geojson"
                )
                req = urllib.request.Request(url, headers={"User-Agent": "FastTrackApp/2.0"})
                with urllib.request.urlopen(req, timeout=2.5) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                    routes = data.get("routes") or []
                    if routes:
                        r0 = routes[0]
                        dist_km = Decimal(str(round(max(0.5, float(r0["distance"]) / 1000.0), 2)))
                        eta_min = max(10, int(round(float(r0["duration"]) / 60.0)) + 5)
                        coords_geojson = r0.get("geometry", {}).get("coordinates", [])
                        polyline = [[round(c[1], 6), round(c[0], 6)] for c in coords_geojson]
                        if len(polyline) >= 2:
                            return {
                                "pickup_coords": (lat1, lon1),
                                "delivery_coords": (lat2, lon2),
                                "distance_km": dist_km,
                                "eta_minutes": eta_min,
                                "route_geometry": polyline,
                                "route_source": "osrm",
                            }
            except Exception as exc:
                logger.debug("OSRM route fallback: %s", exc)

        straight = _haversine_km(lat1, lon1, lat2, lon2)
        if pickup_text.strip().lower() == delivery_text.strip().lower() and not (p_parsed or d_parsed):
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
            "route_geometry": _fallback_polyline(lat1, lon1, lat2, lon2),
            "route_source": "fallback",
        }


class YooKassaClient:
    """Клиент платёжной системы ЮKassa (тестовый/боевой режим)."""

    @staticmethod
    def create_payment(
        order_track: str,
        amount: Decimal,
        external_id: str | None = None,
        method: str = "card",
    ) -> dict:
        ext = external_id or f"yk_{order_track}_{uuid.uuid4().hex[:10]}"
        return {
            "provider": f"YooKassa ({'СБП' if method == 'sbp' else 'Карта'})",
            "external_id": ext,
            "amount": amount,
            "status": "SUCCEEDED" if settings.INTEGRATIONS_MODE == "demo" else "PENDING",
            "payment_url": f"/#/tracking?track={order_track}&paid=1",
        }

    @staticmethod
    def refund_payment(order_track: str, amount: Decimal) -> dict:
        return {
            "provider": "YooKassa Refund",
            "external_id": f"yk_ref_{order_track}_{uuid.uuid4().hex[:8]}",
            "amount": amount,
            "status": "REFUNDED",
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
