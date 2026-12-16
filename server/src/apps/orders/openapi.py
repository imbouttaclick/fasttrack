from django.http import HttpResponse, JsonResponse
from django.views.decorators.http import require_http_methods


OPENAPI_SPEC = {
    "openapi": "3.0.3",
    "info": {
        "title": "FastTrack Courier & Tracking REST API",
        "version": "2.0.0",
        "description": (
            "Программный интерфейс веб-приложения «FastTrack» для оформления заявок на "
            "курьерскую доставку, расчёта стоимости, публичного трекинга, управления "
            "доставками курьерами и администрирования (ВятГУ, 2026)."
        ),
    },
    "servers": [{"url": "/", "description": "Current origin"}],
    "components": {
        "securitySchemes": {
            "BearerAuth": {
                "type": "http",
                "scheme": "bearer",
                "bearerFormat": "JWT",
            }
        }
    },
    "paths": {
        "/api/health": {"get": {"tags": ["System"], "summary": "Проверка доступности сервиса и БД"}},
        "/api/tariffs": {"get": {"tags": ["Public"], "summary": "Список активных тарифов доставки"}},
        "/api/maps/suggest": {
            "get": {
                "tags": ["Maps"],
                "summary": "Автодополнение адресов (локальный справочник + OSM Nominatim)",
                "parameters": [{"name": "q", "in": "query", "schema": {"type": "string"}}],
            }
        },
        "/api/auth/register": {"post": {"tags": ["Auth"], "summary": "Регистрация клиента с фиксацией согласия 152-ФЗ"}},
        "/api/auth/login": {"post": {"tags": ["Auth"], "summary": "Вход и выдача access/refresh JWT"}},
        "/api/auth/refresh": {"post": {"tags": ["Auth"], "summary": "Обновление access_token по refresh_token"}},
        "/api/auth/me": {
            "get": {"tags": ["Auth"], "summary": "Текущий профиль пользователя", "security": [{"BearerAuth": []}]},
            "patch": {"tags": ["Auth"], "summary": "Редактирование профиля и настроек уведомлений", "security": [{"BearerAuth": []}]},
            "delete": {"tags": ["Auth"], "summary": "Обезличивание/удаление ПДн по 152-ФЗ", "security": [{"BearerAuth": []}]},
        },
        "/api/auth/change-password": {"post": {"tags": ["Auth"], "summary": "Смена пароля", "security": [{"BearerAuth": []}]}},
        "/api/auth/password-reset/request": {"post": {"tags": ["Auth"], "summary": "Запрос токена восстановления пароля"}},
        "/api/auth/password-reset/confirm": {"post": {"tags": ["Auth"], "summary": "Подтверждение сброса пароля"}},
        "/api/orders/calculate": {"post": {"tags": ["Orders"], "summary": "Расчёт расстояния, маршрута по карте и стоимости"}},
        "/api/orders": {
            "get": {"tags": ["Orders"], "summary": "История заказов клиента с фильтрами", "security": [{"BearerAuth": []}]},
            "post": {"tags": ["Orders"], "summary": "Создание заказа (идемпотентно по Idempotency-Key)"},
        },
        "/api/orders/claim": {"post": {"tags": ["Orders"], "summary": "Привязка гостевого заказа к аккаунту", "security": [{"BearerAuth": []}]}},
        "/api/orders/notifications": {"get": {"tags": ["Orders"], "summary": "Уведомления клиента", "security": [{"BearerAuth": []}]}},
        "/api/orders/{order_id}": {
            "get": {"tags": ["Orders"], "summary": "Детали заказа (с проверкой IDOR)", "security": [{"BearerAuth": []}]},
            "patch": {"tags": ["Orders"], "summary": "Обновление/отмена заказа", "security": [{"BearerAuth": []}]},
            "delete": {"tags": ["Orders"], "summary": "Удаление заказа в статусе CREATED", "security": [{"BearerAuth": []}]},
        },
        "/api/orders/{order_id}/cancel": {"post": {"tags": ["Orders"], "summary": "Отмена заказа и возврат оплаты", "security": [{"BearerAuth": []}]}},
        "/api/orders/{order_id}/pay": {"post": {"tags": ["Orders"], "summary": "Онлайн-оплата заказа (ЮKassa демо/боевой)", "security": [{"BearerAuth": []}]}},
        "/api/orders/{order_id}/review": {"post": {"tags": ["Orders"], "summary": "Оставить отзыв о курьере", "security": [{"BearerAuth": []}]}},
        "/api/tracking/{track_number}": {"get": {"tags": ["Public"], "summary": "Публичное отслеживание отправления (без ПДн)"}},
        "/api/courier/orders/available": {"get": {"tags": ["Courier"], "summary": "Пул свободных заказов", "security": [{"BearerAuth": []}]}},
        "/api/courier/orders/my": {"get": {"tags": ["Courier"], "summary": "Доставки курьера", "security": [{"BearerAuth": []}]}},
        "/api/courier/profile": {
            "get": {"tags": ["Courier"], "summary": "Профиль и отзывы курьера", "security": [{"BearerAuth": []}]},
            "patch": {"tags": ["Courier"], "summary": "Статус на линии, транспорт и геопозиция", "security": [{"BearerAuth": []}]},
        },
        "/api/courier/orders/{order_id}/take": {"post": {"tags": ["Courier"], "summary": "Взять заказ из пула (атомарно)", "security": [{"BearerAuth": []}]}},
        "/api/courier/orders/{order_id}/status": {"patch": {"tags": ["Courier"], "summary": "Обновить статус доставки", "security": [{"BearerAuth": []}]}},
        "/api/courier/orders/{order_id}/photo": {"post": {"tags": ["Courier"], "summary": "Загрузить фото-подтверждение вручения", "security": [{"BearerAuth": []}]}},
        "/api/admin/stats": {"get": {"tags": ["Admin"], "summary": "Аналитика за 14 дней и нагрузка курьеров", "security": [{"BearerAuth": []}]}},
        "/api/admin/orders": {"get": {"tags": ["Admin"], "summary": "Все заказы с фильтрами", "security": [{"BearerAuth": []}]}},
        "/api/admin/users": {
            "get": {"tags": ["Admin"], "summary": "Список пользователей", "security": [{"BearerAuth": []}]},
            "post": {"tags": ["Admin"], "summary": "Создание пользователя администратором", "security": [{"BearerAuth": []}]},
        },
        "/api/admin/users/{user_id}": {"patch": {"tags": ["Admin"], "summary": "Редактирование, блокировка и сброс пароля", "security": [{"BearerAuth": []}]}},
        "/api/admin/tariffs": {
            "get": {"tags": ["Admin"], "summary": "Тарифы доставки", "security": [{"BearerAuth": []}]},
            "post": {"tags": ["Admin"], "summary": "Создать новый тариф", "security": [{"BearerAuth": []}]},
        },
        "/api/admin/tariffs/{tariff_id}": {"patch": {"tags": ["Admin"], "summary": "Активация/деактивация тарифа", "security": [{"BearerAuth": []}]}},
        "/api/admin/audit": {"get": {"tags": ["Admin"], "summary": "Журнал событий безопасности (аудит)", "security": [{"BearerAuth": []}]}},
    },
}


@require_http_methods(["GET"])
def openapi_json_view(request):
    return JsonResponse(OPENAPI_SPEC, status=200, json_dumps_params={"ensure_ascii": False, "indent": 2})


SWAGGER_HTML = """<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>FastTrack API — OpenAPI / Swagger UI</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui.css">
  <style>
    body { margin: 0; background: #f8fafc; font-family: system-ui, -apple-system, sans-serif; }
    .topbar-custom { background: #0f172a; color: #fff; padding: 12px 24px; display: flex; justify-content: space-between; align-items: center; }
    .topbar-custom a { color: #93c5fd; text-decoration: none; font-size: 14px; }
  </style>
</head>
<body>
  <div class="topbar-custom">
    <strong>FastTrack API v2.0.0 — Спецификация OpenAPI 3.0.3</strong>
    <a href="/">&larr; Вернуться в FastTrack</a>
  </div>
  <div id="swagger-ui"></div>
  <script src="https://cdn.jsdelivr.net/npm/swagger-ui-dist@5/swagger-ui-bundle.js"></script>
  <script>
    window.addEventListener('load', () => {
      SwaggerUIBundle({
        url: '/api/openapi.json',
        dom_id: '#swagger-ui',
        presets: [SwaggerUIBundle.presets.apis],
        layout: 'BaseLayout'
      });
    });
  </script>
</body>
</html>
"""


@require_http_methods(["GET"])
def swagger_ui_view(request):
    return HttpResponse(SWAGGER_HTML, content_type="text/html; charset=utf-8")
