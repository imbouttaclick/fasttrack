import logging
from django.http import JsonResponse

logger = logging.getLogger("fasttrack.app")


class SecurityHeadersAndErrorMiddleware:
    """Добавляет базовые защитные HTTP-заголовки и перехватывает непредвиденные сбои."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        try:
            response = self.get_response(request)
        except Exception:
            logger.exception("Unhandled server error on %s %s", request.method, request.path)
            response = JsonResponse({"error": "Внутренняя ошибка сервера"}, status=500)

        response.setdefault("X-Content-Type-Options", "nosniff")
        response.setdefault("X-Frame-Options", "DENY")
        response.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response
