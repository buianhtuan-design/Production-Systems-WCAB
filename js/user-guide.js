/* ==========================================================================
 * HƯỚNG DẪN SỬ DỤNG WEB (USER GUIDE)
 * Tổng hợp hướng dẫn chi tiết theo từng vai trò:
 *   1. KTV (Kỹ Thuật Viên)
 *   2. Lập Kế Hoạch (Planner / Admin)
 *   3. Chỉ Xem (Viewer)
 * đối với toàn bộ các Tab trên hệ thống Ajax ProPlan MES.
 * ========================================================================== */

(function () {
  'use strict';

  const UserGuideState = {
    activeRoleTab: 'ALL', // 'ALL' | 'KTV' | 'PLANNER' | 'VIEWER'
    searchQuery: ''
  };

  window.UserGuideState = UserGuideState;

  function escapeHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function detectCurrentRoleBadge() {
    try {
      if (window.UserAuth) {
        if (typeof window.UserAuth.isAdmin === 'function' && window.UserAuth.isAdmin()) {
          return { key: 'PLANNER', label: 'Quản trị / Lập Kế Hoạch (Admin)', color: '#fbbf24' };
        }
        const role = String((window.UserAuth.currentUser && window.UserAuth.currentUser.role) || document.body.getAttribute('data-user-role') || '').toLowerCase();
        if (role === 'ktv' || role === 'technician' || role === 'repair') {
          return { key: 'KTV', label: 'Kỹ Thuật Viên (KTV)', color: '#34d399' };
        }
        if (role === 'viewer') {
          return { key: 'VIEWER', label: 'Chỉ Xem (Viewer)', color: '#60a5fa' };
        }
      }
    } catch (e) {}
    return { key: 'ALL', label: 'Người dùng hệ thống', color: '#94a3b8' };
  }

  const TAB_MATRIX = [
    {
      tabKey: 'datamass',
      icon: '📊',
      name: 'Kế Hoạch Tổng Thể (Data_Mass)',
      purpose: 'Theo dõi tổng sản lượng Plan / Fact / Chênh lệch theo Công đoạn, Xưởng (WCA / WCB), Tuần nhà máy & Báo cáo sự cố WC.',
      ktv: '👁️ Xem kế hoạch chạy',
      planner: '✅ Toàn quyền theo dõi, phân tích & báo cáo Issue WC',
      viewer: '👁️ Xem & lọc báo cáo'
    },
    {
      tabKey: 'capacity',
      icon: '⚙️',
      name: 'Năng Lực Sản Xuất (Capacity Planning)',
      purpose: 'Ma trận Line & Lập Kế Hoạch Sản Xuất (chọn Line Ca Ngày/Đêm, tính Cycle Time TC, tải chuyền, xuất CSV / Copy Google Sheet).',
      ktv: '👁️ Xem lịch phân chuyền',
      planner: '✅ Lập Plan, chọn Line, Lưu Tạm / Hoàn Thành & Xuất Sheet',
      viewer: '👁️ Xem Ma trận & Lịch sử Plan'
    },
    {
      tabKey: 'wip',
      icon: '📦',
      name: 'Kiểm Soát Tồn Chuyền (WIP Control)',
      purpose: 'Kiểm soát Tồn kho 1C theo ngày (hiển thị ngày/giờ Update 1C tự động), tìm theo Tên 1C / Model hoặc ô riêng theo Specification Code, đối chiếu BOM-Plan & tồn kho theo kho WCA/WCB.',
      ktv: '👁️ Tra cứu tồn 1C / BOM / Spec Code',
      planner: '✅ Kiểm soát tồn 1C, lọc Specification Code, đối chiếu BOM & xuất báo cáo',
      viewer: '👁️ Xem tồn kho 1C, Spec Code & BOM'
    },
    {
      tabKey: 'clips-all-plan',
      icon: '🔗',
      name: 'Tra Cứu Clips All Plan',
      purpose: 'Tra cứu dữ liệu đồng bộ kế hoạch từ sheet Clips All theo Model và giai đoạn.',
      ktv: '👁️ Tra cứu',
      planner: '✅ Tra cứu & đối chiếu kế hoạch',
      viewer: '👁️ Tra cứu'
    },
    {
      tabKey: 'kpi-result',
      icon: '🏆',
      name: 'Báo Cáo KPI Kết Quả (KPI Result)',
      purpose: 'Bảng Tổng Hợp Chỉ Số Vận Hành Trọng Yếu & TỔNG HỢP KẾT QUẢ KPI (PROD5 VTP: nhóm Production vs Tham khảo, 2 bảng ma trận Indicators/Workcell × Level 1–5 bấm xem Full name, đủ cột Fact & Adjusted %, hỗ trợ Thu gọn/Mở rộng).',
      ktv: '👁️ Xem KPI & tra cứu theo Full name',
      planner: '✅ Phân tích KPI, ma trận Level 1–5 theo Indicator/Workcell & xuất Sheet',
      viewer: '👁️ Xem KPI, ma trận Level 1–5 & lọc theo Full name'
    },
    {
      tabKey: 'prod-history',
      icon: '📈',
      name: 'Tra Cứu Lịch Sử Sản Xuất',
      purpose: 'So sánh lịch sử sản lượng thực tế giữa các công đoạn theo thời gian.',
      ktv: '👁️ Xem lịch sử',
      planner: '✅ Đối chiếu & truy vết lịch sử sản lượng',
      viewer: '👁️ Xem & lọc lịch sử'
    },
    {
      tabKey: 'plan-fact-check',
      icon: '🔍',
      name: 'Check Tổng Thể Plan / Fact',
      purpose: 'Truy vết chi tiết từng Ngày & Ca (âm / dương) để phát hiện ngày thiếu Fact hoặc lệch Plan.',
      ktv: '👁️ Xem đối chiếu',
      planner: '✅ Truy vết Plan / Fact từng ngày & từng ca',
      viewer: '👁️ Xem đối chiếu'
    },
    {
      tabKey: 'product-qr-history',
      icon: '📱',
      name: 'Quản Lý Lịch Sử Sản Phẩm',
      purpose: 'Quét mã QR tiếp nhận & cập nhật sửa chữa sản phẩm lỗi, theo dõi bảng Khu vực × Ca/Kíp và phân bố nội dung lỗi.',
      ktv: '✅ Quét QR nhập lỗi, cập nhật OK/Scrap, gửi yêu cầu xóa',
      planner: '✅ Xem tổng hợp, bảng Khu vực×Ca/Kíp, sửa/xóa hàng loạt, duyệt xóa',
      viewer: '👁️ Xem tổng hợp, bảng Khu vực×Ca/Kíp & tra cứu QR'
    },
    {
      tabKey: 'material-mgmt',
      icon: '🧱',
      name: 'Quản Lý Nguyên Vật Liệu',
      purpose: '1. Tra cứu NVL (QR/Barcode Reader/Nhiều mã) • 2. Đánh Giá KH SX (WCA/WCB, nhiều CĐ & Kho) • 3. Tra cứu BOM theo Specification Code (Model 1C, Công đoạn, Workcell) • 4. Tra cứu SFG/Material thực tế (User gửi ảnh ➔ Admin phê duyệt vào Tệp Lịch Sử & Scan nhận dạng hình ảnh).',
      ktv: '✅ Tra NVL, Tra BOM, Scan ảnh thực tế & gửi đề xuất gắn ảnh cho Admin duyệt',
      planner: '✅ Toàn quyền Tra NVL, Đánh giá KH SX, Tra BOM & Admin phê duyệt tệp lịch sử ảnh',
      viewer: '✅ Tra NVL, Đánh giá KH SX, Tra BOM & Tra cứu / Scan ảnh thực tế (gửi ảnh chờ Admin duyệt)'
    },
    {
      tabKey: 'settings',
      icon: '🛠️',
      name: 'Cài Đặt Hệ Thống',
      purpose: 'Quản lý danh sách tài khoản (Admin / KTV / Viewer), duyệt yêu cầu cấp quyền & cấu hình đồng bộ Google Sheets.',
      ktv: '⛔ Chỉ dành cho Admin',
      planner: '✅ Quản trị User, phân quyền & cấu hình đồng bộ (Admin)',
      viewer: '⛔ Chỉ dành cho Admin'
    }
  ];

  const ROLE_GUIDES = {
    KTV: {
      title: '🔧 HƯỚNG DẪN SỬ DỤNG CHO KTV (KỸ THUẬT VIÊN)',
      subtitle: 'Tối ưu cho thao tác trên điện thoại (iPhone / Android) tại xưởng sản xuất',
      accent: '#34d399',
      border: 'rgba(16, 185, 129, 0.45)',
      sections: [
        {
          tabKey: 'product-qr-history',
          title: '1. Tab "Quản Lý Lịch Sử Sản Phẩm" — Tiếp nhận & Cập nhật sửa chữa',
          steps: [
            '<strong>Bước 1 — Chọn thông tin đầu ca:</strong> Mở tab <strong>Quản Lý Lịch Sử Sản Phẩm</strong> (trên điện thoại tự động vào giao diện Nhập liệu KTV). Chọn <strong>Công đoạn phát sinh lỗi</strong> (HARD TEST, ASSEMBLY, SMD, DIP, OPTICS ASM, FOCUS, LONG TEST, QC), chọn <strong>Model sản phẩm (Mã 1C)</strong> (có ô tìm kiếm nhanh), <strong>Line</strong> (<code>HT A–D</code>, <code>HT Common</code> cho Hard Test; <code>Line 1A–3D</code>, <code>Line Common</code> cho Assembly) và <strong>Khu vực phát sinh</strong>.',
            '<strong>Bước 2 — Quét mã QR sản phẩm:</strong> Bấm <strong>📷 Quét QR</strong> để mở camera (có thể chọn zoom 1x–3x hoặc <strong>🖼️ Chọn Ảnh QR</strong>). Nếu có nhiều sản phẩm cùng lỗi, bật chế độ <strong>📦 Quét Hàng Loạt (Batch)</strong> để quét liên tiếp nhiều mã QR cùng lúc.',
            '<strong>Bước 3 — Nhập nội dung lỗi & Lưu tiếp nhận:</strong> Chọn nhanh chip lỗi phổ biến hoặc nhập mô tả lỗi ➔ Bấm <strong>💾 Lưu Đang Sửa (Tiếp Nhận)</strong>. Hệ thống tự động khóa nút chống bấm đúp, cảnh báo nếu mã QR vừa được nhập trong cùng thời điểm, và có <strong>hàng đợi đồng bộ bền vững (Outbox)</strong> tự động đẩy lại lên Cloud nếu mạng điện thoại chập chờn.',
            '<strong>Bước 4 — Cập nhật khi sửa xong:</strong> Mở danh sách <strong>⏳ Sản phẩm đang chờ sửa</strong> ngay bên dưới (hoặc quét lại chính mã QR đó) ➔ Điền <strong>Nguyên nhân</strong>, <strong>Cách xử lý</strong>, chọn <strong>Kết quả</strong> (<code>OK / Input Line</code>, <code>Hủy (Scrap)</code>, <code>Chờ linh kiện</code>...) ➔ Bấm <strong>✅ Lưu Hoàn Thành</strong>.',
            '<strong>Bước 5 — Lưu ý lỗi lặp lại & Xin xóa:</strong> Nếu mã QR từng sửa trước đó ở thời điểm khác, hệ thống sẽ hiện popup hỏi xác nhận <strong>"Lỗi phát sinh lại"</strong> để ghi nhận lần sửa mới. Nếu nhập nhầm bản ghi, bấm nút <strong>🗑️ Xin xóa</strong> và nhập lý do để Admin phê duyệt.'
          ]
        },
        {
          tabKey: 'material-mgmt',
          title: '2. Tab "Quản Lý Nguyên Vật Liệu" — Tra cứu nhanh 1 mã hoặc nhiều mã NVL',
          steps: [
            'Mở tab <strong>Quản Lý Nguyên Vật Liệu</strong> ➔ chọn <strong>1. Tra cứu Nguyên Vật Liệu</strong>.',
            '<strong>Tra cứu 1 mã:</strong> Bấm <strong>📷 Mở Camera Quét Mã QR</strong> (quét trực tiếp), <strong>🔌 Quét bằng Barcode Reader</strong> (máy quét USB / Bluetooth), <strong>📸 Chụp Ảnh QR</strong> (mở camera chụp ảnh tem NVL), <strong>🖼️ Chọn Ảnh Từ Thư Viện</strong> (chọn ảnh lưu sẵn), hoặc gõ trực tiếp <strong>Mã 1C</strong> (VD: <code>000129738</code>) / <strong>Tên nguyên liệu</strong>.',
            '<strong>Tra cứu nhiều mã cùng lúc (Batch):</strong> Bật nút <strong>📦 Quét Nhiều Mã</strong> để camera tự giữ mở quét liên tiếp nhiều mã QR; hoặc chọn nhiều ảnh cùng lúc trong <strong>🖼️ Chọn Ảnh Từ Thư Viện</strong>; hoặc bấm <strong>📋 Nhập Nhiều Mã</strong> để dán nguyên danh sách mã 1C (mỗi dòng 1 mã hoặc cách nhau dấu phẩy/khoảng trắng) ➔ bấm <strong>🔎 Tra Cứu Tất Cả</strong>.',
            '<strong>Đọc kết quả nhanh:</strong> Hệ thống tự động đưa <strong>⭐ Kho của Công đoạn đang dùng</strong> lên đầu danh sách và làm nổi bật kèm thẻ <strong>⭐ Tồn Kho Công Đoạn</strong>, đồng thời liệt kê đầy đủ <strong>Mã 1C Code</strong>, <strong>Tên NVL (Nomenclature)</strong>, <strong>Tổng tồn 1C</strong> và bảng <strong>Dùng cho Model nào? Công đoạn nào?</strong> (có nút <strong>📋 Copy Bảng</strong> sang Excel/Sheet và <strong>⛶ Mở rộng toàn màn hình</strong>).'
          ]
        },
        {
          tabKey: 'datamass',
          title: '3. Các tab hỗ trợ xem nhanh cho KTV',
          steps: [
            '<strong>Kế Hoạch Tổng Thể (Data_Mass) & Năng Lực Sản Xuất:</strong> Xem lịch chạy chuyền Ca Ngày / Ca Đêm và sản lượng mục tiêu theo từng Line.',
            '<strong>Kiểm Soát Tồn Chuyền (WIP Control):</strong> Tra cứu cấu trúc BOM của từng Model bằng ô tìm theo <strong>Tên 1C / Model</strong> hoặc ô tìm riêng theo <strong>Specification Code</strong> (hàng màu vàng là bán thành phẩm SFG <code>Ajax...</code>) và số lượng tồn kho tại kho chuyền.',
            '<strong>Báo Cáo KPI Kết Quả (KPI Result):</strong> Tra cứu kết quả KPI cá nhân tại mục <strong>🏆 TỔNG HỢP KẾT QUẢ KPI</strong> bằng ô tìm theo <strong>Full name</strong> hoặc bấm vào bảng ma trận <code>Workcell × Level 1–5</code>.'
          ]
        }
      ]
    },
    PLANNER: {
      title: '📋 HƯỚNG DẪN SỬ DỤNG CHO LẬP KẾ HOẠCH (PLANNER / ADMIN)',
      subtitle: 'Điều độ sản xuất, lập kế hoạch chuyền, kiểm soát tồn kho 1C & quản trị dữ liệu hệ thống',
      accent: '#fbbf24',
      border: 'rgba(245, 158, 11, 0.45)',
      sections: [
        {
          tabKey: 'datamass',
          title: '1. Tab "Kế Hoạch Tổng Thể (Data_Mass)"',
          steps: [
            'Chọn <strong>Giai đoạn</strong> (Tuần Nhà Máy hoặc Từ ngày ➔ Đến ngày) và bộ lọc <strong>Xưởng (Tất cả / WCA / WCB)</strong>.',
            'Kiểm tra bảng <strong>Kế Hoạch Sản Xuất Tổng Theo Công Đoạn</strong>: các model xuất hiện ở cả WCA & WCB tại công đoạn <code>FOCUS / OPTICS ASM / HARDTEST</code> tự động ưu tiên lấy Plan & Fact theo WCB để không cộng trùng.',
            'Theo dõi và cập nhật mục <strong>Report Issue WC</strong> (báo cáo sự cố chuyền theo ngày & khu vực).'
          ]
        },
        {
          tabKey: 'capacity',
          title: '2. Tab "Năng Lực Sản Xuất (Capacity Planning)"',
          steps: [
            'Chuyển qua lại giữa <strong>📊 Ma Trận Line</strong> và <strong>📋 Lập Kế Hoạch Sản Xuất</strong>.',
            'Chọn công đoạn (<code>ASSEMBLY</code> / <code>TOTAL HARDTEST</code>), bật/tắt các Line chạy cho <strong>Ca Ngày (10.83h)</strong> và <strong>Ca Đêm (10.58h)</strong> cùng các <strong>Line Support</strong>.',
            'Kiểm tra bảng <strong>Tiến Độ Sản Lượng & Đề Xuất Line Tải Chuyền</strong> (đã đồng bộ đầy đủ mã 1C và Cycle Time TC chuẩn). Dùng nút <strong>💾 Lưu Tạm</strong>, <strong>✅ Hoàn Thành</strong> (lưu vào Lịch Sử Plan), <strong>📥 Xuất CSV</strong> hoặc <strong>📋 Copy Cho Google Sheet</strong>.'
          ]
        },
        {
          tabKey: 'wip',
          title: '3. Tab "Kiểm Soát Tồn Chuyền (WIP Control)" & "Quản Lý Nguyên Vật Liệu"',
          steps: [
            '<strong>WIP Control:</strong> Đối chiếu tồn kho 1C theo ngày với BOM-Plan, lọc theo kho WCA/WCB, tìm nhanh theo <strong>Tên 1C / Model</strong> hoặc ô tìm riêng theo <strong>Specification Code</strong>. Hiển thị trực tiếp <strong>ngày/giờ Update 1C mới nhất</strong> (tự động đồng bộ khi Sheet <code>Inventory 1C</code> đổi thời gian cập nhật).',
            '<strong>Quản Lý Nguyên Vật Liệu — 1. Tra cứu NVL:</strong> Quét QR bằng Camera, <strong>🔌 Barcode Reader (USB / Bluetooth)</strong>, bật <strong>📦 Quét Nhiều Mã</strong>, chọn nhiều ảnh cùng lúc, hoặc bấm <strong>📋 Nhập Nhiều Mã</strong> dán nguyên cột mã 1C từ Excel/Sheet để tra cứu đồng loạt. Kho của Công đoạn được ưu tiên nổi bật đầu tiên (<code>⭐ Tồn Kho Công Đoạn</code>).',
            '<strong>Quản Lý Nguyên Vật Liệu — 2. Đánh Giá Kế Hoạch Sản Xuất:</strong> Chọn <strong>Workcell (WCA / WCB)</strong>, tích chọn đồng thời nhiều <strong>Công đoạn</strong> và nhiều <strong>Kho 1C</strong> để đối chiếu nhu cầu NVL (theo chênh lệch kế hoạch lũy kế tuần từ WIP Control × BOM) với tồn kho 1C thực tế (đánh giá <code>Đủ / Thừa / Thiếu</code>). Hệ thống <strong>tự động giữ nguyên mục đang xem khi nhấn F5</strong>.',
            '<strong>Quản Lý Nguyên Vật Liệu — 3. Tra cứu BOM:</strong> Nhập <strong>Specification Code</strong> (VD: <code>62000</code>, <code>61999</code>) để nạp ngay toàn bộ BOM kèm <strong>Tên Model 1C</strong>, <strong>Công Đoạn</strong>, <strong>Workcell (WCA/WCB)</strong>, định mức &amp; tồn 1C (hỗ trợ lọc SFG/Material, Copy Google Sheet &amp; Mở rộng toàn màn hình).',
            '<strong>Quản Lý Nguyên Vật Liệu — 4. Tra cứu SFG/Material thực tế:</strong> User chụp/chọn ảnh thực tế gắn cho Mã 1C và bấm <strong>📨 Gửi Admin Phê Duyệt</strong> ➔ Admin vào mục <strong>🛡️ Chờ Admin Duyệt</strong> bấm <strong>✅ Phê Duyệt</strong> để chuyển ảnh vào <strong>Tệp Lịch Sử Ảnh</strong> chính thức (Admin cũng có thể gắn &amp; lưu trực tiếp). Khi kiểm tra thực tế có thể nhập <strong>Mã 1C</strong> hoặc bấm <strong>📱 Chụp Camera ĐT / Chọn Ảnh</strong> để nhận dạng ngay Tên 1C, Mã 1C &amp; Danh sách Model sử dụng.'
          ]
        },
        {
          tabKey: 'kpi-result',
          title: '4. Tab "Báo Cáo KPI Kết Quả" & các tab đối chiếu (Clips All, Lịch Sử SX, Check Plan/Fact)',
          steps: [
            '<strong>Báo Cáo KPI Kết Quả — Bảng Tổng Hợp Chỉ Số Vận Hành & 🏆 TỔNG HỢP KẾT QUẢ KPI:</strong> Lấy dữ liệu trực tiếp từ Sheet <code>KPI Data → Target measures PROD5 VTP</code> với đầy đủ 14 cột (gồm <code>Fact</code>, <code>Bonus level for each indicator</code> và <code>Adjusted % of premium for ALL indicators</code>). Cả 2 khu vực đều có nút <strong>▲ Thu gọn / ▼ Mở rộng</strong> (tự lưu trạng thái) và <strong>⛶ Mở rộng toàn màn hình</strong>.',
            '<strong>Phân nhóm Production & 2 Bảng Ma Trận Tổng Hợp (Level 1–5):</strong> Bộ lọc <code>Department</code> mặc định ưu tiên khối <strong>🏭 Production (6 Workcell)</strong> và đưa <code>ETD / QD / WH</code> xuống nhóm <strong>Tham khảo</strong>. Phía trên bảng chi tiết hiển thị song song 2 bảng ma trận <strong>Indicators × Level 1–5</strong> và <strong>Workcell × Level 1–5</strong> (đếm số <code>Full name</code> duy nhất) — <strong>bấm trực tiếp vào từng ô số lượng</strong> để mở danh sách <code>Full name</code> và lọc đồng bộ bảng 14 cột bên dưới.',
            '<strong>Check Tổng Thể Plan / Fact & Lịch Sử SX:</strong> Truy vết chi tiết theo từng ngày & ca để phát hiện nhanh ngày bị thiếu Fact hoặc chênh lệch âm/dương; so sánh sản lượng giữa các công đoạn.'
          ]
        },
        {
          tabKey: 'product-qr-history',
          title: '5. Quản trị "Quản Lý Lịch Sử Sản Phẩm" & "Cài Đặt" (Admin)',
          steps: [
            'Theo dõi <strong>Bảng Theo Dõi Số Lỗi Theo Khu Vực × Ca / Kíp Trực</strong> (từ 01/12 trở đi, gồm đầy đủ <code>HT A–D</code>, <code>HT Common</code>, <code>Line 1A–3D</code>, <code>Line Common</code>): cột <strong>Tổng (Lỗi / Chưa sửa)</strong> được đóng băng ngay cạnh cột <strong>Khu Vực</strong> để dễ đối chiếu khi cuộn ngang; các Line đang làm việc chưa có dữ liệu sửa chữa sẽ <strong>cảnh báo nổi bật ⚠️ 0 / 0</strong>. Bấm trực tiếp vào ô số lỗi để lọc nhanh bảng chi tiết.',
            'Xem <strong>5 thẻ phân bố lỗi</strong> (Công đoạn, Line, Model, Nguyên nhân, Nội dung lỗi).',
            'Trong <strong>Bảng Lịch Sử Sửa Chữa Chi Tiết</strong>: Admin có quyền <strong>✏️ Sửa trực tiếp / Sửa hàng loạt</strong>, <strong>🗑️ Xóa hàng loạt</strong> các dòng đã tích chọn, và <strong>✅ Duyệt / ❌ Từ chối</strong> các yêu cầu xin xóa từ KTV.',
            'Tab <strong>Cài Đặt (Admin Only)</strong>: Thêm/sửa/xóa tài khoản User, phân quyền (Admin / KTV / Viewer), duyệt yêu cầu truy cập mới và kiểm tra trạng thái đồng bộ Google Sheets.'
          ]
        }
      ]
    },
    VIEWER: {
      title: '👁️ HƯỚNG DẪN SỬ DỤNG CHO NGƯỜI CHỈ XEM (VIEWER)',
      subtitle: 'Theo dõi trực quan tiến độ sản xuất, KPI, tồn kho 1C và báo cáo chất lượng ở chế độ Chỉ Đọc',
      accent: '#60a5fa',
      border: 'rgba(59, 130, 246, 0.45)',
      sections: [
        {
          tabKey: 'datamass',
          title: '1. Theo dõi tiến độ sản xuất hàng ngày',
          steps: [
            '<strong>Kế Hoạch Tổng Thể (Data_Mass):</strong> Xem tiến độ Plan / Fact / Tỷ lệ hoàn thành theo Xưởng (WCA / WCB), theo Công đoạn và theo Tuần nhà máy.',
            '<strong>Báo Cáo KPI Kết Quả (KPI Result):</strong> Xem <strong>Bảng Tổng Hợp Chỉ Số Vận Hành Trọng Yếu</strong> và <strong>🏆 TỔNG HỢP KẾT QUẢ KPI</strong> (phân nhóm <code>Production</code> vs <code>Tham khảo</code>, bấm trực tiếp vào 2 bảng ma trận <code>Indicators × Level 1–5</code> & <code>Workcell × Level 1–5</code> để xem danh sách <code>Full name</code>, có nút <strong>▲ Thu gọn / ▼ Mở rộng</strong> và <strong>⛶ Mở rộng toàn màn hình</strong>).',
            '<strong>Năng Lực Sản Xuất & WIP Control:</strong> Xem phân bổ Line chạy chuyền, tra cứu tồn kho 1C / BOM-Plan theo <strong>Tên 1C / Model</strong> hoặc ô riêng theo <strong>Specification Code</strong> (không thể sửa kế hoạch).'
          ]
        },
        {
          tabKey: 'product-qr-history',
          title: '2. Tra cứu chất lượng & Lịch sử sửa chữa sản phẩm',
          steps: [
            'Mở tab <strong>Quản Lý Lịch Sử Sản Phẩm</strong> (tài khoản Viewer vào thẳng màn hình <strong>📊 Tổng Hợp & Phân Tích</strong>, tự động đồng bộ dữ liệu KTV mới nhất từ Cloud mỗi 6 giây).',
            'Dùng bộ lọc <strong>Từ ngày ➔ Đến ngày</strong>, Công đoạn, Line, KTV, Trạng thái, hoặc bấm <strong>🔍 Tra Cứu Mã QR</strong> (có thể quét camera / chọn ảnh QR) để xem toàn bộ <strong>Dòng thời gian sửa chữa</strong> của 1 sản phẩm cụ thể.',
            'Theo dõi bảng <strong>Khu Vực × Ca / Kíp trực</strong> (cột <strong>Tổng</strong> đóng băng ngay cạnh <strong>Khu Vực</strong>, xem nhanh tỷ lệ <code>Tổng lỗi / Chưa sửa</code> và cảnh báo Line chưa nhập liệu) cùng <strong>5 biểu đồ phân bố lỗi</strong>.'
          ]
        },
        {
          tabKey: 'material-mgmt',
          title: '3. Tra cứu Nguyên Vật Liệu & Đánh Giá Kế Hoạch Sản Xuất',
          steps: [
            '<strong>1. Tra cứu Nguyên Vật Liệu:</strong> Quét QR (Camera / <strong>🔌 Barcode Reader</strong> / <strong>📦 Quét Nhiều Mã</strong>), chụp/chọn nhiều ảnh QR, hoặc bấm <strong>📋 Nhập Nhiều Mã</strong> dán danh sách mã 1C từ Excel để xem ngay tên chuẩn 1C, <strong>⭐ Tồn Kho Công Đoạn</strong> (ưu tiên nổi bật lên đầu) và danh sách Model + Công đoạn sử dụng.',
            '<strong>2. Đánh Giá Kế Hoạch Sản Xuất:</strong> Chọn <strong>Workcell (WCA / WCB)</strong>, tích chọn nhiều <strong>Công đoạn</strong> & nhiều <strong>Kho 1C</strong> để xem đánh giá đủ/thừa/thiếu NVL theo kế hoạch lũy kế tuần (hệ thống tự ghi nhớ mục đang xem khi nhấn <strong>F5</strong>).'
          ]
        },
        {
          tabKey: 'user-guide',
          title: '4. Lưu ý về phân quyền tài khoản Chỉ Xem (Viewer)',
          steps: [
            'Tài khoản Viewer có quyền <strong>xem, lọc, tìm kiếm và xuất báo cáo</strong> trên tất cả 9 tab vận hành.',
            'Các nút <strong>Thêm / Sửa / Xóa dữ liệu</strong> và tab <strong>Cài Đặt</strong> sẽ được ẩn hoặc khóa để đảm bảo an toàn dữ liệu sản xuất. Nếu cần nâng quyền sang KTV hoặc Lập Kế Hoạch, vui lòng liên hệ Admin.'
          ]
        }
      ]
    }
  };

  function jumpToAppTab(tabKey) {
    if (!tabKey) return;
    const link = document.querySelector(`.nav-link[data-tab="${tabKey}"]`);
    if (link) {
      link.click();
    } else if (typeof window.switchToTab === 'function') {
      window.switchToTab(tabKey);
    }
  }

  function renderRoleCard(roleKey, qLower) {
    const cfg = ROLE_GUIDES[roleKey];
    if (!cfg) return '';

    const matchedSections = cfg.sections.filter(sec => {
      if (!qLower) return true;
      const hay = (sec.title + ' ' + sec.steps.join(' ')).toLowerCase();
      return hay.includes(qLower);
    });

    if (matchedSections.length === 0) return '';

    return `
      <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.9)); border: 1px solid ${cfg.border}; border-radius: 14px; padding: 1.15rem 1.25rem; margin-bottom: 1.1rem; box-shadow: 0 8px 24px rgba(0,0,0,0.22);">
        <div style="margin-bottom: 0.9rem; padding-bottom: 0.7rem; border-bottom: 1px solid rgba(148,163,184,0.2);">
          <div style="font-size: 1.02rem; font-weight: 800; color: ${cfg.accent};">${cfg.title}</div>
          <div style="font-size: 0.78rem; color: #94a3b8; margin-top: 0.2rem;">${cfg.subtitle}</div>
        </div>

        <div style="display: flex; flex-direction: column; gap: 0.85rem;">
          ${matchedSections.map(sec => `
            <div style="background: rgba(15, 23, 42, 0.72); border: 1px solid rgba(71, 85, 105, 0.55); border-radius: 11px; padding: 0.9rem 1rem;">
              <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.6rem;">
                <div style="font-size: 0.9rem; font-weight: 800; color: #f8fafc;">${sec.title}</div>
                ${sec.tabKey && sec.tabKey !== 'user-guide' ? `
                  <button type="button" onclick="window.jumpToAppTab('${escapeHtml(sec.tabKey)}')" style="padding: 0.28rem 0.68rem; border-radius: 7px; font-size: 0.74rem; font-weight: 700; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.4);">
                    Mở tab này ➔
                  </button>
                ` : ''}
              </div>
              <ul style="margin: 0; padding-left: 1.15rem; display: flex; flex-direction: column; gap: 0.42rem; color: #cbd5e1; font-size: 0.83rem; line-height: 1.55;">
                ${sec.steps.map(st => `<li>${st}</li>`).join('')}
              </ul>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  function renderUserGuideView(containerId = 'userGuideContainer') {
    const container = document.getElementById(containerId);
    if (!container) return;

    const currentRole = detectCurrentRoleBadge();
    const qLower = UserGuideState.searchQuery.trim().toLowerCase();
    const activeTab = UserGuideState.activeRoleTab;

    const filteredMatrix = TAB_MATRIX.filter(row => {
      if (!qLower) return true;
      const hay = `${row.name} ${row.purpose} ${row.ktv} ${row.planner} ${row.viewer}`.toLowerCase();
      return hay.includes(qLower);
    });

    const roleTabs = [
      { key: 'ALL', label: '📚 Tất Cả (Tổng Quan & 3 Vai Trò)' },
      { key: 'KTV', label: '🔧 Dành Cho KTV' },
      { key: 'PLANNER', label: '📋 Dành Cho Lập Kế Hoạch (Admin)' },
      { key: 'VIEWER', label: '👁️ Dành Cho Chỉ Xem (Viewer)' }
    ];

    const showMatrix = (activeTab === 'ALL');
    const rolesToRender = activeTab === 'ALL' ? ['KTV', 'PLANNER', 'VIEWER'] : [activeTab];
    const guidesHtml = rolesToRender.map(r => renderRoleCard(r, qLower)).join('');

    container.innerHTML = `
      <div style="max-width: 1440px; margin: 0 auto; padding: 0.25rem 0 2.2rem 0;">
        <!-- BANNER TIÊU ĐỀ & BỘ LỌC VAI TRÒ -->
        <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.92)); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 14px; padding: 1.05rem 1.2rem; margin-bottom: 1rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.85rem;">
            <div>
              <div style="font-size: 1.08rem; font-weight: 800; color: #f8fafc;">
                📖 HƯỚNG DẪN SỬ DỤNG HỆ THỐNG AJAX PROPLAN MES
              </div>
              <div style="font-size: 0.78rem; color: #94a3b8; margin-top: 0.2rem;">
                Tài liệu hướng dẫn từng bước theo vai trò: <strong style="color:#34d399;">KTV</strong> • <strong style="color:#fbbf24;">Lập Kế Hoạch (Planner/Admin)</strong> • <strong style="color:#60a5fa;">Chỉ Xem (Viewer)</strong>.
              </div>
            </div>
            <div style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.35rem 0.75rem; border-radius: 999px; background: rgba(15, 23, 42, 0.8); border: 1px solid rgba(148,163,184,0.3); font-size: 0.76rem;">
              <span style="color: #94a3b8;">Vai trò hiện tại của bạn:</span>
              <strong style="color: ${currentRole.color};">${escapeHtml(currentRole.label)}</strong>
            </div>
          </div>

          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem;">
            <div style="display: flex; flex-wrap: wrap; gap: 0.45rem;">
              ${roleTabs.map(rt => `
                <button type="button" onclick="window.setUserGuideRoleTab('${rt.key}')" style="padding: 0.48rem 0.9rem; border-radius: 9px; font-size: 0.8rem; font-weight: 800; cursor: pointer; ${activeTab === rt.key ? 'background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8;' : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.4);'}">
                  ${rt.label}
                </button>
              `).join('')}
            </div>

            <input
              type="text"
              id="userGuideSearchInput"
              value="${escapeHtml(UserGuideState.searchQuery)}"
              oninput="window.handleUserGuideSearch(this.value)"
              placeholder="🔍 Tìm nhanh theo tên Tab hoặc thao tác (VD: QR, BOM, xóa)..."
              style="background: rgba(15, 23, 42, 0.92); border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 9px; padding: 0.48rem 0.85rem; color: #f8fafc; font-size: 0.82rem; min-width: 280px; flex: 0 1 340px;"
            />
          </div>
        </div>

        <!-- BẢNG TỔNG QUAN PHÂN QUYỀN TẤT CẢ CÁC TAB -->
        ${showMatrix ? `
          <div style="background: rgba(15, 23, 42, 0.94); border: 1px solid rgba(51, 65, 85, 0.85); border-radius: 14px; padding: 1.05rem 1.15rem; margin-bottom: 1.1rem;">
            <div style="font-size: 0.94rem; font-weight: 800; color: #38bdf8; margin-bottom: 0.75rem;">
              🗺️ BẢNG TỔNG QUAN CHỨC NĂNG &amp; PHÂN QUYỀN THEO TỪNG TAB (${filteredMatrix.length}/${TAB_MATRIX.length} Tab)
            </div>
            <div style="overflow-x: auto; border: 1px solid rgba(51, 65, 85, 0.7); border-radius: 10px;">
              <table style="width: 100%; border-collapse: collapse; font-size: 0.81rem;">
                <thead>
                  <tr style="background: rgba(30, 41, 59, 0.96);">
                    <th style="padding: 0.62rem 0.7rem; text-align: left; color: #f8fafc; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 205px;">Tên Tab</th>
                    <th style="padding: 0.62rem 0.7rem; text-align: left; color: #cbd5e1; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 250px;">Mục Đích Chính</th>
                    <th style="padding: 0.62rem 0.7rem; text-align: left; color: #34d399; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 170px;">🔧 KTV</th>
                    <th style="padding: 0.62rem 0.7rem; text-align: left; color: #fbbf24; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 190px;">📋 Lập Kế Hoạch (Admin)</th>
                    <th style="padding: 0.62rem 0.7rem; text-align: left; color: #60a5fa; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 160px;">👁️ Chỉ Xem (Viewer)</th>
                    <th style="padding: 0.62rem 0.6rem; text-align: center; color: #94a3b8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 92px;">Mở nhanh</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredMatrix.map((row, idx) => `
                    <tr style="border-bottom: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.5)' : 'rgba(30,41,59,0.32)'};">
                      <td style="padding: 0.58rem 0.7rem; font-weight: 800; color: #f8fafc;">${row.icon} ${escapeHtml(row.name)}</td>
                      <td style="padding: 0.58rem 0.7rem; color: #cbd5e1; line-height: 1.45;">${escapeHtml(row.purpose)}</td>
                      <td style="padding: 0.58rem 0.7rem; color: ${row.ktv.startsWith('⛔') ? '#f87171' : '#6ee7b7'}; font-weight: 600;">${escapeHtml(row.ktv)}</td>
                      <td style="padding: 0.58rem 0.7rem; color: #fde68a; font-weight: 600;">${escapeHtml(row.planner)}</td>
                      <td style="padding: 0.58rem 0.7rem; color: ${row.viewer.startsWith('⛔') ? '#f87171' : '#93c5fd'}; font-weight: 600;">${escapeHtml(row.viewer)}</td>
                      <td style="padding: 0.58rem 0.6rem; text-align: center;">
                        <button type="button" onclick="window.jumpToAppTab('${escapeHtml(row.tabKey)}')" style="padding: 0.26rem 0.55rem; border-radius: 6px; font-size: 0.73rem; font-weight: 700; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.4);">
                          Mở ➔
                        </button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}

        <!-- CHI TIẾT HƯỚNG DẪN TỪNG VAI TRÒ -->
        ${guidesHtml || `
          <div style="padding: 2rem; text-align: center; color: #94a3b8; background: rgba(15,23,42,0.75); border-radius: 12px; border: 1px dashed rgba(100,116,139,0.4);">
            Không tìm thấy mục hướng dẫn nào khớp với "${escapeHtml(UserGuideState.searchQuery)}".
          </div>
        `}
      </div>
    `;
  }

  window.renderUserGuideView = renderUserGuideView;
  window.jumpToAppTab = jumpToAppTab;

  window.setUserGuideRoleTab = function (roleKey) {
    UserGuideState.activeRoleTab = roleKey || 'ALL';
    renderUserGuideView();
  };

  window.handleUserGuideSearch = function (val) {
    UserGuideState.searchQuery = val || '';
    renderUserGuideView();
    const inp = document.getElementById('userGuideSearchInput');
    if (inp) {
      inp.focus();
      try { inp.setSelectionRange(inp.value.length, inp.value.length); } catch (e) {}
    }
  };
})();
