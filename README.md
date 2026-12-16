# FastTrack — веб-приложение для курьерской доставки и отслеживания отправлений

Веб-сервис **FastTrack** автоматизирует полный цикл деятельности курьерской службы: оформление заявки (включая гостевой режим без регистрации), расчёт расстояния и стоимости по карте в реальном времени, генерацию уникального трек-номера, публичное отслеживание, работу курьеров с пулом свободных заказов, онлайн-оплату, отзывы, управление тарифами и аудит действий администратора.

## Стек технологий
- **Бэкенд:** Python 3.11+ (совместим с 3.14), Django 6, Gunicorn, PyJWT (`HS256`), Argon2id (`argon2-cffi`)
- **Фронтенд:** HTML5, CSS3, Bootstrap 5, Vanilla JavaScript (SPA, взаимодействие строго через REST API)
- **БД:** PostgreSQL 16 (и SQLite для быстрого локального запуска)
- **Инфраструктура:** Docker, Docker Compose, Nginx

## Требования
- **Через Docker:** Docker Engine 24+ и Docker Compose v2+
- **Локально без Docker:** Python 3.11+, pip (и PostgreSQL 15+ при использовании `DB_ENGINE=postgres`)

## Быстрый старт (Docker Compose)

```bash
git clone https://github.com/fedorov-ia/fasttrack-web.git
cd fasttrack-web
cp .env.example .env   # заполните секретные ключи и пароль БД
docker compose up --build -d
# Приложение доступно на http://localhost:8080
```

## Локальный запуск без Docker

```bash
cd server
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# Linux/macOS: source .venv/bin/activate
pip install -r requirements.txt

cd ..
cp .env.example .env   # по умолчанию DB_ENGINE=sqlite
cd server/src
python manage.py migrate
python manage.py seed_demo
python manage.py runserver 127.0.0.1:8000
# Откройте http://127.0.0.1:8000 в браузере
```

### Демо-аккаунты (создаются командой `seed_demo`)
- **Клиент:** `client1@fasttrack.local` / `Client123!`
- **Курьер:** `courier1@fasttrack.local` / `Courier123!`
- **Администратор:** `admin@fasttrack.local` / `Admin123!`

## Структура проекта

```text
fasttrack/
├── server/
│   ├── src/
│   │   ├── config/          # settings.py (.env), urls.py, middleware.py
│   │   └── apps/
│   │       ├── accounts/    # роли, пользователи, Argon2id, JWT, RBAC, audit_logs
│   │       ├── orders/      # заказы, калькулятор, трекинг, курьеры, админ-API
│   │       └── integrations/# Яндекс.Карты, ЮKassa, SMS.ru (demo / real)
│   ├── migrations/          # SQL-скрипты (001_create_schema.sql, 002_seed_data.sql)
│   ├── tests/               # модульные и интеграционные тесты (pytest)
│   ├── requirements.txt
│   └── pytest.ini
├── client/src/              # SPA на HTML5, CSS3, Bootstrap 5, JS
├── sql/schema.sql           # полный DDL PostgreSQL по физической модели ЛР №3
├── docker/                  # Dockerfile для Python, Nginx и init.sql для PostgreSQL
├── docs/                    # бриф, ТЗ и отчёты ЛР №1–3
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

## Переменные окружения

| Переменная | Описание | По умолчанию |
|---|---|---|
| `DJANGO_SECRET_KEY` | Секретный ключ Django | задаётся в `.env` |
| `DJANGO_DEBUG` | Режим отладки (`True` / `False`) | `False` |
| `DJANGO_ALLOWED_HOSTS` | Разрешённые хосты через запятую | `localhost,127.0.0.1` |
| `DB_ENGINE` | Драйвер БД (`postgres` или `sqlite`) | `sqlite` |
| `DB_HOST` | Хост PostgreSQL | `db` |
| `DB_PORT` | Порт PostgreSQL | `5432` |
| `DB_NAME` | Имя базы данных | `fasttrack_db` |
| `DB_USER` | Пользователь БД | `fasttrack_user` |
| `DB_PASSWORD` | Пароль пользователя БД | задаётся в `.env` |
| `JWT_SECRET` | Ключ подписи JWT (`HS256`) | задаётся в `.env` |
| `JWT_ACCESS_TTL_MINUTES` | Время жизни access-токена (мин) | `60` |
| `JWT_REFRESH_TTL_DAYS` | Время жизни refresh-токена (дн) | `7` |
| `INTEGRATIONS_MODE` | Режим интеграций (`demo` или `real`) | `demo` |

## Разработка и запуск тестов

```bash
cd server
pytest -v
```

## Развёртывание на VDS (Ubuntu + HTTPS)
1. Установите Docker и Docker Compose на сервере, клонируйте репозиторий и создайте `.env` с `DJANGO_DEBUG=False`, `DB_ENGINE=postgres` и стойкими ключами.
2. Запустите `docker compose up --build -d`.
3. Настройте обратный прокси с SSL-сертификатом Let's Encrypt (`certbot --nginx`) по шаблону в `docker/nginx/nginx.conf`.

## Автор
Федоров И.А., группа ИВТб-3303-05-00, ВятГУ, 2026.
