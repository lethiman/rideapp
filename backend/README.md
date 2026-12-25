# Backend đặt xe

NestJS 12, PostgreSQL 18. Cách cài và tự test: [docs/03-huong-dan-api.md](../docs/03-huong-dan-api.md).

| Lệnh | Công dụng |
|---|---|
| `npm run start:dev` | Chạy khi phát triển, tự khởi động lại khi sửa mã |
| `npm run db:generate -- --name ten` | Sinh migration từ thay đổi trong schema |
| `npm run db:migrate` | Chạy migration |
| `npm run secrets:generate` | Thêm khóa bí mật còn thiếu vào `.env` |
| `npm run admin:create -- email` | Tạo tài khoản quản trị |
| `npm test` | Unit test |
| `npm run test:e2e` | Test với PostgreSQL thật (cần `TEST_DATABASE_URL`) |
| `npm run lint` | Kiểm tra mã |
| `npm run typecheck` | Kiểm tra kiểu dữ liệu |
