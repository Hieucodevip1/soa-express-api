const express = require('express');
const cors = require('cors');
const path = require('path');
require('dotenv').config();

const app = express();
// Cổng riêng cho giao diện client (Bài thực hành 6)
const PORT = process.env.CLIENT_PORT || 5004;

// Địa chỉ các dịch vụ backend (có thể thay đổi qua .env khi cần)
const AUTH_URL = process.env.AUTH_SERVICE_URL || `http://localhost:${process.env.PORT || 5000}`;
const PRODUCT_URL = process.env.PRODUCT_SERVICE_URL || `http://localhost:${process.env.PRODUCT_PORT || 5001}`;
const ORDER_URL = process.env.ORDER_SERVICE_URL || `http://localhost:${process.env.ORDER_PORT || 5002}`;
const REPORT_URL = process.env.REPORT_SERVICE_URL || `http://localhost:${process.env.REPORT_PORT || 5003}`;

app.use(cors());

// Cấu hình dịch vụ cho client (tránh hard-code URL trong giao diện)
app.get('/config', (req, res) => {
    res.status(200).json({
        success: true,
        authUrl: AUTH_URL,
        productUrl: PRODUCT_URL,
        orderUrl: ORDER_URL,
        reportUrl: REPORT_URL,
        clientUrl: `http://localhost:${PORT}`
    });
});

// Phục vụ giao diện tĩnh
app.use(express.static(path.join(__dirname, 'public')));

app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((req, res) => {
    res.status(404).json({ success: false, message: 'Không tìm thấy tài nguyên trên Client Server' });
});

app.listen(PORT, () => {
    console.log('=====================================================');
    console.log(`Client Web (Bài thực hành 6): http://localhost:${PORT}`);
    console.log(`  Auth Service     : ${AUTH_URL}`);
    console.log(`  Product Service  : ${PRODUCT_URL}`);
    console.log(`  Order Service    : ${ORDER_URL}`);
    console.log(`  Report Service   : ${REPORT_URL}`);
    console.log('=====================================================');
});
