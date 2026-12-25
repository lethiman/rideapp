# Hướng dẫn sử dụng API

**Đang chạy được:** các API của bước 0 và 1. Các dòng khác là dự kiến.

Địa chỉ khi phát triển: `http://localhost:3000`. Trang thử API: `http://localhost:3000/docs`.

## Bước 0: cài đặt và tự test

Thư viện đã được cài sẵn. Mở PowerShell và chạy từng lệnh.

**1. Vào thư mục backend**

```powershell
cd D:\long-tool-dev\react-native\backend
```

**2. Tạo CSDL (chỉ làm một lần)**

```powershell
& "C:\Program Files\PostgreSQL\18\bin\psql.exe" -h 127.0.0.1 -U postgres -f scripts\create-database.sql
```

Lệnh này chạy lại được: phần đã có thì giữ nguyên, chỉ đặt lại mật khẩu `ride_app`. Lệnh hỏi mật khẩu `postgres` bạn đặt lúc cài PostgreSQL, sau đó hỏi hai lần mật khẩu mới cho tài khoản `ride_app`. Khi gõ, mật khẩu không hiện ra. Nên dùng chữ và số để khỏi phải mã hóa trong URL.

**3. Tạo file cấu hình** (bỏ qua nếu đã có `.env`, vì lệnh này ghi đè file cũ)

```powershell
Copy-Item .env.example .env
```

Mở file `.env` (không phải `.env.example`, vì file mẫu sẽ được đưa lên git), thay cả hai chỗ `MAT_KHAU` bằng mật khẩu `ride_app`. Không gửi file này cho ai, kể cả mình.

**4. Tạo cấu trúc CSDL**

```powershell
npm run db:migrate
```

Kết quả đúng: `Migration đã chạy xong.`

**5. Chạy server**

```powershell
npm run start:dev
```

**6. Kiểm tra**

| Mở trên trình duyệt | Kết quả đúng |
|---|---|
| http://localhost:3000/health/live | `{"status":"ok"}` |
| http://localhost:3000/health/ready | `{"status":"ok","database":"ok"}` |
| http://localhost:3000/khong-co | Lỗi `NOT_FOUND` kèm `requestId` |
| http://localhost:3000/docs | Trang Swagger có nhóm Health |

**7. Thử khi mất CSDL.** Dừng server bằng Ctrl+C, rồi chạy với địa chỉ CSDL sai:

```powershell
$env:DATABASE_URL='postgresql://x:x@127.0.0.1:1/x'
```

```powershell
npm run start:dev
```

`/health/live` vẫn OK, còn `/health/ready` trả lỗi 503 `DATABASE_UNAVAILABLE`. Xong thì bấm Ctrl+C và bỏ địa chỉ sai:

```powershell
Remove-Item Env:DATABASE_URL
```

**8. Chạy test tự động**

```powershell
npm test
```

```powershell
npm run test:e2e
```

Kết quả đúng: mọi test đều đạt (hiện là 31 và 39 test).

| Lỗi thường gặp | Cách xử lý |
|---|---|
| `running scripts is disabled` | Dùng `npm.cmd` thay cho `npm` |
| `password authentication failed` | Mật khẩu trong `.env` chưa đúng |
| `EADDRINUSE` | Cổng 3000 đang bận, đổi `PORT` trong `.env` |

## Bước 1: đăng nhập, session, phân quyền

Làm trong thư mục `backend`, sau khi xong bước 0. Dừng server bằng Ctrl+C trước.

**1. Tạo khóa bí mật** (tự thêm vào `.env`, không hiện ra màn hình)

```powershell
npm run secrets:generate
```

**2. Cập nhật cấu trúc CSDL**

```powershell
npm run db:migrate
```

**3. Tạo tài khoản quản trị.** Đổi email thành email của bạn. Lệnh hỏi mật khẩu hai lần (ít nhất 12 ký tự), rồi hiện khóa để nhập vào Google Authenticator.

```powershell
npm run admin:create -- admin@example.com
```

**4. Chạy server**

```powershell
npm run start:dev
```

**5. Mở http://localhost:3000/docs** và thử lần lượt. Với mỗi API, bấm **Try it out**, điền dữ liệu, bấm **Execute**.

| # | Làm | Kết quả đúng |
|---|---|---|
| a | `POST /v1/auth/otp/request` với `{"phone":"0901234567"}` | Có `challengeId`. Cửa sổ chạy server hiện dòng `OTP của +84901234567 là ...` |
| b | Gọi lại (a) ngay | Lỗi 429 `OTP_RESEND_TOO_SOON` |
| c | `POST /v1/auth/otp/verify` với `challengeId` và mã sai | Lỗi 401 `INVALID_OTP` |
| d | Gọi lại (c) với mã đúng | Có `accessToken` và `refreshToken`, `isNewUser` là `true` |
| e | Bấm **Authorize** ở đầu trang, dán `accessToken`, rồi gọi `GET /v1/me` | Thấy số điện thoại và vai trò `customer` |
| f | `GET /v1/admin/users` | Lỗi 403 `FORBIDDEN` |
| g | `POST /v1/auth/refresh` với `{"refreshToken":"..."}` | Có cặp token mới |
| h | Đợi hơn 10 giây, gọi lại (g) với token **cũ** | Lỗi 401, và `GET /v1/me` cũng thành 401 vì cả phiên đã bị hủy |

**Thử OTP qua email:** gọi `POST /v1/auth/otp/email/request` với `{"email":"khach@example.com"}`, lấy mã ở cửa sổ chạy server, rồi xác nhận bằng `POST /v1/auth/otp/verify` như (d). Đăng nhập bằng email và bằng số điện thoại hiện là hai tài khoản riêng; bước 2 sẽ có chức năng gộp thông tin liên lạc.

**6. Thử quyền quản trị.** Bấm **Authorize**, chọn **Logout** để bỏ token của khách, vì token trong header được ưu tiên hơn cookie.

| # | Làm | Kết quả đúng |
|---|---|---|
| i | `POST /v1/auth/admin/login` với email, mật khẩu và mã 6 số trong Google Authenticator | Có `sessionExpiresAt`, không thấy token vì token nằm trong cookie |
| j | `GET /v1/admin/users` | Thấy danh sách người dùng |
| k | `POST /v1/admin/users/{id}/block` với ID của khách và `{"reason":"Thử khóa"}` | `status` thành `blocked` |
| l | Khách xin OTP rồi xác nhận lại | Lỗi 403 `ACCOUNT_BLOCKED` |
| m | `POST /v1/admin/users/{id}/unblock` | `status` thành `active` |

**7. Chạy test tự động.** Test chỉ dùng CSDL `ride_app_test` và xóa dữ liệu trong đó, không đụng tới `ride_app`.

```powershell
npm test
```

```powershell
npm run test:e2e
```

| Giới hạn | Mức |
|---|---|
| Xin OTP | 1 lần mỗi 60 giây, 5 lần mỗi giờ cho một số hoặc một email |
| Nhập OTP | 5 lần mỗi mã, mã sống 5 phút |
| Quản trị nhập sai | 5 lần trong 15 phút từ một IP |
| Mọi API | 300 lần mỗi phút từ một IP |

**Mất điện thoại chứa mã 2 lớp:** chạy lại lệnh tạo quản trị, thêm `--reset`. Mật khẩu và khóa cũ hết hiệu lực, mọi phiên bị đăng xuất.

**Gửi email thật:** mở `.env`, điền các dòng đang để trống rồi khởi động lại server.

| Dòng | Giá trị |
|---|---|
| `EMAIL_PROVIDER` | Đổi `console` thành `smtp`. Dùng `off` để tắt OTP qua email |
| `SMTP_HOST` | Ví dụ `smtp.gmail.com` |
| `SMTP_PORT` | `465`, hoặc `587` tùy dịch vụ |
| `SMTP_USER` | Tài khoản gửi mail |
| `SMTP_PASSWORD` | Khóa SMTP. Với Gmail là "Mật khẩu ứng dụng", không phải mật khẩu Gmail |
| `EMAIL_FROM` | Người gửi, đặt trong dấu ngoặc kép, ví dụ `"Đặt xe <ban@gmail.com>"` |

**Khi có tài khoản eSMS.vn:** điền `ESMS_API_KEY`, `ESMS_SECRET_KEY`, `ESMS_BRANDNAME` trong `.env` và đổi `SMS_PROVIDER=esms`. Giữ `ESMS_SANDBOX=true` để thử mà không tốn phí, rồi đổi thành `false` để gửi thật. Tên thương hiệu và mẫu tin phải đăng ký trước với eSMS.

## Quy ước

- API công khai bắt đầu bằng `/v1`.
- Cần đăng nhập: `Authorization: Bearer <access_token>`.
- Đặt xe và thanh toán cần thêm `Idempotency-Key: <uuid>`.
- Tiền là số nguyên VND. Thời gian theo chuẩn ISO 8601, múi giờ UTC.

| Mã | Ý nghĩa |
|---|---|
| 400 | Dữ liệu gửi lên sai |
| 401 | Chưa đăng nhập hoặc token hết hạn |
| 403 | Không có quyền |
| 404 | Không tìm thấy, hoặc không phải của bạn |
| 409 | Trạng thái đã thay đổi, ví dụ người khác đã nhận chuyến |
| 429 | Gọi quá nhiều |

## REST

NV 0 và 1 đã chạy. NV 2 trở đi chưa làm.

| NV | Method | URL | Quyền | Công dụng |
|---|---|---|---|---|
| 0 | GET | `/health/live` | Công khai | Ứng dụng còn chạy không |
| 0 | GET | `/health/ready` | Nội bộ | CSDL đã sẵn sàng chưa |
| 1 | POST | `/v1/auth/otp/request` | Công khai | Gửi OTP |
| 1 | POST | `/v1/auth/otp/email/request` | Công khai | Gửi OTP qua email |
| 1 | POST | `/v1/auth/otp/verify` | Công khai | Xác nhận OTP, đăng nhập |
| 1 | POST | `/v1/auth/admin/login` | Công khai | Quản trị đăng nhập |
| 1 | POST | `/v1/auth/refresh` | Refresh token | Lấy token mới |
| 1 | POST | `/v1/auth/logout` | Đã đăng nhập | Đăng xuất thiết bị này |
| 1 | POST | `/v1/auth/logout-all` | Đã đăng nhập | Đăng xuất mọi thiết bị |
| 1 | GET | `/v1/auth/sessions` | Đã đăng nhập | Danh sách thiết bị |
| 1 | DELETE | `/v1/auth/sessions/:id` | Đã đăng nhập | Đăng xuất một thiết bị |
| 1 | GET | `/v1/me` | Đã đăng nhập | Xem hồ sơ của mình |
| 1 | GET | `/v1/admin/users` | Admin, hỗ trợ | Lấy danh sách người dùng, lọc theo số điện thoại |
| 1 | POST | `/v1/admin/users/:id/block` | Admin | Khóa tài khoản kèm lý do |
| 1 | POST | `/v1/admin/users/:id/unblock` | Admin | Mở khóa tài khoản |
| 2 | PATCH | `/v1/me` | Đã đăng nhập | Sửa hồ sơ của mình |
| 2 | POST | `/v1/driver/application` | Đã đăng nhập | Gửi hồ sơ tài xế |
| 2 | GET | `/v1/admin/drivers` | Admin, hỗ trợ | Lấy danh sách tài xế |
| 2 | POST | `/v1/admin/drivers/:id/approve` | Admin | Duyệt tài xế |
| 2 | POST | `/v1/admin/drivers/:id/reject` | Admin | Từ chối kèm lý do |
| 3 | PUT | `/v1/driver/availability` | Tài xế | Bật hoặc tắt nhận chuyến |
| 3 | GET | `/v1/drivers/nearby` | Khách | Lấy xe đang rảnh gần đây |
| 4 | POST | `/v1/quotes` | Khách | Báo giá các loại xe |
| 4 | PUT | `/v1/admin/pricing-rules/:id` | Admin | Sửa bảng giá |
| 5 | POST | `/v1/rides` | Khách | Đặt xe từ báo giá |
| 5 | GET | `/v1/rides/active` | Khách, tài xế | Chuyến đang chạy |
| 5 | POST | `/v1/ride-offers/:id/accept` | Tài xế | Nhận chuyến |
| 5 | POST | `/v1/ride-offers/:id/decline` | Tài xế | Từ chối lời mời |
| 6 | POST | `/v1/rides/:id/arrive` | Tài xế của chuyến | Đã đến điểm đón |
| 6 | POST | `/v1/rides/:id/start` | Tài xế của chuyến | Bắt đầu chuyến |
| 6 | POST | `/v1/rides/:id/complete` | Tài xế của chuyến | Hoàn thành |
| 6 | POST | `/v1/rides/:id/cancel` | Người trong chuyến | Hủy chuyến |
| 7 | GET | `/v1/rides/:id/payment` | Người trong chuyến | Trạng thái thanh toán |
| 7 | GET | `/v1/driver/wallet` | Tài xế | Số dư và giao dịch |
| 7 | POST | `/v1/webhooks/payments/:provider` | Chữ ký hợp lệ | Nhận kết quả từ cổng thanh toán |
| 8 | GET | `/v1/rides` | Khách, tài xế | Lịch sử chuyến |
| 8 | POST | `/v1/rides/:id/rating` | Người trong chuyến | Đánh giá |
| 9 | POST | `/v1/promotions/validate` | Khách | Kiểm tra mã giảm giá |
| 9 | POST | `/v1/rides/:id/sos` | Người trong chuyến | Báo khẩn cấp |
| 9 | GET | `/v1/admin/reports/revenue` | Admin | Báo cáo doanh thu |

## WebSocket (tất cả: chưa làm)

| NV | Sự kiện | Chiều | Công dụng |
|---|---|---|---|
| 3 | `driver.location.update` | Tài xế gửi lên | Cập nhật vị trí |
| 5 | `ride.offer.created` | Server gửi tài xế | Có lời mời mới |
| 5 | `ride.offer.closed` | Server gửi tài xế | Lời mời hết hạn hoặc đã đóng |
| 5 | `ride.status.changed` | Server gửi hai bên | Trạng thái chuyến thay đổi |
| 6 | `ride.driver.location` | Server gửi khách | Vị trí tài xế của chuyến |
| 8 | `chat.message.send` | Người trong chuyến gửi lên | Gửi tin nhắn |
| 8 | `chat.message.created` | Server gửi hai bên | Có tin nhắn mới |
