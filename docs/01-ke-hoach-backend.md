# Kế hoạch backend ứng dụng đặt xe

Cập nhật: 25/12/2026. Trạng thái: bước 0 và 1 đã viết xong, chờ bạn test.

Ứng dụng tương đương Grab về nghiệp vụ đặt xe, nhưng dùng tên, logo, màu sắc, nội dung và giao diện riêng.

## 1. Phạm vi

**Làm trước:** đặt xe máy và ô tô, đi ngay, một điểm đón và một điểm đến.

**Làm sau, vẫn trong phạm vi:** đặt trước, giao hàng, giao đồ ăn (bước 11 đến 13).

| Dịch vụ | Cách tách | Dùng chung |
|---|---|---|
| Đặt trước | Nằm trong module chuyến đi, thêm bộ hẹn giờ | Gần như toàn bộ phần đặt xe |
| Giao hàng | Module riêng, bảng riêng | Đăng nhập, tài xế, vị trí, điều phối, thanh toán |
| Giao đồ ăn | Ứng dụng riêng, CSDL riêng, gọi hệ thống chính qua API | Đăng nhập, điều phối, thanh toán |

Đồ ăn được tách hẳn vì có thêm nhà hàng, thực đơn, giỏ hàng và tải cao vào giờ ăn. Đặt trước không tách vì đến giờ thì nó trở thành một chuyến đi bình thường.

| Vai trò | Được làm gì |
|---|---|
| Khách (`customer`) | Xem giá, đặt và hủy chuyến, theo dõi tài xế, thanh toán, đánh giá |
| Tài xế (`driver`) | Gửi hồ sơ, bật/tắt nhận chuyến, nhận và chạy chuyến, xem thu nhập |
| Hỗ trợ (`support`) | Tra cứu chuyến, xử lý khiếu nại; không sửa giá hoặc số dư |
| Quản trị (`admin`) | Duyệt tài xế, cấu hình giá, khóa tài khoản, xem báo cáo |

Có hai lớp phân quyền: **vai trò** (được gọi API này không) và **quyền sở hữu** (chuyến này có phải của bạn không). Thiếu lớp thứ hai là lỗi bảo mật rất hay gặp: khách A đổi ID trên URL rồi xem được chuyến của khách B.

## 2. Công nghệ

Phiên bản lấy từ npm ngày 24/12/2026.

| Phần | Chọn | Lý do |
|---|---|---|
| Runtime | Node.js 24 | Máy đã có 24.22.0, đủ điều kiện của NestJS 12 |
| Framework | NestJS 12.7, ESM | Bản mới nhất; dự án ESM mặc định dùng Vitest |
| Ngôn ngữ | TypeScript 6 | Bộ công cụ NestJS 12 yêu cầu bản 6, dù npm đã có 7.1 |
| HTTP | Fastify | NestJS hỗ trợ chính thức |
| WebSocket | Socket.IO 4.8 | Có sẵn tự kết nối lại, phòng (room), xác nhận nhận tin |
| CSDL | PostgreSQL 18 | Máy đã có 18.6 và đang chạy |
| Bản đồ trong CSDL | PostGIS | Tìm tài xế gần bằng chỉ mục không gian; **chưa cài**, cần từ nghiệp vụ 3 |
| Truy vấn | Drizzle ORM 0.45 + `pg` | Gần SQL, có kiểu dữ liệu, sinh được migration |
| Kiểm tra đầu vào | Zod 4 | NestJS 12 hỗ trợ trực tiếp, không cần thêm class-validator |
| Tài liệu API | Swagger, chỉ bật khi phát triển | Mở trình duyệt là thử được API |
| Log | Pino | Log JSON, che được dữ liệu nhạy cảm |

**Rủi ro của Drizzle:** bản ổn định trên npm vẫn là 0.45, bản 1.0 còn beta. Ta khóa đúng phiên bản và chỉ gọi Drizzle trong lớp repository để dễ nâng cấp hoặc thay thế.

**Chưa thêm:** Redis, Kafka, microservice, Kubernetes. PostgreSQL đủ để bắt đầu với một máy chủ. Redis cần khi chạy nhiều máy chủ (nghiệp vụ 10), nên phần vị trí, giới hạn tần suất và phát sự kiện được viết sau interface.

## 3. Kiến trúc

Một ứng dụng chia module rõ ràng (modular monolith). Module chỉ gọi nhau qua service công khai, không đọc thẳng bảng của nhau.

```text
backend/
  src/
    main.ts
    app.module.ts
    common/       lỗi, guard, log, cấu hình, idempotency
    database/     schema, migration, transaction
    modules/
      auth/  users/  drivers/  locations/  pricing/
      rides/  dispatch/  payments/  ratings/
      notifications/  promotions/  admin/
  test/           test tích hợp và e2e
docs/
```

### REST hay WebSocket

| Dùng REST | Dùng WebSocket |
|---|---|
| Đăng nhập, hồ sơ, báo giá | Vị trí tài xế |
| Đặt, nhận, hủy, đổi trạng thái chuyến | Mời tài xế nhận chuyến |
| Thanh toán, lịch sử, quản trị | Báo trạng thái chuyến thay đổi, chat |

**Quy tắc:** thao tác làm thay đổi chuyến hoặc tiền luôn đi qua REST và được ghi vào PostgreSQL trước. WebSocket chỉ báo tin. Khi mất mạng rồi kết nối lại, app gọi `GET /v1/rides/active` để lấy trạng thái đúng.

## 4. Đăng nhập, cookie và session

- Mỗi thiết bị có một dòng trong bảng `sessions`, nên xem và đăng xuất được từng thiết bị.
- **Access token:** JWT sống 10 phút.
- **Refresh token:** chuỗi ngẫu nhiên, CSDL chỉ lưu bản băm, đổi mới sau mỗi lần dùng. Nếu token cũ bị dùng lại, hủy cả phiên vì có thể đã bị lộ.
- **Web quản trị:** token nằm trong cookie `HttpOnly`, `Secure`, `SameSite`, kèm chống CSRF.
- **React Native:** gửi access token qua header `Authorization`, lưu refresh token trong Keychain/Keystore. Cookie trên React Native hoạt động không đồng nhất giữa iOS và Android nên không dùng làm cách chính.
- **WebSocket:** xác thực lúc kết nối, ngắt khi phiên bị hủy.
- Mỗi yêu cầu đều đọc phiên và vai trò từ CSDL, nên đăng xuất, khóa tài khoản hay đổi quyền có hiệu lực ngay, không chờ JWT hết hạn. Khi tải lớn sẽ thêm bộ nhớ đệm Redis (bước 10).
- **Thời hạn phiên:** app 30 ngày không dùng thì hết, tối đa 180 ngày. Web quản trị 2 giờ không dùng thì hết, tối đa 12 giờ.
- Tài khoản quản trị chỉ tạo bằng lệnh trên máy chủ, không có API đăng ký.

## 5. Trạng thái chuyến đi

```text
searching -> accepted -> arrived -> in_progress -> completed
    |            |           |
    |            +-----------+--> cancelled
    +--> cancelled
    +--> no_driver
```

Các tình huống khó phải đúng ngay từ đầu:

| Tình huống | Cách xử lý |
|---|---|
| Hai tài xế bấm nhận cùng lúc | Một câu `UPDATE ... WHERE status = 'searching'`; người đến sau nhận lỗi 409 |
| Khách bấm đặt hai lần hoặc mạng gửi lại | Header `Idempotency-Key`, trả lại đúng kết quả cũ |
| Tài xế nhận hai chuyến | Unique index một phần: mỗi tài xế chỉ có một chuyến đang chạy |
| Khách hủy đúng lúc tài xế nhận | Khóa dòng chuyến đi trong transaction, chỉ một bên thắng |
| Ghi CSDL xong nhưng chưa gửi thông báo thì sập | Bảng `outbox`: ghi sự kiện cùng transaction, gửi lại sau |
| Tính sai tiền do số lẻ | Lưu VND bằng số nguyên, không dùng số thực |
| Số dư bị lệch | Sổ cái chỉ thêm, không sửa, không xóa; số dư đối chiếu được |

## 6. Thứ tự nghiệp vụ

Mỗi nghiệp vụ chỉ tính là xong khi: mã chạy được, test tự động đạt, tôi đã tự gọi API thật, tài liệu đã cập nhật, và **bạn đã tự test và xác nhận**. Sau đó mới sang nghiệp vụ tiếp theo.

### 0. Nền tảng (chờ bạn test)
- Tạo dự án, đọc và kiểm tra cấu hình, kết nối CSDL, migration, định dạng lỗi chung, log, Swagger, health check.
- **Bạn test:** gọi `/health/ready` thấy OK; tắt CSDL thì thấy báo lỗi.

### 1. Đăng nhập, session, phân quyền (chờ bạn test)
- Bảng: `users`, `user_roles`, `user_totp`, `sessions`, `refresh_tokens`, `otp_challenges`, `audit_logs`.
- OTP có hạn dùng, giới hạn số lần thử và số lần gửi.
- Phần gửi SMS có hai bản cùng interface: bản giả lập in OTP ra console và bản gọi nhà cung cấp thật. Đổi bằng biến môi trường. Production từ chối khởi động nếu còn dùng bản giả lập.
- Khách cũng đăng nhập được bằng OTP qua email (SMTP, thêm ngày 25/12/2026). Tài khoản quản trị không dùng được cách này.
- **Bạn test:** đăng nhập, làm mới token, dùng lại token cũ bị từ chối, đăng xuất một thiết bị, khách gọi API admin nhận 403.

### 2. Hồ sơ khách, tài xế và xe
- Bảng: `driver_profiles`, `vehicles`, `driver_documents`.
- Thêm số điện thoại hoặc email vào tài khoản, xác nhận bằng OTP. Tài khoản tạo bằng email phải có số điện thoại trước khi đặt xe, để tài xế liên lạc được.
- Tài xế gửi giấy tờ, admin duyệt hoặc từ chối kèm lý do. Ảnh giấy tờ để riêng tư, chỉ xem qua link có hạn.
- **Bạn test:** tài xế chưa duyệt không bật nhận chuyến được; duyệt xong thì bật được.

### 3. Vị trí và tìm tài xế gần
- Bảng: `driver_locations` (mỗi tài xế một dòng mới nhất). Cần PostGIS.
- Loại vị trí quá cũ hoặc nhảy bất thường. Khách chỉ thấy vị trí xe, không thấy tên hay số điện thoại.
- **Bạn test:** chạy script giả lập tài xế di chuyển, gọi API thấy danh sách đổi theo khoảng cách.

### 4. Bản đồ và báo giá
- Bảng: `pricing_rules`, `service_areas`, `quotes`.
- Giá = giá mở cửa + km + phút, có giá tối thiểu và hệ số giờ cao điểm có trần. Server tự tính giá, không tin giá từ app gửi lên. Báo giá có hạn dùng.
- **Bạn test:** đổi quãng đường và loại xe, đối chiếu giá với bảng tính tay.

### 5. Đặt xe và điều phối
- Bảng: `rides`, `ride_offers`, `ride_events`, `outbox`, `idempotency_keys`.
- Mời lần lượt từ tài xế gần nhất, mỗi lời mời có thời hạn, hết hạn thì mời người tiếp theo.
- **Bạn test:** hai tài xế nhận cùng lúc chỉ một người được; không ai nhận thì chuyến chuyển `no_driver`.

### 6. Thực hiện chuyến
- Đến điểm đón, bắt đầu, hoàn thành, hủy có lý do và phí, theo dõi vị trí trực tiếp.
- **Bạn test:** chạy trọn một chuyến bằng hai cửa sổ khách và tài xế; thử bỏ bước thì bị từ chối.

### 7. Thanh toán và ví tài xế
- Bảng: `payments`, `ledger_accounts`, `ledger_entries`, `payouts`.
- Tiền mặt trước, hoa hồng trừ vào ví tài xế, sau đó thêm một cổng thanh toán. Webhook phải kiểm tra chữ ký và xử lý được khi gửi trùng.
- **Bạn test:** hoàn thành chuyến, đối chiếu tiền chuyến, hoa hồng và số dư; gửi trùng webhook không cộng tiền hai lần.

### 8. Đánh giá, lịch sử, thông báo, chat
- Mỗi bên đánh giá một lần mỗi chuyến. Lịch sử phân trang bằng con trỏ. Chat chỉ mở trong thời gian chuyến.
- **Bạn test:** đánh giá lần hai bị từ chối; người ngoài chuyến không đọc được chat.

### 9. Khuyến mãi, an toàn, vận hành
- Mã giảm giá có giới hạn lượt, khiếu nại, nút SOS, báo cáo doanh thu.
- **Bạn test:** nhiều người dùng mã cuối cùng cùng lúc không vượt số lượt.

### 10. Sẵn sàng production
- Dọn định kỳ OTP, phiên và nhật ký cũ.
- Redis khi chạy nhiều máy chủ, test tải, CI/CD, giám sát, sao lưu và **thử khôi phục**, rà soát bảo mật.
- **Bạn test:** chạy hai máy chủ, tắt một máy, chuyến đang chạy không mất.

### 11. Đặt trước
- Khách chọn giờ đón; hệ thống bắt đầu tìm tài xế trước giờ đó và nhắc cả hai bên.
- **Bạn test:** server khởi động lại vẫn không bỏ sót chuyến đã hẹn.

### 12. Giao hàng
- Người gửi, người nhận, loại và cân nặng hàng, ảnh hoặc mã xác nhận khi giao, thu hộ (COD).
- **Bạn test:** giao thất bại thì đơn chuyển sang trả hàng, tiền thu hộ khớp sổ cái.

### 13. Giao đồ ăn
- Nhà hàng, thực đơn, giỏ hàng, nhà hàng xác nhận, tài xế lấy và giao. Thêm vai trò nhà hàng.
- Lập kế hoạch chi tiết riêng trước khi làm.

## 7. Kiểm thử

- **Unit test:** công thức giá, chuyển trạng thái, quyền.
- **Tích hợp:** chạy với PostgreSQL thật vì transaction và khóa dòng không giả lập đúng được.
- **E2E:** gọi REST và WebSocket như app thật.
- **Đồng thời:** nhận chuyến, dùng mã giảm giá, webhook trùng.
- **Tải:** đặt mục tiêu bằng số liệu đo được ở nghiệp vụ 10, không hứa trước.

## 8. Pháp lý cần luật sư xác nhận trước khi kinh doanh

- **Dữ liệu cá nhân:** Luật 91/2025/QH15 có hiệu lực từ 01/01/2026, kèm [Nghị định 356/2025/NĐ-CP](https://luatvietnam.vn/dan-su/nghi-dinh-356-2025-nd-cp-quy-dinh-chi-tiet-luat-bao-ve-du-lieu-ca-nhan-422896-d1.html). Tôi chưa xác nhận được vị trí có thuộc nhóm nhạy cảm không, nên thiết kế sẽ bảo vệ ở mức nhạy cảm.
- **Vận tải:** Nghị định 158/2024/NĐ-CP, được sửa bởi [Nghị định 218/2026/NĐ-CP](https://luatvietnam.vn/giao-thong/nghi-dinh-218-2026-nd-cp-sua-doi-nghi-dinh-158-2024-ve-van-tai-duong-bo-438376-d1.html). Cần xác định app thuộc loại hình nào và phải lưu, chia sẻ dữ liệu gì.
- **Ví:** giữ tiền của khách có thể cần giấy phép, nên phiên bản đầu không có ví nạp tiền cho khách.

## 9. Quyết định

| # | Câu hỏi | Đề xuất | Cần chốt trước |
|---|---|---|---|
| 1 | Phạm vi | **Đã chốt:** đặt xe đi ngay trước; đặt trước, giao hàng, đồ ăn làm sau và có thể tách riêng | Xong |
| 2 | Cách đăng nhập | **Đã chốt:** khách, tài xế dùng số điện thoại + OTP; quản trị dùng email + mật khẩu + mã 2 lớp | Xong |
| 2b | Nhà cung cấp SMS | Đã viết sẵn eSMS.vn, đang dùng bản giả lập. Đổi nhà cung cấp chỉ cần thêm một file | Trước khi chạy thật |
| 2c | Dịch vụ gửi email | Dùng SMTP nên chọn dịch vụ nào cũng được; đang dùng bản giả lập | Trước khi chạy thật |
| 3 | Cài PostGIS | Bộ cài PostGIS 3.6 cho PostgreSQL 18 | Nghiệp vụ 3 |
| 4 | Nhà cung cấp bản đồ | So sánh giá Goong và Google khi đến bước này | Nghiệp vụ 4 |
| 5 | Cổng thanh toán | Tiền mặt trước, sau đó chọn VNPAY, MoMo hoặc ZaloPay | Nghiệp vụ 7 |

## Nguồn kỹ thuật

- [Hướng dẫn chuyển sang NestJS 12](https://docs.nestjs.com/migration-guide)
- [PostGIS cho Windows](https://postgis.net/documentation/getting_started/install_windows/released_versions/)
- [Redis trên Windows](https://redis.io/docs/latest/operate/oss_and_stack/install/archive/install-redis/install-redis-on-windows/)
