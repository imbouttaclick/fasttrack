from django.conf import settings
from django.http import FileResponse, Http404
from django.urls import path
from django.views.static import serve

from apps.accounts import views as acc_views
from apps.orders import views as ord_views


def spa_index(request):
    index_path = settings.CLIENT_DIR / "index.html"
    if not index_path.exists():
        raise Http404("Client index.html not found")
    return FileResponse(open(index_path, "rb"), content_type="text/html; charset=utf-8")


urlpatterns = [
    # Health
    path("api/health", ord_views.health_view),
    # Auth & Profile
    path("api/auth/register", acc_views.register_view),
    path("api/auth/login", acc_views.login_view),
    path("api/auth/refresh", acc_views.refresh_view),
    path("api/auth/me", acc_views.me_view),
    # Orders & Tracking
    path("api/orders/calculate", ord_views.calculate_order_view),
    path("api/orders", ord_views.orders_collection_view),
    path("api/orders/<int:order_id>", ord_views.order_detail_view),
    path("api/orders/<int:order_id>/pay", ord_views.pay_order_view),
    path("api/orders/<int:order_id>/review", ord_views.review_order_view),
    path("api/tracking/<str:track_number>", ord_views.tracking_view),
    # Courier
    path("api/courier/orders/available", ord_views.courier_available_orders_view),
    path("api/courier/orders/my", ord_views.courier_my_orders_view),
    path("api/courier/orders/<int:order_id>/take", ord_views.courier_take_order_view),
    path("api/courier/orders/<int:order_id>/status", ord_views.courier_update_status_view),
    # Admin
    path("api/admin/stats", ord_views.admin_stats_view),
    path("api/admin/orders", ord_views.admin_orders_view),
    path("api/admin/users", ord_views.admin_users_view),
    path("api/admin/users/<int:user_id>", ord_views.admin_user_detail_view),
    path("api/admin/tariffs", ord_views.admin_tariffs_view),
    path("api/admin/audit", ord_views.admin_audit_view),
    # Frontend SPA & assets
    path("", spa_index),
    path("css/<path:path>", serve, {"document_root": settings.CLIENT_DIR / "css"}),
    path("js/<path:path>", serve, {"document_root": settings.CLIENT_DIR / "js"}),
]
