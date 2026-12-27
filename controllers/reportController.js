const {
    readOrdersReports,
    saveOrdersReports,
    readProductReports,
    saveProductReports,
    getOrderFromOrderService,
    getAllOrderItemsFromOrderService,
    getAllOrdersFromOrderService,
    getProductFromProductService,
    getAllProductsFromProductService
} = require('../utils/reportDb');

const reportController = {
    // ==========================================
    // 1. BÁO CÁO THEO ĐƠN HÀNG (ORDERS REPORTS)
    // ==========================================

    // GET /reports/orders: Lấy danh sách tất cả các báo cáo theo đơn hàng
    getAllOrderReports: (req, res) => {
        try {
            const ordersReports = readOrdersReports();
            const productReports = readProductReports();

            // Gắn chi tiết báo cáo từng sản phẩm của đơn hàng nếu có
            const data = ordersReports.map(report => ({
                ...report,
                product_reports: productReports.filter(pr => pr.order_report_id === report.id)
            }));

            return res.status(200).json({
                success: true,
                message: 'Lấy danh sách báo cáo đơn hàng thành công',
                total: data.length,
                data: data
            });
        } catch (error) {
            return res.status(500).json({
                success: false,
                message: 'Lỗi server khi lấy báo cáo đơn hàng: ' + error.message
            });
        }
    },

    // GET /reports/orders/:id: Lấy chi tiết báo cáo cho một đơn hàng
    getOrderReportById: (req, res) => {
        try {
            const reportId = parseInt(req.params.id, 10);
            if (isNaN(reportId)) {
                return res.status(400).json({
                    success: false,
                    message: 'ID báo cáo không hợp lệ'
                });
            }

            const ordersReports = readOrdersReports();
            const report = ordersReports.find(r => r.id === reportId);

            if (!report) {
                return res.status(404).json({
                    success: false,
                    message: `Không tìm thấy báo cáo đơn hàng có ID = ${reportId}`
                });
            }

            const productReports = readProductReports();
            const items = productReports.filter(pr => pr.order_report_id === report.id);

            return res.status(200).json({
                success: true,
                message: 'Lấy chi tiết báo cáo đơn hàng thành công',
                data: {
                    ...report,
                    product_reports: items
                }
            });
        } catch (error) {
            return res.status(500).json({
                success: false,
                message: 'Lỗi server khi lấy chi tiết báo cáo đơn hàng: ' + error.message
            });
        }
    },

    // POST /reports/orders: Tạo báo cáo đơn hàng mới dựa trên dữ liệu từ Order Service
    createOrderReport: async (req, res) => {
        try {
            const { order_id, total_cost, cost_rate } = req.body;
            const parsedOrderId = parseInt(order_id, 10);

            if (isNaN(parsedOrderId)) {
                return res.status(400).json({
                    success: false,
                    message: 'order_id là bắt buộc và phải là số nguyên'
                });
            }

            const authHeader = req.headers['authorization'];

            // Gọi Order Service (Port 5002) để lấy dữ liệu thực tế của đơn hàng (SOA)
            let order;
            try {
                order = await getOrderFromOrderService(parsedOrderId, authHeader);
            } catch (svcErr) {
                return res.status(503).json({
                    success: false,
                    message: `Không thể kết nối Order Service để lấy dữ liệu đơn hàng ID ${parsedOrderId}: ${svcErr.message}`
                });
            }

            if (!order) {
                return res.status(404).json({
                    success: false,
                    message: `Không tìm thấy đơn hàng ID = ${parsedOrderId} từ Order Service`
                });
            }

            const ordersReports = readOrdersReports();
            const productReports = readProductReports();

            // Tính toán doanh thu, chi phí, lợi nhuận theo nghiệp vụ
            const totalRevenue = parseFloat(Number(order.total_amount).toFixed(2));
            
            // Chi phí: nếu người dùng truyền total_cost thì dùng, nếu truyền cost_rate thì tính theo rate, mặc định 70% doanh thu
            let calculatedCost;
            if (total_cost !== undefined && !isNaN(parseFloat(total_cost))) {
                calculatedCost = parseFloat(parseFloat(total_cost).toFixed(2));
            } else if (cost_rate !== undefined && !isNaN(parseFloat(cost_rate))) {
                calculatedCost = parseFloat((totalRevenue * parseFloat(cost_rate)).toFixed(2));
            } else {
                calculatedCost = parseFloat((totalRevenue * 0.7).toFixed(2)); // Mặc định 70% giá bán là giá vốn
            }

            const totalProfit = parseFloat((totalRevenue - calculatedCost).toFixed(2));
            const nextReportId = ordersReports.length > 0 ? Math.max(...ordersReports.map(r => r.id || 0)) + 1 : 1;

            const newOrderReport = {
                id: nextReportId,
                order_id: parsedOrderId,
                total_revenue: totalRevenue,
                total_cost: calculatedCost,
                total_profit: totalProfit,
                created_at: new Date().toISOString()
            };

            ordersReports.push(newOrderReport);
            saveOrdersReports(ordersReports);

            // Tự động tạo báo cáo sản phẩm (product_reports) tương ứng cho các mặt hàng trong đơn hàng này
            const createdProductReports = [];
            if (Array.isArray(order.items) && order.items.length > 0) {
                let nextProductReportId = productReports.length > 0 ? Math.max(...productReports.map(p => p.id || 0)) + 1 : 1;
                const costRatio = totalRevenue > 0 ? (calculatedCost / totalRevenue) : 0.7;

                for (const item of order.items) {
                    const itemRevenue = parseFloat(Number(item.total_price).toFixed(2));
                    const itemCost = parseFloat((itemRevenue * costRatio).toFixed(2));
                    const itemProfit = parseFloat((itemRevenue - itemCost).toFixed(2));

                    const pr = {
                        id: nextProductReportId++,
                        order_report_id: newOrderReport.id,
                        product_id: item.product_id,
                        product_name: item.product_name || null,
                        total_sold: item.quantity,
                        revenue: itemRevenue,
                        cost: itemCost,
                        profit: itemProfit,
                        created_at: new Date().toISOString()
                    };

                    createdProductReports.push(pr);
                    productReports.push(pr);
                }

                saveProductReports(productReports);
            }

            return res.status(201).json({
                success: true,
                message: 'Tạo báo cáo đơn hàng thành công',
                data: {
                    ...newOrderReport,
                    product_reports: createdProductReports
                }
            });
        } catch (error) {
            return res.status(500).json({
                success: false,
                message: 'Lỗi server khi tạo báo cáo đơn hàng: ' + error.message
            });
        }
    },

    // DELETE /reports/orders/:id: Xóa báo cáo đơn hàng
    deleteOrderReport: (req, res) => {
        try {
            const reportId = parseInt(req.params.id, 10);
            if (isNaN(reportId)) {
                return res.status(400).json({
                    success: false,
                    message: 'ID báo cáo không hợp lệ'
                });
            }

            const ordersReports = readOrdersReports();
            const reportIndex = ordersReports.findIndex(r => r.id === reportId);

            if (reportIndex === -1) {
                return res.status(404).json({
                    success: false,
                    message: `Không tìm thấy báo cáo đơn hàng có ID = ${reportId} để xóa`
                });
            }

            const deletedReport = ordersReports.splice(reportIndex, 1)[0];
            saveOrdersReports(ordersReports);

            // Xóa các báo cáo chi tiết sản phẩm liên quan trong product_reports
            const productReports = readProductReports();
            const remainingProductReports = productReports.filter(pr => pr.order_report_id !== reportId);
            saveProductReports(remainingProductReports);

            return res.status(200).json({
                success: true,
                message: `Xóa báo cáo đơn hàng ID = ${reportId} thành công`,
                data: deletedReport
            });
        } catch (error) {
            return res.status(500).json({
                success: false,
                message: 'Lỗi server khi xóa báo cáo đơn hàng: ' + error.message
            });
        }
    },

    // ==========================================
    // 2. BÁO CÁO THEO SẢN PHẨM (PRODUCT REPORTS)
    // ==========================================

    // GET /reports/products: Lấy danh sách tất cả các báo cáo theo sản phẩm
    getAllProductReports: (req, res) => {
        try {
            const productReports = readProductReports();

            return res.status(200).json({
                success: true,
                message: 'Lấy danh sách báo cáo sản phẩm thành công',
                total: productReports.length,
                data: productReports
            });
        } catch (error) {
            return res.status(500).json({
                success: false,
                message: 'Lỗi server khi lấy báo cáo sản phẩm: ' + error.message
            });
        }
    },

    // GET /reports/products/:id: Lấy chi tiết báo cáo cho một sản phẩm
    getProductReportById: (req, res) => {
        try {
            const reportId = parseInt(req.params.id, 10);
            if (isNaN(reportId)) {
                return res.status(400).json({
                    success: false,
                    message: 'ID báo cáo không hợp lệ'
                });
            }

            const productReports = readProductReports();
            const report = productReports.find(pr => pr.id === reportId);

            if (!report) {
                return res.status(404).json({
                    success: false,
                    message: `Không tìm thấy báo cáo sản phẩm có ID = ${reportId}`
                });
            }

            return res.status(200).json({
                success: true,
                message: 'Lấy chi tiết báo cáo sản phẩm thành công',
                data: report
            });
        } catch (error) {
            return res.status(500).json({
                success: false,
                message: 'Lỗi server khi lấy chi tiết báo cáo sản phẩm: ' + error.message
            });
        }
    },

    // POST /reports/products: Tạo báo cáo sản phẩm mới dựa trên dữ liệu từ Product Service và Order Service
    createProductReport: async (req, res) => {
        try {
            const { product_id, order_report_id, total_sold, revenue, cost, cost_rate } = req.body;
            const parsedProductId = parseInt(product_id, 10);

            if (isNaN(parsedProductId)) {
                return res.status(400).json({
                    success: false,
                    message: 'product_id là bắt buộc và phải là số nguyên'
                });
            }

            const authHeader = req.headers['authorization'];

            // 1. Gọi Product Service (Port 5001) để kiểm tra sản phẩm
            let product;
            try {
                product = await getProductFromProductService(parsedProductId, authHeader);
            } catch (svcErr) {
                return res.status(503).json({
                    success: false,
                    message: `Không thể kết nối Product Service để lấy thông tin sản phẩm ID ${parsedProductId}: ${svcErr.message}`
                });
            }

            if (!product) {
                return res.status(404).json({
                    success: false,
                    message: `Sản phẩm có ID = ${parsedProductId} không tồn tại trong hệ thống`
                });
            }

            // 2. Gọi Order Service (Port 5002) để tổng hợp số lượng đã bán từ tất cả order_items
            let orderItems = [];
            try {
                orderItems = await getAllOrderItemsFromOrderService(authHeader);
            } catch (svcErr) {
                console.warn('[SOA Warning] Không lấy được order_items, mặc định tính toán trên dữ liệu hiện có:', svcErr.message);
            }

            const matchingItems = orderItems.filter(item => item.product_id === parsedProductId);
            const serviceTotalSold = matchingItems.reduce((sum, item) => sum + (parseInt(item.quantity, 10) || 0), 0);
            const serviceRevenue = matchingItems.reduce((sum, item) => sum + (parseFloat(item.total_price) || 0), 0);

            // Bài thực hành 6: ưu tiên số liệu do client gửi lên (tính từ đơn hàng vừa đặt);
            // nếu client không truyền thì tổng hợp thực tế từ Order Service (giữ nguyên hành vi Bài thực hành 5)
            const bodyTotalSold = parseInt(total_sold, 10);
            const bodyRevenue = parseFloat(revenue);

            const resolvedTotalSold = (total_sold !== undefined && total_sold !== null && !isNaN(bodyTotalSold) && bodyTotalSold >= 0)
                ? bodyTotalSold
                : serviceTotalSold;
            const resolvedRevenue = (revenue !== undefined && revenue !== null && !isNaN(bodyRevenue) && bodyRevenue >= 0)
                ? parseFloat(bodyRevenue.toFixed(2))
                : parseFloat(serviceRevenue.toFixed(2));

            // Tính chi phí và lợi nhuận theo thứ tự ưu tiên:
            // 1) cost do client truyền (giá gốc × số lượng) -> 2) cost_rate -> 3) giá vốn sản phẩm (product.cost) -> 4) mặc định 70% doanh thu
            let calculatedCost;
            if (cost !== undefined && cost !== null && !isNaN(parseFloat(cost))) {
                calculatedCost = parseFloat(parseFloat(cost).toFixed(2));
            } else if (cost_rate !== undefined && cost_rate !== null && !isNaN(parseFloat(cost_rate))) {
                calculatedCost = parseFloat((resolvedRevenue * parseFloat(cost_rate)).toFixed(2));
            } else if (product.cost !== undefined && product.cost !== null && !isNaN(parseFloat(product.cost))) {
                calculatedCost = parseFloat((parseFloat(product.cost) * resolvedTotalSold).toFixed(2));
            } else {
                calculatedCost = parseFloat((resolvedRevenue * 0.7).toFixed(2)); // Mặc định 70% giá bán là giá vốn
            }

            const profit = parseFloat((resolvedRevenue - calculatedCost).toFixed(2));

            const productReports = readProductReports();
            const nextId = productReports.length > 0 ? Math.max(...productReports.map(pr => pr.id || 0)) + 1 : 1;

            const newProductReport = {
                id: nextId,
                order_report_id: order_report_id ? parseInt(order_report_id, 10) : null,
                product_id: parsedProductId,
                product_name: product.name, // Lưu tên sản phẩm để báo cáo trực quan
                stock_quantity: product.quantity, // Số lượng tồn kho hiện tại
                total_sold: resolvedTotalSold,
                revenue: resolvedRevenue,
                cost: calculatedCost,
                profit: profit,
                created_at: new Date().toISOString()
            };

            productReports.push(newProductReport);
            saveProductReports(productReports);

            return res.status(201).json({
                success: true,
                message: 'Tạo báo cáo sản phẩm thành công',
                data: newProductReport
            });
        } catch (error) {
            return res.status(500).json({
                success: false,
                message: 'Lỗi server khi tạo báo cáo sản phẩm: ' + error.message
            });
        }
    },

    // DELETE /reports/products/:id: Xóa báo cáo sản phẩm
    deleteProductReport: (req, res) => {
        try {
            const reportId = parseInt(req.params.id, 10);
            if (isNaN(reportId)) {
                return res.status(400).json({
                    success: false,
                    message: 'ID báo cáo không hợp lệ'
                });
            }

            const productReports = readProductReports();
            const reportIndex = productReports.findIndex(pr => pr.id === reportId);

            if (reportIndex === -1) {
                return res.status(404).json({
                    success: false,
                    message: `Không tìm thấy báo cáo sản phẩm có ID = ${reportId} để xóa`
                });
            }

            const deletedReport = productReports.splice(reportIndex, 1)[0];
            saveProductReports(productReports);

            return res.status(200).json({
                success: true,
                message: `Xóa báo cáo sản phẩm ID = ${reportId} thành công`,
                data: deletedReport
            });
        } catch (error) {
            return res.status(500).json({
                success: false,
                message: 'Lỗi server khi xóa báo cáo sản phẩm: ' + error.message
            });
        }
    },

    // ==========================================
    // 3. BÁO CÁO TỔNG QUAN HỆ THỐNG (SUMMARY)
    // ==========================================
    getSummaryReport: async (req, res) => {
        try {
            const authHeader = req.headers['authorization'];
            const ordersReports = readOrdersReports();
            const productReports = readProductReports();

            // Mỗi đơn hàng chỉ tính báo cáo mới nhất (tránh cộng trùng khi một đơn được tạo nhiều báo cáo)
            const latestReportByOrder = new Map();
            for (const report of ordersReports) {
                const current = latestReportByOrder.get(report.order_id);
                if (!current || (Number(report.id) || 0) > (Number(current.id) || 0)) {
                    latestReportByOrder.set(report.order_id, report);
                }
            }
            const effectiveOrderReports = Array.from(latestReportByOrder.values());

            const totalRevenue = effectiveOrderReports.reduce((sum, r) => sum + (parseFloat(r.total_revenue) || 0), 0);
            const totalCost = effectiveOrderReports.reduce((sum, r) => sum + (parseFloat(r.total_cost) || 0), 0);
            const totalProfit = effectiveOrderReports.reduce((sum, r) => sum + (parseFloat(r.total_profit) || 0), 0);

            // Lấy thông tin tồn kho thực tế từ Product Service
            let totalProducts = 0;
            let totalStock = 0;
            let stockDetails = [];
            try {
                const products = await getAllProductsFromProductService(authHeader);
                totalProducts = products.length;
                stockDetails = products.map(p => {
                    const quantity = parseInt(p.quantity, 10) || 0;
                    const price = parseFloat(p.price) || 0;
                    const rawCost = (p.cost !== undefined && p.cost !== null) ? p.cost : price * 0.7;
                    const cost = parseFloat(rawCost) || 0;
                    return {
                        id: p.id,
                        name: p.name,
                        quantity,
                        price,
                        cost,
                        stock_value: parseFloat((quantity * price).toFixed(2))
                    };
                });
                totalStock = stockDetails.reduce((sum, p) => sum + p.quantity, 0);
            } catch (err) {
                console.warn('[SOA Warning] Không lấy được thông tin tồn kho:', err.message);
            }

            // Số lượng đã bán + thống kê đơn hàng: lấy từ Order Service (chỉ tính đơn đã hoàn tất)
            // Tránh cộng trùng giữa báo cáo chi tiết theo đơn và báo cáo tổng hợp theo sản phẩm
            let totalSold = 0;
            let orderStats = { total_orders: 0, completed_orders: 0, pending_orders: 0, cancelled_orders: 0 };
            try {
                const [orders, orderItems] = await Promise.all([
                    getAllOrdersFromOrderService(authHeader),
                    getAllOrderItemsFromOrderService(authHeader)
                ]);
                orderStats.total_orders = orders.length;
                orderStats.completed_orders = orders.filter(o => o.status === 'completed').length;
                orderStats.pending_orders = orders.filter(o => o.status === 'pending').length;
                orderStats.cancelled_orders = orders.filter(o => o.status === 'cancelled').length;

                const completedOrderIds = new Set(orders.filter(o => o.status === 'completed').map(o => o.id));
                totalSold = orderItems
                    .filter(item => completedOrderIds.has(item.order_id))
                    .reduce((sum, item) => sum + (parseInt(item.quantity, 10) || 0), 0);
            } catch (err) {
                console.warn('[SOA Warning] Không lấy được dữ liệu đơn hàng, dùng báo cáo chi tiết theo đơn thay thế:', err.message);
                // Dự phòng: chỉ cộng các dòng báo cáo sản phẩm gắn với báo cáo đơn (không cộng báo cáo tổng hợp)
                totalSold = productReports
                    .filter(pr => pr.order_report_id !== null && pr.order_report_id !== undefined)
                    .reduce((sum, pr) => sum + (parseInt(pr.total_sold, 10) || 0), 0);
            }

            return res.status(200).json({
                success: true,
                message: 'Báo cáo thống kê tổng quan hệ thống',
                data: {
                    total_products: totalProducts, // Số sản phẩm trong hệ thống
                    total_stock: totalStock,       // Tổng số lượng hàng tồn (đơn vị)
                    total_sold: totalSold,         // Số lượng đã bán (tính trên đơn hoàn tất)
                    total_revenue: parseFloat(totalRevenue.toFixed(2)), // Doanh thu
                    total_cost: parseFloat(totalCost.toFixed(2)),       // Chi phí
                    total_profit: parseFloat(totalProfit.toFixed(2)),   // Lợi nhuận
                    orders_count: effectiveOrderReports.length,          // Số đơn đã có báo cáo
                    product_reports_count: productReports.length,
                    total_orders: orderStats.total_orders,
                    completed_orders: orderStats.completed_orders,
                    pending_orders: orderStats.pending_orders,
                    cancelled_orders: orderStats.cancelled_orders,
                    stock_details: stockDetails
                }
            });
        } catch (error) {
            return res.status(500).json({
                success: false,
                message: 'Lỗi server khi tạo báo cáo tổng quan: ' + error.message
            });
        }
    }
};

module.exports = reportController;
