-- Tạo tài khoản và CSDL cho dự án. Chạy bằng tài khoản postgres.
-- Chạy lại nhiều lần được: phần đã có thì giữ nguyên, chỉ đặt lại mật khẩu.
-- psql sẽ hỏi mật khẩu mới cho ride_app; mật khẩu không nằm trong file này.
\encoding UTF8
\set ON_ERROR_STOP on
SELECT 'CREATE ROLE ride_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE'
WHERE NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'ride_app') \gexec
\password ride_app
SELECT format('CREATE DATABASE %I OWNER ride_app', name)
FROM unnest(ARRAY['ride_app', 'ride_app_test']) AS name
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = name) \gexec
REVOKE CONNECT ON DATABASE ride_app, ride_app_test FROM PUBLIC;
\echo 'Xong: ride_app và ride_app_test đã sẵn sàng.'
