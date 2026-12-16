import os
import sys
from pathlib import Path
from urllib.parse import parse_qs, unquote, urlparse
from dotenv import load_dotenv

# server/src/config/settings.py -> BASE_DIR = server/src
BASE_DIR = Path(__file__).resolve().parent.parent
PROJECT_ROOT = BASE_DIR.parent.parent

load_dotenv(PROJECT_ROOT / ".env")

TESTING = "pytest" in sys.modules or os.environ.get("FASTTRACK_TESTING", "") == "1"

SECRET_KEY = os.environ.get("DJANGO_SECRET_KEY", "dev-insecure-fallback-only-for-tests")
DEBUG = os.environ.get("DJANGO_DEBUG", "False").lower() in ("1", "true", "yes")
ALLOWED_HOSTS = [
    h.strip()
    for h in os.environ.get("DJANGO_ALLOWED_HOSTS", "localhost,127.0.0.1,server").split(",")
    if h.strip()
]
RENDER_EXTERNAL_HOSTNAME = os.environ.get("RENDER_EXTERNAL_HOSTNAME", "").strip()
if RENDER_EXTERNAL_HOSTNAME and RENDER_EXTERNAL_HOSTNAME not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(RENDER_EXTERNAL_HOSTNAME)
if os.environ.get("RENDER") or RENDER_EXTERNAL_HOSTNAME:
    if ".onrender.com" not in ALLOWED_HOSTS:
        ALLOWED_HOSTS.append(".onrender.com")

SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

INSTALLED_APPS = [
    "django.contrib.contenttypes",
    "django.contrib.staticfiles",
    "apps.accounts",
    "apps.orders",
    "apps.integrations",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.middleware.common.CommonMiddleware",
    "config.middleware.SecurityHeadersAndErrorMiddleware",
]

ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [PROJECT_ROOT / "client" / "src"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
            ],
        },
    }
]

def _database_from_url(db_url: str) -> dict:
    parsed = urlparse(db_url)
    host = parsed.hostname or "localhost"
    query = parse_qs(parsed.query)
    sslmode = (query.get("sslmode") or [None])[0]
    cfg: dict = {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": unquote(parsed.path.lstrip("/")) or "fasttrack_db",
        "USER": unquote(parsed.username or "fasttrack_user"),
        "PASSWORD": unquote(parsed.password or ""),
        "HOST": host,
        "PORT": str(parsed.port or 5432),
        "CONN_MAX_AGE": 60,
    }
    if sslmode:
        cfg["OPTIONS"] = {"sslmode": sslmode}
    elif host not in ("localhost", "127.0.0.1", "db"):
        cfg["OPTIONS"] = {"sslmode": "require"}
    return cfg


DATABASE_URL = os.environ.get("DATABASE_URL", "").strip()
DB_ENGINE = os.environ.get("DB_ENGINE", "sqlite").lower()
if DATABASE_URL.startswith(("postgres://", "postgresql://")):
    DATABASES = {"default": _database_from_url(DATABASE_URL)}
elif DB_ENGINE in ("postgres", "postgresql"):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.postgresql",
            "NAME": os.environ.get("DB_NAME", "fasttrack_db"),
            "USER": os.environ.get("DB_USER", "fasttrack_user"),
            "PASSWORD": os.environ.get("DB_PASSWORD", ""),
            "HOST": os.environ.get("DB_HOST", "localhost"),
            "PORT": os.environ.get("DB_PORT", "5432"),
            "CONN_MAX_AGE": 60,
        }
    }
else:
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": BASE_DIR.parent / "db.sqlite3",
        }
    }

LANGUAGE_CODE = "ru-ru"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "/static/"
CLIENT_DIST_DIR = PROJECT_ROOT / "client" / "dist"
CLIENT_DIR = CLIENT_DIST_DIR if (CLIENT_DIST_DIR / "index.html").exists() else PROJECT_ROOT / "client" / "src"
STATICFILES_DIRS = [CLIENT_DIR] if CLIENT_DIR.exists() else []
MEDIA_URL = "/media/"
MEDIA_ROOT = PROJECT_ROOT / "server" / "media"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# Security & upload limits
DATA_UPLOAD_MAX_MEMORY_SIZE = 2 * 1024 * 1024  # 2 MB
FILE_UPLOAD_MAX_MEMORY_SIZE = 2 * 1024 * 1024

JWT_SECRET = os.environ.get("JWT_SECRET", SECRET_KEY)
JWT_ALGORITHM = "HS256"
JWT_ACCESS_TTL_MINUTES = int(os.environ.get("JWT_ACCESS_TTL_MINUTES", "60"))
JWT_REFRESH_TTL_DAYS = int(os.environ.get("JWT_REFRESH_TTL_DAYS", "7"))

INTEGRATIONS_MODE = os.environ.get("INTEGRATIONS_MODE", "demo").lower()
YANDEX_MAPS_API_KEY = os.environ.get("YANDEX_MAPS_API_KEY", "")
YOOKASSA_SHOP_ID = os.environ.get("YOOKASSA_SHOP_ID", "")
YOOKASSA_SECRET_KEY = os.environ.get("YOOKASSA_SECRET_KEY", "")
SMS_RU_API_ID = os.environ.get("SMS_RU_API_ID", "")

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "security": {
            "format": "[%(asctime)s] %(levelname)s %(name)s: %(message)s",
        }
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "security",
        }
    },
    "loggers": {
        "fasttrack.security": {
            "handlers": ["console"],
            "level": "INFO",
            "propagate": False,
        },
        "fasttrack.app": {
            "handlers": ["console"],
            "level": "INFO",
            "propagate": False,
        },
    },
}
