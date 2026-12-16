-- ============================================================================
-- FastTrack — PostgreSQL 15+ DDL Schema
-- Соответствует физической модели данных IDEF1X (Лабораторная работа № 3, рис. 8)
-- ============================================================================

CREATE TABLE IF NOT EXISTS roles (
    id          BIGSERIAL PRIMARY KEY,
    name        VARCHAR(30) NOT NULL UNIQUE,
    description TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS users (
    id            BIGSERIAL PRIMARY KEY,
    role_id       BIGINT NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
    email         VARCHAR(254) NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    full_name     VARCHAR(150) NOT NULL DEFAULT '',
    phone         VARCHAR(20) NOT NULL DEFAULT '',
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS couriers (
    user_id          BIGINT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    rating           NUMERIC(3, 2) NOT NULL DEFAULT 5.00 CHECK (rating >= 0 AND rating <= 5),
    is_available     BOOLEAN NOT NULL DEFAULT TRUE,
    completed_orders INTEGER NOT NULL DEFAULT 0 CHECK (completed_orders >= 0)
);

CREATE TABLE IF NOT EXISTS tariffs (
    id           BIGSERIAL PRIMARY KEY,
    name         VARCHAR(80) NOT NULL,
    base_price   NUMERIC(10, 2) NOT NULL CHECK (base_price >= 0),
    price_per_km NUMERIC(10, 2) NOT NULL CHECK (price_per_km >= 0),
    price_per_kg NUMERIC(10, 2) NOT NULL CHECK (price_per_kg >= 0),
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    valid_from   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS addresses (
    id           BIGSERIAL PRIMARY KEY,
    address_text TEXT NOT NULL,
    latitude     DOUBLE PRECISION NULL,
    longitude    DOUBLE PRECISION NULL
);

CREATE TABLE IF NOT EXISTS orders (
    id                  BIGSERIAL PRIMARY KEY,
    client_id           BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
    courier_id          BIGINT NULL REFERENCES couriers(user_id) ON DELETE SET NULL,
    tariff_id           BIGINT NOT NULL REFERENCES tariffs(id) ON DELETE RESTRICT,
    pickup_address_id   BIGINT NOT NULL REFERENCES addresses(id) ON DELETE RESTRICT,
    delivery_address_id BIGINT NOT NULL REFERENCES addresses(id) ON DELETE RESTRICT,
    track_number        VARCHAR(32) NOT NULL UNIQUE,
    sender_contact      VARCHAR(150) NOT NULL,
    recipient_contact   VARCHAR(150) NOT NULL,
    weight_kg           NUMERIC(6, 2) NOT NULL CHECK (weight_kg > 0),
    distance_km         NUMERIC(6, 2) NOT NULL CHECK (distance_km >= 0),
    total_cost          NUMERIC(10, 2) NOT NULL CHECK (total_cost >= 0),
    status              VARCHAR(30) NOT NULL DEFAULT 'CREATED',
    desired_delivery_at TIMESTAMPTZ NULL,
    created_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    idempotency_key     VARCHAR(64) NULL UNIQUE
);

CREATE TABLE IF NOT EXISTS status_history (
    id         BIGSERIAL PRIMARY KEY,
    order_id   BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    changed_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
    status     VARCHAR(30) NOT NULL,
    comment    TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS payments (
    id          BIGSERIAL PRIMARY KEY,
    order_id    BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    provider    VARCHAR(30) NOT NULL,
    external_id VARCHAR(128) NOT NULL UNIQUE,
    amount      NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
    status      VARCHAR(20) NOT NULL,
    paid_at     TIMESTAMPTZ NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS notifications (
    id        BIGSERIAL PRIMARY KEY,
    order_id  BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    channel   VARCHAR(16) NOT NULL,
    recipient VARCHAR(254) NOT NULL,
    status    VARCHAR(20) NOT NULL,
    sent_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS reviews (
    id         BIGSERIAL PRIMARY KEY,
    order_id   BIGINT NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
    courier_id BIGINT NOT NULL REFERENCES couriers(user_id) ON DELETE CASCADE,
    rating     SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment    TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
    id          BIGSERIAL PRIMARY KEY,
    actor_id    BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
    action      VARCHAR(64) NOT NULL,
    entity_type VARCHAR(50) NOT NULL,
    entity_id   BIGINT NULL,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Индексы для ускорения выборок
CREATE INDEX IF NOT EXISTS idx_users_role_id ON users(role_id);
CREATE INDEX IF NOT EXISTS idx_orders_client_id ON orders(client_id);
CREATE INDEX IF NOT EXISTS idx_orders_courier_id ON orders(courier_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_status_history_order_id ON status_history(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_notifications_order_id ON notifications(order_id);
CREATE INDEX IF NOT EXISTS idx_reviews_courier_id ON reviews(courier_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON audit_logs(actor_id);

-- Базовые справочные записи (роли и начальный тариф)
INSERT INTO roles (name, description) VALUES
    ('CLIENT', 'Клиент службы доставки'),
    ('COURIER', 'Курьер-исполнитель'),
    ('ADMIN', 'Администратор системы')
ON CONFLICT (name) DO NOTHING;

INSERT INTO tariffs (name, base_price, price_per_km, price_per_kg, is_active)
SELECT 'Стандарт', 150.00, 50.00, 20.00, TRUE
WHERE NOT EXISTS (SELECT 1 FROM tariffs WHERE is_active = TRUE);
