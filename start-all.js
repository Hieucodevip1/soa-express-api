/* =========================================================
   CHẠY TOÀN BỘ HỆ THỐNG SOA (Bài thực hành 6)
   Khởi động đồng thời: Auth (5000), Product (5001),
   Order (5002), Reporting (5003) và Client Web (5004).
   Nhấn Ctrl+C để dừng tất cả.
   ========================================================= */
const { spawn } = require('child_process');
const path = require('path');
require('dotenv').config();

const ROOT = __dirname;

const SERVICES = [
    { name: 'Auth :5000', script: 'server.js' },
    { name: 'Product :5001', script: 'product-service.js' },
    { name: 'Order :5002', script: 'order-service.js' },
    { name: 'Report :5003', script: 'report-service.js' },
    { name: 'Client :5004', script: 'client-server.js' }
];

const children = [];

console.log('================================================================');
console.log('  KHỞI ĐỘNG HỆ THỐNG SOA - BÀI THỰC HÀNH 6');
console.log('================================================================');

for (const service of SERVICES) {
    const child = spawn(process.execPath, [service.script], {
        cwd: ROOT,
        env: process.env,
        stdio: 'pipe'
    });
    children.push(child);

    child.stdout.on('data', (chunk) => {
        const text = String(chunk).trim();
        if (text) console.log(`[${service.name}] ${text}`);
    });
    child.stderr.on('data', (chunk) => {
        const text = String(chunk).trim();
        if (text) console.error(`[${service.name} ERR] ${text}`);
    });
    child.on('exit', (code) => {
        if (code && code !== 0) console.error(`[${service.name}] đã dừng với mã ${code}`);
    });
}

const clientPort = process.env.CLIENT_PORT || 5004;
console.log('\n>> Mở giao diện khách hàng: http://localhost:' + clientPort);
console.log('>> Tài khoản demo: admin / 123');
console.log('>> Nhấn Ctrl+C để dừng toàn bộ dịch vụ.\n');

function shutdown() {
    console.log('\nĐang dừng toàn bộ dịch vụ...');
    for (const child of children) {
        try { child.kill(); } catch (_) { /* bỏ qua */ }
    }
    setTimeout(() => process.exit(0), 300);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
