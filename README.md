# FastTrack — веб-приложение для курьерской доставки и отслеживания отправлений

Полнофункциональное веб-приложение для автоматизации приёма заявок на курьерскую доставку, автоматического расчёта расстояния и маршрута по карте, онлайн-оплаты, публичного отслеживания отправлений по трек-номеру, а также управления работой курьеров и аналитики службы доставки.

Репозиторий исходного кода: **https://github.com/imbouttaclick/fasttrack**

## Стек технологий

- **Бэкенд:** Python 3.12, Django 6, REST API (`JSON`), Argon2id (`argon2-cffi`), JWT (`HS256` access + refresh + password reset), OpenAPI 3.0.3 / Swagger UI (`/api/docs`)
- **Фронтенд:** TypeScript 5, Vite 6, Bootstrap 5, Bootstrap Icons, OpenLayers (`ol`) + OpenStreetMap + OSRM (карты и маршрутизация), Chart.js (аналитика), QRCode (накладные)
- **База данных:** PostgreSQL 18 (в Docker и промышленном контуре), SQLite (для быстрого автономного прогона)
- **Инфраструктура и деплой:** Docker, Docker Compose, Gunicorn, Nginx (2-stage сборка фронтенда), пример конфигурации Caddy для авто-HTTPS на VDS

## Требования

- Docker и Docker Compose v2+ (`docker compose`)
- Для локальной разработки без Docker: Python 3.11+ и Node.js 20+

## Быстрый старт (Docker Compose + PostgreSQL 18)

```bash
git clone https://github.com/imbouttaclick/fasttrack.git
cd fasttrack
cp .env.example .env
docker compose up --build -d
```

После запуска:
- Веб-приложение: `http://localhost:8080/`
- Спецификация API (Swagger UI): `http://localhost:8080/api/docs`
- Проверка готовности: `http://localhost:8080/api/health`

### Демо-учётные записи (создаются автоматически при старте)

| Роль | Email | Пароль |
|---|---|---|
| Клиент 1 | `client1@fasttrack.local` | `Client123!` |
| Клиент 2 | `client2@fasttrack.local` | `Client123!` |
| Курьер 1 | `courier1@fasttrack.local` | `Courier123!` |
| Курьер 2 | `courier2@fasttrack.local` | `Courier123!` |
| Администратор | `admin@fasttrack.local` | `Admin123!` |

## Структура проекта

```text
fasttrack/
├── server/                    # Серверная часть (Python / Django REST API)
│   ├── src/                   # Конфигурация и приложения accounts, orders, integrations
│   ├── tests/                 # Модульные, интеграционные и ИБ-тесты (pytest)
│   ├── migrations/            # SQL-скрипты схемы и начальных данных
│   └── requirements.txt
├── client/                    # Клиентская часть (Vite + TypeScript + Bootstrap 5 + OpenLayers)
│   ├── index.html
│   ├── package.json
│   └── src/
├── sql/
│   └── schema.sql             # Актуальный дамп схемы PostgreSQL 18
├── docker/
│   ├── nginx/                 # Multi-stage Dockerfile (Node 22 + Nginx 1.27) и nginx.conf
│   ├── python/                # Dockerfile для Django + Gunicorn
│   ├── postgres/              # Инициализация PostgreSQL 18 (init.sql)
│   └── Caddyfile              # Конфиг Caddy с автоматическим Let's Encrypt HTTPS для VDS
├── scripts/
│   ├── backup_db.sh           # Резервное копирование PostgreSQL (pg_dump)
│   └── restore_db.sh          # Восстановление из резервной копии
├── docs/                      # ТЗ, бриф и отчёты предыдущих этапов
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

## Переменные окружения

| Переменная | Описание | По умолчанию |
|---|---|---|
| `DJANGO_SECRET_KEY` | Секретный ключ Django | `change-me-...` |
| `DJANGO_DEBUG` | Режим отладки | `True` |
| `DJANGO_ALLOWED_HOSTS` | Разрешённые хосты | `localhost,127.0.0.1,server,0.0.0.0` |
| `DB_ENGINE` | Драйвер БД (`sqlite` или `postgres`) | `sqlite` (`postgres` в Docker) |
| `DB_HOST` | Хост PostgreSQL | `db` |
| `DB_PORT` | Порт PostgreSQL | `5432` |
| `DB_NAME` | Имя БД | `fasttrack_db` |
| `DB_USER` | Пользователь БД | `fasttrack_user` |
| `DB_PASSWORD` | Пароль БД | `change_me_strong_password` |
| `JWT_SECRET` | Секрет подписи JWT (`HS256`) | `change-me-...` |
| `JWT_ACCESS_TTL_MINUTES` | Время жизни access-токена (мин) | `60` |
| `JWT_REFRESH_TTL_DAYS` | Время жизни refresh-токена (дн) | `7` |
| `INTEGRATIONS_MODE` | Режим внешних сервисов (`demo` / `real`) | `demo` |

## Локальная разработка и тестирование

```bash
# Сборка фронтенда (TypeScript + Vite)
cd client
npm ci
npm run build

# Запуск бэкенда без Docker
cd ../server
python -m venv .venv
.venv/Scripts/activate   # или source .venv/bin/activate на Linux/macOS
pip install -r requirements.txt
python src/manage.py migrate
python src/manage.py seed_demo
python src/manage.py runserver 127.0.0.1:8000

# Прогон автотестов локально или внутри Docker-контейнера против PostgreSQL 18
pytest -v
docker compose exec -T server sh -c "cd /app/server && pytest -v"
```

## Деплой в облако (Render.com — бесплатно с HTTPS)

Репозиторий содержит `render.yaml` и `Dockerfile.render` (единый контейнер: Vite dist + Django + Gunicorn) с поддержкой `DATABASE_URL`:

1. Зайдите на [dashboard.render.com](https://dashboard.render.com/) через GitHub.
2. Нажмите **New +** → **Blueprint** и выберите репозиторий `imbouttaclick/fasttrack`.
3. Нажмите **Apply** — Render автоматически создаст БД `fasttrack-db` и веб-сервис `fasttrack-web` с бесплатным HTTPS.
4. После завершения сборки откройте выданный URL `https://fasttrack-web-....onrender.com`.
