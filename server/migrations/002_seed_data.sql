-- Seed reference data for FastTrack
INSERT INTO roles (name, description) VALUES
    ('CLIENT', 'Клиент службы доставки'),
    ('COURIER', 'Курьер-исполнитель'),
    ('ADMIN', 'Администратор системы')
ON CONFLICT (name) DO NOTHING;

INSERT INTO tariffs (name, base_price, price_per_km, price_per_kg, is_active)
SELECT 'Стандарт', 150.00, 50.00, 20.00, TRUE
WHERE NOT EXISTS (SELECT 1 FROM tariffs WHERE is_active = TRUE);
