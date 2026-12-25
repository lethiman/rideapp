# Roadmap tự học backend

Học theo đúng thứ tự nghiệp vụ trong [kế hoạch](01-ke-hoach-backend.md). Phần bài học chi tiết, có dẫn tới mã thật, được viết khi nghiệp vụ đó hoàn thành.

| Nghiệp vụ | Cần học | Tự trả lời được | Trạng thái |
|---|---|---|---|
| Phân tích | Vai trò, trạng thái, REST và WebSocket | Vì sao nhận chuyến đi qua REST? | Bài 1 bên dưới |
| 0. Nền tảng | Module, dependency injection, migration | Vì sao không sửa migration đã chạy? | Bài 2 bên dưới |
| 1. Đăng nhập | Băm, JWT, cookie, CSRF, guard | Vì sao đổi refresh token mỗi lần dùng? | Bài 3 bên dưới |
| 2. Hồ sơ | Quan hệ bảng, quyền sở hữu | 401, 403 và 404 khác nhau ở đâu? | Chưa làm |
| 3. Vị trí | PostGIS, chỉ mục GiST, WebSocket | Vì sao không tính khoảng cách với mọi tài xế? | Chưa làm |
| 4. Báo giá | Số nguyên cho tiền, gọi dịch vụ ngoài | Vì sao server phải tự tính giá? | Chưa làm |
| 5. Điều phối | Transaction, khóa dòng, idempotency, outbox | Hai người nhận cùng lúc thì sao? | Chưa làm |
| 6. Chuyến đi | Máy trạng thái, sự kiện | Vì sao không cho nhảy trạng thái? | Chưa làm |
| 7. Thanh toán | Sổ cái, chữ ký webhook | Vì sao không sửa thẳng số dư? | Chưa làm |
| 8. Đánh giá, chat | Phân trang con trỏ, push | Vì sao `OFFSET` chậm dần? | Chưa làm |
| 9. Vận hành | Giới hạn lượt, nhật ký thao tác | Làm sao không phát quá số mã? | Chưa làm |
| 10. Production | Redis, đo tải, giám sát, sao lưu | Vì sao phải thử khôi phục? | Chưa làm |
| 11. Đặt trước | Công việc hẹn giờ | Server tắt đúng giờ hẹn thì sao? | Chưa làm |
| 12. Giao hàng | Dùng lại module | Phần nào dùng chung được với đặt xe? | Chưa làm |
| 13. Đồ ăn | Tách dịch vụ | Khi nào nên tách, khi nào không? | Chưa làm |

## Kiến thức nên có trước

1. TypeScript: kiểu dữ liệu, `async/await`, class, decorator.
2. HTTP: method, header, mã trạng thái, cookie.
3. SQL: `SELECT`, `JOIN`, `INSERT`, `UPDATE`, khóa chính, khóa ngoại.

## Bài 1: Đọc một nghiệp vụ trước khi viết mã

Với mỗi nghiệp vụ, trả lời năm câu theo thứ tự:

1. **Ai** được làm?
2. **Điều kiện** trước đó là gì?
3. **Dữ liệu** nào thay đổi?
4. **Ai cần biết** sau khi thay đổi?
5. **Điều gì sai** nếu hai người làm cùng lúc, hoặc mạng gửi lại yêu cầu?

Ví dụ "tài xế nhận chuyến":

1. Tài xế đã duyệt, đang bật nhận chuyến và có lời mời cho chuyến này.
2. Chuyến đang ở `searching`, lời mời còn hạn, tài xế không có chuyến khác.
3. Chuyến thành `accepted` và gắn tài xế.
4. Khách biết đã có tài xế; tài xế khác biết lời mời đã đóng.
5. Hai người cùng nhận thì chỉ một người được.

Cách làm sai:

```sql
SELECT status FROM rides WHERE id = $1;
-- Lúc này tài xế khác cũng đọc thấy 'searching'
UPDATE rides SET status = 'accepted', driver_id = $2 WHERE id = $1;
```

Cách làm đúng, kiểm tra và cập nhật trong cùng một câu:

```sql
UPDATE rides
SET status = 'accepted', driver_id = $2
WHERE id = $1 AND status = 'searching'
RETURNING id;
```

Nếu không có dòng nào trả về, người khác đã nhận trước và API trả lỗi 409.

**Bài tập:** trả lời năm câu trên cho "khách hủy chuyến". Gợi ý: hủy khi đang tìm tài xế có khác hủy khi tài xế đã đến không?

## Bài 2: Nền tảng NestJS

Mở mã theo thứ tự này:

1. [main.ts](../backend/src/main.ts): đọc cấu hình, tạo ứng dụng, mở cổng.
2. [env.ts](../backend/src/config/env.ts): kiểm tra biến môi trường. Thiếu hoặc sai thì dừng ngay lúc khởi động, thay vì lỗi khi khách đang dùng.
3. [create-app.ts](../backend/src/create-app.ts): bảo mật header, CORS, lỗi chung, Swagger. Test cũng dùng hàm này nên kiểm tra đúng cấu hình thật.
4. [app.module.ts](../backend/src/app.module.ts): ghép các module.
5. [database.module.ts](../backend/src/database/database.module.ts): nhóm kết nối (pool) tới PostgreSQL.
6. [health.controller.ts](../backend/src/health/health.controller.ts): API đầu tiên.
7. [all-exceptions.filter.ts](../backend/src/common/all-exceptions.filter.ts): mọi lỗi trả về cùng một mẫu.

### Dependency injection

`HealthController` không tự tạo kết nối CSDL. Nó khai báo cần `PG_POOL`, NestJS đưa vào:

```ts
constructor(@Inject(PG_POOL) private readonly pool: Pool) {}
```

Nhờ vậy cả ứng dụng dùng chung một pool, và test có thể đưa vào cấu hình khác.

### Vì sao có hai API health?

- `live`: tiến trình còn sống không. Hỏng thì khởi động lại ứng dụng.
- `ready`: phục vụ được không. Hỏng thì tạm ngừng gửi khách vào máy này.

Nếu gộp làm một, CSDL mất kết nối vài giây sẽ khiến mọi máy chủ bị khởi động lại vô ích.

### Migration

Migration là các file SQL đánh số trong [backend/drizzle](../backend/drizzle/), chạy lần lượt và chỉ một lần trên mỗi CSDL. Sửa file đã chạy thì máy cũ giữ cấu trúc cũ, máy mới có cấu trúc khác. Muốn thay đổi, luôn tạo migration mới.

### Bài tập

1. Đổi `PORT` thành `abc` trong `.env` rồi chạy. Thông báo lỗi nói gì?
2. Thêm `GET /health/version` trả về phiên bản, rồi viết test cho nó trong [foundation.e2e-spec.ts](../backend/test/foundation.e2e-spec.ts).
3. Vì sao lỗi 500 không trả nội dung lỗi thật cho người dùng? Dùng `requestId` để tìm lỗi đó trong log.

## Bài 3: Đăng nhập và phân quyền

Hai câu hỏi khác nhau: **xác thực** là "bạn là ai" (sai thì 401), **phân quyền** là "bạn được làm gì" (sai thì 403).

### Đường đi của một yêu cầu

1. [auth.module.ts](../backend/src/modules/auth/auth.module.ts): giới hạn tần suất chạy trước, xác thực chạy sau.
2. [auth.guard.ts](../backend/src/modules/auth/auth.guard.ts): đọc token, tìm phiên, kiểm tra vai trò. Mặc định API nào cũng cần đăng nhập, muốn mở phải ghi `@Public()`. Quên ghi thì API bị khóa, an toàn hơn là quên khóa.
3. [users.controller.ts](../backend/src/modules/users/users.controller.ts): `@Roles('admin')` chỉ cho quản trị gọi.

### OTP: mã 6 số chỉ có một triệu khả năng

Đọc [otp.service.ts](../backend/src/modules/auth/otp.service.ts). Kẻ tấn công có thể thử lần lượt, nên cần: hết hạn sau 5 phút, tối đa 5 lần thử, tối đa 5 tin mỗi giờ. Số lần thử được tăng **trước** khi so mã; nếu so trước rồi mới tăng, gửi 1000 yêu cầu cùng lúc sẽ vượt được giới hạn.

### Một luồng OTP, nhiều kênh gửi

SMS và email dùng chung mọi giới hạn trong `otp.service.ts`, chỉ khác lớp gửi: [sms-sender.ts](../backend/src/modules/sms/sms-sender.ts) và [email-sender.ts](../backend/src/modules/email/email-sender.ts). Phần nghiệp vụ chỉ biết interface, nên đổi nhà cung cấp không phải sửa nghiệp vụ.

Thêm một cách đăng nhập là thêm một cửa vào. Nếu email OTP mở được tài khoản quản trị, mật khẩu và mã 2 lớp thành vô nghĩa. Vì vậy `isStaff` chặn ở cả lúc gửi lẫn lúc xác nhận.

### Hai loại token

| | Access token | Refresh token |
|---|---|---|
| Dùng để | Gọi API | Xin access token mới |
| Sống | 10 phút | Theo phiên |
| Gửi đi | Mỗi yêu cầu | Chỉ khi làm mới |

Refresh token đổi sau mỗi lần dùng. Nếu kẻ trộm và chủ máy cùng giữ một token, người dùng sau sẽ đưa ra token cũ. Server thấy vậy thì hủy cả phiên, xem `refresh` trong [sessions.service.ts](../backend/src/modules/auth/sessions.service.ts). Có 10 giây châm chước vì app có thể gửi trùng khi mạng yếu.

### Băm và mã hóa

- **Băm** không đảo ngược được: mật khẩu ([password.ts](../backend/src/modules/auth/password.ts)), OTP, refresh token. Lộ CSDL cũng không đăng nhập được bằng dữ liệu đó.
- **Mã hóa** giải ngược được bằng khóa: khóa 2 lớp ([secret-box.ts](../backend/src/modules/auth/secret-box.ts)), vì server cần khóa gốc để tính mã.

### Cookie và CSRF

Trình duyệt tự gửi cookie, nên trang lạ có thể khiến trình duyệt của quản trị viên gửi yêu cầu thay họ. Đó là CSRF. [cookies.ts](../backend/src/modules/auth/cookies.ts) chống bằng `SameSite=Strict` và kiểm tra `Origin`. `HttpOnly` ngăn JavaScript đọc cookie. App di động gửi token bằng header, không tự động, nên không bị CSRF.

### Bài tập

1. Xóa `@Roles('admin', 'support')` ở API danh sách người dùng rồi chạy `npm run test:e2e`. Test nào hỏng? Nhớ khôi phục lại.
2. Vì sao sai email và sai mật khẩu trả cùng một lỗi?
3. Vì sao khóa tài khoản và hủy phiên nằm trong cùng một transaction?

## Tài liệu chính thức

- [NestJS](https://docs.nestjs.com)
- [PostgreSQL](https://www.postgresql.org/docs/18/)
- [PostGIS](https://postgis.net/documentation/)
- [Drizzle ORM](https://orm.drizzle.team/docs/overview)
- [Socket.IO](https://socket.io/docs/v4/)
- [OWASP API Security](https://owasp.org/www-project-api-security/)
