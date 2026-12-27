/* =========================================================
   SOA Shop - Ứng dụng client cho quy trình mua hàng (Bài 6)
   Gọi trực tiếp các dịch vụ: Auth (5000), Product (5001),
   Order (5002), Reporting (5003) qua REST API.
   ========================================================= */
(() => {
    'use strict';

    const $ = (selector, root = document) => root.querySelector(selector);
    const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

    const DEFAULT_CONFIG = {
        authUrl: 'http://localhost:5000',
        productUrl: 'http://localhost:5001',
        orderUrl: 'http://localhost:5002',
        reportUrl: 'http://localhost:5003'
    };

    const VND = new Intl.NumberFormat('vi-VN');

    const state = {
        config: { ...DEFAULT_CONFIG },
        token: localStorage.getItem('soa_token') || '',
        user: readStoredJson('soa_user'),
        products: [],
        cart: new Map(),
        pick: new Map(),
        orders: [],
        reports: { summary: null, orders: [], products: [] },
        logs: [],
        activeTab: 'shop',
        workflow: { running: false, steps: [] }
    };

    const STEP_ICON = { done: '✓', error: '✕' };

    const API_PRESETS = [
        { label: 'Lấy danh sách sản phẩm', method: 'GET', base: 'productUrl', path: '/products' },
        { label: 'Tạo đơn hàng', method: 'POST', base: 'orderUrl', path: '/orders', body: { customer_name: 'Khách hàng mới', customer_email: 'khach@example.com' } },
        { label: 'Thêm mặt hàng vào đơn', method: 'POST', base: 'orderUrl', path: '/order_items', body: { order_id: 1, product_id: 1, quantity: 1, unit_price: 599000 } },
        { label: 'Cập nhật tồn kho', method: 'PUT', base: 'productUrl', path: '/products/1', body: { quantity: 20 } },
        { label: 'Cập nhật trạng thái đơn', method: 'PUT', base: 'orderUrl', path: '/orders/1', body: { status: 'completed' } },
        { label: 'Tạo báo cáo đơn hàng', method: 'POST', base: 'reportUrl', path: '/reports/orders', body: { order_id: 1, total_cost: 1000000 } },
        { label: 'Tạo báo cáo sản phẩm', method: 'POST', base: 'reportUrl', path: '/reports/products', body: { product_id: 1, total_sold: 1, revenue: 599000, cost: 420000 } },
        { label: 'Danh sách báo cáo đơn', method: 'GET', base: 'reportUrl', path: '/reports/orders' },
        { label: 'Chi tiết báo cáo đơn', method: 'GET', base: 'reportUrl', path: '/reports/orders/1' },
        { label: 'Danh sách báo cáo sản phẩm', method: 'GET', base: 'reportUrl', path: '/reports/products' },
        { label: 'Chi tiết báo cáo sản phẩm', method: 'GET', base: 'reportUrl', path: '/reports/products/1' },
        { label: 'Thống kê tổng quan', method: 'GET', base: 'reportUrl', path: '/reports/summary' }
    ];

    /* =========================================================
       TIỆN ÍCH
       ========================================================= */
    function readStoredJson(key) {
        try { return JSON.parse(localStorage.getItem(key) || 'null'); } catch (_) { return null; }
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, ch => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[ch]));
    }

    function money(value) {
        const num = Number(value);
        return `${VND.format(Number.isFinite(num) ? num : 0)} ₫`;
    }

    function round2(value) {
        return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
    }

    function formatDate(value) {
        if (!value) return '—';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '—';
        return date.toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
    }

    function timeOnly(value) {
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return '';
        return date.toLocaleTimeString('vi-VN', { hour12: false });
    }

    function initialsOf(name) {
        const words = String(name || 'SP').trim().split(/\s+/).filter(Boolean);
        if (!words.length) return 'SP';
        if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
        return (words[0][0] + words[words.length - 1][0]).toUpperCase();
    }

    function shortUrl(url) {
        try {
            const parsed = new URL(url);
            return `${parsed.host}${parsed.pathname}${parsed.search}`;
        } catch (_) {
            return url;
        }
    }

    function statusLabel(status) {
        return ({ pending: 'Chờ xử lý', completed: 'Hoàn tất', cancelled: 'Đã hủy' })[status] || status;
    }

    function methodClass(method) {
        return `m-${String(method || 'get').toLowerCase()}`;
    }

    function toast(message, type = 'info') {
        const el = $('#toast');
        if (!el) return;
        el.textContent = message;
        el.className = `toast show ${type}`;
        clearTimeout(toast._timer);
        toast._timer = setTimeout(() => el.classList.remove('show'), 3400);
    }

    /* =========================================================
       KHỞI TẠO
       ========================================================= */
    document.addEventListener('DOMContentLoaded', init);

    async function init() {
        await loadConfig();
        bindEvents();
        updateServicePillPorts();
        state.workflow.steps = buildCheckoutSteps([]);
        renderSteps();
        renderAuth();
        renderProducts();
        renderCart();
        renderLogs();
        renderApiPresets();

        const savedName = localStorage.getItem('soa_customer_name');
        const savedEmail = localStorage.getItem('soa_customer_email');
        if (savedName) $('#customerName').value = savedName;
        if (savedEmail) $('#customerEmail').value = savedEmail;

        checkServices();
        setInterval(checkServices, 20000);

        if (state.token) {
            const valid = await verifySession();
            if (valid) await refreshAll(true);
        }
    }

    async function loadConfig() {
        try {
            const res = await fetch('/config', { cache: 'no-store' });
            if (res.ok) {
                const data = await res.json();
                state.config = {
                    authUrl: data.authUrl || DEFAULT_CONFIG.authUrl,
                    productUrl: data.productUrl || DEFAULT_CONFIG.productUrl,
                    orderUrl: data.orderUrl || DEFAULT_CONFIG.orderUrl,
                    reportUrl: data.reportUrl || DEFAULT_CONFIG.reportUrl
                };
            }
        } catch (_) {
            // Mở trực tiếp file index.html: dùng cấu hình mặc định localhost
        }
    }

    function updateServicePillPorts() {
        const map = { auth: state.config.authUrl, product: state.config.productUrl, order: state.config.orderUrl, report: state.config.reportUrl };
        Object.entries(map).forEach(([key, url]) => {
            const pill = $(`.pill[data-service="${key}"] .pill-port`);
            if (pill) {
                try { pill.textContent = `:${new URL(url).port}`; } catch (_) { /* giữ nguyên */ }
            }
        });
    }

    /* =========================================================
       GẮN SỰ KIỆN
       ========================================================= */
    function bindEvents() {
        $('#tabs').addEventListener('click', (event) => {
            const tab = event.target.closest('.tab');
            if (tab) switchTab(tab.dataset.tab);
        });

        $('#btnLogin').addEventListener('click', openLoginModal);
        $('#btnLogout').addEventListener('click', () => {
            clearSession();
            toast('Đã đăng xuất khỏi phiên làm việc', 'info');
        });

        $('#btnRefreshProducts').addEventListener('click', () => loadProducts().then(() => toast('Đã tải lại sản phẩm', 'ok')).catch(err => toast(err.message, 'err')));
        $('#btnRefreshOrders').addEventListener('click', () => loadOrders());
        $('#btnRefreshReports').addEventListener('click', () => loadReports());
        $('#btnCheckout').addEventListener('click', runCheckout);
        $('#btnApiSend').addEventListener('click', sendApiExplorer);
        $('#btnClearLog').addEventListener('click', () => { state.logs = []; renderLogs(); });

        $('#productGrid').addEventListener('click', onProductGridClick);
        $('#cartItems').addEventListener('click', onCartClick);
        $('#ordersTable').addEventListener('click', onOrdersTableClick);
        $('#kpiGrid').addEventListener('click', onKpiClick);
        $('#orderReportsTable').addEventListener('click', onOrderReportsClick);
        $('#productReportsTable').addEventListener('click', onProductReportsClick);
        $('#apiPresets').addEventListener('click', onPresetClick);

        $('#modalClose').addEventListener('click', closeModal);
        $('#modalBackdrop').addEventListener('mousedown', (event) => {
            if (event.target === $('#modalBackdrop')) closeModal();
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') closeModal();
        });

        $('#customerName').addEventListener('input', (event) => localStorage.setItem('soa_customer_name', event.target.value.trim()));
        $('#customerEmail').addEventListener('input', (event) => localStorage.setItem('soa_customer_email', event.target.value.trim()));
    }

    function switchTab(name) {
        state.activeTab = name;
        $$('.tab').forEach(tab => tab.classList.toggle('active', tab.dataset.tab === name));
        $$('.tab-panel').forEach(panel => panel.classList.toggle('active', panel.id === `tab-${name}`));

        if (!state.token) return;
        if (name === 'orders') loadOrders(true);
        if (name === 'reports') loadReports(true);
        if (name === 'shop' && !state.workflow.running) loadProducts().catch(() => {});
    }

    /* =========================================================
       XÁC THỰC (AUTH SERVICE :5000)
       ========================================================= */
    function renderAuth() {
        const logged = Boolean(state.token);
        const userEl = $('#authUser');
        userEl.textContent = logged ? `Xin chào, ${state.user?.userName || 'admin'}` : 'Chưa đăng nhập';
        userEl.classList.toggle('logged', logged);
        $('#btnLogin').classList.toggle('hidden', logged);
        $('#btnLogout').classList.toggle('hidden', !logged);

        const hint = $('#apiTokenHint');
        if (hint) hint.textContent = logged ? 'Token JWT đã sẵn sàng' : 'Chưa có token - hãy đăng nhập';
    }

    async function verifySession() {
        try {
            const res = await fetch(`${state.config.authUrl}/auth`, {
                headers: { Authorization: `Bearer ${state.token}` }
            });
            if (!res.ok) throw new Error('Token không hợp lệ');
            const data = await res.json();
            if (data && data.user) {
                state.user = { id: data.user.id, userName: data.user.userName };
                localStorage.setItem('soa_user', JSON.stringify(state.user));
            }
            renderAuth();
            return true;
        } catch (_) {
            clearSession();
            return false;
        }
    }

    function clearSession() {
        state.token = '';
        state.user = null;
        localStorage.removeItem('soa_token');
        localStorage.removeItem('soa_user');
        state.products = [];
        state.orders = [];
        state.reports = { summary: null, orders: [], products: [] };
        state.cart.clear();
        state.pick.clear();
        renderAuth();
        renderProducts();
        renderCart();
        renderOrders();
        renderReports();
    }

    function openLoginModal() {
        openModal({
            title: 'Đăng nhập hệ thống',
            bodyHtml: `
                <form id="loginForm" class="modal-form">
                    <p class="hint">Xác thực qua Auth Service (${escapeHtml(state.config.authUrl)}). Tài khoản quản trị demo: <b>admin</b> / <b>123</b>.<br>Email khách hàng trong đơn (nguyenvanan@gmail.com, binhtran@gmail.com, lethu@gmail.com) chỉ là thông tin liên hệ, <b>không phải tài khoản đăng nhập</b>.</p>
                    <div class="field">
                        <label for="loginUser">Tài khoản</label>
                        <input id="loginUser" type="text" value="admin" autocomplete="username" required>
                    </div>
                    <div class="field">
                        <label for="loginPass">Mật khẩu</label>
                        <input id="loginPass" type="password" value="123" autocomplete="current-password" required>
                    </div>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-ghost" id="loginCancel">Hủy</button>
                        <button type="submit" class="btn btn-primary" id="loginSubmit">Đăng nhập</button>
                    </div>
                </form>`,
            onMount() {
                $('#loginCancel').addEventListener('click', closeModal);
                $('#loginForm').addEventListener('submit', async (event) => {
                    event.preventDefault();
                    const userName = $('#loginUser').value.trim();
                    const password = $('#loginPass').value;
                    const submitBtn = $('#loginSubmit');
                    submitBtn.disabled = true;
                    submitBtn.textContent = 'Đang đăng nhập...';
                    const t0 = performance.now();
                    try {
                        const res = await fetch(`${state.config.authUrl}/login`, {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ userName, password })
                        });
                        const data = await res.json().catch(() => ({}));
                        logApi({
                            method: 'POST',
                            url: `${state.config.authUrl}/login`,
                            body: { userName, password: '•••' },
                            status: res.status,
                            ok: res.ok,
                            json: { success: data.success, message: data.message, token: data.token ? '***' : undefined },
                            ms: Math.round(performance.now() - t0)
                        });
                        if (!res.ok || !data.token) throw new Error(data.message || 'Đăng nhập thất bại');

                        state.token = data.token;
                        localStorage.setItem('soa_token', data.token);
                        try {
                            const payload = JSON.parse(atob(data.token.split('.')[1]));
                            state.user = { id: payload.id, userName: payload.userName || userName };
                        } catch (_) {
                            state.user = { userName };
                        }
                        localStorage.setItem('soa_user', JSON.stringify(state.user));
                        closeModal();
                        renderAuth();
                        toast('Đăng nhập thành công', 'ok');
                        await refreshAll();
                    } catch (err) {
                        toast(err.message || 'Đăng nhập thất bại', 'err');
                    } finally {
                        submitBtn.disabled = false;
                        submitBtn.textContent = 'Đăng nhập';
                    }
                });
                $('#loginPass').focus();
            }
        });
    }

    /* =========================================================
       GỌI API (CÓ GHI NHẬT KÝ)
       ========================================================= */
    async function api(method, url, options = {}) {
        const { body, auth = true } = options;
        const headers = { Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (auth && state.token) headers.Authorization = `Bearer ${state.token}`;

        const t0 = performance.now();
        let res;
        try {
            res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
        } catch (_) {
            logApi({ method, url, body, status: 0, ok: false, error: 'Không kết nối được tới dịch vụ', ms: Math.round(performance.now() - t0) });
            throw new Error(`Không kết nối được ${url}. Hãy kiểm tra dịch vụ đã chạy chưa.`);
        }

        const ms = Math.round(performance.now() - t0);
        const text = await res.text();
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch (_) { json = text; }

        logApi({ method, url, body, status: res.status, ok: res.ok, json, ms });

        if (res.status === 401 && auth) {
            clearSession();
            toast('Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại.', 'warn');
        }

        if (!res.ok) {
            const error = new Error((json && json.message) || `Yêu cầu thất bại (HTTP ${res.status})`);
            error.status = res.status;
            error.payload = json;
            throw error;
        }
        return json;
    }

    function logApi(entry) {
        state.logs.unshift({ time: new Date().toISOString(), ...entry });
        if (state.logs.length > 150) state.logs.length = 150;
        renderLogs();
    }

    function renderLogs() {
        const wrap = $('#logList');
        if (!wrap) return;
        $('#logCount').textContent = String(state.logs.length);
        if (!state.logs.length) {
            wrap.innerHTML = `<div class="card empty-state"><h4>Chưa có hoạt động</h4><p>Mọi lời gọi API từ giao diện sẽ được ghi lại tại đây.</p></div>`;
            return;
        }
        wrap.innerHTML = state.logs.map(entry => {
            const ok = Boolean(entry.ok);
            const statusText = entry.status ? String(entry.status) : 'ERR';
            const requestPayload = entry.body !== undefined ? entry.body : undefined;
            const responsePayload = entry.error ? { error: entry.error } : entry.json;
            return `
                <details class="log-item">
                    <summary>
                        <span class="method-badge ${methodClass(entry.method)}">${escapeHtml(entry.method)}</span>
                        <span class="log-path" title="${escapeHtml(entry.url)}">${escapeHtml(shortUrl(entry.url))}</span>
                        <span class="log-status ${ok ? 'ok' : 'err'}">${escapeHtml(statusText)}</span>
                        <span class="log-ms">${entry.ms ?? 0} ms</span>
                        <span class="log-time">${escapeHtml(timeOnly(entry.time))}</span>
                    </summary>
                    <div class="log-detail">
                        <div class="log-block">
                            <span>Request${requestPayload !== undefined ? '' : ' (không có body)'}</span>
                            <pre>${escapeHtml(requestPayload !== undefined ? JSON.stringify(requestPayload, null, 2) : '—')}</pre>
                        </div>
                        <div class="log-block">
                            <span>Response</span>
                            <pre>${escapeHtml(responsePayload !== undefined ? JSON.stringify(responsePayload, null, 2).slice(0, 6000) : '—')}</pre>
                        </div>
                    </div>
                </details>`;
        }).join('');
    }

    /* =========================================================
       TRẠNG THÁI DỊCH VỤ
       ========================================================= */
    async function checkServices() {
        const map = {
            auth: state.config.authUrl,
            product: state.config.productUrl,
            order: state.config.orderUrl,
            report: state.config.reportUrl
        };
        await Promise.all(Object.entries(map).map(async ([key, base]) => {
            const pill = $(`.pill[data-service="${key}"]`);
            if (!pill) return;
            let online = false;
            try {
                const res = await fetch(`${base}/`, { signal: AbortSignal.timeout(2500) });
                online = res.ok;
            } catch (_) {
                online = false;
            }
            pill.classList.toggle('online', online);
            pill.classList.toggle('offline', !online);
            pill.title = online ? `${base} đang hoạt động` : `${base} không phản hồi`;
        }));
    }

    /* =========================================================
       SẢN PHẨM (PRODUCT SERVICE :5001)
       ========================================================= */
    async function refreshAll(silent = false) {
        try {
            await Promise.all([loadProducts(), loadOrders(true), loadReports(true)]);
        } catch (err) {
            if (!silent) toast(err.message || 'Không tải được dữ liệu', 'err');
        }
    }

    async function loadProducts() {
        const res = await api('GET', `${state.config.productUrl}/products`);
        state.products = Array.isArray(res.data) ? res.data : [];
        renderProducts();
        renderCart();
    }

    function renderProducts() {
        const grid = $('#productGrid');
        const sub = $('#productsSub');
        if (!grid) return;

        if (!state.token) {
            sub.textContent = 'Cần đăng nhập để xem sản phẩm';
            grid.innerHTML = `
                <div class="empty-state">
                    <h4>Chưa đăng nhập</h4>
                    <p>Đăng nhập để tải danh sách sản phẩm từ Product Service.</p>
                    <button class="btn btn-primary btn-sm" id="emptyLoginBtn" type="button">Đăng nhập ngay</button>
                </div>`;
            const btn = $('#emptyLoginBtn');
            if (btn) btn.addEventListener('click', openLoginModal);
            return;
        }

        if (!state.products.length) {
            sub.textContent = '0 sản phẩm';
            grid.innerHTML = `<div class="empty-state"><h4>Chưa có sản phẩm</h4><p>Product Service chưa trả về sản phẩm nào.</p></div>`;
            return;
        }

        sub.textContent = `${state.products.length} sản phẩm · giá và tồn kho lấy trực tiếp từ Product Service`;

        grid.innerHTML = state.products.map((product, index) => {
            const stock = Number(product.quantity) || 0;
            const pickQty = state.pick.get(product.id) || 1;
            const stockClass = stock === 0 ? 'out' : stock <= 5 ? 'low' : 'ok';
            const stockText = stock === 0 ? 'Hết hàng' : `Còn ${stock}`;
            const hue = (index * 47 + 215) % 360;
            const cost = product.cost !== undefined && product.cost !== null ? product.cost : product.price * 0.7;
            return `
                <article class="product-card" data-id="${product.id}">
                    <div class="thumb" style="--hue:${hue}"><span>${escapeHtml(initialsOf(product.name))}</span></div>
                    <div class="product-body">
                        <div class="product-top">
                            <h4 title="${escapeHtml(product.name)}">${escapeHtml(product.name)}</h4>
                            <span class="stock-tag ${stockClass}">${stockText}</span>
                        </div>
                        <p class="product-desc">${escapeHtml(product.description || 'Chưa có mô tả')}</p>
                        <div class="product-meta">
                            <div>
                                <span class="price">${money(product.price)}</span>
                                <span class="cost-note">Giá vốn ${money(cost)}</span>
                            </div>
                            <div class="qty-picker" aria-label="Số lượng thêm vào giỏ">
                                <button type="button" class="qty-btn" data-action="dec" data-id="${product.id}" ${stock === 0 ? 'disabled' : ''} aria-label="Giảm">&minus;</button>
                                <span class="qty-val">${pickQty}</span>
                                <button type="button" class="qty-btn" data-action="inc" data-id="${product.id}" ${stock === 0 ? 'disabled' : ''} aria-label="Tăng">+</button>
                            </div>
                        </div>
                        <button type="button" class="btn btn-primary btn-block btn-add" data-action="add" data-id="${product.id}" ${stock === 0 ? 'disabled' : ''}>${stock === 0 ? 'Tạm hết hàng' : 'Thêm vào giỏ'}</button>
                    </div>
                </article>`;
        }).join('');
    }

    function onProductGridClick(event) {
        const btn = event.target.closest('[data-action]');
        if (!btn) return;
        const id = Number(btn.dataset.id);
        const product = state.products.find(item => item.id === id);
        if (!product) return;

        const stock = Number(product.quantity) || 0;
        const action = btn.dataset.action;

        if (action === 'inc' || action === 'dec') {
            const current = state.pick.get(id) || 1;
            const next = Math.min(Math.max(stock, 1), Math.max(1, current + (action === 'inc' ? 1 : -1)));
            state.pick.set(id, next);
            renderProducts();
            return;
        }

        if (action === 'add') {
            const qty = state.pick.get(id) || 1;
            const inCart = state.cart.get(id) || 0;
            const total = Math.min(stock, inCart + qty);
            if (total <= inCart) {
                toast('Số lượng trong giỏ đã đạt tồn kho hiện có', 'warn');
                return;
            }
            state.cart.set(id, total);
            state.pick.set(id, 1);
            renderProducts();
            renderCart();
            toast(`Đã thêm "${product.name}" vào giỏ hàng`, 'ok');
        }
    }

    /* =========================================================
       GIỎ HÀNG
       ========================================================= */
    function renderCart() {
        const wrap = $('#cartItems');
        if (!wrap) return;

        // Loại bỏ / giới hạn các sản phẩm không còn đủ tồn kho
        for (const [id, qty] of Array.from(state.cart.entries())) {
            const product = state.products.find(item => item.id === id);
            if (!product || Number(product.quantity) <= 0) {
                state.cart.delete(id);
            } else if (qty > Number(product.quantity)) {
                state.cart.set(id, Number(product.quantity));
            }
        }

        const entries = Array.from(state.cart.entries())
            .map(([id, qty]) => ({ product: state.products.find(item => item.id === id), qty }))
            .filter(entry => entry.product);

        const totalQty = entries.reduce((sum, entry) => sum + entry.qty, 0);
        const totalAmount = entries.reduce((sum, entry) => sum + Number(entry.product.price) * entry.qty, 0);
        $('#cartCount').textContent = String(totalQty);
        $('#cartTotal').textContent = money(totalAmount);

        const checkoutBtn = $('#btnCheckout');
        if (checkoutBtn && !state.workflow.running) checkoutBtn.disabled = entries.length === 0;

        if (!entries.length) {
            wrap.innerHTML = `<p class="cart-empty">Giỏ hàng đang trống. Chọn sản phẩm bên trái để bắt đầu quy trình mua hàng.</p>`;
            return;
        }

        wrap.innerHTML = entries.map(({ product, qty }) => `
            <div class="cart-item">
                <div>
                    <div class="cart-item-name" title="${escapeHtml(product.name)}">${escapeHtml(product.name)}</div>
                    <div class="cart-item-price">${money(product.price)} / sản phẩm</div>
                </div>
                <div class="line-total">${money(Number(product.price) * qty)}</div>
                <div class="cart-item-actions">
                    <div class="qty-picker">
                        <button type="button" class="qty-btn" data-cart-action="dec" data-id="${product.id}" aria-label="Giảm">&minus;</button>
                        <span class="qty-val">${qty}</span>
                        <button type="button" class="qty-btn" data-cart-action="inc" data-id="${product.id}" aria-label="Tăng">+</button>
                    </div>
                    <button type="button" class="remove-btn" data-cart-action="remove" data-id="${product.id}">Bỏ chọn</button>
                </div>
            </div>`).join('');
    }

    function onCartClick(event) {
        const btn = event.target.closest('[data-cart-action]');
        if (!btn) return;
        const id = Number(btn.dataset.id);
        const product = state.products.find(item => item.id === id);
        if (!product) return;
        const stock = Number(product.quantity) || 0;
        const action = btn.dataset.cartAction;
        const current = state.cart.get(id) || 0;

        if (action === 'inc') state.cart.set(id, Math.min(stock, current + 1));
        if (action === 'dec') {
            if (current <= 1) state.cart.delete(id);
            else state.cart.set(id, current - 1);
        }
        if (action === 'remove') state.cart.delete(id);

        renderProducts();
        renderCart();
    }

    /* =========================================================
       QUY TRÌNH MUA HÀNG (BÀI THỰC HÀNH 6)
       ========================================================= */
    function buildCheckoutSteps(cartEntries) {
        const count = cartEntries.length;
        const suffix = count ? ` ×${count}` : '';
        return [
            { title: 'Lấy danh sách sản phẩm', meta: 'GET /products', status: 'pending', detail: '' },
            { title: 'Tạo đơn hàng', meta: 'POST /orders', status: 'pending', detail: '' },
            { title: 'Thêm mặt hàng vào đơn', meta: `POST /order_items${suffix}`, status: 'pending', detail: '' },
            { title: 'Cập nhật tồn kho', meta: `PUT /products/:id${suffix}`, status: 'pending', detail: '' },
            { title: 'Xác nhận thanh toán & giao hàng', meta: 'PUT /orders/:id', status: 'pending', detail: '' },
            { title: 'Tạo báo cáo đơn hàng', meta: 'POST /reports/orders', status: 'pending', detail: '' },
            { title: 'Tạo báo cáo sản phẩm', meta: `POST /reports/products${suffix}`, status: 'pending', detail: '' },
            { title: 'Thống kê bán hàng', meta: 'GET /reports/summary', status: 'pending', detail: '' }
        ];
    }

    function renderSteps() {
        const list = $('#workflowSteps');
        if (!list) return;
        list.innerHTML = state.workflow.steps.map((step, index) => {
            const icon = step.status === 'done' ? STEP_ICON.done : step.status === 'error' ? STEP_ICON.error : String(index + 1);
            return `
                <li class="step ${step.status}">
                    <span class="step-dot">${icon}</span>
                    <div class="step-content">
                        <div class="step-title">${escapeHtml(step.title)}</div>
                        <div class="step-meta">${escapeHtml(step.meta)}</div>
                        ${step.detail ? `<div class="step-detail">${escapeHtml(step.detail)}</div>` : ''}
                    </div>
                </li>`;
        }).join('');
    }

    async function runStep(step, task) {
        step.status = 'running';
        step.detail = '';
        renderSteps();
        try {
            const detail = await task();
            step.status = 'done';
            step.detail = detail || '';
            renderSteps();
        } catch (err) {
            step.status = 'error';
            step.detail = err.message || 'Lỗi không xác định';
            renderSteps();
            throw err;
        }
    }

    function setWorkflowState(text, type) {
        const el = $('#workflowState');
        if (!el) return;
        el.textContent = text;
        el.className = `workflow-state${type ? ' ' + type : ''}`;
    }

    function setCheckoutBusy(busy) {
        const btn = $('#btnCheckout');
        if (!btn) return;
        btn.classList.toggle('loading', busy);
        btn.disabled = busy;
    }

    async function runCheckout() {
        if (state.workflow.running) return;

        if (!state.token) {
            toast('Vui lòng đăng nhập trước khi đặt hàng', 'warn');
            openLoginModal();
            return;
        }

        const cartEntries = Array.from(state.cart.entries())
            .map(([id, qty]) => ({ product: state.products.find(item => item.id === id), qty }))
            .filter(entry => entry.product);

        if (!cartEntries.length) {
            toast('Giỏ hàng đang trống', 'warn');
            return;
        }

        const name = $('#customerName').value.trim();
        const email = $('#customerEmail').value.trim();
        if (!name) {
            toast('Vui lòng nhập tên khách hàng', 'warn');
            $('#customerName').focus();
            return;
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            toast('Email khách hàng không hợp lệ', 'warn');
            $('#customerEmail').focus();
            return;
        }

        state.workflow.running = true;
        setCheckoutBusy(true);
        const steps = buildCheckoutSteps(cartEntries);
        state.workflow.steps = steps;
        renderSteps();
        $('#workflowResult').innerHTML = '';
        setWorkflowState('Đang chạy quy trình...', 'running');
        const workflowCard = document.querySelector('.workflow-card');
        if (workflowCard && typeof workflowCard.scrollIntoView === 'function') {
            workflowCard.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }

        const cfg = state.config;
        let order = null;
        let orderReport = null;
        let productReports = [];
        let summary = null;

        try {
            // Bước 1: GET /products - lấy giá và tồn kho mới nhất tại thời điểm đặt hàng
            await runStep(steps[0], async () => {
                const res = await api('GET', `${cfg.productUrl}/products`);
                const fresh = Array.isArray(res.data) ? res.data : [];
                state.products = fresh;
                for (const entry of cartEntries) {
                    const latest = fresh.find(item => item.id === entry.product.id);
                    if (!latest) throw new Error(`Sản phẩm "${entry.product.name}" không còn tồn tại`);
                    if (Number(latest.quantity) < entry.qty) {
                        throw new Error(`"${latest.name}" chỉ còn ${latest.quantity} sản phẩm (bạn chọn ${entry.qty})`);
                    }
                    entry.product = latest;
                }
                renderProducts();
                return `Đã tải ${fresh.length} sản phẩm · đủ tồn kho cho ${cartEntries.length} mặt hàng`;
            });

            // Bước 2: POST /orders - tạo đơn hàng
            await runStep(steps[1], async () => {
                const res = await api('POST', `${cfg.orderUrl}/orders`, {
                    body: { customer_name: name, customer_email: email }
                });
                order = res.data;
                return `Đơn #${order.id} đã tạo (trạng thái ${order.status}, tổng tiền ${money(order.total_amount)})`;
            });

            // Bước 3: POST /order_items - thêm từng sản phẩm vào đơn
            await runStep(steps[2], async () => {
                const created = [];
                for (const entry of cartEntries) {
                    const res = await api('POST', `${cfg.orderUrl}/order_items`, {
                        body: {
                            order_id: order.id,
                            product_id: entry.product.id,
                            quantity: entry.qty,
                            unit_price: entry.product.price
                        }
                    });
                    created.push(res.data);
                }
                order.items = created;
                order.total_amount = round2(created.reduce((sum, item) => sum + Number(item.total_price || 0), 0));
                return `Đã thêm ${created.length} mặt hàng · tổng tiền ${money(order.total_amount)}`;
            });

            // Bước 4: PUT /products/:id - cập nhật lại số lượng tồn kho
            await runStep(steps[3], async () => {
                const updated = [];
                for (const entry of cartEntries) {
                    const newStock = Math.max(0, Number(entry.product.quantity) - entry.qty);
                    const res = await api('PUT', `${cfg.productUrl}/products/${entry.product.id}`, {
                        body: { quantity: newStock }
                    });
                    updated.push(`${res.data.name}: còn ${res.data.quantity}`);
                }
                state.products = state.products.map(product => {
                    const entry = cartEntries.find(item => item.product.id === product.id);
                    return entry ? { ...product, quantity: Math.max(0, Number(product.quantity) - entry.qty) } : product;
                });
                renderProducts();
                renderCart();
                return `Đã cập nhật tồn kho: ${updated.join(' · ')}`;
            });

            // Bước 5: PUT /orders/:id - cập nhật trạng thái sau thanh toán & vận chuyển
            await runStep(steps[4], async () => {
                const res = await api('PUT', `${cfg.orderUrl}/orders/${order.id}`, {
                    body: { status: 'completed' }
                });
                order = { ...order, ...res.data };
                return `Đơn #${order.id} chuyển sang "${res.data.status}" sau khi thanh toán & vận chuyển`;
            });

            // Bước 6: POST /reports/orders - tạo báo cáo đơn hàng
            await runStep(steps[5], async () => {
                const totalCost = round2(cartEntries.reduce((sum, entry) => {
                    const unitCost = Number(entry.product.cost ?? entry.product.price * 0.7);
                    return sum + unitCost * entry.qty;
                }, 0));
                const res = await api('POST', `${cfg.reportUrl}/reports/orders`, {
                    body: { order_id: order.id, total_cost: totalCost }
                });
                orderReport = res.data;
                return `Báo cáo đơn #${orderReport.id}: doanh thu ${money(orderReport.total_revenue)} · chi phí ${money(orderReport.total_cost)} · lợi nhuận ${money(orderReport.total_profit)}`;
            });

            // Bước 7: POST /reports/products - tạo báo cáo cho từng sản phẩm
            await runStep(steps[6], async () => {
                productReports = [];
                for (const entry of cartEntries) {
                    const unitCost = Number(entry.product.cost ?? entry.product.price * 0.7);
                    const res = await api('POST', `${cfg.reportUrl}/reports/products`, {
                        body: {
                            product_id: entry.product.id,
                            total_sold: entry.qty,
                            revenue: round2(Number(entry.product.price) * entry.qty),
                            cost: round2(unitCost * entry.qty)
                        }
                    });
                    productReports.push(res.data);
                }
                return `Đã tạo ${productReports.length} báo cáo sản phẩm (${productReports.map(item => '#' + item.id).join(', ')})`;
            });

            // Bước 8: GET /reports/summary + chi tiết báo cáo đơn hàng
            await runStep(steps[7], async () => {
                const [summaryRes, detailRes] = await Promise.all([
                    api('GET', `${cfg.reportUrl}/reports/summary`),
                    api('GET', `${cfg.reportUrl}/reports/orders/${orderReport.id}`)
                ]);
                summary = summaryRes.data;
                orderReport = detailRes.data;
                await Promise.all([loadOrders(true), loadReports(true)]);
                return `Doanh thu ${money(summary.total_revenue)} · lợi nhuận ${money(summary.total_profit)} · tồn kho ${summary.total_stock}`;
            });

            state.cart.clear();
            renderProducts();
            renderCart();
            renderWorkflowResult({ order, orderReport, productReports, summary });
            setWorkflowState('Hoàn tất', 'done');
            toast(`Đặt hàng thành công! Đơn #${order.id} đã hoàn tất quy trình.`, 'ok');
        } catch (err) {
            setWorkflowState('Quy trình bị dừng', 'error');
            toast(err.message || 'Quy trình thất bại', 'err');
        } finally {
            state.workflow.running = false;
            setCheckoutBusy(false);
            const btn = $('#btnCheckout');
            if (btn) btn.disabled = state.cart.size === 0;
        }
    }

    function renderWorkflowResult({ order, orderReport, productReports, summary }) {
        const wrap = $('#workflowResult');
        if (!wrap) return;
        wrap.innerHTML = `
            <div class="result-card">
                <div class="result-title"><span class="ok-dot"></span> Quy trình hoàn tất thành công</div>
                <dl class="result-grid">
                    <div><dt>Mã đơn</dt><dd>#${order.id}</dd></div>
                    <div><dt>Trạng thái</dt><dd><span class="status-badge completed">${escapeHtml(statusLabel(order.status))}</span></dd></div>
                    <div><dt>Tổng tiền</dt><dd>${money(order.total_amount)}</dd></div>
                    <div><dt>Mặt hàng</dt><dd>${(order.items || []).length}</dd></div>
                    <div><dt>Báo cáo đơn</dt><dd>#${orderReport.id}</dd></div>
                    <div><dt>Báo cáo SP</dt><dd>${productReports.map(item => '#' + item.id).join(', ')}</dd></div>
                    <div><dt>Doanh thu</dt><dd>${money(summary.total_revenue)}</dd></div>
                    <div><dt>Lợi nhuận</dt><dd>${money(summary.total_profit)}</dd></div>
                </dl>
                <div class="result-actions">
                    <button class="btn btn-ghost btn-sm" id="btnGoOrders" type="button">Xem đơn hàng</button>
                    <button class="btn btn-ghost btn-sm" id="btnGoReports" type="button">Xem báo cáo</button>
                </div>
            </div>`;
        $('#btnGoOrders').addEventListener('click', () => switchTab('orders'));
        $('#btnGoReports').addEventListener('click', () => switchTab('reports'));
    }

    /* =========================================================
       ĐƠN HÀNG (ORDER SERVICE :5002)
       ========================================================= */
    async function loadOrders(silent = false) {
        if (!state.token) { renderOrders(); return; }
        try {
            const res = await api('GET', `${state.config.orderUrl}/orders`);
            state.orders = Array.isArray(res.data) ? res.data : [];
            renderOrders();
        } catch (err) {
            if (!silent) toast(err.message || 'Không tải được đơn hàng', 'err');
        }
    }

    function renderOrders() {
        const wrap = $('#ordersTable');
        if (!wrap) return;

        if (!state.token) {
            wrap.innerHTML = `<div class="empty-state"><h4>Chưa đăng nhập</h4><p>Đăng nhập để xem danh sách đơn hàng.</p></div>`;
            return;
        }
        if (!state.orders.length) {
            wrap.innerHTML = `<div class="empty-state"><h4>Chưa có đơn hàng</h4><p>Hãy đặt hàng ở tab Mua hàng để bắt đầu quy trình.</p></div>`;
            return;
        }

        const rows = state.orders.slice().sort((a, b) => b.id - a.id).map(order => {
            const actions = order.status === 'pending'
                ? `<button class="btn btn-primary btn-xs" data-order-action="complete" data-id="${order.id}" type="button">Hoàn thành</button>
                   <button class="btn btn-danger-ghost btn-xs" data-order-action="cancel" data-id="${order.id}" type="button">Hủy đơn</button>`
                : '';
            return `
                <tr>
                    <td><b>#${order.id}</b></td>
                    <td>
                        <div class="cell-strong">${escapeHtml(order.customer_name)}</div>
                        <div class="cell-sub">${escapeHtml(order.customer_email)}</div>
                    </td>
                    <td class="cell-num">${money(order.total_amount)}</td>
                    <td><span class="status-badge ${escapeHtml(order.status)}">${escapeHtml(statusLabel(order.status))}</span></td>
                    <td class="cell-sub">${escapeHtml(formatDate(order.created_at))}</td>
                    <td class="cell-actions">
                        <button class="btn btn-ghost btn-xs" data-order-action="detail" data-id="${order.id}" type="button">Chi tiết</button>
                        ${actions}
                    </td>
                </tr>`;
        }).join('');

        wrap.innerHTML = `
            <div class="table-scroll">
                <table class="table">
                    <thead>
                        <tr><th>Mã đơn</th><th>Khách hàng</th><th class="cell-num">Tổng tiền</th><th>Trạng thái</th><th>Ngày tạo</th><th></th></tr>
                    </thead>
                    <tbody>${rows}</tbody>
                </table>
            </div>`;
    }

    function onOrdersTableClick(event) {
        const btn = event.target.closest('[data-order-action]');
        if (!btn) return;
        const id = Number(btn.dataset.id);
        const action = btn.dataset.orderAction;
        if (action === 'detail') showOrderDetail(id);
        if (action === 'complete') updateOrderStatus(id, 'completed');
        if (action === 'cancel') updateOrderStatus(id, 'cancelled');
    }

    async function showOrderDetail(id) {
        try {
            const res = await api('GET', `${state.config.orderUrl}/orders/${id}`);
            const order = res.data;
            const items = Array.isArray(order.items) ? order.items : [];
            const bodyHtml = `
                <div class="detail-head">
                    <span class="status-badge ${escapeHtml(order.status)}">${escapeHtml(statusLabel(order.status))}</span>
                    <span class="detail-total">${money(order.total_amount)}</span>
                </div>
                <div class="detail-grid">
                    <div><span>Khách hàng</span><b>${escapeHtml(order.customer_name)}</b></div>
                    <div><span>Email</span><b>${escapeHtml(order.customer_email)}</b></div>
                    <div><span>Ngày tạo</span><b>${escapeHtml(formatDate(order.created_at))}</b></div>
                    <div><span>Cập nhật gần nhất</span><b>${escapeHtml(formatDate(order.updated_at))}</b></div>
                </div>
                <h4 class="detail-subtitle">Mặt hàng (${items.length})</h4>
                <div class="table-scroll">
                    <table class="table table-compact">
                        <thead><tr><th>SP</th><th>Sản phẩm</th><th class="cell-num">SL</th><th class="cell-num">Đơn giá</th><th class="cell-num">Thành tiền</th></tr></thead>
                        <tbody>
                            ${items.length
                                ? items.map(item => `
                                    <tr>
                                        <td>#${item.product_id}</td>
                                        <td>${escapeHtml(item.product_name || '—')}</td>
                                        <td class="cell-num">${item.quantity}</td>
                                        <td class="cell-num">${money(item.unit_price)}</td>
                                        <td class="cell-num">${money(item.total_price)}</td>
                                    </tr>`).join('')
                                : '<tr><td colspan="5" class="cell-sub">Đơn hàng chưa có mặt hàng.</td></tr>'}
                        </tbody>
                    </table>
                </div>`;
            openModal({ title: `Chi tiết đơn hàng #${order.id}`, bodyHtml, wide: true });
        } catch (err) {
            toast(err.message || 'Không lấy được chi tiết đơn hàng', 'err');
        }
    }

    async function updateOrderStatus(id, status) {
        if (status === 'cancelled' && !window.confirm(`Hủy đơn #${id}? Tồn kho của các sản phẩm trong đơn sẽ được hoàn lại.`)) {
            return;
        }
        try {
            await api('PUT', `${state.config.orderUrl}/orders/${id}`, { body: { status } });
            toast(status === 'completed'
                ? `Đơn #${id} đã hoàn tất thanh toán & giao hàng`
                : `Đơn #${id} đã hủy và hoàn lại tồn kho`, 'ok');
            await Promise.all([loadOrders(true), loadProducts().catch(() => {})]);
            if (state.reports.summary) loadReports(true);
        } catch (err) {
            toast(err.message || 'Cập nhật trạng thái thất bại', 'err');
        }
    }

    /* =========================================================
       BÁO CÁO (REPORTING SERVICE :5003)
       ========================================================= */
    async function loadReports(silent = false) {
        if (!state.token) { renderReports(); return; }
        try {
            const [summaryRes, orderRes, productRes] = await Promise.all([
                api('GET', `${state.config.reportUrl}/reports/summary`),
                api('GET', `${state.config.reportUrl}/reports/orders`),
                api('GET', `${state.config.reportUrl}/reports/products`)
            ]);
            state.reports = {
                summary: summaryRes.data || null,
                orders: Array.isArray(orderRes.data) ? orderRes.data : [],
                products: Array.isArray(productRes.data) ? productRes.data : []
            };
            renderReports();
        } catch (err) {
            if (!silent) toast(err.message || 'Không tải được báo cáo', 'err');
        }
    }

    function renderReports() {
        const { summary, orders, products } = state.reports;
        const kpi = $('#kpiGrid');
        if (kpi) {
            if (!state.token) {
                kpi.innerHTML = `<div class="card empty-state"><h4>Chưa đăng nhập</h4><p>Đăng nhập để xem báo cáo &amp; thống kê bán hàng.</p></div>`;
            } else if (!summary) {
                kpi.innerHTML = `<div class="card empty-state"><h4>Chưa có dữ liệu thống kê</h4><p>Hãy đặt hàng hoặc nhấn Tải lại để lấy dữ liệu từ Reporting Service.</p></div>`;
            } else {
                const cards = [
                    { label: 'Sản phẩm', value: summary.total_products ?? '—', unit: 'sản phẩm trong hệ thống', tone: 'sky', action: 'products', hint: 'Bấm để mở trang mua hàng' },
                    { label: 'Tồn kho', value: summary.total_stock ?? 0, unit: 'đơn vị (tổng số lượng)', tone: 'indigo', action: 'stock', hint: 'Bấm để xem chi tiết tồn kho' },
                    { label: 'Đã bán', value: summary.total_sold ?? 0, unit: 'sản phẩm (đơn hoàn tất)', tone: 'teal' },
                    { label: 'Doanh thu', value: money(summary.total_revenue), tone: 'green' },
                    { label: 'Chi phí', value: money(summary.total_cost), tone: 'amber' },
                    { label: 'Lợi nhuận', value: money(summary.total_profit), tone: 'violet' }
                ];
                kpi.innerHTML = cards.map(card => {
                    const valueHtml = typeof card.value === 'number' ? VND.format(card.value) : card.value;
                    if (card.action) {
                        return `
                            <button type="button" class="kpi-card kpi-card-btn tone-${card.tone}" data-kpi-action="${card.action}">
                                <span class="kpi-label">${card.label}</span>
                                <strong class="kpi-value">${valueHtml}</strong>
                                ${card.unit ? `<span class="kpi-unit">${card.unit}</span>` : ''}
                                ${card.hint ? `<span class="kpi-hint">${card.hint}</span>` : ''}
                            </button>`;
                    }
                    return `
                        <div class="kpi-card tone-${card.tone}">
                            <span class="kpi-label">${card.label}</span>
                            <strong class="kpi-value">${valueHtml}</strong>
                            ${card.unit ? `<span class="kpi-unit">${card.unit}</span>` : ''}
                        </div>`;
                }).join('');
            }
        }

        const orderWrap = $('#orderReportsTable');
        if (orderWrap) {
            const countEl = $('#orderReportsCount');
            if (countEl) {
                countEl.textContent = summary
                    ? `${orders.length} báo cáo · ${summary.completed_orders ?? 0}/${summary.total_orders ?? 0} đơn hoàn tất`
                    : `${orders.length} báo cáo`;
            }
            if (!orders.length) {
                orderWrap.innerHTML = `<div class="empty-state">${state.token ? 'Chưa có báo cáo đơn hàng nào.' : 'Đăng nhập để xem báo cáo.'}</div>`;
            } else {
                orderWrap.innerHTML = `
                    <div class="table-scroll">
                        <table class="table">
                            <thead><tr><th>Mã BC</th><th>Đơn hàng</th><th class="cell-num">Doanh thu</th><th class="cell-num">Chi phí</th><th class="cell-num">Lợi nhuận</th><th>Ngày tạo</th><th></th></tr></thead>
                            <tbody>
                                ${orders.slice().sort((a, b) => b.id - a.id).map(report => `
                                    <tr>
                                        <td><b>#${report.id}</b></td>
                                        <td>Đơn #${report.order_id}</td>
                                        <td class="cell-num">${money(report.total_revenue)}</td>
                                        <td class="cell-num">${money(report.total_cost)}</td>
                                        <td class="cell-num"><b>${money(report.total_profit)}</b></td>
                                        <td class="cell-sub">${escapeHtml(formatDate(report.created_at))}</td>
                                        <td class="cell-actions"><button class="btn btn-ghost btn-xs" data-report-order="${report.id}" type="button">Chi tiết</button></td>
                                    </tr>`).join('')}
                            </tbody>
                        </table>
                    </div>`;
            }
        }

        const productWrap = $('#productReportsTable');
        if (productWrap) {
            const countEl = $('#productReportsCount');
            if (countEl) countEl.textContent = `${products.length} báo cáo`;
            if (!products.length) {
                productWrap.innerHTML = `<div class="empty-state">${state.token ? 'Chưa có báo cáo sản phẩm nào.' : 'Đăng nhập để xem báo cáo.'}</div>`;
            } else {
                productWrap.innerHTML = `
                    <div class="table-scroll">
                        <table class="table">
                            <thead><tr><th>Mã BC</th><th>Sản phẩm</th><th class="cell-num">Đã bán</th><th class="cell-num">Doanh thu</th><th class="cell-num">Chi phí</th><th class="cell-num">Lợi nhuận</th><th></th></tr></thead>
                            <tbody>
                                ${products.slice().sort((a, b) => b.id - a.id).map(report => `
                                    <tr>
                                        <td><b>#${report.id}</b></td>
                                        <td>
                                            <div class="cell-strong">${escapeHtml(report.product_name || `Sản phẩm #${report.product_id}`)}</div>
                                            <div class="cell-sub">SP #${report.product_id} · ${report.order_report_id ? `Chi tiết theo BC đơn #${report.order_report_id}` : 'Báo cáo tổng hợp theo sản phẩm'}</div>
                                        </td>
                                        <td class="cell-num">${report.total_sold}</td>
                                        <td class="cell-num">${money(report.revenue)}</td>
                                        <td class="cell-num">${money(report.cost)}</td>
                                        <td class="cell-num"><b>${money(report.profit)}</b></td>
                                        <td class="cell-actions"><button class="btn btn-ghost btn-xs" data-report-product="${report.id}" type="button">Chi tiết</button></td>
                                    </tr>`).join('')}
                            </tbody>
                        </table>
                    </div>`;
            }
        }
    }

    function onKpiClick(event) {
        const card = event.target.closest('[data-kpi-action]');
        if (!card) return;
        const action = card.dataset.kpiAction;
        if (action === 'products') switchTab('shop');
        if (action === 'stock') showStockDetail();
    }

    async function showStockDetail() {
        try {
            const res = await api('GET', `${state.config.productUrl}/products`);
            const products = Array.isArray(res.data) ? res.data : [];
            state.products = products;
            renderProducts();
            renderCart();

            const totalQty = products.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0);
            const totalValue = products.reduce((sum, p) => sum + (Number(p.quantity) || 0) * (Number(p.price) || 0), 0);
            const rows = products.map(p => {
                const quantity = Number(p.quantity) || 0;
                return `
                    <tr>
                        <td><b>#${p.id}</b></td>
                        <td>${escapeHtml(p.name)}</td>
                        <td class="cell-num">${quantity}</td>
                        <td class="cell-num">${money(p.price)}</td>
                        <td class="cell-num">${money(quantity * (Number(p.price) || 0))}</td>
                    </tr>`;
            }).join('');

            const bodyHtml = `
                <p class="hint" style="margin-bottom:12px">Tồn kho = tổng số lượng của ${products.length} sản phẩm trong Product Service (lấy trực tiếp tại thời điểm xem).</p>
                <div class="table-scroll">
                    <table class="table table-compact">
                        <thead><tr><th>Mã</th><th>Sản phẩm</th><th class="cell-num">SL tồn</th><th class="cell-num">Giá bán</th><th class="cell-num">Giá trị tồn</th></tr></thead>
                        <tbody>${rows || '<tr><td colspan="5" class="cell-sub">Chưa có sản phẩm.</td></tr>'}</tbody>
                        <tfoot>
                            <tr>
                                <td colspan="2"><b>Tổng cộng (${products.length} sản phẩm)</b></td>
                                <td class="cell-num"><b>${totalQty}</b></td>
                                <td></td>
                                <td class="cell-num"><b>${money(totalValue)}</b></td>
                            </tr>
                        </tfoot>
                    </table>
                </div>`;
            openModal({ title: 'Chi tiết tồn kho', bodyHtml, wide: true });
        } catch (err) {
            toast(err.message || 'Không lấy được dữ liệu tồn kho', 'err');
        }
    }

    function onOrderReportsClick(event) {
        const btn = event.target.closest('[data-report-order]');
        if (btn) showOrderReport(Number(btn.dataset.reportOrder));
    }

    function onProductReportsClick(event) {
        const btn = event.target.closest('[data-report-product]');
        if (btn) showProductReport(Number(btn.dataset.reportProduct));
    }

    async function showOrderReport(id) {
        try {
            const res = await api('GET', `${state.config.reportUrl}/reports/orders/${id}`);
            const report = res.data;
            const productReports = Array.isArray(report.product_reports) ? report.product_reports : [];
            const bodyHtml = `
                <div class="detail-head">
                    <span class="cell-sub">Báo cáo đơn hàng #${report.id} · Đơn #${report.order_id}</span>
                    <span class="detail-total">${money(report.total_profit)}</span>
                </div>
                <div class="detail-grid">
                    <div><span>Doanh thu</span><b>${money(report.total_revenue)}</b></div>
                    <div><span>Chi phí</span><b>${money(report.total_cost)}</b></div>
                    <div><span>Lợi nhuận</span><b>${money(report.total_profit)}</b></div>
                    <div><span>Ngày tạo</span><b>${escapeHtml(formatDate(report.created_at))}</b></div>
                </div>
                <h4 class="detail-subtitle">Chi tiết theo sản phẩm (${productReports.length})</h4>
                <div class="table-scroll">
                    <table class="table table-compact">
                        <thead><tr><th>SP</th><th class="cell-num">SL bán</th><th class="cell-num">Doanh thu</th><th class="cell-num">Chi phí</th><th class="cell-num">Lợi nhuận</th></tr></thead>
                        <tbody>
                            ${productReports.length
                                ? productReports.map(item => `
                                    <tr>
                                        <td>#${item.product_id}</td>
                                        <td class="cell-num">${item.total_sold}</td>
                                        <td class="cell-num">${money(item.revenue)}</td>
                                        <td class="cell-num">${money(item.cost)}</td>
                                        <td class="cell-num">${money(item.profit)}</td>
                                    </tr>`).join('')
                                : '<tr><td colspan="5" class="cell-sub">Không có chi tiết sản phẩm kèm theo.</td></tr>'}
                        </tbody>
                    </table>
                </div>`;
            openModal({ title: `Chi tiết báo cáo đơn hàng #${report.id}`, bodyHtml, wide: true });
        } catch (err) {
            toast(err.message || 'Không lấy được chi tiết báo cáo', 'err');
        }
    }

    async function showProductReport(id) {
        try {
            const res = await api('GET', `${state.config.reportUrl}/reports/products/${id}`);
            const report = res.data;
            const bodyHtml = `
                <div class="detail-head">
                    <span class="cell-sub">Báo cáo sản phẩm #${report.id}</span>
                    <span class="detail-total">${money(report.profit)}</span>
                </div>
                <div class="detail-grid">
                    <div><span>Sản phẩm</span><b>${escapeHtml(report.product_name || `Sản phẩm #${report.product_id}`)}</b></div>
                    <div><span>Mã sản phẩm</span><b>#${report.product_id}</b></div>
                    <div><span>Số lượng đã bán</span><b>${report.total_sold}</b></div>
                    <div><span>Tồn kho hiện tại</span><b>${report.stock_quantity ?? '—'}</b></div>
                    <div><span>Doanh thu</span><b>${money(report.revenue)}</b></div>
                    <div><span>Chi phí</span><b>${money(report.cost)}</b></div>
                    <div><span>Lợi nhuận</span><b>${money(report.profit)}</b></div>
                    <div><span>Ngày tạo</span><b>${escapeHtml(formatDate(report.created_at))}</b></div>
                </div>
                ${report.order_report_id ? `<p class="hint">Báo cáo này gắn với báo cáo đơn hàng #${report.order_report_id}.</p>` : ''}`;
            openModal({ title: `Chi tiết báo cáo sản phẩm #${report.id}`, bodyHtml });
        } catch (err) {
            toast(err.message || 'Không lấy được chi tiết báo cáo', 'err');
        }
    }

    /* =========================================================
       KIỂM THỬ API (MINI POSTMAN)
       ========================================================= */
    function renderApiPresets() {
        const wrap = $('#apiPresets');
        if (!wrap) return;
        wrap.innerHTML = API_PRESETS.map((preset, index) => `
            <button class="preset-item" type="button" data-preset="${index}">
                <span class="method-badge ${methodClass(preset.method)}">${preset.method}</span>
                <span>${escapeHtml(preset.label)}</span>
            </button>`).join('');
    }

    function onPresetClick(event) {
        const btn = event.target.closest('[data-preset]');
        if (!btn) return;
        const preset = API_PRESETS[Number(btn.dataset.preset)];
        if (!preset) return;
        $('#apiMethod').value = preset.method;
        $('#apiUrl').value = `${state.config[preset.base]}${preset.path}`;
        $('#apiBody').value = preset.body ? JSON.stringify(preset.body, null, 2) : '';
        $('#apiResponse').textContent = 'Chưa có phản hồi.';
        $('#apiMeta').textContent = '';
    }

    async function sendApiExplorer() {
        const method = $('#apiMethod').value;
        let url = $('#apiUrl').value.trim();
        if (!url) {
            toast('Vui lòng nhập URL cần gọi', 'warn');
            return;
        }
        if (!/^https?:\/\//i.test(url)) {
            url = `${state.config.productUrl}${url.startsWith('/') ? url : '/' + url}`;
        }

        const rawBody = $('#apiBody').value.trim();
        let body;
        if (rawBody) {
            try {
                body = JSON.parse(rawBody);
            } catch (err) {
                toast('Body không phải JSON hợp lệ: ' + err.message, 'err');
                return;
            }
        }

        const useAuth = $('#apiAuth').checked;
        const headers = { Accept: 'application/json' };
        if (body !== undefined) headers['Content-Type'] = 'application/json';
        if (useAuth && state.token) headers.Authorization = `Bearer ${state.token}`;

        const out = $('#apiResponse');
        const meta = $('#apiMeta');
        const sendBtn = $('#btnApiSend');
        sendBtn.disabled = true;
        meta.textContent = 'Đang gửi...';
        out.textContent = '';
        const t0 = performance.now();

        try {
            const res = await fetch(url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
            const ms = Math.round(performance.now() - t0);
            const text = await res.text();
            let json = null;
            try { json = text ? JSON.parse(text) : null; } catch (_) { json = text; }

            logApi({ method, url, body, status: res.status, ok: res.ok, json, ms });
            meta.innerHTML = `<span class="status-code ${res.ok ? 'ok' : 'err'}">${res.status} ${escapeHtml(res.statusText)}</span><span>${ms} ms</span>`;
            out.textContent = typeof json === 'string' ? json : JSON.stringify(json, null, 2);

            if (res.status === 401 && useAuth) clearSession();
        } catch (err) {
            const ms = Math.round(performance.now() - t0);
            logApi({ method, url, body, status: 0, ok: false, error: err.message, ms });
            meta.innerHTML = `<span class="status-code err">Lỗi mạng</span><span>${ms} ms</span>`;
            out.textContent = `Không gọi được ${url}\n${err.message}`;
        } finally {
            sendBtn.disabled = false;
        }
    }

    /* =========================================================
       MODAL
       ========================================================= */
    function openModal({ title, bodyHtml, onMount, wide = false }) {
        $('#modalTitle').textContent = title;
        $('#modalBody').innerHTML = bodyHtml;
        $('#modalBox').classList.toggle('modal-wide', Boolean(wide));
        $('#modalBackdrop').classList.remove('hidden');
        document.body.classList.add('modal-open');
        if (typeof onMount === 'function') onMount();
    }

    function closeModal() {
        const backdrop = $('#modalBackdrop');
        if (!backdrop || backdrop.classList.contains('hidden')) return;
        backdrop.classList.add('hidden');
        $('#modalBody').innerHTML = '';
        document.body.classList.remove('modal-open');
    }
})();
