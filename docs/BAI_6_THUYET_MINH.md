# BÁO CÁO BÀI THỰC HÀNH SỐ 6
## Kết nối quy trình và kiểm thử các dịch vụ

### 1. Mục tiêu

- Xây dựng quy trình mua hàng hoàn chỉnh cho hệ thống bán hàng, kết nối các dịch vụ đã xây dựng ở Bài 2 → Bài 5: **Auth Service** (:5000), **Product Service** (:5001), **Order Service** (:5002), **Reporting Service** (:5003).
- Kiểm thử hoạt động của quy trình qua giao diện web (trình duyệt), Postman collection và script kiểm thử tự động.
- Xử lý nghiệp vụ phù hợp (kiểm tra tồn kho, giá tại thời điểm đặt hàng, tính doanh thu – chi phí – lợi nhuận, hoàn kho khi hủy đơn) và xây dựng giao diện thân thiện với người dùng.

### 2. Kiến trúc và luồng dữ liệu

```
┌──────────────────────────────┐
│   Client Web :5004           │
│   public/index.html + app.js │
└──────────────┬───────────────┘
               │ REST/JSON + Bearer JWT
   ┌───────────┼────────────┬──────────────────┐
   ▼           ▼            ▼                  ▼
Auth :5000  Product :5001  Order :5002   Reporting :5003
 /login      /products      /orders       /reports/orders
 /auth       /products/:id  /order_items  /reports/products
                            │             /reports/summary
                            │ kiểm tra & trừ tồn kho
                            └──────────► Product :5001
Order/Reporting ──► Auth :5000  (xác thực token)
Reporting ──► Order :5002, Product :5001 (tổng hợp dữ liệu báo cáo)
```

Mỗi dịch vụ vẫn giữ cơ sở dữ liệu riêng (`products.json`, `orders.json`, `order_items.json`, `orders_reports.json`, `product_reports.json`). Việc trao đổi dữ liệu chỉ diễn ra qua REST API, đúng nguyên tắc SOA (không truy cập chéo file dữ liệu).

### 3. Quy trình mua hàng chi tiết

Tham số chung: header `Authorization: Bearer <token>` (lấy từ `POST http://localhost:5000/login` với tài khoản `admin / 123`).

#### Bước 1 — Khách hàng chọn sản phẩm
`GET http://localhost:5001/products`

```json
{
  "success": true,
  "message": "Lấy danh sách sản phẩm thành công",
  "total": 3,
  "data": [
    {
      "id": 1,
      "name": "Bàn phím cơ DareU EK87",
      "description": "Bàn phím cơ Tenkeyless 87 phím, switch D-Red, LED Rainbow",
      "price": 599000,
      "cost": 420000,
      "quantity": 23
    }
  ]
}
```

Nghiệp vụ: client hiển thị giá bán, giá vốn (phục vụ tính lợi nhuận) và tồn kho hiện tại để khách chọn số lượng.

#### Bước 2 — Tạo đơn hàng
`POST http://localhost:5002/orders`

```json
{ "customer_name": "Nguyễn Văn An", "customer_email": "an@example.com" }
```

Kết quả: `201 Created`

```json
{
  "success": true,
  "message": "Tạo đơn hàng mới thành công (Chưa có mặt hàng, hãy thêm bằng POST /order_items)",
  "data": {
    "id": 5,
    "customer_name": "Nguyễn Văn An",
    "customer_email": "an@example.com",
    "total_amount": 0,
    "status": "pending"
  }
}
```

Nghiệp vụ: bắt buộc có tên khách hàng và email hợp lệ (có `@`); đơn mới luôn ở trạng thái `pending`, tổng tiền 0. (Nếu client truyền kèm `items`, dịch vụ vẫn xử lý như Bài 4.)

#### Bước 3 — Thêm các sản phẩm của đơn hàng
`POST http://localhost:5002/order_items`

```json
{
  "order_id": 5,
  "product_id": 1,
  "quantity": 2,
  "unit_price": 599000
}
```

Kết quả: `201 Created`

```json
{
  "success": true,
  "message": "Tạo mặt hàng mới thành công",
  "data": {
    "id": 6,
    "order_id": 5,
    "product_id": 1,
    "product_name": "Bàn phím cơ DareU EK87",
    "quantity": 2,
    "unit_price": 599000,
    "total_price": 1198000
  }
}
```

Nghiệp vụ:
- `unit_price` là **giá tại thời điểm đặt hàng** (snapshot); nếu không truyền, lấy giá hiện tại từ Product Service.
- Gọi Product Service để kiểm tra sản phẩm tồn tại và đủ tồn kho; nếu không đủ trả về `400`.
- Tự động trừ tồn kho và tính lại `total_amount` của đơn.

#### Bước 4 — Cập nhật lại số lượng sản phẩm
`PUT http://localhost:5001/products/1`

```json
{ "quantity": 20 }
```

Kết quả: `200 OK` — `data.quantity = 20`, `updated_at` được cập nhật.

Nghiệp vụ: đồng bộ tồn kho theo đúng quy trình (giá trị tuyệt đối, không trừ lặp). Nếu tồn kho không đủ, bước 3 đã chặn giao dịch.

#### Bước 5 — Cập nhật trạng thái đơn hàng sau thanh toán & vận chuyển
`PUT http://localhost:5002/orders/5`

```json
{ "status": "completed" }
```

Nghiệp vụ: chỉ chấp nhận `pending`, `completed`, `cancelled`. Khi chuyển sang `cancelled`, hệ thống hoàn lại tồn kho cho toàn bộ mặt hàng của đơn; trạng thái khác trả về `400`.

#### Bước 6 — Tạo báo cáo đơn hàng
`POST http://localhost:5003/reports/orders`

```json
{ "order_id": 5, "total_cost": 1130000 }
```

Kết quả: `201 Created`

```json
{
  "success": true,
  "message": "Tạo báo cáo đơn hàng thành công",
  "data": {
    "id": 4,
    "order_id": 5,
    "total_revenue": 1618000,
    "total_cost": 1130000,
    "total_profit": 488000,
    "product_reports": [
      { "id": 8, "order_report_id": 4, "product_id": 1, "product_name": "Bàn phím cơ DareU EK87", "total_sold": 2, "revenue": 1198000, "cost": 840000, "profit": 358000 },
      { "id": 9, "order_report_id": 4, "product_id": 2, "product_name": "Chuột Gaming Logitech G102", "total_sold": 1, "revenue": 420000, "cost": 290000, "profit": 130000 }
    ]
  }
}
```

Nghiệp vụ:
- Reporting Service gọi Order Service lấy chi tiết đơn (doanh thu = `total_amount`).
- Chi phí: ưu tiên `total_cost` client truyền → `cost_rate` → mặc định 70% doanh thu.
- Lợi nhuận = doanh thu − chi phí. Tự sinh kèm các dòng báo cáo sản phẩm theo đơn.

#### Bước 7 — Tạo báo cáo sản phẩm
`POST http://localhost:5003/reports/products`

```json
{
  "product_id": 1,
  "total_sold": 2,
  "revenue": 1198000,
  "cost": 840000
}
```

Kết quả: `201 Created`

```json
{
  "success": true,
  "message": "Tạo báo cáo sản phẩm thành công",
  "data": {
    "id": 10,
    "order_report_id": null,
    "product_id": 1,
    "product_name": "Bàn phím cơ DareU EK87",
    "stock_quantity": 20,
    "total_sold": 2,
    "revenue": 1198000,
    "cost": 840000,
    "profit": 358000
  }
}
```

Nghiệp vụ: ưu tiên `total_sold`, `revenue`, `cost` do client gửi (tính từ đơn vừa đặt); nếu thiếu sẽ tự tổng hợp từ Order Service và dùng `product.cost × total_sold` (hoặc `cost_rate`, mặc định 70%) — giữ nguyên hành vi Bài 5.

#### Bước 8 — Thống kê bán hàng
| API | Ý nghĩa |
|---|---|
| `GET /reports/orders` | Danh sách báo cáo đơn hàng |
| `GET /reports/orders/:id` | Chi tiết báo cáo đơn hàng + `product_reports` |
| `GET /reports/products` | Danh sách báo cáo sản phẩm |
| `GET /reports/products/:id` | Chi tiết báo cáo sản phẩm |
| `GET /reports/summary` | Tồn kho, đã bán, doanh thu, chi phí, lợi nhuận toàn hệ thống |

```json
{
  "success": true,
  "data": {
    "total_products": 3,
    "total_stock": 77,
    "total_sold": 5,
    "total_revenue": 2637000,
    "total_cost": 1840000,
    "total_profit": 797000,
    "orders_count": 3,
    "product_reports_count": 7,
    "total_orders": 4,
    "completed_orders": 3,
    "pending_orders": 1,
    "cancelled_orders": 0,
    "stock_details": [
      { "id": 1, "name": "Bàn phím cơ DareU EK87", "quantity": 22, "price": 599000, "cost": 420000, "stock_value": 13178000 },
      { "id": 2, "name": "Chuột Gaming Logitech G102", "quantity": 40, "price": 420000, "cost": 290000, "stock_value": 16800000 },
      { "id": 3, "name": "Tai nghe Gaming HyperX Cloud Stinger", "quantity": 15, "price": 890000, "cost": 620000, "stock_value": 13350000 }
    ]
  }
}
```
*(số liệu theo dữ liệu mẫu)*

Cách tính thống kê tổng quan (đã chuẩn hoá):
- `total_products` = số sản phẩm (3); `total_stock` = tổng số lượng tồn của các sản phẩm (22 + 40 + 15 = 77 đơn vị). Giao diện hiển thị riêng **Sản phẩm 3** và **Tồn kho 77 đơn vị**; bấm vào ô Tồn kho để xem bảng chi tiết từng sản phẩm (`stock_details`).
- `total_sold` = tổng số lượng trong các đơn **hoàn tất** (lấy từ Order Service), không cộng trùng giữa báo cáo sản phẩm chi tiết theo đơn và báo cáo tổng hợp theo sản phẩm.
- `total_revenue`, `total_cost`, `total_profit` = tổng các báo cáo đơn hàng, mỗi đơn chỉ tính báo cáo mới nhất (tránh cộng trùng nếu một đơn được tạo nhiều báo cáo).
- `orders_count` = số đơn đã có báo cáo; `total_orders` / `completed_orders` / `pending_orders` / `cancelled_orders` = thống kê trạng thái đơn.

### 4. Tổng hợp nghiệp vụ đã xử lý

| Nghiệp vụ | Cách xử lý |
|---|---|
| Xác thực | Mọi dịch vụ gọi `GET /auth` của Auth Service; fallback verify bằng `JWT_SECRET` khi Auth Service ngưng |
| Chọn sản phẩm | Hiển thị giá bán, giá vốn, tồn kho theo thời gian thực |
| Đặt hàng | Kiểm tra tên/email; đơn `pending`, tổng tiền 0 |
| Thêm mặt hàng | Kiểm tra tồn kho qua Product Service, chặn vượt kho (400), lưu `unit_price` tại thời điểm đặt, tính `total_price`, cộng dồn `total_amount` |
| Tồn kho | Trừ kho khi thêm mặt hàng; đồng bộ bằng `PUT /products/:id`; hoàn kho khi hủy đơn / xóa mặt hàng |
| Thanh toán & vận chuyển | `PUT /orders/:id` → `completed` (hoặc `cancelled` kèm hoàn kho) |
| Báo cáo | Doanh thu = tổng đơn; chi phí = giá vốn × số lượng; lợi nhuận = doanh thu − chi phí |
| Thống kê | Tồn kho & số sản phẩm lấy từ Product Service; số đã bán & trạng thái đơn lấy từ Order Service; doanh thu/chi phí/lợi nhuận tổng hợp từ báo cáo đơn (mỗi đơn 1 báo cáo, không cộng trùng) |
| Giao diện | Tiến trình 8 bước trực quan, giỏ hàng, quản lý đơn, báo cáo KPI (bấm Tồn kho xem chi tiết), mini API explorer, nhật ký request/response |

### 4.1. Dữ liệu mẫu & tài khoản đăng nhập

- **Sản phẩm:** 3 sản phẩm, tồn kho 22 + 40 + 15 = **77 đơn vị**.
- **Đơn hàng:** 4 đơn từ **15/12/2026 đến 27/12/2026** (3 đơn hoàn tất, 1 đơn chờ xử lý).
- **Báo cáo:** 3 báo cáo đơn (mỗi đơn hoàn tất 1 báo cáo) và 7 dòng báo cáo sản phẩm (4 dòng chi tiết theo đơn + 3 dòng tổng hợp theo sản phẩm).
- **Số liệu tổng quan:** doanh thu 2.637.000 ₫, chi phí 1.840.000 ₫, lợi nhuận 797.000 ₫, đã bán 5 sản phẩm.
- **Tài khoản đăng nhập:** chỉ có tài khoản quản trị `admin / 123` của Auth Service. Các email `nguyenvanan@gmail.com`, `binhtran@gmail.com`, `lethu@gmail.com` là thông tin khách hàng gắn với đơn hàng, **không phải tài khoản đăng nhập**; khách hàng không bắt buộc đăng nhập, chỉ nhập tên/email khi đặt hàng.

### 5. Kiểm thử

#### 5.1. Script tự động — `npm run test:workflow`

Kết quả thực tế (rút gọn):

```
================================================================
  KIỂM THỬ QUY TRÌNH MUA HÀNG - BÀI THỰC HÀNH SỐ 6
================================================================
BƯỚC 0 · Xác thực qua Auth Service
  [PASS] Chặn truy cập khi không có token (GET /products trả về 401)
  [PASS] Đăng nhập admin/123 thành công, nhận JWT
  [PASS] Token hợp lệ khi xác thực tại GET /auth

BƯỚC 1 · Khách chọn sản phẩm (GET :5001/products)
  [PASS] Lấy danh sách sản phẩm thành công
  -> Chọn "Bàn phím cơ DareU EK87" x2 (tồn 22, giá 599000) và "Chuột Gaming Logitech G102" x1 (tồn 40, giá 420000)

BƯỚC 2 · Tạo đơn hàng (POST :5002/orders)
  [PASS] Tạo đơn hàng thành công (201)
  [PASS] Đơn hàng mới có trạng thái pending
  [PASS] Đơn hàng rỗng có tổng tiền 0

BƯỚC 3 · Thêm sản phẩm vào đơn (POST :5002/order_items)
  [PASS] Thêm mặt hàng 1 thành công (201)
  [PASS] Thành tiền mặt hàng 1 = unit_price × quantity (1198000)
  [PASS] Thêm mặt hàng 2 thành công (201)
  [PASS] Tổng tiền đơn hàng = 1618000

BƯỚC 4 · Cập nhật tồn kho (PUT :5001/products/:id)
  [PASS] Tồn kho sản phẩm 1 đã giảm đúng sau khi thêm order_items
  [PASS] PUT /products/1 cập nhật tồn kho sản phẩm 1 về 20
  [PASS] PUT /products/2 cập nhật tồn kho sản phẩm 2 về 39

BƯỚC 5 · Thanh toán & vận chuyển (PUT :5002/orders/:id)
  [PASS] Cập nhật trạng thái đơn hàng sang completed

BƯỚC 6 · Tạo báo cáo đơn hàng (POST :5003/reports/orders)
  [PASS] Doanh thu báo cáo = tổng đơn (1618000)
  [PASS] Chi phí báo cáo = giá vốn × số lượng (1130000)
  [PASS] Lợi nhuận = doanh thu - chi phí
  [PASS] Báo cáo tự sinh 2 dòng báo cáo sản phẩm theo đơn

BƯỚC 7 · Tạo báo cáo sản phẩm (POST :5003/reports/products)
  [PASS] Báo cáo SP #10 khớp dữ liệu đặt hàng (total_sold=2, revenue=1198000, cost=840000, profit=358000)
  [PASS] Báo cáo SP #11 khớp dữ liệu đặt hàng (total_sold=1, revenue=420000, cost=290000, profit=130000)

BƯỚC 8 · Thống kê bán hàng (GET :5003/reports/...)
  [PASS] GET /reports/orders chứa báo cáo vừa tạo
  [PASS] GET /reports/orders/:id trả về 2 chi tiết sản phẩm
  [PASS] GET /reports/products chứa 2 báo cáo sản phẩm vừa tạo
  [PASS] GET /reports/summary thành công
  [PASS] Tổng số sản phẩm = 3
  [PASS] Tổng tồn kho (74 đơn vị) khớp tổng quantity của 3 sản phẩm
  [PASS] stock_details liệt kê đúng từng sản phẩm và tổng tồn kho
  [PASS] Doanh thu tổng tăng đúng bằng tổng đơn vừa tạo (1618000), không cộng trùng báo cáo
  [PASS] Chi phí tổng tăng đúng 1130000
  [PASS] Lợi nhuận tổng tăng đúng 488000
  [PASS] Số lượng đã bán tăng đúng 3 (chỉ tính đơn hoàn tất)
  [PASS] Tồn kho tổng giảm đúng số lượng đã đặt

KIỂM THỬ NGHIỆP VỤ BỔ SUNG
  [PASS] Từ chối tạo đơn khi email không hợp lệ (400)
  [PASS] Từ chối thêm mặt hàng vượt quá tồn kho (400)
  [PASS] Từ chối trạng thái đơn không hợp lệ (400)
  [PASS] Trả về 404 khi báo cáo không tồn tại
  [PASS] Hủy đơn hoàn lại tồn kho cho sản phẩm
  [PASS] Dọn dẹp đơn kiểm thử hủy (DELETE /orders/:id)

================================================================
KẾT QUẢ KIỂM THỬ: 54/54 kiểm tra đạt yêu cầu
================================================================
```

#### 5.2. Postman

- File: `postman/SoaExpress_Bai6.postman_collection.json` — 14 request theo đúng thứ tự quy trình (`00` → `13`).
- Biến collection tự động lưu `token`, `product_id`, `order_id`, `report_order_id`, `report_product_id`... kèm test assertions cho từng bước.
- Hướng dẫn: Import vào Postman → chạy lần lượt hoặc Collection Runner.

#### 5.3. Giao diện web

- `npm run start:all` → mở `http://localhost:5004` → đăng nhập `admin / 123`.
- Tab **Mua hàng**: chọn sản phẩm → giỏ hàng → nhập tên/email → *Đặt hàng & chạy quy trình*; tiến trình 8 bước hiển thị trạng thái và kết quả từng bước.
- Tab **Đơn hàng**, **Báo cáo & thống kê**, **Kiểm thử API**, **Nhật ký**.

### 6. Ảnh minh chứng

> Ghi chú: ảnh được chụp trên hệ thống chạy ở cổng mặc định (Auth :5000, Product :5001, Order :5002, Reporting :5003, Client :5004) với dữ liệu mẫu đã chuẩn hoá: 3 sản phẩm / 77 đơn vị tồn kho, 4 đơn từ 15/12 đến 27/12/2026, 3 báo cáo đơn.

| Ảnh | Nội dung |
|---|---|
| `screenshots/bai6-01-trang-chu.png` | Trang chủ, trạng thái 4 dịch vụ |
| `screenshots/bai6-09-dang-nhap.png` | Hộp thoại đăng nhập và ghi chú tài khoản |
| `screenshots/bai6-02-gio-hang.png` | Giỏ hàng và thông tin khách hàng |
| `screenshots/bai6-03-quy-trinh.png` | Tiến trình 8 bước đang thực thi |
| `screenshots/bai6-08-ket-qua.png` | Kết quả quy trình hoàn tất (đơn #5) |
| `screenshots/bai6-04-don-hang.png` | Danh sách đơn hàng (15/12 → 27/12/2026) |
| `screenshots/bai6-05-bao-cao.png` | Báo cáo & thống kê (Sản phẩm 3, Tồn kho 77, Đã bán 5) |
| `screenshots/bai6-10-ton-kho.png` | Chi tiết tồn kho khi bấm vào ô Tồn kho |
| `screenshots/bai6-06-kiem-thu-api.png` | Kiểm thử API trên trình duyệt |
| `screenshots/bai6-07-nhat-ky.png` | Nhật ký gọi API |
