/* =========================================================
   KIỂM THỬ QUY TRÌNH MUA HÀNG END-TO-END - BÀI THỰC HÀNH 6
   Tự khởi động 4 dịch vụ (nếu chưa chạy) rồi gọi API theo
   đúng 8 bước của quy trình:
     1. GET  :5001/products
     2. POST :5002/orders
     3. POST :5002/order_items
     4. PUT  :5001/products/:id
     5. PUT  :5002/orders/:id
     6. POST :5003/reports/orders
     7. POST :5003/reports/products
     8. GET  :5003/reports/...
   Sau khi kiểm thử, dữ liệu seed được khôi phục (trừ khi --keep).
   ========================================================= */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = __dirname;

const PORTS = {
    auth: Number(process.env.AUTH_PORT || 5000),
    product: Number(process.env.PRODUCT_PORT || 5001),
    order: Number(process.env.ORDER_PORT || 5002),
    report: Number(process.env.REPORT_PORT || 5003)
};

const URLS = {
    auth: `http://localhost:${PORTS.auth}`,
    product: `http://localhost:${PORTS.product}`,
    order: `http://localhost:${PORTS.order}`,
    report: `http://localhost:${PORTS.report}`
};

const KEEP_DATA = process.argv.includes('--keep');

const DATA_FILES = [
    'products.json',
    'orders.json',
    'order_items.json',
    'orders_reports.json',
    'product_reports.json'
];

const backups = {};
for (const file of DATA_FILES) {
    const filePath = path.join(ROOT, file);
    backups[file] = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : null;
}

const children = [];

const stats = { passed: 0, total: 0, failures: [] };

const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

const round2 = (value) => Math.round((Number(value) + Number.EPSILON) * 100) / 100;

/* =========================================================
   HARNESS KIỂM THỬ
   ========================================================= */
function section(title) {
    console.log(`\n${title}`);
}

function check(condition, label, detail = '') {
    stats.total++;
    if (condition) {
        stats.passed++;
        console.log(`  [PASS] ${label}`);
    } else {
        stats.failures.push(label);
        console.log(`  [FAIL] ${label}${detail ? ' -> ' + detail : ''}`);
    }
    return Boolean(condition);
}

function ensure(condition, label, detail = '') {
    const ok = check(condition, label, detail);
    if (!ok) throw new Error(`Dừng kiểm thử tại bước bắt buộc: ${label}`);
}

/* =========================================================
   GỌI API
   ========================================================= */
async function call(method, url, { token, body } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch(url, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try {
        data = text ? JSON.parse(text) : null;
    } catch (_) {
        data = text;
    }
    return { status: res.status, data };
}

/* =========================================================
   QUẢN LÝ DỊCH VỤ
   ========================================================= */
const SERVICES = [
    {
        key: 'auth',
        name: 'Auth Service',
        envName: 'AUTH_PORT',
        script: 'server.js',
        env: { PORT: String(PORTS.auth) },
        signature: (data) => data && data.message === 'Hello World'
    },
    {
        key: 'product',
        name: 'Product Service',
        envName: 'PRODUCT_PORT',
        script: 'product-service.js',
        env: { PRODUCT_PORT: String(PORTS.product), AUTH_SERVICE_URL: URLS.auth },
        signature: (data) => data && typeof data.service === 'string' && data.service.includes('Product Management')
    },
    {
        key: 'order',
        name: 'Order Service',
        envName: 'ORDER_PORT',
        script: 'order-service.js',
        env: {
            ORDER_PORT: String(PORTS.order),
            AUTH_SERVICE_URL: URLS.auth,
            PRODUCT_SERVICE_URL: URLS.product
        },
        signature: (data) => data && typeof data.service === 'string' && data.service.includes('Order Management')
    },
    {
        key: 'report',
        name: 'Reporting Service',
        envName: 'REPORT_PORT',
        script: 'report-service.js',
        env: {
            REPORT_PORT: String(PORTS.report),
            AUTH_SERVICE_URL: URLS.auth,
            ORDER_SERVICE_URL: URLS.order,
            PRODUCT_SERVICE_URL: URLS.product
        },
        signature: (data) => data && typeof data.service === 'string' && data.service.includes('Reporting Service')
    }
];

async function probeSignature(svc) {
    try {
        const res = await fetch(`${URLS[svc.key]}/`, { signal: AbortSignal.timeout(1500) });
        const data = await res.json().catch(() => null);
        return svc.signature(data) ? data : null;
    } catch (_) {
        return null;
    }
}

async function waitFor(conditionFn, timeoutMs = 15000, intervalMs = 300) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            if (await conditionFn()) return true;
        } catch (_) { /* thử lại */ }
        await sleep(intervalMs);
    }
    return false;
}

async function ensureServices() {
    console.log('Đang kiểm tra các dịch vụ...');
    for (const svc of SERVICES) {
        const existing = await probeSignature(svc);
        if (existing) {
            console.log(`  - ${svc.name}: đã chạy sẵn tại ${URLS[svc.key]} (tái sử dụng)`);
            continue;
        }

        console.log(`  - ${svc.name}: khởi chạy ${svc.script} trên cổng ${PORTS[svc.key]}...`);
        const child = spawn(process.execPath, [svc.script], {
            cwd: ROOT,
            env: { ...process.env, ...svc.env },
            stdio: 'pipe'
        });
        children.push(child);

        let exited = false;
        child.on('exit', () => { exited = true; });
        child.stdout.on('data', (chunk) => {
            const line = String(chunk).trim();
            if (line) console.log(`      [${svc.name}] ${line}`);
        });
        child.stderr.on('data', (chunk) => {
            const line = String(chunk).trim();
            if (line) console.error(`      [${svc.name} ERR] ${line}`);
        });

        const ready = await waitFor(() => probeSignature(svc), 15000);
        if (!ready) {
            const reason = exited
                ? `tiến trình thoát ngay khi khởi động, cổng ${PORTS[svc.key]} có thể đang bị ứng dụng khác chiếm dụng`
                : 'không phản hồi sau 15 giây';
            throw new Error(
                `Không khởi động được ${svc.name} trên cổng ${PORTS[svc.key]} (${reason}). ` +
                `Hãy giải phóng cổng hoặc chạy lại với biến môi trường ${svc.envName}=<cổng khác>.`
            );
        }
    }
}

function stopServices() {
    for (const child of children) {
        try { child.kill(); } catch (_) { /* bỏ qua */ }
    }
}

function restoreData() {
    if (KEEP_DATA) {
        console.log('  (--keep) Giữ nguyên dữ liệu sau kiểm thử.');
        return;
    }
    for (const [file, content] of Object.entries(backups)) {
        if (content !== null) {
            fs.writeFileSync(path.join(ROOT, file), content, 'utf-8');
        }
    }
    console.log('  Đã khôi phục dữ liệu seed ban đầu (dùng --keep để giữ lại dữ liệu kiểm thử).');
}

/* =========================================================
   QUY TRÌNH KIỂM THỬ
   ========================================================= */
async function runWorkflowTests() {
    /* ---------- BƯỚC 0: XÁC THỰC ---------- */
    section('BƯỚC 0 · Xác thực qua Auth Service');
    const noToken = await call('GET', `${URLS.product}/products`);
    check(noToken.status === 401, 'Chặn truy cập khi không có token (GET /products trả về 401)', `nhận ${noToken.status}`);

    const login = await call('POST', `${URLS.auth}/login`, { body: { userName: 'admin', password: '123' } });
    ensure(login.status === 200 && login.data && login.data.token, 'Đăng nhập admin/123 thành công, nhận JWT', `status ${login.status}`);
    const token = login.data.token;

    const authCheck = await call('GET', `${URLS.auth}/auth`, { token });
    ensure(authCheck.status === 200 && authCheck.data.success === true, 'Token hợp lệ khi xác thực tại GET /auth');

    // Ghi nhận số liệu tổng quan ban đầu để so sánh mức tăng sau khi chạy quy trình
    const baselineSummaryRes = await call('GET', `${URLS.report}/reports/summary`, { token });
    const baseline = (baselineSummaryRes.status === 200 && baselineSummaryRes.data && baselineSummaryRes.data.data)
        ? baselineSummaryRes.data.data
        : null;

    /* ---------- BƯỚC 1: CHỌN SẢN PHẨM ---------- */
    section('BƯỚC 1 · Khách chọn sản phẩm (GET :5001/products)');
    const productsRes = await call('GET', `${URLS.product}/products`, { token });
    ensure(productsRes.status === 200 && productsRes.data && Array.isArray(productsRes.data.data), 'Lấy danh sách sản phẩm thành công');
    const products = productsRes.data.data;
    ensure(products.length >= 2, `Có ít nhất 2 sản phẩm để kiểm thử (hiện có ${products.length})`);

    const p1 = products.find(p => Number(p.quantity) >= 2) || products[0];
    const p2 = products.find(p => p.id !== p1.id && Number(p.quantity) >= 1) || products.find(p => p.id !== p1.id);
    ensure(Boolean(p2), 'Tìm được 2 sản phẩm khác nhau');

    const qty1 = Math.min(2, Number(p1.quantity));
    const qty2 = 1;
    const stockBefore1 = Number(p1.quantity);
    const stockBefore2 = Number(p2.quantity);
    const price1 = Number(p1.price);
    const price2 = Number(p2.price);
    const cost1 = Number(p1.cost !== undefined ? p1.cost : p1.price * 0.7);
    const cost2 = Number(p2.cost !== undefined ? p2.cost : p2.price * 0.7);

    check(qty1 > 0 && stockBefore1 >= qty1, 'Sản phẩm 1 đủ tồn kho để đặt');
    console.log(`  -> Chọn "${p1.name}" x${qty1} (tồn ${stockBefore1}, giá ${price1}) và "${p2.name}" x${qty2} (tồn ${stockBefore2}, giá ${price2})`);

    /* ---------- BƯỚC 2: TẠO ĐƠN HÀNG ---------- */
    section('BƯỚC 2 · Tạo đơn hàng (POST :5002/orders)');
    const orderRes = await call('POST', `${URLS.order}/orders`, {
        token,
        body: { customer_name: 'Khách hàng kiểm thử', customer_email: 'khachhang@example.com' }
    });
    ensure(orderRes.status === 201 && orderRes.data && orderRes.data.data && orderRes.data.data.id > 0,
        'Tạo đơn hàng thành công (201)', `status ${orderRes.status}`);
    const order = orderRes.data.data;
    check(order.status === 'pending', 'Đơn hàng mới có trạng thái pending');
    check(Number(order.total_amount) === 0, 'Đơn hàng rỗng có tổng tiền 0');

    /* ---------- BƯỚC 3: THÊM MẶT HÀNG ---------- */
    section('BƯỚC 3 · Thêm sản phẩm vào đơn (POST :5002/order_items)');
    const item1Res = await call('POST', `${URLS.order}/order_items`, {
        token,
        body: { order_id: order.id, product_id: p1.id, quantity: qty1, unit_price: price1 }
    });
    ensure(item1Res.status === 201 && item1Res.data && item1Res.data.data,
        'Thêm mặt hàng 1 thành công (201)', `status ${item1Res.status}`);
    const item1 = item1Res.data.data;
    check(Number(item1.total_price) === round2(price1 * qty1),
        `Thành tiền mặt hàng 1 = unit_price × quantity (${round2(price1 * qty1)})`, `nhận ${item1.total_price}`);

    const item2Res = await call('POST', `${URLS.order}/order_items`, {
        token,
        body: { order_id: order.id, product_id: p2.id, quantity: qty2, unit_price: price2 }
    });
    ensure(item2Res.status === 201 && item2Res.data && item2Res.data.data,
        'Thêm mặt hàng 2 thành công (201)', `status ${item2Res.status}`);

    const expectedTotal = round2(price1 * qty1 + price2 * qty2);
    const orderDetail = await call('GET', `${URLS.order}/orders/${order.id}`, { token });
    ensure(orderDetail.status === 200 && orderDetail.data && orderDetail.data.data, 'Lấy chi tiết đơn hàng thành công');
    check(orderDetail.data.data.items.length === 2, 'Đơn hàng có đúng 2 mặt hàng');
    check(Number(orderDetail.data.data.total_amount) === expectedTotal,
        `Tổng tiền đơn hàng = ${expectedTotal}`, `nhận ${orderDetail.data.data.total_amount}`);

    /* ---------- BƯỚC 4: CẬP NHẬT TỒN KHO ---------- */
    section('BƯỚC 4 · Cập nhật tồn kho (PUT :5001/products/:id)');
    const p1AfterItems = await call('GET', `${URLS.product}/products/${p1.id}`, { token });
    check(Number(p1AfterItems.data.data.quantity) === stockBefore1 - qty1,
        'Tồn kho sản phẩm 1 đã giảm đúng sau khi thêm order_items',
        `nhận ${p1AfterItems.data.data.quantity}, mong đợi ${stockBefore1 - qty1}`);

    const stockAfter1 = stockBefore1 - qty1;
    const stockAfter2 = stockBefore2 - qty2;
    const put1 = await call('PUT', `${URLS.product}/products/${p1.id}`, { token, body: { quantity: stockAfter1 } });
    ensure(put1.status === 200 && Number(put1.data.data.quantity) === stockAfter1,
        `PUT /products/${p1.id} cập nhật tồn kho sản phẩm 1 về ${stockAfter1}`, `status ${put1.status}`);
    const put2 = await call('PUT', `${URLS.product}/products/${p2.id}`, { token, body: { quantity: stockAfter2 } });
    ensure(put2.status === 200 && Number(put2.data.data.quantity) === stockAfter2,
        `PUT /products/${p2.id} cập nhật tồn kho sản phẩm 2 về ${stockAfter2}`, `status ${put2.status}`);
    const p1Verify = await call('GET', `${URLS.product}/products/${p1.id}`, { token });
    check(Number(p1Verify.data.data.quantity) === stockAfter1, 'Tồn kho sau cập nhật được lưu đúng vào products.json');

    /* ---------- BƯỚC 5: CẬP NHẬT TRẠNG THÁI ---------- */
    section('BƯỚC 5 · Thanh toán & vận chuyển (PUT :5002/orders/:id)');
    const statusRes = await call('PUT', `${URLS.order}/orders/${order.id}`, { token, body: { status: 'completed' } });
    ensure(statusRes.status === 200 && statusRes.data && statusRes.data.data && statusRes.data.data.status === 'completed',
        'Cập nhật trạng thái đơn hàng sang completed', `status ${statusRes.status}`);
    const orderAfter = await call('GET', `${URLS.order}/orders/${order.id}`, { token });
    check(orderAfter.data.data.status === 'completed', 'Trạng thái completed được lưu vào orders.json');

    /* ---------- BƯỚC 6: BÁO CÁO ĐƠN HÀNG ---------- */
    section('BƯỚC 6 · Tạo báo cáo đơn hàng (POST :5003/reports/orders)');
    const totalCost = round2(cost1 * qty1 + cost2 * qty2);
    const orderReportRes = await call('POST', `${URLS.report}/reports/orders`, {
        token,
        body: { order_id: order.id, total_cost: totalCost }
    });
    ensure(orderReportRes.status === 201 && orderReportRes.data && orderReportRes.data.data,
        'Tạo báo cáo đơn hàng thành công (201)', `status ${orderReportRes.status}`);
    const orderReport = orderReportRes.data.data;
    check(Number(orderReport.total_revenue) === expectedTotal,
        `Doanh thu báo cáo = tổng đơn (${expectedTotal})`, `nhận ${orderReport.total_revenue}`);
    check(Number(orderReport.total_cost) === totalCost,
        `Chi phí báo cáo = giá vốn × số lượng (${totalCost})`, `nhận ${orderReport.total_cost}`);
    check(Number(orderReport.total_profit) === round2(expectedTotal - totalCost),
        'Lợi nhuận = doanh thu - chi phí', `nhận ${orderReport.total_profit}`);
    check(Array.isArray(orderReport.product_reports) && orderReport.product_reports.length === 2,
        'Báo cáo tự sinh 2 dòng báo cáo sản phẩm theo đơn');

    /* ---------- BƯỚC 7: BÁO CÁO SẢN PHẨM ---------- */
    section('BƯỚC 7 · Tạo báo cáo sản phẩm (POST :5003/reports/products)');
    const createdProductReports = [];
    const reportInputs = [
        { product: p1, qty: qty1, price: price1, cost: cost1 },
        { product: p2, qty: qty2, price: price2, cost: cost2 }
    ];

    for (const input of reportInputs) {
        const revenue = round2(input.price * input.qty);
        const cost = round2(input.cost * input.qty);
        const res = await call('POST', `${URLS.report}/reports/products`, {
            token,
            body: {
                product_id: input.product.id,
                total_sold: input.qty,
                revenue,
                cost
            }
        });
        ensure(res.status === 201 && res.data && res.data.data,
            `Tạo báo cáo sản phẩm "${input.product.name}" thành công (201)`, `status ${res.status}`);
        const pr = res.data.data;
        createdProductReports.push(pr);
        check(Number(pr.total_sold) === input.qty &&
            Number(pr.revenue) === revenue &&
            Number(pr.cost) === cost &&
            Number(pr.profit) === round2(revenue - cost),
            `Báo cáo SP #${pr.id} khớp dữ liệu đặt hàng (total_sold=${pr.total_sold}, revenue=${pr.revenue}, cost=${pr.cost}, profit=${pr.profit})`);
    }

    /* ---------- BƯỚC 8: THỐNG KÊ ---------- */
    section('BƯỚC 8 · Thống kê bán hàng (GET :5003/reports/...)');
    const listOrderReports = await call('GET', `${URLS.report}/reports/orders`, { token });
    check(listOrderReports.status === 200 && listOrderReports.data.data.some(r => r.id === orderReport.id),
        'GET /reports/orders chứa báo cáo vừa tạo');
    const detailOrderReport = await call('GET', `${URLS.report}/reports/orders/${orderReport.id}`, { token });
    check(detailOrderReport.status === 200 && detailOrderReport.data.data.product_reports.length === 2,
        'GET /reports/orders/:id trả về 2 chi tiết sản phẩm');
    const listProductReports = await call('GET', `${URLS.report}/reports/products`, { token });
    check(listProductReports.status === 200 && createdProductReports.every(pr => listProductReports.data.data.some(r => r.id === pr.id)),
        'GET /reports/products chứa 2 báo cáo sản phẩm vừa tạo');
    const detailProductReport = await call('GET', `${URLS.report}/reports/products/${createdProductReports[0].id}`, { token });
    check(detailProductReport.status === 200 &&
        detailProductReport.data.data.product_id === p1.id &&
        Number(detailProductReport.data.data.total_sold) === qty1,
        'GET /reports/products/:id trả về đúng báo cáo sản phẩm 1');
    const summary = await call('GET', `${URLS.report}/reports/summary`, { token });
    ensure(summary.status === 200 && summary.data && summary.data.data, 'GET /reports/summary thành công');
    const s = summary.data.data;

    const productsNow = await call('GET', `${URLS.product}/products`, { token });
    const currentProducts = productsNow.data.data || [];
    const currentStock = currentProducts.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);
    check(Number(s.total_products) === currentProducts.length,
        `Tổng số sản phẩm = ${currentProducts.length}`, `nhận ${s.total_products}`);
    check(Number(s.total_stock) === currentStock,
        `Tổng tồn kho (${currentStock} đơn vị) khớp tổng quantity của ${currentProducts.length} sản phẩm`, `nhận ${s.total_stock}`);
    check(Array.isArray(s.stock_details) && s.stock_details.length === currentProducts.length &&
        s.stock_details.reduce((sum, p) => sum + Number(p.quantity || 0), 0) === currentStock,
        'stock_details liệt kê đúng từng sản phẩm và tổng tồn kho');

    if (baseline) {
        check(Number(s.total_revenue) === round2(baseline.total_revenue + expectedTotal),
            `Doanh thu tổng tăng đúng bằng tổng đơn vừa tạo (${expectedTotal}), không cộng trùng báo cáo`,
            `trước ${baseline.total_revenue}, sau ${s.total_revenue}`);
        check(Number(s.total_cost) === round2(baseline.total_cost + totalCost),
            `Chi phí tổng tăng đúng ${totalCost}`, `trước ${baseline.total_cost}, sau ${s.total_cost}`);
        check(Number(s.total_profit) === round2(baseline.total_profit + (expectedTotal - totalCost)),
            `Lợi nhuận tổng tăng đúng ${round2(expectedTotal - totalCost)}`, `trước ${baseline.total_profit}, sau ${s.total_profit}`);
        check(Number(s.total_sold) === Number(baseline.total_sold) + qty1 + qty2,
            `Số lượng đã bán tăng đúng ${qty1 + qty2} (chỉ tính đơn hoàn tất)`, `trước ${baseline.total_sold}, sau ${s.total_sold}`);
        check(Number(s.total_stock) === Number(baseline.total_stock) - qty1 - qty2,
            'Tồn kho tổng giảm đúng số lượng đã đặt');
    } else {
        check(Number(s.total_revenue) >= expectedTotal, `Tổng doanh thu hệ thống (${s.total_revenue}) bao gồm đơn vừa tạo`);
        check(Number(s.total_profit) > 0, `Tổng lợi nhuận > 0 (${s.total_profit})`);
        check(Number(s.total_stock) >= 0, `Tổng tồn kho hiện tại = ${s.total_stock}`);
    }

    /* ---------- KIỂM THỬ NGHIỆP VỤ BỔ SUNG ---------- */
    section('KIỂM THỬ NGHIỆP VỤ BỔ SUNG');

    const badEmail = await call('POST', `${URLS.order}/orders`, {
        token,
        body: { customer_name: 'Test', customer_email: 'email-sai' }
    });
    check(badEmail.status === 400, 'Từ chối tạo đơn khi email không hợp lệ (400)', `nhận ${badEmail.status}`);

    const overStock = await call('POST', `${URLS.order}/order_items`, {
        token,
        body: { order_id: order.id, product_id: p1.id, quantity: stockBefore1 + 1000 }
    });
    check(overStock.status === 400, 'Từ chối thêm mặt hàng vượt quá tồn kho (400)', `nhận ${overStock.status}`);

    const badStatus = await call('PUT', `${URLS.order}/orders/${order.id}`, { token, body: { status: 'shipped' } });
    check(badStatus.status === 400, 'Từ chối trạng thái đơn không hợp lệ (400)', `nhận ${badStatus.status}`);

    const missingReport = await call('GET', `${URLS.report}/reports/orders/999999`, { token });
    check(missingReport.status === 404, 'Trả về 404 khi báo cáo không tồn tại', `nhận ${missingReport.status}`);

    // Hủy đơn phải hoàn lại tồn kho
    const p2Now = await call('GET', `${URLS.product}/products/${p2.id}`, { token });
    const stockBeforeCancel = Number(p2Now.data.data.quantity);
    const cancelOrderRes = await call('POST', `${URLS.order}/orders`, {
        token,
        body: { customer_name: 'Khách hủy đơn', customer_email: 'huy@example.com' }
    });
    ensure(cancelOrderRes.status === 201 && cancelOrderRes.data.data, 'Tạo đơn phục vụ kiểm thử hủy đơn');
    const cancelOrder = cancelOrderRes.data.data;
    const addItem = await call('POST', `${URLS.order}/order_items`, {
        token,
        body: { order_id: cancelOrder.id, product_id: p2.id, quantity: 1, unit_price: price2 }
    });
    ensure(addItem.status === 201, 'Thêm 1 sản phẩm vào đơn kiểm thử hủy');
    const p2AfterAdd = await call('GET', `${URLS.product}/products/${p2.id}`, { token });
    check(Number(p2AfterAdd.data.data.quantity) === stockBeforeCancel - 1, 'Tồn kho giảm 1 khi thêm mặt hàng');
    const cancelRes = await call('PUT', `${URLS.order}/orders/${cancelOrder.id}`, { token, body: { status: 'cancelled' } });
    ensure(cancelRes.status === 200 && cancelRes.data.data.status === 'cancelled', 'Hủy đơn thành công');
    const p2AfterCancel = await call('GET', `${URLS.product}/products/${p2.id}`, { token });
    check(Number(p2AfterCancel.data.data.quantity) === stockBeforeCancel,
        'Hủy đơn hoàn lại tồn kho cho sản phẩm',
        `nhận ${p2AfterCancel.data.data.quantity}, mong đợi ${stockBeforeCancel}`);
    const delRes = await call('DELETE', `${URLS.order}/orders/${cancelOrder.id}`, { token });
    check(delRes.status === 200, 'Dọn dẹp đơn kiểm thử hủy (DELETE /orders/:id)');
}

/* =========================================================
   MAIN
   ========================================================= */
async function main() {
    console.log('================================================================');
    console.log('  KIỂM THỬ QUY TRÌNH MUA HÀNG - BÀI THỰC HÀNH SỐ 6');
    console.log('================================================================');
    console.log(`Cổng sử dụng: Auth ${PORTS.auth} · Product ${PORTS.product} · Order ${PORTS.order} · Report ${PORTS.report}`);
    if (PORTS.product === 5001) {
        console.log('Gợi ý: nếu cổng 5001 đang bị ứng dụng khác chiếm, chạy lại với PRODUCT_PORT=<cổng trống>.');
    }

    let exitCode = 0;

    try {
        await ensureServices();
        await runWorkflowTests();
    } catch (err) {
        console.error(`\n[LỖI] ${err.message}`);
        exitCode = 1;
    } finally {
        console.log('\n================================================================');
        if (stats.total > 0) {
            console.log(`KẾT QUẢ KIỂM THỬ: ${stats.passed}/${stats.total} kiểm tra đạt yêu cầu`);
            if (stats.failures.length) {
                console.log('Các kiểm tra chưa đạt:');
                for (const label of stats.failures) console.log(`  - ${label}`);
            }
        } else {
            console.log('Không thực hiện được kiểm thử (các dịch vụ chưa sẵn sàng).');
        }
        console.log('================================================================');

        stopServices();
        await sleep(400);
        restoreData();
    }

    if (exitCode === 0 && stats.failures.length > 0) exitCode = 1;
    process.exit(exitCode);
}

main();
