# SOA Express API — Hệ thống bán hàng theo kiến trúc SOA (Bài 1 → Bài 6)

Hệ thống bán hàng được xây dựng theo kiến trúc hướng dịch vụ (SOA): mỗi nghiệp vụ là một dịch vụ Express chạy độc lập, có cơ sở dữ liệu riêng (file JSON), giao tiếp với nhau qua REST/JSON và xác thực tập trung bằng JWT.

Bài thực hành 6 bổ sung **quy trình mua hàng end-to-end** kết nối 4 dịch vụ, **giao diện client web** thân thiện và các công cụ **kiểm thử** (script tự động + Postman collection + mini API explorer trên trình duyệt).

## 1. Kiến trúc hệ thống

| Dịch vụ | Cổng | File khởi chạy | Dữ liệu riêng | Nhiệm vụ |
|---|---|---|---|---|
| Auth Service | 5000 | `server.js` | (tài khoản demo trong bộ nhớ) | Đăng nhập, sinh & xác thực JWT |
| Product Service | 5001 | `product-service.js` | `products.json` | Quản lý sản phẩm, tồn kho, giá bán, giá vốn |
| Order Service | 5002 | `order-service.js` | `orders.json`, `order_items.json` | Quản lý đơn hàng & chi tiết đơn, kiểm tra tồn kho |
| Reporting Service | 5003 | `report-service.js` | `orders_reports.json`, `product_reports.json` | Báo cáo doanh thu, chi phí, lợi nhuận, thống kê |
| Client Web | 5004 | `client-server.js` | `public/` | Giao diện khách hàng, quản trị đơn, báo cáo, kiểm thử API |

```
Khách hàng (trình duyệt) ──► Client Web :5004
        │  (gọi REST trực tiếp, Bearer JWT)
        ├──► Auth Service      :5000  /login, /auth
        ├──► Product Service   :5001  /products, /products/:id
        ├──► Order Service     :5002  /orders, /order_items
        └──► Reporting Service :5003  /reports/orders, /reports/products, /reports/summary

Giao tiếp liên dịch vụ (service-to-service):
Order Service   ──► Product Service (kiểm tra & trừ tồn kho)
Order/Report    ──► Auth Service    (xác thực token)
Reporting       ──► Order Service   (lấy đơn hàng, order_items)
Reporting       ──► Product Service (lấy sản phẩm, tồn kho, giá vốn)
```

## 2. Cài đặt và chạy

```bash
npm install

# Chạy tất cả: Auth + Product + Order + Reporting + Client Web
npm run start:all
# Mở giao diện: http://localhost:5004  (tài khoản demo: admin / 123)
```

> **Tài khoản đăng nhập:** chỉ có tài khoản quản trị `admin / 123` của Auth Service. Các email khách hàng như `nguyenvanan@gmail.com`, `binhtran@gmail.com`, `lethu@gmail.com` chỉ là thông tin liên hệ gắn với đơn hàng, **không phải tài khoản đăng nhập** — khách hàng không bắt buộc đăng nhập, chỉ nhập tên/email khi đặt hàng.

Hoặc chạy riêng từng dịch vụ (mỗi lệnh một terminal):

```bash
npm start            # Auth Service     :5000
npm run start:product  # Product Service  :5001
npm run start:order    # Order Service    :5002
npm run start:report   # Reporting        :5003
npm run start:client   # Client Web       :5004
```

Cấu hình nằm trong `.env` (`PORT`, `PRODUCT_PORT`, `ORDER_PORT`, `REPORT_PORT`, `CLIENT_PORT`, `JWT_SECRET`, các `*_SERVICE_URL`).

> **Lưu ý cổng 5001:** nếu cổng 5001 đang bị ứng dụng khác chiếm (ví dụ Firebase Emulator), Product Service sẽ không khởi động được. Hãy tắt tiến trình đó, hoặc đổi đồng thời `PRODUCT_PORT` và `PRODUCT_SERVICE_URL` trong `.env` sang cổng trống (ví dụ `5101`).

## 3. Danh sách API

Tất cả API (trừ `POST /login` và `GET /`) đều yêu cầu header `Authorization: Bearer <token>`.

### Auth Service (:5000)
| Method | Endpoint | Mô tả |
|---|---|---|
| GET | `/` | Kiểm tra dịch vụ (Hello World) |
| POST | `/login` | Đăng nhập `{ userName, password }` → trả về JWT |
| GET | `/auth` | Xác thực token, trả về thông tin người dùng |

### Product Service (:5001)
| Method | Endpoint | Mô tả |
|---|---|---|
| GET | `/products` | Danh sách sản phẩm |
| GET | `/products/:id` | Chi tiết sản phẩm |
| POST | `/products` | Thêm sản phẩm `{ name, description, price, cost, quantity }` |
| PUT | `/products/:id` | Cập nhật sản phẩm (ví dụ `{ quantity: 21 }`) |
| DELETE | `/products/:id` | Xóa sản phẩm |

### Order Service (:5002)
| Method | Endpoint | Mô tả |
|---|---|---|
| GET | `/orders` | Danh sách đơn hàng kèm mặt hàng |
| GET | `/orders/:id` | Chi tiết đơn hàng kèm mặt hàng |
| POST | `/orders` | Tạo đơn hàng `{ customer_name, customer_email, items? }` |
| PUT | `/orders/:id` | Cập nhật trạng thái `{ status: pending \| completed \| cancelled }` |
| DELETE | `/orders/:id` | Xóa đơn hàng |
| GET | `/order_items` | Danh sách mặt hàng (lọc `?order_id=`) |
| GET | `/order_items/:id` | Chi tiết mặt hàng |
| POST | `/order_items` | Thêm mặt hàng `{ order_id, product_id, quantity, unit_price? }` |
| PUT | `/order_items/:id` | Cập nhật số lượng mặt hàng |
| DELETE | `/order_items/:id` | Xóa mặt hàng (hoàn kho) |

### Reporting Service (:5003)
| Method | Endpoint | Mô tả |
|---|---|---|
| POST | `/reports/orders` | Tạo báo cáo đơn hàng `{ order_id, total_cost?, cost_rate? }` |
| GET | `/reports/orders` | Danh sách báo cáo đơn hàng |
| GET | `/reports/orders/:id` | Chi tiết báo cáo đơn hàng (kèm báo cáo sản phẩm) |
| DELETE | `/reports/orders/:id` | Xóa báo cáo đơn hàng |
| POST | `/reports/products` | Tạo báo cáo sản phẩm `{ product_id, total_sold?, revenue?, cost?, cost_rate? }` |
| GET | `/reports/products` | Danh sách báo cáo sản phẩm |
| GET | `/reports/products/:id` | Chi tiết báo cáo sản phẩm |
| DELETE | `/reports/products/:id` | Xóa báo cáo sản phẩm |
| GET | `/reports/summary` | Thống kê tổng quan: `total_products`, `total_stock`, `total_sold` (đơn hoàn tất), doanh thu/chi phí/lợi nhuận, trạng thái đơn, `stock_details` |

## 4. Quy trình mua hàng — Bài thực hành 6

Quy trình gồm 8 bước, được gọi tuần tự từ giao diện (tab **Mua hàng**) hoặc từ script kiểm thử:

| Bước | Dịch vụ | API | Tham số chính | Kết quả |
|---|---|---|---|---|
| 1 | Product :5001 | `GET /products` | — | Danh sách sản phẩm, giá, tồn kho |
| 2 | Order :5002 | `POST /orders` | `customer_name`, `customer_email` | Đơn mới `status = pending`, `total_amount = 0` |
| 3 | Order :5002 | `POST /order_items` | `order_id`, `product_id`, `quantity`, `unit_price` | Mặt hàng được thêm, tổng tiền đơn cập nhật, tồn kho giảm |
| 4 | Product :5001 | `PUT /products/:id` | `quantity` (tồn kho còn lại) | Tồn kho được đồng bộ theo quy trình |
| 5 | Order :5002 | `PUT /orders/:id` | `status: "completed"` | Đơn hoàn tất sau thanh toán & vận chuyển |
| 6 | Reporting :5003 | `POST /reports/orders` | `order_id`, `total_cost` | Báo cáo đơn: doanh thu, chi phí, lợi nhuận |
| 7 | Reporting :5003 | `POST /reports/products` | `product_id`, `total_sold`, `revenue`, `cost` | Báo cáo theo từng sản phẩm |
| 8 | Reporting :5003 | `GET /reports/summary`, `GET /reports/orders/:id`, `GET /reports/products/:id`, ... | — | Thống kê bán hàng |

### Nghiệp vụ xử lý chính

- **Xác thực tập trung:** mọi dịch vụ gọi `GET /auth` của Auth Service để kiểm tra token; có cơ chế fallback xác thực bằng `JWT_SECRET` khi Auth Service tạm ngưng.
- **Giá tại thời điểm đặt hàng:** `unit_price` do client gửi được lưu vào `order_items`; nếu không truyền, hệ thống lấy giá hiện tại từ Product Service.
- **Tồn kho:** `POST /order_items` kiểm tra tồn kho thời gian thực qua Product Service, từ chối nếu vượt tồn kho, tự trừ kho và tính lại `total_amount`. Bước `PUT /products/:id` đồng bộ lại số lượng theo đúng quy trình. Hủy đơn (`cancelled`) hoặc xóa mặt hàng sẽ hoàn lại tồn kho.
- **Báo cáo & lợi nhuận:**
  - Doanh thu đơn = `order.total_amount`.
  - Chi phí = `cost` (nếu client truyền) → `cost_rate` → `product.cost × total_sold` → mặc định 70% doanh thu.
  - Lợi nhuận = doanh thu − chi phí.
  - Báo cáo sản phẩm ưu tiên `total_sold`, `revenue` do client gửi; nếu không có sẽ tự tổng hợp từ toàn bộ `order_items` qua Order Service (giữ nguyên hành vi Bài 5).
- **Thống kê tổng quan (đã chuẩn hoá):**
  - `total_products` (số sản phẩm) và `total_stock` (tổng số lượng tồn) lấy từ Product Service; `stock_details` liệt kê từng sản phẩm để đối chiếu (ví dụ 3 sản phẩm: 22 + 40 + 15 = 77 đơn vị).
  - `total_sold` chỉ tính số lượng trong các đơn **hoàn tất** (lấy từ Order Service), không cộng trùng giữa báo cáo sản phẩm chi tiết theo đơn và báo cáo tổng hợp.
  - Doanh thu/chi phí/lợi nhuận tổng hợp từ báo cáo đơn, **mỗi đơn chỉ lấy báo cáo mới nhất** để tránh cộng trùng.
  - `total_orders`, `completed_orders`, `pending_orders`, `cancelled_orders` thống kê theo trạng thái đơn.
- **Giao diện client:** kiểm tra dữ liệu nhập, hiển thị tiến trình 8 bước theo thời gian thực, thông báo lỗi rõ ràng, định dạng tiền VND, ô KPI **Sản phẩm** / **Tồn kho** (bấm Tồn kho xem chi tiết từng sản phẩm), ghi nhật ký toàn bộ request/response.

### Dữ liệu mẫu

- 3 sản phẩm, tồn kho 22 + 40 + 15 = **77 đơn vị**.
- 4 đơn hàng từ **15/12/2026 đến 27/12/2026** (3 đơn hoàn tất, 1 đơn chờ xử lý).
- 3 báo cáo đơn (mỗi đơn hoàn tất 1 báo cáo) và 7 dòng báo cáo sản phẩm (4 dòng chi tiết theo đơn + 3 dòng tổng hợp theo sản phẩm).
- Số liệu tổng quan: doanh thu 2.637.000 ₫, chi phí 1.840.000 ₫, lợi nhuận 797.000 ₫, đã bán 5 sản phẩm.

### Ví dụ gọi nhanh bằng curl

```bash
# 1. Đăng nhập lấy token
curl -s -X POST http://localhost:5000/login -H "Content-Type: application/json" \
  -d '{"userName":"admin","password":"123"}'

# 2. Tạo đơn hàng (dùng token ở bước 1)
curl -s -X POST http://localhost:5002/orders -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"customer_name":"Nguyễn Văn An","customer_email":"an@example.com"}'

# 3. Thêm sản phẩm vào đơn
curl -s -X POST http://localhost:5002/order_items -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"order_id":1,"product_id":1,"quantity":2,"unit_price":599000}'

# 4. Cập nhật tồn kho
curl -s -X PUT http://localhost:5001/products/1 -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" -d '{"quantity":21}'

# 5. Hoàn tất đơn
curl -s -X PUT http://localhost:5002/orders/1 -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" -d '{"status":"completed"}'

# 6-7. Tạo báo cáo
curl -s -X POST http://localhost:5003/reports/orders -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" -d '{"order_id":1,"total_cost":1130000}'
curl -s -X POST http://localhost:5003/reports/products -H "Content-Type: application/json" \
  -H "Authorization: Bearer <TOKEN>" \
  -d '{"product_id":1,"total_sold":2,"revenue":1198000,"cost":840000}'

# 8. Thống kê
curl -s http://localhost:5003/reports/summary -H "Authorization: Bearer <TOKEN>"
```

## 5. Kiểm thử

### 5.1. Kiểm thử tự động quy trình Bài 6

```bash
npm run test:workflow
```

Script `test-workflow.js`:
- Tự khởi động 4 dịch vụ nếu chưa chạy (tái sử dụng dịch vụ đang chạy sẵn).
- Thực hiện đúng 8 bước quy trình và kiểm tra nghiệp vụ: tồn kho giảm đúng, tổng tiền đơn, trạng thái đơn, doanh thu/chi phí/lợi nhuận, báo cáo, thống kê (tổng sản phẩm, tồn kho khớp tổng quantity, mức tăng doanh thu/chi phí/lợi nhuận/số đã bán không cộng trùng).
- Kiểm thử bổ sung: chặn thiếu token (401), email sai (400), vượt tồn kho (400), trạng thái không hợp lệ (400), báo cáo không tồn tại (404), hủy đơn hoàn kho.
- Tự sao lưu và khôi phục dữ liệu seed sau khi chạy (thêm `--keep` nếu muốn giữ dữ liệu kiểm thử).
- Hỗ trợ đổi cổng khi cần: `PRODUCT_PORT=5101 npm run test:workflow`.

**Kết quả trên máy:** `54/54 kiểm tra đạt yêu cầu` (xem `docs/BAI_6_THUYET_MINH.md`).

### 5.2. Kiểm thử Bài 2 → Bài 5 (giữ nguyên)

```bash
npm test
```

### 5.3. Kiểm thử bằng Postman

Import file `postman/SoaExpress_Bai6.postman_collection.json` vào Postman, chạy lần lượt các request `00 → 13` (hoặc dùng Collection Runner). Collection tự lưu `token`, `product_id`, `order_id`, `report_order_id`, ... giữa các request và có sẵn test assertions.

### 5.4. Kiểm thử trên trình duyệt

Mở `http://localhost:5004`:
- **Mua hàng:** chọn sản phẩm, nhập tên/email, bấm *Đặt hàng & chạy quy trình* → xem tiến trình 8 bước và kết quả.
- **Đơn hàng:** xem chi tiết, cập nhật trạng thái *Hoàn thành* / *Hủy đơn* (hoàn kho).
- **Báo cáo & thống kê:** KPI tổng quan, danh sách và chi tiết báo cáo đơn hàng / sản phẩm.
- **Kiểm thử API:** mini Postman gọi trực tiếp bất kỳ endpoint nào kèm token.
- **Nhật ký:** toàn bộ request/response của phiên làm việc.

## 6. Cấu trúc thư mục

```
soa-express-api/
├── server.js                 # Auth Service (:5000)
├── product-service.js        # Product Service (:5001)
├── order-service.js          # Order Service (:5002)
├── report-service.js         # Reporting Service (:5003)
├── client-server.js          # Client Web (:5004)
├── start-all.js              # Chạy toàn bộ hệ thống
├── test-services.js          # Kiểm thử Bài 2 → 5
├── test-workflow.js          # Kiểm thử quy trình Bài 6
├── controllers/              # productController, orderController, orderItemController, reportController
├── middlewares/              # authMiddleware (xác thực qua Auth Service)
├── utils/                    # orderDb, reportDb (đọc/ghi JSON + gọi liên dịch vụ)
├── public/                   # Giao diện client (index.html, styles.css, app.js)
├── postman/                  # Postman collection Bài 6
├── screenshots/              # Ảnh minh chứng
├── docs/                     # Tài liệu thuyết minh Bài 6
└── *.json                    # Dữ liệu riêng của từng dịch vụ
```

## 7. Ảnh minh chứng

| Ảnh | Nội dung |
|---|---|
| `screenshots/bai6-01-trang-chu.png` | Trang chủ, trạng thái 4 dịch vụ |
| `screenshots/bai6-09-dang-nhap.png` | Hộp thoại đăng nhập, ghi chú tài khoản |
| `screenshots/bai6-02-gio-hang.png` | Chọn sản phẩm, giỏ hàng, thông tin khách |
| `screenshots/bai6-03-quy-trinh.png` | Tiến trình 8 bước đang chạy |
| `screenshots/bai6-08-ket-qua.png` | Kết quả quy trình hoàn tất |
| `screenshots/bai6-04-don-hang.png` | Tab Đơn hàng (đơn từ 15/12 → 27/12/2026) |
| `screenshots/bai6-05-bao-cao.png` | Tab Báo cáo & thống kê (Sản phẩm 3, Tồn kho 77, Đã bán 5) |
| `screenshots/bai6-10-ton-kho.png` | Chi tiết tồn kho khi bấm ô Tồn kho |
| `screenshots/bai6-06-kiem-thu-api.png` | Tab Kiểm thử API |
| `screenshots/bai6-07-nhat-ky.png` | Nhật ký gọi API |
