/* ==========================================================================
 * HƯỚNG DẪN SỬ DỤNG HỆ THỐNG AJAX PROPLAN MES (USER GUIDE — 6 CẤP PHÂN QUYỀN)
 * Tiêu chuẩn 6 cấp quyền:
 *   1. Viewer   — Mặc định xem/tra cứu (KHÔNG cần xin phê duyệt)
 *   2. Finisher — Sửa chữa sản phẩm QR + Viewer
 *   3. Feeder   — Nhận Internal Order (IO) & Quản lý NVL Lẻ / Cụm unit + Viewer
 *   4. Leader   — Quyền 1-2-3 + Xác nhận lịch sử sửa chữa sản phẩm lỗi (2h)
 *   5. Group LD — Quyền 1-2-3-4 + Lập Kế Hoạch Sản Xuất & XN IO / KT NVL lẻ
 *   6. Support  — Full chức năng như Admin (chỉ không sửa code / tính năng)
 * ========================================================================== */

(function () {
  'use strict';

  const UserGuideState = {
    activeRoleTab: 'ALL', // 'ALL' | 'VIEWER' | 'FINISHER' | 'FEEDER' | 'LEADER' | 'GLD' | 'SUPPORT'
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
          return { key: 'SUPPORT', label: '👑 Admin (Toàn quyền hệ thống)', color: '#f87171' };
        }
        const role = String(
          (typeof window.UserAuth.getRole === 'function' ? window.UserAuth.getRole() : '') ||
          (window.UserAuth.currentUser && window.UserAuth.currentUser.role) ||
          document.body.getAttribute('data-user-role') ||
          'viewer'
        ).toLowerCase();
        if (role === 'support') return { key: 'SUPPORT', label: '🛡️ Support (Cấp 6)', color: '#fbbf24' };
        if (role === 'gld' || role === 'planner') return { key: 'GLD', label: '⭐ Group LD (Cấp 5)', color: '#c084fc' };
        if (role === 'ld') return { key: 'LEADER', label: '🎖️ Leader (Cấp 4)', color: '#2dd4bf' };
        if (role === 'feeder' || role === 'io_receiver') return { key: 'FEEDER', label: '📦 Feeder (Cấp 3)', color: '#60a5fa' };
        if (role === 'finisher' || role === 'ktv') return { key: 'FINISHER', label: '🔧 Finisher (Cấp 2)', color: '#34d399' };
        return { key: 'VIEWER', label: '👁️ Viewer (Cấp 1 — Mặc định)', color: '#94a3b8' };
      }
    } catch (e) {}
    return { key: 'VIEWER', label: '👁️ Viewer (Cấp 1 — Mặc định)', color: '#94a3b8' };
  }

  const ROLE_HIERARCHY_TABLE = [
    {
      level: 'Cấp 1',
      key: 'VIEWER',
      badge: '👁️ Viewer',
      color: '#94a3b8',
      approval: 'KHÔNG cần xin phê duyệt (mặc định)',
      includes: 'Chỉ xem & tra cứu toàn bộ báo cáo, tồn kho, BOM, lịch sử',
      keyDuties: 'Xem Kế Hoạch Tổng Thể, WIP Control, KPI, Lịch sử SX, Check Plan/Fact, Tra cứu NVL/BOM/Tồn kho.'
    },
    {
      level: 'Cấp 2',
      key: 'FINISHER',
      badge: '🔧 Finisher',
      color: '#34d399',
      approval: 'Chọn Chức vụ "Finisher" trong form đăng ký',
      includes: 'Quyền 1 (Viewer) + Nhập lịch sử sửa chữa sản phẩm lỗi',
      keyDuties: 'Quét QR/Barcode sản phẩm lỗi, chọn Line/Công đoạn/Lỗi, cập nhật sửa chữa OK/Scrap (tuân thủ chốt 2h của Leader).'
    },
    {
      level: 'Cấp 3',
      key: 'FEEDER',
      badge: '📦 Feeder',
      color: '#60a5fa',
      approval: 'Chọn Chức vụ "Feeder" trong form đăng ký',
      includes: 'Quyền 1 (Viewer) + Nhận Internal Order (IO) + Quản lý NVL Lẻ',
      keyDuties: 'Tạo & quét tem Internal Order (chặn trùng RECID), chụp phiếu SFPD NVL lẻ / Cụm unit, chuyển trạng thái Đã Hết khi dùng xong.'
    },
    {
      level: 'Cấp 4',
      key: 'LEADER',
      badge: '🎖️ Leader',
      color: '#2dd4bf',
      approval: 'Chọn Chức vụ "Leader" trong form đăng ký',
      includes: 'Quyền 1 + 2 + 3 + Xác nhận lịch sử sửa chữa (chốt 2h)',
      keyDuties: 'Kiểm soát & xác nhận lịch sử sửa chữa mỗi 2 giờ cho Finisher, hỗ trợ nhập liệu Finisher/Feeder, theo dõi Plan/Fact & cảnh báo BOM.'
    },
    {
      level: 'Cấp 5',
      key: 'GLD',
      badge: '⭐ Group LD',
      color: '#c084fc',
      approval: 'Chọn Chức vụ "Group LD" trong form đăng ký',
      includes: 'Quyền 1 + 2 + 3 + 4 + Lập Kế Hoạch Sản Xuất & XN IO / KT NVL lẻ',
      keyDuties: 'Lập KH sản xuất & điều độ Line/OT/Simulator, xác nhận phiếu Internal Order (IO), kiểm tra danh sách NVL lẻ hàng ngày (⭐ Đã KT).'
    },
    {
      level: 'Cấp 6',
      key: 'SUPPORT',
      badge: '🛡️ Support',
      color: '#fbbf24',
      approval: 'Chọn Chức vụ "Support" trong form đăng ký',
      includes: 'Full toàn bộ chức năng như Admin (CHỈ không sửa code / tính năng)',
      keyDuties: 'Xác nhận thực tế cuối cùng NVL lẻ/Cụm unit, duyệt yêu cầu quyền & ảnh thực tế, chỉnh sửa/xóa dữ liệu vận hành toàn hệ thống.'
    }
  ];

  const ROLE_GUIDES = {
    FINISHER: {
      title: '🔧 HƯỚNG DẪN CHI TIẾT CHO FINISHER (CẤP 2 — SỬA CHỮA SẢN PHẨM + VIEWER)',
      subtitle: 'Tài liệu thao tác chuẩn hàng ca dành cho Kỹ thuật sửa chữa (Finisher) trên Điện thoại & Máy tính.',
      accent: '#10b981',
      bg: 'rgba(16, 185, 129, 0.08)',
      border: 'rgba(16, 185, 129, 0.42)',
      sections: [
        {
          heading: '1. Đăng nhập đúng tài khoản & kiểm tra quyền',
          tabKey: 'product-qr-history',
          steps: [
            'Nếu chưa có tài khoản: bấm nút "🔑 Đăng Nhập" → chọn "📝 Đăng Ký / Xin Cấp Quyền" → điền đầy đủ Họ tên, Mã NV, chọn đúng Chức Vụ = "🔧 Finisher", Team/Xưởng → hệ thống TỰ ĐỘNG gán quyền Finisher + Viewer và gửi Admin/Support duyệt.',
            'Sau khi được duyệt: đăng nhập bằng Username/Mật khẩu đã tạo. Trên góc phải sẽ hiện huy hiệu "🔧 Finisher".',
            'Mở Tab "📱 Quản Lý Lịch Sử Sản Phẩm" (trên điện thoại bấm ngay biểu tượng "📱 Lịch Sử SP" ở thanh dưới cùng).'
          ]
        },
        {
          heading: '2. Quy trình 5 bước Quét QR & Nhập sản phẩm lỗi (BẮT BUỘC LÀM ĐÚNG)',
          tabKey: 'product-qr-history',
          steps: [
            'Bước 1 — Chọn đúng Ca & Khu vực / Line: Chọn Workcell (WCA / WCB), Công đoạn (Assembly / Hardtest / Packing...) và đúng tên Line đang phát sinh lỗi (VD: Line 1B, HT B...).',
            'Bước 2 — Quét mã QR / Barcode trên sản phẩm: Bấm "📷 Mở Camera Quét QR" (trên ĐT) hoặc bật "🔫 Barcode Reader" (khi dùng súng quét USB/Bluetooth trên máy tính) để quét mã Serial/QR sản phẩm. Tránh gõ tay nếu có mã QR để không sai ký tự.',
            'Bước 3 — Nhập đầy đủ thông tin lỗi: Chọn/nhập Model, Nội dung lỗi (Defect), Vị trí linh kiện lỗi (nếu có) và Nguyên nhân / Cách xử lý thực tế.',
            'Bước 4 — Chọn đúng Trạng thái sau sửa: Chọn "🔧 Đang sửa" khi mới tiếp nhận; chọn "✅ OK" khi đã sửa đạt chuẩn và test pass; chọn "❌ Scrap / Hủy" khi không thể phục hồi.',
            'Bước 5 — Bấm "💾 Lưu Dữ Liệu": Kiểm tra dòng vừa lưu xuất hiện trong bảng danh sách. Dữ liệu tự động đồng bộ giữa Local & GitHub.'
          ]
        },
        {
          heading: '3. Lưu ý QUAN TRỌNG về Quy tắc Xác Nhận 2 Giờ của Leader / Group LD',
          tabKey: 'product-qr-history',
          steps: [
            'Hệ thống kiểm soát chặt theo chu kỳ mỗi 2 giờ làm việc: các sản phẩm lỗi Finisher nhập vào cần được Leader hoặc Group LD kiểm tra & bấm xác nhận.',
            'Nếu sau 2 giờ mà sản phẩm lỗi trước đó chưa có xác nhận của Leader/Group LD, hệ thống sẽ TẠM KHÓA không cho nhập thêm sản phẩm mới và hiện thông báo màu đỏ.',
            'Cách xử lý: Báo ngay cho Leader/Group LD phụ trách Line vào Tab "Quản Lý Lịch Sử Sản Phẩm" bấm xác nhận chốt ca 2h → ngay sau khi Leader xác nhận, bạn có thể tiếp tục quét và nhập bình thường.',
            'Nếu nhập nhầm dòng: Finisher KHÔNG tự xóa được dữ liệu đã lưu — bấm nút "🗑️ Gửi Yêu Cầu Xóa" kèm lý do để Leader/Admin duyệt xóa minh bạch.'
          ]
        },
        {
          heading: '4. Quyền Viewer mặc định — Tra cứu nhanh NVL & BOM khi sửa chữa',
          tabKey: 'material-mgmt',
          steps: [
            'Finisher mặc định có đầy đủ quyền Viewer: được vào Tab "🧱 Quản Lý Nguyên Vật Liệu" → Mục 1 (Quét QR tra cứu NVL), Mục 3 (Tra cứu BOM theo Specification Code), Mục 4 (Xem ảnh thực tế linh kiện SFG/Material), Mục 5 (Xem tồn kho các kho WCA/WCB).',
            'Khi bấm "📷 Mở Camera Quét Mã QR" trên điện thoại, khung Camera sẽ tự động đẩy lên đầu màn hình để quét ngay không cần kéo trang.'
          ]
        }
      ]
    },

    FEEDER: {
      title: '📦 HƯỚNG DẪN CHI TIẾT CHO FEEDER (CẤP 3 — NHẬN INTERNAL ORDER & QUẢN LÝ NVL LẺ + VIEWER)',
      subtitle: 'Quy trình chuẩn từng bước cho Feeder nhận hàng từ kho (Mục 6) và quản lý thùng/túi/cụm unit NVL lẻ sau sản xuất (Mục 7).',
      accent: '#3b82f6',
      bg: 'rgba(59, 130, 246, 0.08)',
      border: 'rgba(59, 130, 246, 0.42)',
      sections: [
        {
          heading: '1. Mục 6 — Quy trình Nhận Nguyên Vật Liệu theo Internal Order (IO)',
          tabKey: 'material-mgmt',
          steps: [
            'Vào Tab "🧱 Quản Lý Nguyên Vật Liệu" → chọn "📄 6. Quản lý Internal Order" → bấm "➕ Tạo Internal Order".',
            'Bước 1 — Khai báo phiếu IO: Nhập Tên/Mã phiếu Internal Order, chọn đúng Workcell (WCA/WCB) và Công đoạn nhận hàng (Assembly, Hardtest, SMT...), kiểm tra Tên người nhận.',
            'Bước 2 — Chụp / Quét từng tem Label NVL: Bấm "📸 Chụp Camera ĐT" (hoặc "📷 Camera Trực Tiếp" / "🖼️ Chọn Ảnh Thư Viện") chụp rõ tem 1C trên thùng hàng. Hệ thống tự động nhận diện Art (Mã 1C Code), Tên NVL/SFG, Date, Quantity và RECID.',
            'Bước 3 — Kiểm soát chống trùng RECID & gộp số lượng: Nếu 1 tem bị quét lại lần 2 (trùng RECID), hệ thống sẽ CHẶN TUYỆT ĐỐI không cho lưu. Khi chụp nhiều thùng cùng mã 1C (khác RECID), bảng cuối cùng tự động GỘP theo Mã 1C và tổng Số lượng.',
            'Bước 4 — Lưu Tạm / Hủy / Hoàn Thành Nhập: Trong lúc đang nhận dở có thể bấm "💾 Lưu Tạm" (hoặc "❌ Hủy Phiếu" nếu tạo nhầm — chưa ghi nhận chính thức). Khi đã quét đủ toàn bộ tem của đơn IO, BẮT BUỘC bấm "📤 Hoàn Thành Nhập → Ghi Nhận & Gửi GLD" để phiếu chính thức được lưu và chuyển sang Group LD xác nhận.'
          ]
        },
        {
          heading: '2. Mục 7 — Quy trình Quản Lý Nguyên Vật Liệu Lẻ (Thùng lẻ / Túi lẻ / Cụm unit)',
          tabKey: 'material-mgmt',
          steps: [
            'Mục đích: Mọi thùng/túi/cụm unit NVL sau khi chạy hết lô còn dư lẻ đều phải dán phiếu SFPD và chụp lưu lên hệ thống để Group LD kiểm tra hàng ngày và tận dụng cho các ngày có KH tiếp theo.',
            'Bước 1 — Mở "📦 7. Quản lý NVL lẻ" → chọn "➕ Chụp & Tạo Phiếu NVL Lẻ". Chọn đúng Workcell, Công đoạn (để đối chiếu BOM) và Vị trí/Line để thùng lẻ.',
            'Bước 2 — Chụp phiếu SFPD: Bấm "📸 Chụp Camera ĐT" hoặc "🖼️ Chọn Ảnh Phiếu SFPD" chụp rõ mẫu "FORM BIỂU THỊ LINH KIỆN, SẢN PHẨM SFPD" (lẻ thùng/lẻ túi) hoặc "FORM BIỂU THỊ CỤM UNIT SFPD" (nhiều mã 1C).',
            'Bước 3 — Kiểm tra tự động điền & các cảnh báo: Hệ thống tự nhận diện Mã 1C → tự động điền Tên NVL từ danh mục 1C và Số Lượng Lẻ. Kiểm tra 3 loại cảnh báo: (a) Cảnh báo đỏ nếu không đọc được Mã 1C; (b) Cảnh báo đỏ nếu Mã 1C KHÔNG thuộc Công đoạn theo BOM; (c) Cảnh báo các mục còn bỏ trống trên phiếu giấy (Tình trạng/Status, Feeder Lập Phiếu, Leader Xác Nhận — phần Tên linh kiện được bỏ qua).',
            'Bước 4 — Riêng với "Cụm unit" (nhiều mã 1C chung 1 bộ): Chọn Loại Đóng Gói = "Cụm unit" (hoặc chụp mẫu FORM CỤM UNIT SFPD để tự chuyển). Hệ thống mở bảng danh sách Linh kiện 1, 2, 3... và mặc định Số lượng các loại NVL trong 1 bộ Cụm unit là như nhau (nhập 1 lần tự đồng bộ cho cả cụm).',
            'Bước 5 — Bấm "📤 Hoàn Thành Nhập → Ghi Nhận & Gửi GLD" (hoặc "💾 Lưu Tạm" / "❌ Hủy Phiếu").',
            'Bước 6 — Khi lấy thùng lẻ ra dùng hết: Vào "📋 Danh Sách NVL Lẻ" → tìm mã 1C tương ứng → bấm nút xanh "✅ Đã Hết" để đóng trạng thái tồn lẻ.'
          ]
        },
        {
          heading: '3. Mục 1, 3, 4, 5 — Công cụ tra cứu nhanh hàng ngày cho Feeder',
          tabKey: 'material-mgmt',
          steps: [
            'Mục 1 (Tra cứu NVL): Quét 1 mã hoặc bật "📦 Quét Nhiều Mã" / "📋 Nhập Nhiều Mã" để biết ngay mã NVL đó dùng cho Model nào, Công đoạn nào, kho nào đang có hàng (kho của công đoạn đang chọn luôn nổi bật lên đầu).',
            'Mục 3 (Tra cứu BOM): Gõ Specification Code để xem trọn bộ BOM của Model (Tên 1C, Công đoạn, Workcell).',
            'Mục 4 (Tra cứu SFG/Material thực tế): Xem ảnh chụp thực tế linh kiện hoặc chụp ảnh linh kiện gửi Admin/Support duyệt bổ sung vào thư viện ảnh lịch sử.',
            'Mục 5 (Tra cứu tồn kho): Xem tổng tồn các kho 1C mới nhất đã tách rõ theo Workcell WCA / WCB.'
          ]
        }
      ]
    },

    LEADER: {
      title: '🎖️ HƯỚNG DẪN CHI TIẾT CHO LEADER (CẤP 4 — QUYỀN 1-2-3 + XÁC NHẬN LỊCH SỬ SỬA CHỮA 2H)',
      subtitle: 'Leader sở hữu đầy đủ quyền của Viewer + Finisher + Feeder, và chịu trách nhiệm chính kiểm soát chốt lịch sử sửa chữa sản phẩm lỗi mỗi 2 giờ.',
      accent: '#14b8a6',
      bg: 'rgba(20, 184, 166, 0.08)',
      border: 'rgba(20, 184, 166, 0.42)',
      sections: [
        {
          heading: '1. Nhiệm vụ TRỌNG TÂM — Xác nhận Lịch Sử Sửa Chữa Sản Phẩm Lỗi mỗi 2 Giờ',
          tabKey: 'product-qr-history',
          steps: [
            'Mở Tab "📱 Quản Lý Lịch Sử Sản Phẩm" → xem thanh công cụ "🎖️ Xác Nhận Lịch Sử Sửa Chữa (LD / GLD)" ngay đầu danh sách.',
            'Kiểm tra danh sách các sản phẩm lỗi mà Finisher trên chuyền đã nhập trong khung 2 giờ vừa qua: đối chiếu đúng Line, Model, Nội dung lỗi, trạng thái OK/Đang sửa/Scrap.',
            'Sau khi xác minh thực tế tại chuyền khớp dữ liệu, bấm nút "✅ Xác Nhận (LD/GLD)" cho từng dòng hoặc xác nhận chốt khung 2 giờ.',
            'Lưu ý vận hành: Nếu Leader quên xác nhận quá 2 giờ, hệ thống sẽ tự khóa không cho Finisher nhập tiếp sản phẩm mới → cần đặt lịch kiểm tra định kỳ mỗi 2 giờ trong ca (Ca Ngày: 10h, 12h, 14h, 16h, 18h; Ca Đêm: 22h, 00h, 02h, 04h, 06h).'
          ]
        },
        {
          heading: '2. Hỗ trợ & Giám sát công việc của Finisher và Feeder trong chuyền',
          tabKey: 'material-mgmt',
          steps: [
            'Quyền Finisher (Cấp 2): Leader có thể trực tiếp quét QR nhập/sửa chữa sản phẩm lỗi thay hoặc hỗ trợ Finisher khi cần.',
            'Quyền Feeder (Cấp 3): Leader có thể trực tiếp tạo/quét phiếu Internal Order (Mục 6) và chụp phiếu SFPD NVL lẻ / Cụm unit (Mục 7), đồng thời theo dõi các cảnh báo đỏ "⚠️ Sai CĐ BOM" hoặc "⚠️ Phiếu thiếu" trên phiếu Feeder lập.',
            'Kiểm tra cột "Model Sử Dụng" & "Check KH (Data_Mass)" trong Mục 7 để ưu tiên đẩy các thùng lẻ / Cụm unit của Model sắp chạy kế hoạch ra chuyền trước, tránh tồn đọng.'
          ]
        },
        {
          heading: '3. Theo dõi tiến độ sản xuất, Plan/Fact & KPI chuyền hàng ngày',
          tabKey: 'datamass',
          steps: [
            'Tab "📊 Kế Hoạch Tổng Thể (Data_Mass)": Lọc theo Xưởng (WCA/WCB), Công đoạn & Ca để nắm Plan cần chạy và Fact thực tế.',
            'Tab "🔍 Check Plan / Fact": Kiểm tra nhanh các ngày/ca bị âm sản lượng để đôn đốc chuyền kịp thời.',
            'Tab "📦 Kiểm Soát Tồn Chuyền (WIP Control)": Tra cứu tồn kho 1C theo Tên 1C hoặc Specification Code, kiểm tra thời gian Update dữ liệu 1C mới nhất.'
          ]
        }
      ]
    },

    GLD: {
      title: '⭐ HƯỚNG DẪN CHO GROUP LD (CẤP 5 — QUYỀN 1-2-3-4 + LẬP KẾ HOẠCH SẢN XUẤT & XN IO / KT NVL LẺ)',
      subtitle: 'Bao gồm toàn bộ quyền Viewer, Finisher, Feeder, Leader và bổ sung quyền Lập Kế Hoạch Sản Xuất, Xác nhận Internal Order, Kiểm tra NVL lẻ hàng ngày.',
      accent: '#a855f7',
      bg: 'rgba(168, 85, 247, 0.08)',
      border: 'rgba(168, 85, 247, 0.42)',
      sections: [
        {
          heading: '1. Lập Kế Hoạch Sản Xuất, Điều độ Line & Đánh Giá Kế Hoạch NVL',
          tabKey: 'capacity',
          steps: [
            'Tab "⚙️ Năng Lực Sản Xuất (Capacity)": Chọn ngày, phân bổ Line Ca Ngày / Ca Đêm, chọn Line Support (1, 2, 3), chạy Simulator tính Cycle Time & OT, bấm Lưu Tạm / Hoàn Thành và Xuất Google Sheet.',
            'Tab "🧱 Quản Lý Nguyên Vật Liệu" → Mục 2 ("📊 Đánh Giá Kế Hoạch Sản Xuất"): Chọn Workcell (WCA/WCB), chọn nhiều Công đoạn & nhiều Kho cần đối chiếu, chọn ngày đích lũy kế tuần → hệ thống tự tính nhu cầu NVL theo BOM so với Tồn 1C để báo Đủ / Thừa / Thiếu.'
          ]
        },
        {
          heading: '2. Xác nhận phiếu Internal Order (Mục 6) & Kiểm tra NVL Lẻ Hàng Ngày (Mục 7)',
          tabKey: 'material-mgmt',
          steps: [
            'Mục 6 (Internal Order): Mở tab "📋 Danh Sách Order" lọc các phiếu trạng thái "🟡 Chờ Xác Nhận" mà Feeder đã ấn Hoàn Thành Nhập → kiểm tra danh sách mã 1C & tổng số lượng → bấm "✅ GLD Xác Nhận IO" để chuyển lên bước Approval.',
            'Mục 7 (Quản lý NVL lẻ): Mở "📋 Danh Sách NVL Lẻ" → bấm bộ lọc "⭐ Chờ GLD KT hôm nay" → đi kiểm tra thực tế thùng lẻ / Cụm unit tại chuyền → bấm "⭐ Đã KT" từng dòng hoặc "⭐ GLD Xác Nhận Đã KT Tất Cả" cho ngày làm việc.'
          ]
        },
        {
          heading: '3. Quản lý chốt 2h lịch sử sửa chữa & KPI PROD5',
          tabKey: 'kpi-result',
          steps: [
            'Cùng Leader kiểm soát xác nhận lịch sử sửa chữa mỗi 2 giờ tại Tab "📱 Quản Lý Lịch Sử Sản Phẩm".',
            'Theo dõi Tab "🏆 KPI Result" (PROD5 VTP): xem nhóm Production trọng tâm, bấm trực tiếp vào số lượng Level 1–2–3 để xem danh sách Full name cần nhắc nhở/đào tạo.'
          ]
        }
      ]
    },

    SUPPORT: {
      title: '🛡️ HƯỚNG DẪN CHO SUPPORT (CẤP 6 — FULL CHỨC NĂNG NHƯ ADMIN, KHÔNG SỬA CODE / TÍNH NĂNG)',
      subtitle: 'Quyền vận hành cao nhất ngay sau Admin: toàn quyền quản trị dữ liệu vận hành, phê duyệt và xác nhận thực tế cuối cùng.',
      accent: '#f59e0b',
      bg: 'rgba(245, 158, 11, 0.08)',
      border: 'rgba(245, 158, 11, 0.42)',
      sections: [
        {
          heading: '1. Xác Nhận Thực Tế Cuối Cùng (Mục 7 NVL Lẻ) & Approval Internal Order (Mục 6)',
          tabKey: 'material-mgmt',
          steps: [
            'Mục 7 (NVL lẻ / Cụm unit): Chỉ tài khoản Support hoặc Admin mới có nút "🏆 Xác Nhận Thực Tế" ở cột cuối bảng danh sách NVL lẻ, đồng thời có quyền Sửa (✏️) / Xóa (🗑️) phiếu khi cần hiệu chỉnh dữ liệu.',
            'Mục 6 (Internal Order): Có quyền Approval cuối cùng cho các phiếu IO đã được Group LD xác nhận, và quyền sửa/xóa phiếu IO.'
          ]
        },
        {
          heading: '2. Quản lý tài khoản, phê duyệt quyền & duyệt ảnh thực tế SFG/Material',
          tabKey: 'material-mgmt',
          steps: [
            'Duyệt yêu cầu cấp quyền mới của nhân viên (chọn đúng cấp Finisher / Feeder / Leader / Group LD) và điều chỉnh quyền trong bảng Quản lý tài khoản (không cấp/thu hồi quyền Root Admin).',
            'Mục 4 (Tra cứu SFG/Material thực tế): Duyệt các yêu cầu gán ảnh thực tế từ Feeder/Finisher để lưu chính thức vào tệp lịch sử hình ảnh.',
            'Tab "📱 Quản Lý Lịch Sử Sản Phẩm": Toàn quyền chỉnh sửa trực tiếp, duyệt yêu cầu xóa sản phẩm lỗi và kiểm soát đồng bộ dữ liệu Local ↔ GitHub.',
            'Giới hạn duy nhất: Support không can thiệp sửa mã nguồn (code) hay thay đổi tính năng hệ thống (quyền riêng của Admin).'
          ]
        }
      ]
    },

    VIEWER: {
      title: '👁️ HƯỚNG DẪN CHO VIEWER (CẤP 1 — MẶC ĐỊNH KHÔNG CẦN XIN PHÊ DUYỆT)',
      subtitle: 'Mức truy cập thấp nhất, mở ra là dùng ngay không cần đăng ký xin phê duyệt — chỉ xem và tra cứu dữ liệu an toàn.',
      accent: '#94a3b8',
      bg: 'rgba(148, 163, 184, 0.08)',
      border: 'rgba(148, 163, 184, 0.4)',
      sections: [
        {
          heading: '1. Truy cập nhanh không cần chờ duyệt',
          tabKey: 'datamass',
          steps: [
            'Bất kỳ ai mở đường link Web (Desktop hoặc Smartphone) đều tự động ở chế độ Viewer — KHÔNG cần gửi yêu cầu xin phê duyệt nếu chỉ có nhu cầu xem báo cáo và tra cứu.',
            'Khi cần quyền nhập liệu (Finisher, Feeder, Leader, Group LD, Support), bấm "🔑 Đăng Nhập" → "📝 Đăng Ký / Xin Cấp Quyền" và chọn đúng Chức Vụ để gửi duyệt.'
          ]
        },
        {
          heading: '2. Các công cụ tra cứu hữu ích dành cho Viewer',
          tabKey: 'material-mgmt',
          steps: [
            'Xem toàn bộ các báo cáo: Kế Hoạch Tổng Thể (Data_Mass), Ma trận Line (Capacity), Kiểm soát tồn 1C (WIP Control — tìm theo Tên 1C hoặc Specification Code), KPI Result, Lịch sử SX, Check Plan/Fact.',
            'Dùng đầy đủ công cụ tra cứu tại Tab "🧱 Quản Lý Nguyên Vật Liệu": Quét QR tra cứu NVL (1 mã / nhiều mã), Tra cứu BOM theo Specification Code, Xem ảnh thực tế SFG/Material, Xem tồn kho theo Workcell.',
            'Bấm nút "⛶ Toàn màn hình" ở góc phải mỗi bảng/khối để mở rộng tối đa không gian xem trên màn hình.'
          ]
        }
      ]
    }
  };

  function renderRoleGuideCard(roleKey, qLower) {
    const cfg = ROLE_GUIDES[roleKey];
    if (!cfg) return '';
    const filteredSections = cfg.sections.filter(sec => {
      if (!qLower) return true;
      const hay = `${cfg.title} ${cfg.subtitle} ${sec.heading} ${sec.steps.join(' ')}`.toLowerCase();
      return hay.includes(qLower);
    });
    if (filteredSections.length === 0) return '';

    return `
      <div style="background: ${cfg.bg}; border: 1.5px solid ${cfg.border}; border-radius: 14px; padding: 1.05rem 1.2rem; margin-bottom: 1.05rem;">
        <div style="margin-bottom: 0.8rem;">
          <div style="font-size: 0.98rem; font-weight: 900; color: ${cfg.accent};">${cfg.title}</div>
          <div style="font-size: 0.78rem; color: #cbd5e1; margin-top: 0.18rem;">${cfg.subtitle}</div>
        </div>
        <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: 0.8rem;">
          ${filteredSections.map(sec => `
            <div style="background: rgba(15, 23, 42, 0.9); border: 1px solid rgba(71, 85, 105, 0.55); border-radius: 11px; padding: 0.85rem 1rem;">
              <div style="display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.55rem;">
                <div style="font-size: 0.84rem; font-weight: 800; color: #f8fafc;">${sec.heading}</div>
                ${sec.tabKey ? `
                  <button type="button" onclick="window.jumpToAppTab('${escapeHtml(sec.tabKey)}')" style="flex-shrink: 0; padding: 0.22rem 0.55rem; border-radius: 6px; font-size: 0.71rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.4);">
                    Mở Tab ➔
                  </button>
                ` : ''}
              </div>
              <ol style="margin: 0; padding-left: 1.15rem; color: #cbd5e1; font-size: 0.79rem; line-height: 1.58;">
                ${sec.steps.map(st => `<li style="margin-bottom: 0.36rem;">${escapeHtml(st)}</li>`).join('')}
              </ol>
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

    const roleTabs = [
      { key: 'ALL', label: '📚 Tất Cả (6 Cấp Quyền)' },
      { key: 'FINISHER', label: '🔧 2. Finisher (Chi tiết)' },
      { key: 'FEEDER', label: '📦 3. Feeder (Chi tiết)' },
      { key: 'LEADER', label: '🎖️ 4. Leader (Chi tiết)' },
      { key: 'GLD', label: '⭐ 5. Group LD' },
      { key: 'SUPPORT', label: '🛡️ 6. Support' },
      { key: 'VIEWER', label: '👁️ 1. Viewer' }
    ];

    const filteredHierarchy = ROLE_HIERARCHY_TABLE.filter(r => {
      if (!qLower) return true;
      const hay = `${r.level} ${r.badge} ${r.approval} ${r.includes} ${r.keyDuties}`.toLowerCase();
      return hay.includes(qLower);
    });

    const showHierarchy = (activeTab === 'ALL');
    const rolesOrder = ['FINISHER', 'FEEDER', 'LEADER', 'GLD', 'SUPPORT', 'VIEWER'];
    const rolesToRender = activeTab === 'ALL' ? rolesOrder : [activeTab];
    const guidesHtml = rolesToRender.map(r => renderRoleGuideCard(r, qLower)).join('');

    container.innerHTML = `
      <div style="width: 100%; max-width: 100%; margin: 0; padding: 0.25rem 0 2.2rem 0;">
        <!-- BANNER TIÊU ĐỀ & BỘ LỌC 6 PHÂN QUYỀN -->
        <div style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.96), rgba(30, 41, 59, 0.92)); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 14px; padding: 1.05rem 1.2rem; margin-bottom: 1rem;">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.85rem;">
            <div>
              <div style="font-size: 1.08rem; font-weight: 900; color: #f8fafc;">
                📖 HƯỚNG DẪN SỬ DỤNG HỆ THỐNG AJAX PROPLAN MES (THEO 6 CẤP PHÂN QUYỀN)
              </div>
              <div style="font-size: 0.78rem; color: #94a3b8; margin-top: 0.2rem;">
                Chọn đúng vai trò bên dưới để xem hướng dẫn thao tác chi tiết từng bước cho <strong style="color:#34d399;">Finisher</strong> • <strong style="color:#60a5fa;">Feeder</strong> • <strong style="color:#2dd4bf;">Leader</strong> • <strong style="color:#c084fc;">Group LD</strong> • <strong style="color:#fbbf24;">Support</strong> • <strong style="color:#cbd5e1;">Viewer</strong>.
              </div>
            </div>
            <div style="display: inline-flex; align-items: center; gap: 0.45rem; padding: 0.35rem 0.8rem; border-radius: 999px; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(148,163,184,0.35); font-size: 0.76rem;">
              <span style="color: #94a3b8;">Quyền hiện tại của bạn:</span>
              <strong style="color: ${currentRole.color};">${escapeHtml(currentRole.label)}</strong>
            </div>
          </div>

          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.65rem;">
            <div style="display: flex; flex-wrap: wrap; gap: 0.42rem;">
              ${roleTabs.map(rt => `
                <button type="button" onclick="window.setUserGuideRoleTab('${rt.key}')" style="padding: 0.46rem 0.85rem; min-height: 38px; border-radius: 9px; font-size: 0.78rem; font-weight: 800; cursor: pointer; ${activeTab === rt.key ? 'background: linear-gradient(135deg, #0284c7, #2563eb); color: #fff; border: 1px solid #38bdf8;' : 'background: rgba(30,41,59,0.85); color: #cbd5e1; border: 1px solid rgba(100,116,139,0.4);'}">
                  ${rt.label}
                </button>
              `).join('')}
            </div>

            <input
              type="text"
              id="userGuideSearchInput"
              value="${escapeHtml(UserGuideState.searchQuery)}"
              oninput="window.handleUserGuideSearch(this.value)"
              placeholder="🔍 Tìm nhanh thao tác (VD: QR, 2h, IO, NVL lẻ, Cụm unit, BOM)..."
              style="background: rgba(15, 23, 42, 0.92); border: 1px solid rgba(56, 189, 248, 0.45); border-radius: 9px; padding: 0.48rem 0.85rem; color: #f8fafc; font-size: 0.82rem; min-width: 240px; flex: 1 1 280px; max-width: 380px;"
            />
          </div>
        </div>

        <!-- BẢNG TIÊU CHUẨN 6 CẤP PHÂN QUYỀN -->
        ${showHierarchy ? `
          <div style="background: rgba(15, 23, 42, 0.94); border: 1px solid rgba(51, 65, 85, 0.85); border-radius: 14px; padding: 1rem 1.15rem; margin-bottom: 1.1rem;">
            <div style="font-size: 0.94rem; font-weight: 900; color: #38bdf8; margin-bottom: 0.7rem;">
              🛡️ BẢNG TIÊU CHUẨN 6 CẤP PHÂN QUYỀN NGƯỜI DÙNG (TỰ ĐỘNG GÁN THEO CHỨC VỤ KHI ĐĂNG KÝ)
            </div>
            <div style="overflow-x: auto; max-height: 440px; border: 1px solid rgba(51, 65, 85, 0.7); border-radius: 10px;">
              <table style="width: 100%; border-collapse: collapse; font-size: 0.8rem;">
                <thead>
                  <tr style="background: #1e293b;">
                    <th style="position: sticky; top: 0; z-index: 4; background: #1e293b; padding: 0.6rem 0.65rem; text-align: center; color: #94a3b8; border-bottom: 1px solid rgba(71,85,105,0.6); width: 72px;">Mức</th>
                    <th style="position: sticky; top: 0; z-index: 4; background: #1e293b; padding: 0.6rem 0.65rem; text-align: left; color: #f8fafc; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 135px;">Chức Vụ / Quyền</th>
                    <th style="position: sticky; top: 0; z-index: 4; background: #1e293b; padding: 0.6rem 0.65rem; text-align: left; color: #38bdf8; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 210px;">Cách Đăng Ký / Phê Duyệt</th>
                    <th style="position: sticky; top: 0; z-index: 4; background: #1e293b; padding: 0.6rem 0.65rem; text-align: left; color: #34d399; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 240px;">Quyền Bao Gồm</th>
                    <th style="position: sticky; top: 0; z-index: 4; background: #1e293b; padding: 0.6rem 0.65rem; text-align: left; color: #cbd5e1; border-bottom: 1px solid rgba(71,85,105,0.6); min-width: 280px;">Nhiệm Vụ Chính Hàng Ngày</th>
                    <th style="position: sticky; top: 0; z-index: 4; background: #1e293b; padding: 0.6rem 0.55rem; text-align: center; color: #fbbf24; border-bottom: 1px solid rgba(71,85,105,0.6); width: 105px;">Xem chi tiết</th>
                  </tr>
                </thead>
                <tbody>
                  ${filteredHierarchy.map((r, idx) => `
                    <tr style="border-bottom: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.55)' : 'rgba(30,41,59,0.32)'};">
                      <td style="padding: 0.56rem 0.65rem; text-align: center; font-weight: 800; color: #94a3b8;">${r.level}</td>
                      <td style="padding: 0.56rem 0.65rem; font-weight: 900; color: ${r.color};">${r.badge}</td>
                      <td style="padding: 0.56rem 0.65rem; color: #bae6fd; font-weight: 600;">${escapeHtml(r.approval)}</td>
                      <td style="padding: 0.56rem 0.65rem; color: #e2e8f0; font-weight: 700;">${escapeHtml(r.includes)}</td>
                      <td style="padding: 0.56rem 0.65rem; color: #cbd5e1; line-height: 1.45;">${escapeHtml(r.keyDuties)}</td>
                      <td style="padding: 0.56rem 0.55rem; text-align: center;">
                        <button type="button" onclick="window.setUserGuideRoleTab('${r.key}')" style="padding: 0.26rem 0.55rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: rgba(56,189,248,0.16); color: #38bdf8; border: 1px solid rgba(56,189,248,0.4);">
                          Xem ➔
                        </button>
                      </td>
                    </tr>
                  `).join('')}
                </tbody>
              </table>
            </div>
          </div>
        ` : ''}

        <!-- HƯỚNG DẪN CHI TIẾT TỪNG VAI TRÒ -->
        ${guidesHtml || `
          <div style="text-align: center; padding: 2rem; color: #94a3b8; background: rgba(15,23,42,0.85); border-radius: 12px; border: 1px dashed rgba(148,163,184,0.35);">
            Không tìm thấy nội dung hướng dẫn khớp từ khóa "${escapeHtml(UserGuideState.searchQuery)}".
          </div>
        `}
      </div>
    `;
  }

  window.renderUserGuideView = renderUserGuideView;

  window.setUserGuideRoleTab = function (tabKey) {
    UserGuideState.activeRoleTab = tabKey || 'ALL';
    renderUserGuideView();
  };

  window.handleUserGuideSearch = function (val) {
    UserGuideState.searchQuery = val || '';
    renderUserGuideView();
    const el = document.getElementById('userGuideSearchInput');
    if (el) {
      el.focus();
      try { el.setSelectionRange(el.value.length, el.value.length); } catch (e) {}
    }
  };

  window.jumpToAppTab = function (tabKey) {
    if (typeof window.switchToTab === 'function') {
      window.switchToTab(tabKey);
    } else {
      const link = document.querySelector(`.nav-link[data-tab="${tabKey}"]`);
      if (link) link.click();
    }
  };
})();
