-- FastTrack PostgreSQL 18 Initialization Script
-- Таблицы создаются миграциями Django при первом запуске контейнера server.
SET timezone = 'UTC';
CREATE EXTENSION IF NOT EXISTS pg_trgm;
