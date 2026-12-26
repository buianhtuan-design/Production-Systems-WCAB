/**
 * =========================================================================
 * AJAX PROPLAN MES - KPI RESULT DASHBOARD MODULE (MASTER MULTI-METRIC)
 * =========================================================================
 * BẢNG TỔNG HỢP 5 CHỈ SỐ THEO CONCEPT ẢNH SỐ 2:
 * 1. Productivity
 * 2. Inspection remarks, %
 * 3. Scrap, % All
 * 4. Blocked batches (v1)
 * 5. Clip (all plant)
 * 
 * - Bộ lọc ĐÁNH GIÁ (Filter Đạt & Không đạt):
 *   + Dropdown filter trực tiếp tại Header Cột "ĐÁNH GIÁ" (Productivity & Remarks)
 *   + Dropdown filter đồng bộ trên thanh Toolbar
 *   + Cho phép lọc nhanh các Team 🟢 Đạt, 🔴 Chưa đạt hoặc Tất cả
 * - Dòng trên cùng: SFPD | SFPD | ALL (màu xanh lá) tổng hợp toàn nhà máy
 * - Các dòng Team: Danh sách Workcell A & Workcell B theo dòng chảy Focus ➔ HardTest ➔ Assembly
 * - Hàng Ave: Tính toán trung bình cho từng Stage ở các chỉ số có data (màu vàng nổi bật)
 * - Các chỉ số 3, 4, 5: Tạm thời data đặt ở dòng SFPD ALL, các team có ô Target tự input
 * - Cột Target cho phép người dùng tự do input, lưu tự động localStorage
 * - Hỗ trợ Copy cho Sheet (18 cột chuẩn khớp Excel) và Xuất file Sheet CSV UTF-8 BOM
 * =========================================================================
 */

(function() {
  'use strict';

  const RAW_KPI_PRODUCTIVITY_DATA = [{"id": "prod_1", "district": "Hard Test", "stage": "Total", "team": "", "fact": "103.284", "normH": "1,423,944,683", "haveH": "1,217,666,667", "result": "116,94%"}, {"id": "prod_2", "district": "Hard Test", "stage": "Focus", "team": "Total", "fact": "8.253", "normH": "", "haveH": "", "result": "131,42%"}, {"id": "prod_3", "district": "Hard Test", "stage": "Focus", "team": "[VTP] Workcell Video-Hard test-Team 1 A", "fact": "1.679", "normH": "5,783,222,222", "haveH": "3,883,333,333", "result": "148,92%"}, {"id": "prod_4", "district": "Hard Test", "stage": "Focus", "team": "[VTP] Workcell B-Hard Test-Team 1 B", "fact": "1.466", "normH": "5,085,069,444", "haveH": "", "result": "98,74%"}, {"id": "prod_5", "district": "Hard Test", "stage": "Focus", "team": "[VTP] Workcell A-Hard Test-Team 1 D", "fact": "1.29", "normH": "5,195,833,333", "haveH": "5,391,666,667", "result": "96,37%"}, {"id": "prod_6", "district": "Hard Test", "stage": "Focus", "team": "[VTP] WORKCELL B-Hard Test-Team 1 C", "fact": "1.061", "normH": "3,004,722,222", "haveH": "", "result": "109,26%"}, {"id": "prod_7", "district": "Hard Test", "stage": "Focus", "team": "! No Team", "fact": "1.484", "normH": "", "haveH": "", "result": ""}, {"id": "prod_8", "district": "Hard Test", "stage": "Focus", "team": "[VTP] Workcell A-Hard Test-Team 1 A", "fact": "1.273", "normH": "3,502,152,778", "haveH": "", "result": ""}, {"id": "prod_9", "district": "Hard Test", "stage": "HardTest", "team": "Total", "fact": "95.031", "normH": "1,198,234,683", "haveH": "1,045,916,667", "result": "114,56%"}, {"id": "prod_10", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell B-Hard Test-Team 1 B", "fact": "10.002", "normH": "1,717,482,639", "haveH": "", "result": "101,33%"}, {"id": "prod_11", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell A-Hard Test-Team 1 A", "fact": "7.232", "normH": "1,076,092,694", "haveH": "133", "result": "80,91%"}, {"id": "prod_12", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell Video-Hard test-Team 1 A", "fact": "2.377", "normH": "4,999,748,611", "haveH": "46", "result": "108,69%"}, {"id": "prod_13", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell A-Hard Test-Team 1 D", "fact": "26.984", "normH": "4,720,288,861", "haveH": "3,775,833,333", "result": "125,01%"}, {"id": "prod_14", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] WORKCELL B-Hard Test-Team 1 C", "fact": "16.686", "normH": "3,490,689,667", "haveH": "3,198,333,333", "result": "109,14%"}, {"id": "prod_15", "district": "Hard Test", "stage": "HardTest", "team": "! No Team", "fact": "16.442", "normH": "", "haveH": "", "result": ""}, {"id": "prod_16", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Production Team", "fact": "24", "normH": "684,472,222", "haveH": "", "result": ""}, {"id": "prod_17", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell A-Long Test-Team 1 B", "fact": "1", "normH": "35,638,889", "haveH": "", "result": ""}, {"id": "prod_18", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell A-PKG-Team 1 C", "fact": "4.089", "normH": "12,291,667", "haveH": "", "result": ""}, {"id": "prod_19", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell A-QC-Team", "fact": "890", "normH": "6,488,661,111", "haveH": "", "result": ""}, {"id": "prod_20", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] WORKCELL B-Long Test-Team 1 A", "fact": "3.415", "normH": "3,991,955,556", "haveH": "", "result": ""}, {"id": "prod_21", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] WORKCELL B-PKG-Team 1 B", "fact": "3.417", "normH": "0", "haveH": "", "result": ""}, {"id": "prod_22", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell B-PKG-Team 1 D", "fact": "3.438", "normH": "0", "haveH": "", "result": ""}, {"id": "prod_23", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell DRD-Assembly Rework-Team 1 A", "fact": "4", "normH": "126,472,222", "haveH": "", "result": ""}, {"id": "prod_24", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell DRD-Assembly Rework-Team 1 B", "fact": "24", "normH": "397,136,111", "haveH": "", "result": ""}, {"id": "prod_25", "district": "Hard Test", "stage": "HardTest", "team": "[VTP] Workcell DRD-Assembly Rework-Team 1 D", "fact": "6", "normH": "117,583,333", "haveH": "", "result": ""}, {"id": "prod_26", "district": "Long Test", "stage": "Total", "team": "", "fact": "121.65", "normH": "6,151,323,824", "haveH": "5,518,333,333", "result": "111,47%"}, {"id": "prod_27", "district": "Long Test", "stage": "TestRoom", "team": "Total", "fact": "26.379", "normH": "2,849,170,963", "haveH": "", "result": "127,34%"}, {"id": "prod_28", "district": "Long Test", "stage": "LongTest", "team": "Total", "fact": "54.699", "normH": "3,302,152,861", "haveH": "3,280,833,333", "result": "100,65%"}, {"id": "prod_29", "district": "Long Test", "stage": "Calibration", "team": "Total", "fact": "40.572", "normH": "", "haveH": "", "result": ""}, {"id": "prod_30", "district": "QC", "stage": "Total", "team": "", "fact": "63.547", "normH": "1,207,922,083", "haveH": "", "result": "116,74%"}, {"id": "prod_31", "district": "QC", "stage": "QC", "team": "Total", "fact": "63.547", "normH": "1,207,922,083", "haveH": "", "result": "116,74%"}, {"id": "prod_32", "district": "Assembly", "stage": "Total", "team": "", "fact": "65.829", "normH": "3,102,391,667", "haveH": "3,319,833,333", "result": "93,45%"}, {"id": "prod_33", "district": "Assembly", "stage": "Assembly", "team": "Total", "fact": "65.829", "normH": "3,102,391,667", "haveH": "3,319,833,333", "result": "93,45%"}, {"id": "prod_34", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell A-Assembly-Team 1 B", "fact": "1.003", "normH": "1,287,922,222", "haveH": "1,191,666,667", "result": "108,08%"}, {"id": "prod_35", "district": "Assembly", "stage": "Assembly", "team": "[VTP] WORKCELL B-Assembly-Team 3 C", "fact": "7.151", "normH": "3,227,905,556", "haveH": "326", "result": "99,02%"}, {"id": "prod_36", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell Fire-Assembly-Team 1 D", "fact": "2.689", "normH": "2,656,347,222", "haveH": "2,676,666,667", "result": "99,24%"}, {"id": "prod_37", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell Fire-Assembly-Team 2 B", "fact": "595", "normH": "", "haveH": "77", "result": "69,55%"}, {"id": "prod_38", "district": "Assembly", "stage": "Assembly", "team": "[VTP] WORKCELL B-Assembly-Team 2 D", "fact": "317", "normH": "4,826,611,111", "haveH": "3,921,666,667", "result": "12,31%"}, {"id": "prod_39", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell Fire-Assembly-Team 1 C", "fact": "2.136", "normH": "2,361,761,111", "haveH": "3,466,666,667", "result": "68,13%"}, {"id": "prod_40", "district": "Assembly", "stage": "Assembly", "team": "[VTP] WORKCELL B-Assembly-Team 2 B", "fact": "13.45", "normH": "1,832,133,333", "haveH": "2,399,166,667", "result": "76,37%"}, {"id": "prod_41", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell Video-Assembly-Team 1 A", "fact": "443", "normH": "6,078,944,444", "haveH": "1,061,666,667", "result": "57,26%"}, {"id": "prod_42", "district": "Assembly", "stage": "Assembly", "team": "[VTP] WORKCELL B-Assembly-Team 1 C", "fact": "7.004", "normH": "3,645,375", "haveH": "3,168,333,333", "result": "115,06%"}, {"id": "prod_43", "district": "Assembly", "stage": "Assembly", "team": "[VTP] WORKCELL B-Assembly-Team 2 A", "fact": "1.901", "normH": "1,431,672,222", "haveH": "1,925,833,333", "result": "74,34%"}, {"id": "prod_44", "district": "Assembly", "stage": "Assembly", "team": "[VTP] WORKCELL B-Assembly-Team 3 A", "fact": "2.009", "normH": "1,057,288,889", "haveH": "1,551,666,667", "result": "68,14%"}, {"id": "prod_45", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell A-Assembly-Team 1 D", "fact": "7.579", "normH": "3,775,872,222", "haveH": "4,098,333,333", "result": "92,13%"}, {"id": "prod_46", "district": "Assembly", "stage": "Assembly", "team": "[VTP] WORKCELL B-Assembly-Team 1 A", "fact": "5.38", "normH": "1,226,036,111", "haveH": "5,716,666,667", "result": "214,47%"}, {"id": "prod_47", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell Fire-Assembly-Team 1 B", "fact": "2.725", "normH": "2,421,894,444", "haveH": "", "result": "100,39%"}, {"id": "prod_48", "district": "Assembly", "stage": "Assembly", "team": "! No Team", "fact": "5.694", "normH": "", "haveH": "", "result": ""}, {"id": "prod_49", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Production Team", "fact": "177", "normH": "1,264,805,556", "haveH": "", "result": ""}, {"id": "prod_50", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell A-QC-Team 1 C", "fact": "887", "normH": "921,825", "haveH": "", "result": ""}, {"id": "prod_51", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell B-Assembly-Team 3 B", "fact": "42", "normH": "1,105", "haveH": "", "result": ""}, {"id": "prod_52", "district": "Assembly", "stage": "Assembly", "team": "[VTP] WORKCELL B-PKG-Team 1 A", "fact": "493", "normH": "0", "haveH": "", "result": ""}, {"id": "prod_53", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell DRD-Assembly Rework-Team 1 A", "fact": "234", "normH": "2,083,527,778", "haveH": "", "result": ""}, {"id": "prod_54", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell DRD-Assembly Rework-Team 1 B", "fact": "611", "normH": "5,270,916,667", "haveH": "", "result": ""}, {"id": "prod_55", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell DRD-Assembly Rework-Team 1 D", "fact": "438", "normH": "3,805,305,556", "haveH": "", "result": ""}, {"id": "prod_56", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell Fire-Assembly-Team 1 A", "fact": "500", "normH": "3,333,333,333", "haveH": "4,491,666,667", "result": "74,21%"}, {"id": "prod_57", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell Fire-Assembly-Team 2 A", "fact": "327", "normH": "", "haveH": "2,733,333,333", "result": "107,67%"}, {"id": "prod_58", "district": "Assembly", "stage": "Assembly", "team": "[VTP] Workcell Fire-Assembly-Team 2 C", "fact": "1.266", "normH": "", "haveH": "", "result": ""}, {"id": "prod_59", "district": "Assembly", "stage": "Assembly", "team": "[VTP] WORKCELL-Assembly-Team 2D", "fact": "778", "normH": "5,312,888,889", "haveH": "", "result": ""}, {"id": "prod_60", "district": "PKG", "stage": "Total", "team": "", "fact": "62.955", "normH": "1,711,966,028", "haveH": "1,568,333,333", "result": "109,16%"}, {"id": "prod_61", "district": "PKG", "stage": "PKG", "team": "Total", "fact": "62.955", "normH": "1,711,966,028", "haveH": "1,568,333,333", "result": "109,16%"}, {"id": "prod_62", "district": "DIP", "stage": "Total", "team": "", "fact": "92.626", "normH": "9,897,431,389", "haveH": "", "result": "89,50%"}, {"id": "prod_63", "district": "DIP", "stage": "DIP", "team": "Total", "fact": "92.626", "normH": "9,897,431,389", "haveH": "", "result": "89,50%"}, {"id": "prod_64", "district": "COM PKG", "stage": "Total", "team": "", "fact": "47.06", "normH": "3,687,277,778", "haveH": "", "result": "86,25%"}, {"id": "prod_65", "district": "COM PKG", "stage": "Completing PKG", "team": "Total", "fact": "47.06", "normH": "3,687,277,778", "haveH": "", "result": "86,25%"}, {"id": "prod_66", "district": "Masterbox", "stage": "Total", "team": "", "fact": "51.518", "normH": "1,693,908,111", "haveH": "1,436,666,667", "result": "117,91%"}, {"id": "prod_67", "district": "Masterbox", "stage": "Masterbox", "team": "Total", "fact": "51.518", "normH": "1,693,908,111", "haveH": "1,436,666,667", "result": "117,91%"}, {"id": "prod_68", "district": "Total", "stage": "", "team": "", "fact": "608.469", "normH": "9,589,218,571", "haveH": "9,369,433,333", "result": "102,35%"}];
  const RAW_KPI_REMARKS_DATA = [{"team": "[VTP] WH-Warehouse PROD-Team 1 A", "resultAve": "96 %", "count": "2"}, {"team": "[VTP] WH-Warehouse PROD-Team 1 B", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] WH-Warehouse PROD-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] WH-Warehouse PROD-Team 1 D", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell A-Assembly-Team 1 B", "resultAve": "93 %", "count": "2"}, {"team": "[VTP] Workcell A-Assembly-Team 2 C", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell A-Hard Test-Team 1 A", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell A-Hard Test-Team 1 D", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell A-Long Test-Team 1 B", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell A-Masterbox-Team 1 A", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell A-Masterbox-Team 1 B", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell A-Masterbox-Team 1 D", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell A-PKG-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell A-QC-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell B-Assembly-Team 1 A", "resultAve": "96 %", "count": "2"}, {"team": "[VTP] Workcell B-Assembly-Team 1 C", "resultAve": "96 %", "count": "3"}, {"team": "[VTP] Workcell B-Assembly-Team 1 D", "resultAve": "93 %", "count": "3"}, {"team": "[VTP] Workcell B-Assembly-Team 2 A", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell B-Assembly-Team 2 B", "resultAve": "87 %", "count": "1"}, {"team": "[VTP] Workcell B-Assembly-Team 2 D", "resultAve": "95 %", "count": "3"}, {"team": "[VTP] Workcell B-Assembly-Team 3 A", "resultAve": "96 %", "count": "2"}, {"team": "[VTP] Workcell B-Assembly-Team 3 C", "resultAve": "95 %", "count": "5"}, {"team": "[VTP] Workcell B-COM PKG-Team 1 A", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell B-COM PKG-Team 1 C", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell B-COM PKG-Team 1 D", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell B-Hard Test-Team 1 B", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell B-Hard Test-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell B-Long Test-Team 1 A", "resultAve": "99 %", "count": "3"}, {"team": "[VTP] Workcell B-Long Test-Team 1 C", "resultAve": "96 %", "count": "4"}, {"team": "[VTP] Workcell B-Long Test-Team 1 D", "resultAve": "100 %", "count": "4"}, {"team": "[VTP] Workcell B-Masterbox-Team 1 A", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell B-Masterbox-Team 1 B", "resultAve": "75 %", "count": "1"}, {"team": "[VTP] Workcell B-Masterbox-Team 1 C", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell B-Masterbox-Team 1 D", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell B-PKG FULL-Team 1 A", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell B-PKG FULL-Team 1 B", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell B-PKG-Team 1 A", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell B-PKG-Team 1 B", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell B-PKG-Team 1 D", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell B-QC-Team 1 A", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell B-QC-Team 1 B", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell B-QC-Team 1 D", "resultAve": "100 %", "count": "4"}, {"team": "[VTP] Workcell DRD-Assembly Rework-Team 1 A", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell DRD-Assembly Rework-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell DRD-Assembly Rework-Team 1 D", "resultAve": "95 %", "count": "4"}, {"team": "[VTP] Workcell DRD-Debug-Team 1 A", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell DRD-Debug-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell DRD-Debug-Team 1 D", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell Fire-Assembly-Team 1 A", "resultAve": "96 %", "count": "2"}, {"team": "[VTP] Workcell Fire-Assembly-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell Fire-Assembly-Team 1 D", "resultAve": "96 %", "count": "3"}, {"team": "[VTP] Workcell Fire-Long Test-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell Fire-Long Test-Team 1 D", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell Fire-PKG-Team 1 A", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell Fire-PKG-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell Fire-PKG-Team 1 D", "resultAve": "92 %", "count": "2"}, {"team": "[VTP] Workcell UEA-DIP-Team 1 A", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell UEA-DIP-Team 1 B", "resultAve": "100 %", "count": "1"}, {"team": "[VTP] Workcell UEA-DIP-Team 1 C", "resultAve": "95 %", "count": "3"}, {"team": "[VTP] Workcell UEA-DIP-Team 1 D", "resultAve": "98 %", "count": "4"}, {"team": "[VTP] Workcell UEA-Lacquering-Team 1 A", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell UEA-Lacquering-Team 1 B", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell UEA-Lacquering-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell UEA-Lacquering-Team 1 D", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell UEA-Selective-Team 1 A", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell UEA-Selective-Team 1 B", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell UEA-Selective-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell UEA-Selective-Team 1 D", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell UEA-SMT-Team 1 A", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell UEA-SMT-Team 1 B", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell UEA-SMT-Team 1 C", "resultAve": "100 %", "count": "3"}, {"team": "[VTP] Workcell UEA-SMT-Team 1 D", "resultAve": "99 %", "count": "3"}, {"team": "[VTP] Workcell Video-Assembly-Team 1 A", "resultAve": "95 %", "count": "5"}, {"team": "[VTP] Workcell Video-Hard Test-Team 1 A", "resultAve": "100 %", "count": "5"}, {"team": "[VTP] Workcell Video-Long test-Team 1 A", "resultAve": "100 %", "count": "2"}, {"team": "[VTP] Workcell Video-PKG-Team 1 A", "resultAve": "100 %", "count": "3"}, {"team": "Total", "resultAve": "98 %", "count": "178"}, {"team": "Applied filters:Date is on or after 11/1/2026 and is before 11/6/2026", "resultAve": "", "count": ""}];

  /**
   * Lấy khoảng thời gian mặc định: Từ đầu tháng đến ngày hôm trước (yesterday)
   */
  function getKpiDefaultDateRange() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    const fmt = dt => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;

    const startOfMonth = new Date(d.getFullYear(), d.getMonth(), 1);
    const yesterday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - 1);
    const finalToDate = yesterday < startOfMonth ? startOfMonth : yesterday;

    return {
      fromDate: fmt(startOfMonth),
      toDate: fmt(finalToDate),
      label: `Từ ${fmt(startOfMonth)} ➔ ${fmt(finalToDate)}`
    };
  }

  const defaultRange = getKpiDefaultDateRange();

  // Khởi tạo Map tra cứu Remarks mặc định theo Team
  function buildRemarksLookupMap(rawList) {
    const map = {};
    if (Array.isArray(rawList)) {
      rawList.forEach(item => {
        if (item.team) {
          const key = item.team.trim().replace(/\s+/g, ' ').toUpperCase();
          map[key] = item.resultAve;
        }
      });
    }
    return map;
  }

  // Kiểm tra danh sách Productivity có chứa ít nhất 1 team Workcell A/B hợp lệ hay không
  function hasValidWorkcellTeams(list) {
    return Array.isArray(list) && list.some(item => item && isWorkcellAorB(item.team));
  }

  function getMasterRemarksList() {
    if (window.KpiResultStore && Array.isArray(window.KpiResultStore.customRemarksData) && window.KpiResultStore.customRemarksData.length > 0) {
      return window.KpiResultStore.customRemarksData;
    }
    if (window.KPI_MASTER_DATA && Array.isArray(window.KPI_MASTER_DATA.remarks) && window.KPI_MASTER_DATA.remarks.length > 0) {
      return window.KPI_MASTER_DATA.remarks;
    }
    return RAW_KPI_REMARKS_DATA;
  }

  // Khởi tạo Store lưu trữ trạng thái KPI Result
  window.KpiResultStore = {
    fromDate: defaultRange.fromDate,
    toDate: defaultRange.toDate,
    stageFilter: 'ALL',   // 'ALL' | 'Focus' | 'HardTest' | 'Assembly'
    evalFilter: 'ALL',    // 'ALL' | 'PROD_PASS' | 'PROD_FAIL' | 'REM_PASS' | 'REM_FAIL'
    customProductivityData: null,
    customRemarksData: null,
    customScrapData: null,
    lastSyncedAt: (window.KPI_MASTER_DATA && window.KPI_MASTER_DATA.timestamp) || null,
    filterNote: (window.KPI_MASTER_DATA && window.KPI_MASTER_DATA.meta && window.KPI_MASTER_DATA.meta.remarksFilterNote) || '',
    remarksMap: buildRemarksLookupMap((window.KPI_MASTER_DATA && window.KPI_MASTER_DATA.remarks) || RAW_KPI_REMARKS_DATA),
    targetsMap: {}, // Lưu toàn bộ targets theo key: `${metric}_${district}_${stage}_${team}`
    resultsMap: {}, // Lưu các kết quả nhập tay (Scrap, Blocked...) theo key: `${metric}_${district}_${stage}_${team}`
    summaryResultsMap: {} // Lưu kết quả bảng Tổng Hợp KPI theo key: `summary_${processKey}_${metricKey}`
  };

  // Khôi phục targets và custom data từ localStorage
  try {
    const savedTargets = localStorage.getItem('AJAX_PROPLAN_KPI_ALL_TARGETS');
    if (savedTargets) {
      window.KpiResultStore.targetsMap = JSON.parse(savedTargets) || {};
    } else {
      const oldProdTargets = localStorage.getItem('AJAX_PROPLAN_KPI_TARGETS');
      if (oldProdTargets) {
        const pMap = JSON.parse(oldProdTargets);
        Object.keys(pMap).forEach(k => {
          window.KpiResultStore.targetsMap[`prod_${k}`] = pMap[k];
        });
      }
    }

    const savedResults = localStorage.getItem('AJAX_PROPLAN_KPI_ALL_RESULTS');
    if (savedResults) {
      window.KpiResultStore.resultsMap = JSON.parse(savedResults) || {};
    }

    const savedSummaryResults = localStorage.getItem('AJAX_PROPLAN_KPI_SUMMARY_RESULTS');
    if (savedSummaryResults) {
      window.KpiResultStore.summaryResultsMap = JSON.parse(savedSummaryResults) || {};
    }

    const savedCustomProd = localStorage.getItem('AJAX_PROPLAN_KPI_PRODUCTIVITY_CUSTOM_DATA');
    if (savedCustomProd) {
      const parsedProd = JSON.parse(savedCustomProd);
      // Nếu bản lưu tạm bị rỗng Workcell teams (do lỗi sync cũ), tự động loại bỏ để không hiển thị 0 Teams
      if (hasValidWorkcellTeams(parsedProd)) {
        window.KpiResultStore.customProductivityData = parsedProd;
      } else {
        localStorage.removeItem('AJAX_PROPLAN_KPI_PRODUCTIVITY_CUSTOM_DATA');
      }
    }
    const savedCustomRemarks = localStorage.getItem('AJAX_PROPLAN_KPI_REMARKS_CUSTOM_DATA');
    if (savedCustomRemarks) {
      const parsedRem = JSON.parse(savedCustomRemarks);
      if (Array.isArray(parsedRem) && parsedRem.length > 0) {
        window.KpiResultStore.customRemarksData = parsedRem;
        window.KpiResultStore.remarksMap = buildRemarksLookupMap(parsedRem);
      } else {
        localStorage.removeItem('AJAX_PROPLAN_KPI_REMARKS_CUSTOM_DATA');
      }
    }
    const savedCustomScrap = localStorage.getItem('AJAX_PROPLAN_KPI_SCRAP_CUSTOM_DATA');
    if (savedCustomScrap) {
      window.KpiResultStore.customScrapData = JSON.parse(savedCustomScrap);
    }
    const savedMeta = localStorage.getItem('AJAX_PROPLAN_KPI_META_CUSTOM_DATA');
    if (savedMeta) {
      const parsedMeta = JSON.parse(savedMeta);
      if (parsedMeta && parsedMeta.timestamp) window.KpiResultStore.lastSyncedAt = parsedMeta.timestamp;
      if (parsedMeta && parsedMeta.filterNote) window.KpiResultStore.filterNote = parsedMeta.filterNote;
    }
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const urlEval = urlParams.get('kpiEvalFilter');
      if (urlEval) {
        window.KpiResultStore.evalFilter = urlEval;
      }
    } catch (e) {}
  } catch (e) {
    console.warn('Lỗi đọc localStorage KPI:', e);
  }

  /**
   * Lấy dữ liệu Productivity hiện hành
   */
  function getCurrentProductivityData() {
    if (hasValidWorkcellTeams(window.KpiResultStore.customProductivityData)) {
      return window.KpiResultStore.customProductivityData;
    }
    if (window.KPI_MASTER_DATA && hasValidWorkcellTeams(window.KPI_MASTER_DATA.productivity)) {
      return window.KPI_MASTER_DATA.productivity;
    }
    return RAW_KPI_PRODUCTIVITY_DATA;
  }

  /**
   * Kiểm tra Team có thuộc Workcell A hoặc Workcell B hay không
   */
  function isWorkcellAorB(team) {
    if (!team) return false;
    const t = String(team).trim().toUpperCase();
    return t.includes('WORKCELL A') || t.includes('WORKCEL A') ||
           t.includes('WORKCELL B') || t.includes('WORKCEL B');
  }

  /**
   * Hàm xếp thứ tự dòng chảy Stage: Focus (1) -> HardTest (2) -> Assembly (3) -> các stage khác
   */
  function getStageSortWeight(stage) {
    if (!stage) return 99;
    const s = String(stage).trim().toLowerCase();
    if (s === 'focus') return 1;
    if (s === 'hardtest' || s === 'hard test') return 2;
    if (s === 'assembly') return 3;
    return 20;
  }

  /**
   * Hàm xếp thứ tự Team: Workcell A -> Workcell B
   */
  function getTeamSortWeight(team) {
    if (!team) return { rank: 99, text: '' };
    const t = String(team).trim().toUpperCase();
    if (t.includes('WORKCELL A') || t.includes('WORKCEL A')) {
      return { rank: 1, text: t };
    }
    if (t.includes('WORKCELL B') || t.includes('WORKCEL B')) {
      return { rank: 2, text: t };
    }
    return { rank: 5, text: t };
  }

  /**
  /**
   * Lấy Level 5 Target chuẩn từ Bảng Tổng Hợp KPI cho từng metric và từng Process/Stage
   */
  function getSummaryLevel5Target(stageOrProc, metric) {
    const m = String(metric).toLowerCase();
    const md = window.KPI_MASTER_DATA;
    const sheetSummary = (md && Array.isArray(md.kpiSummary)) ? md.kpiSummary : [];
    
    const s = String(stageOrProc || '').toLowerCase();
    const isHt = s.includes('hard') || s.includes('focus');
    const isAsm = s.includes('asm');

    if (sheetSummary.length > 0) {
      const match = sheetSummary.find(r => {
        const proc = (r.process || '').toUpperCase();
        if (isHt && proc && !proc.includes('HARD')) return false;
        if (isAsm && proc && !proc.includes('ASM')) return false;

        const ind = (r.indicator || '').toLowerCase();
        if (m === 'prod' || m === 'productivity') return ind.includes('prod');
        if (m === 'rem' || m === 'remarks') return ind.includes('remark');
        if (m === 'att' || m === 'attendance') return ind.includes('attend');
        if (m === 'scrap') return ind.includes('scrap');
        if (m === 'blocked') return ind.includes('blocked');
        if (m === 'clip') return ind.includes('clip');
        return false;
      });
      if (match && match.l5) {
        const n = parseNumericInput(match.l5);
        if (n !== null) return n;
      }
    }

    if (m === 'prod' || m === 'productivity') return 95;
    if (m === 'rem' || m === 'remarks') return 98;
    if (m === 'att' || m === 'attendance') return 96;
    if (m === 'scrap') {
      if (md && md.scrap && md.scrap.target) {
        const n = parseNumericInput(md.scrap.target);
        if (n !== null) return n;
      }
      return 0.0387;
    }
    if (m === 'blocked') return 0;
    if (m === 'clip') return 95;
    return 95;
  }

  /**
   * Lấy Target đa năng theo metric và record
   * Tự động lấy Level 5 Target từ Bảng Tổng Hợp KPI làm giá trị mặc định cho các Line bên dưới
   */
  function getMetricTarget(metric, district, stage, team, defaultVal = null) {
    const key = `${metric}_${district}_${stage}_${team}`;
    if (window.KpiResultStore.targetsMap && window.KpiResultStore.targetsMap[key] !== undefined && window.KpiResultStore.targetsMap[key] !== '') {
      return window.KpiResultStore.targetsMap[key];
    }
    // Tự động đẩy Level 5 Target từ Bảng Tổng Hợp KPI cho từng mục
    const level5 = getSummaryLevel5Target(stage, metric);
    if (level5 !== null && level5 !== undefined) {
      return level5;
    }
    if (defaultVal !== null && defaultVal !== undefined && defaultVal !== '') {
      return defaultVal;
    }
    return 95;
  }

  /**
   * Lấy Result nhập tay (Scrap, Blocked...) theo metric và record
   */
  function getMetricResultInput(metric, district, stage, team, defaultVal = '') {
    const key = `${metric}_${district}_${stage}_${team}`;
    if (window.KpiResultStore.resultsMap && window.KpiResultStore.resultsMap[key] !== undefined) {
      return window.KpiResultStore.resultsMap[key];
    }
    return defaultVal;
  }

  /**
   * Đếm số lượng Blocked batches theo tháng (ví dụ tháng 11.2026) cho từng Process
   */
  function getBlockedBatchesCountForMonth(filterMonth, processKey) {
    const masterData = window.KPI_MASTER_DATA;
    if (!masterData || !Array.isArray(masterData.blockedBatches)) return 0;

    let targetM = 11;
    let targetY = 2026;
    if (filterMonth) {
      if (filterMonth.includes('-')) {
        const parts = filterMonth.split('-');
        targetY = parseInt(parts[0], 10);
        targetM = parseInt(parts[1], 10);
      } else if (filterMonth.includes('.')) {
        const parts = filterMonth.split('.');
        targetM = parseInt(parts[0], 10);
        targetY = parseInt(parts[1], 10);
      }
    }
    const pad = n => String(n).padStart(2, '0');
    const dotPattern = `.${pad(targetM)}.${targetY}`;

    const pKey = String(processKey || '').toUpperCase();

    const matched = masterData.blockedBatches.filter(b => {
      const d = String(b.date || '').trim();
      if (!d.includes(dotPattern)) return false;

      if (pKey === 'HARD_TEST' || pKey === 'HARD TEST' || pKey === 'HARDTEST') {
        const area = (b.area || '').toLowerCase();
        const gen = (b.generator || '').toLowerCase();
        return area.includes('hard') || gen.includes('hard');
      } else if (pKey === 'ASSEMBLY' || pKey === 'ASM') {
        const area = (b.area || '').toLowerCase();
        const gen = (b.generator || '').toLowerCase();
        return area.includes('assembly') || gen.includes('assembly');
      } else if (pKey === 'SFPD' || pKey === 'ALL') {
        return true;
      }
      return true;
    });

    return matched.length;
  }

  /**
   * Lấy dữ liệu Scrap thực tế từ Sheet KPI Data
   */
  function getScrapDataFromSheet() {
    const md = window.KPI_MASTER_DATA;
    let target = '0.0387%';
    let actual = '0.0369%';
    if (md) {
      if (md.scrap && md.scrap.actual) actual = md.scrap.actual;
      if (md.scrap && md.scrap.target) target = md.scrap.target;
      if (md.summary && md.summary.scrapActual) actual = md.summary.scrapActual;
      if (md.summary && md.summary.scrapTarget) target = md.summary.scrapTarget;
    }
    return { target, actual };
  }

  function parseNumericInput(val) {
    if (val === null || val === undefined) return null;
    const s = String(val).replace('%', '').replace(',', '.').trim();
    if (!s) return null;
    const n = parseFloat(s);
    return isNaN(n) ? null : n;
  }

  function evaluateRowMetricBadge(row, metric) {
    if (!row) return;
    const badge = row.querySelector(`.kpi-eval-badge-${metric}`);
    const targetInput = row.querySelector(`.kpi-target-input-${metric}`);
    const resultInput = row.querySelector(`.kpi-result-input-${metric}`);

    const targetVal = targetInput ? parseNumericInput(targetInput.value) : parseNumericInput(row.getAttribute(`data-${metric}-target`));
    const resVal = resultInput ? parseNumericInput(resultInput.value) : parseNumericInput(row.getAttribute(`data-${metric}-val`));

    if (targetInput) {
      row.setAttribute(`data-${metric}-target`, targetVal !== null ? String(targetVal) : '');
    }
    if (resultInput) {
      row.setAttribute(`data-${metric}-val`, resVal !== null ? String(resVal) : '');
    }

    if (!badge) return;
    if (targetVal !== null && resVal !== null) {
      const isBetterLower = metric === 'scrap' || metric === 'blocked';
      const isPass = isBetterLower ? (resVal <= targetVal) : (resVal >= targetVal);
      if (isPass) {
        badge.className = `badge badge-green kpi-eval-badge-${metric}`;
        badge.style.color = '';
        badge.style.fontSize = '';
        badge.textContent = '🟢 Đạt';
      } else {
        badge.className = `badge badge-red kpi-eval-badge-${metric}`;
        badge.style.color = '';
        badge.style.fontSize = '';
        badge.textContent = '🔴 Chưa đạt';
      }
      if (resultInput) {
        resultInput.style.color = isPass ? '#34d399' : '#f87171';
      }
    } else {
      badge.className = `kpi-eval-badge-${metric}`;
      badge.style.color = 'var(--text-muted)';
      badge.style.fontSize = '0.675rem';
      badge.textContent = '-';
      if (resultInput) {
        resultInput.style.color = row.getAttribute('data-is-sfpd') === 'true' ? '#ffffff' : '#f8fafc';
      }
    }
  }

  function refreshStageAveManualMetric(stageName, metric) {
    if (!stageName) return;
    const table = document.getElementById('kpiMasterTableMain');
    if (!table) return;
    const aveRow = table.querySelector(`tr[data-is-ave="true"][data-stage-group="${CSS.escape ? CSS.escape(stageName) : stageName}"]`);
    if (!aveRow) return;
    const aveDistrict = aveRow.getAttribute('data-district') || '';
    const aveKey = `${metric}_${aveDistrict}_${stageName}_Ave`;
    // Nếu người dùng tự nhập trực tiếp cho hàng Ave thì giữ nguyên giá trị nhập tay ở hàng Ave
    if (window.KpiResultStore.resultsMap && window.KpiResultStore.resultsMap[aveKey] !== undefined && String(window.KpiResultStore.resultsMap[aveKey]).trim() !== '') {
      return;
    }

    const teamRows = table.querySelectorAll(`tr[data-is-team="true"][data-stage-group="${CSS.escape ? CSS.escape(stageName) : stageName}"]`);
    const nums = [];
    teamRows.forEach(tr => {
      const inp = tr.querySelector(`.kpi-result-input-${metric}`);
      const n = inp ? parseNumericInput(inp.value) : null;
      if (n !== null) nums.push(n);
    });

    const aveInp = aveRow.querySelector(`.kpi-result-input-${metric}`);
    if (aveInp) {
      if (nums.length > 0) {
        const avg = Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
        aveInp.value = String(avg);
        aveRow.setAttribute(`data-${metric}-val`, String(avg));
      } else {
        aveInp.value = '';
        aveRow.setAttribute(`data-${metric}-val`, '');
      }
    }
    evaluateRowMetricBadge(aveRow, metric);
  }

  /**
   * Lưu target khi người dùng tự input
   */
  window.handleKpiUniversalTargetChange = function(inputElem, metric, district, stage, team) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền sửa đổi Target KPI!');
      return;
    }
    const raw = String(inputElem.value || '').trim();
    const key = `${metric}_${district}_${stage}_${team}`;
    if (!window.KpiResultStore.targetsMap) window.KpiResultStore.targetsMap = {};

    if (raw === '') {
      // Nếu người dùng xóa trắng Target của Scrap/Blocked thì giữ rỗng, các chỉ số khác giữ mặc định hoặc rỗng
      if (metric === 'scrap' || metric === 'blocked' || team !== 'ALL') {
        window.KpiResultStore.targetsMap[key] = '';
      } else {
        delete window.KpiResultStore.targetsMap[key];
      }
    } else {
      const val = parseNumericInput(raw);
      if (val !== null) {
        window.KpiResultStore.targetsMap[key] = val;
      }
    }

    try {
      localStorage.setItem('AJAX_PROPLAN_KPI_ALL_TARGETS', JSON.stringify(window.KpiResultStore.targetsMap));
    } catch (e) {}

    const row = inputElem.closest('tr');
    evaluateRowMetricBadge(row, metric);
  };

  /**
   * Tự động đẩy Target Level 5 từ Bảng Tổng Hợp KPI xuống cho từng team và từng mục
   */
  window.handleKpiApplyLevel5ToAllTeams = function(notify = true) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      window.showToast('warning', '⚠️ Tài khoản của bạn là Viewer (Chỉ xem). Không thể thay đổi Target!');
      return;
    }
    const allData = getCurrentProductivityData();
    const workcellTeams = allData.filter(item => isWorkcellAorB(item.team));
    if (!window.KpiResultStore.targetsMap) window.KpiResultStore.targetsMap = {};

    const metrics = ['prod', 'rem', 'att', 'scrap', 'blocked', 'clip'];

    // 1. Áp dụng cho dòng SFPD ALL
    metrics.forEach(m => {
      const l5 = getSummaryLevel5Target('SFPD', m);
      window.KpiResultStore.targetsMap[`${m}_SFPD_SFPD_ALL`] = l5;
    });

    // 2. Áp dụng cho từng Team và từng Stage Ave
    const stages = new Set();
    workcellTeams.forEach(item => {
      stages.add(item.stage || 'Focus');
      metrics.forEach(m => {
        const l5 = getSummaryLevel5Target(item.stage, m);
        const key = `${m}_${item.district}_${item.stage}_${item.team}`;
        window.KpiResultStore.targetsMap[key] = l5;
      });
    });

    stages.forEach(stage => {
      metrics.forEach(m => {
        const dist = stage === 'Assembly' ? 'Assembly' : 'Hard Test';
        const l5 = getSummaryLevel5Target(stage, m);
        window.KpiResultStore.targetsMap[`${m}_${dist}_${stage}_Ave`] = l5;
      });
    });

    try {
      localStorage.setItem('AJAX_PROPLAN_KPI_ALL_TARGETS', JSON.stringify(window.KpiResultStore.targetsMap));
    } catch(e) {}

    window.renderKpiResultView();
    if (notify && window.showToast) {
      window.showToast('success', '🎯 Đã tự động đẩy Target Level 5 xuống cho toàn bộ Team và từng mục thành công!');
    }
  };

  /**
   * Lưu Result khi người dùng tự input (dành cho Scrap, Blocked, Attendance...)
   */
  window.handleKpiUniversalResultChange = function(inputElem, metric, district, stage, team) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền sửa đổi Result KPI!');
      return;
    }
    const raw = String(inputElem.value || '').trim();
    const key = `${metric}_${district}_${stage}_${team}`;
    if (!window.KpiResultStore.resultsMap) window.KpiResultStore.resultsMap = {};

    if (raw === '') {
      delete window.KpiResultStore.resultsMap[key];
    } else {
      window.KpiResultStore.resultsMap[key] = raw;
    }

    try {
      localStorage.setItem('AJAX_PROPLAN_KPI_ALL_RESULTS', JSON.stringify(window.KpiResultStore.resultsMap));
    } catch (e) {}

    const row = inputElem.closest('tr');
    evaluateRowMetricBadge(row, metric);

    if (team !== 'Ave' && team !== 'ALL') {
      refreshStageAveManualMetric(stage, metric);
    }
  };

  /**
   * Đánh giá Level (1 đến 5) và Kết luận (OK nếu Level 5, còn lại NG)
   * theo đúng bảng Concept KPI Tổng Hợp (Image 1)
   */
  function evaluateKpiMetricLevel(metricKey, val) {
    if (val === null || val === undefined || String(val).trim() === '' || val === '—' || val === '-') {
      return { 
        level: null, 
        levelText: '—', 
        levelBadgeHtml: `<span style="color: var(--text-muted); font-size: 0.75rem;">—</span>`,
        conclusion: '—', 
        conclusionBadgeHtml: `<span style="color: var(--text-muted); font-size: 0.75rem;">—</span>`,
        isOk: false 
      };
    }
    let s = String(val).replace('%', '').trim().replace(',', '.');
    const num = parseFloat(s);
    if (isNaN(num)) {
      return { 
        level: null, 
        levelText: '—', 
        levelBadgeHtml: `<span style="color: var(--text-muted); font-size: 0.75rem;">—</span>`,
        conclusion: '—', 
        conclusionBadgeHtml: `<span style="color: var(--text-muted); font-size: 0.75rem;">—</span>`,
        isOk: false 
      };
    }

    let level = 1;
    const m = String(metricKey).toLowerCase();

    if (m === 'productivity' || m === 'prod') {
      // Level 1: < 88,05 | Level 2: >= 88,05 | Level 3: >= 90,36 | Level 4: >= 92,68 | Level 5: >= 95
      if (num >= 95) level = 5;
      else if (num >= 92.68) level = 4;
      else if (num >= 90.36) level = 3;
      else if (num >= 88.05) level = 2;
      else level = 1;
    } else if (m === 'clip') {
      // Level 1: < 85 | Level 2: >= 85 | Level 3: >= 88,8 | Level 4: >= 92,5 | Level 5: >= 95
      if (num >= 95) level = 5;
      else if (num >= 92.5) level = 4;
      else if (num >= 88.8) level = 3;
      else if (num >= 85) level = 2;
      else level = 1;
    } else if (m === 'blocked') {
      // Level 1: > 3 | Level 2: <= 3 | Level 3: <= 2 | Level 4: <= 1 | Level 5: <= 0
      if (num <= 0) level = 5;
      else if (num <= 1) level = 4;
      else if (num <= 2) level = 3;
      else if (num <= 3) level = 2;
      else level = 1;
    } else if (m === 'remarks' || m === 'rem') {
      // Level 1: < 91 | Level 2: >= 91 | Level 3: >= 94 | Level 4: >= 96 | Level 5: >= 98
      if (num >= 98) level = 5;
      else if (num >= 96) level = 4;
      else if (num >= 94) level = 3;
      else if (num >= 91) level = 2;
      else level = 1;
    } else if (m === 'scrap') {
      // Level 1: > 0,0427 | Level 2: <= 0,0427 | Level 3: <= 0,0417 | Level 4: <= 0,0407 | Level 5: <= 0,0387
      if (num <= 0.0387) level = 5;
      else if (num <= 0.0407) level = 4;
      else if (num <= 0.0417) level = 3;
      else if (num <= 0.0427) level = 2;
      else level = 1;
    } else if (m === 'attendance' || m === 'att') {
      // Level 1: < 88,98 | Level 2: >= 88,98 | Level 3: >= 91,32 | Level 4: >= 93,66 | Level 5: >= 96
      if (num >= 96) level = 5;
      else if (num >= 93.66) level = 4;
      else if (num >= 91.32) level = 3;
      else if (num >= 88.98) level = 2;
      else level = 1;
    }

    const isOk = (level === 5);
    const levelColors = {
      5: { bg: 'rgba(16, 185, 129, 0.2)', text: '#34d399', border: 'rgba(16, 185, 129, 0.4)' },
      4: { bg: 'rgba(56, 189, 248, 0.18)', text: '#38bdf8', border: 'rgba(56, 189, 248, 0.4)' },
      3: { bg: 'rgba(245, 158, 11, 0.18)', text: '#fbbf24', border: 'rgba(245, 158, 11, 0.4)' },
      2: { bg: 'rgba(251, 146, 60, 0.18)', text: '#fb923c', border: 'rgba(251, 146, 60, 0.4)' },
      1: { bg: 'rgba(239, 68, 68, 0.18)', text: '#f87171', border: 'rgba(239, 68, 68, 0.4)' }
    };
    const c = levelColors[level] || levelColors[1];
    const levelBadgeHtml = `<span class="badge kpi-lvl-badge kpi-lvl-${level}" style="background: ${c.bg}; color: ${c.text}; border: 1px solid ${c.border}; font-size: 0.7rem; font-weight: 800; padding: 0.1rem 0.45rem; border-radius: 4px;">Level ${level}</span>`;
    const conclusionBadgeHtml = isOk 
      ? `<span class="badge badge-green" style="font-size: 0.725rem; font-weight: 800; padding: 0.12rem 0.55rem; border-radius: 4px; box-shadow: 0 0 8px rgba(16, 185, 129, 0.25);">🟢 OK</span>`
      : `<span class="badge badge-red" style="font-size: 0.725rem; font-weight: 800; padding: 0.12rem 0.55rem; border-radius: 4px; box-shadow: 0 0 8px rgba(239, 68, 68, 0.25);">🔴 NG</span>`;

    return {
      level: level,
      levelText: `Level ${level}`,
      levelBadgeHtml: levelBadgeHtml,
      conclusion: isOk ? 'OK' : 'NG',
      conclusionBadgeHtml: conclusionBadgeHtml,
      isOk: isOk
    };
  }

  /**
   * Lưu kết quả nhập tay trên bảng KPI Tổng Hợp và tức thì đánh giá lại Level + Kết luận
   */
  window.handleKpiSummaryResultChange = function(inputElem, processKey, metricKey) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền sửa đổi Result!');
      return;
    }
    const raw = String(inputElem.value || '').trim();
    const key = `summary_${processKey}_${metricKey}`;
    if (!window.KpiResultStore.summaryResultsMap) window.KpiResultStore.summaryResultsMap = {};

    if (raw === '') {
      delete window.KpiResultStore.summaryResultsMap[key];
    } else {
      window.KpiResultStore.summaryResultsMap[key] = raw;
    }

    try {
      localStorage.setItem('AJAX_PROPLAN_KPI_SUMMARY_RESULTS', JSON.stringify(window.KpiResultStore.summaryResultsMap));
    } catch (e) {}

    const evalTd = document.getElementById(`eval_${processKey}_${metricKey}`);
    const conclTd = document.getElementById(`concl_${processKey}_${metricKey}`);
    const evalRes = evaluateKpiMetricLevel(metricKey, raw);
    if (evalTd) evalTd.innerHTML = evalRes.levelBadgeHtml;
    if (conclTd) conclTd.innerHTML = evalRes.conclusionBadgeHtml;
    if (inputElem && inputElem.classList) {
      inputElem.classList.remove('kpi-res-ok', 'kpi-res-ng');
      if (evalRes.level === 5) inputElem.classList.add('kpi-res-ok');
      else if (evalRes.level >= 1 && evalRes.level <= 4) inputElem.classList.add('kpi-res-ng');
    }
  };

  /**
   * Copy toàn bộ 13 cột của Bảng Tổng Hợp KPI dạng TSV cho Google Sheets / Excel
   */
  window.handleCopyKpiSummaryTable = function() {
    const table = document.getElementById('kpiSummaryLevelTable');
    if (!table) return;
    let tsv = '';
    const rows = table.querySelectorAll('tr');
    rows.forEach(r => {
      const cells = r.querySelectorAll('th, td');
      const rowTexts = [];
      cells.forEach(c => {
        const inp = c.querySelector('input');
        const txt = inp ? inp.value.trim() : c.innerText.trim();
        rowTexts.push(txt);
      });
      if (rowTexts.length > 0) tsv += rowTexts.join('\t') + '\n';
    });

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        showKpiToast('📋 Đã copy Bảng Tổng Hợp KPI vào clipboard! Dán trực tiếp vào Google Sheets / Excel.');
      }).catch(() => {
        alert('Không thể copy tự động, vui lòng chọn và copy thủ công.');
      });
    }
  };

  /**
   * Khôi phục kết quả Bảng Tổng Hợp KPI về giá trị tự động từ dữ liệu gốc
   */
  window.handleResetKpiSummaryOverrides = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền khôi phục Result!');
      return;
    }
    if (confirm('Khôi phục các kết quả Bảng Tổng Hợp KPI về giá trị tự động từ dữ liệu cập nhật?')) {
      window.KpiResultStore.summaryResultsMap = {};
      try {
        localStorage.removeItem('AJAX_PROPLAN_KPI_SUMMARY_RESULTS');
      } catch (e) {}
      renderKpiResultView('kpiResultContainer');
      showKpiToast('🔄 Đã khôi phục kết quả Bảng Tổng Hợp KPI theo dữ liệu gốc!');
    }
  };

  /**
   * Sinh mã HTML cho Bảng Tổng Hợp Các Chỉ Số KPI (Gọn gàng, Dark Glass tối ưu, tự động cập nhật)
   */
  function buildKpiSummaryTableHtml(allData, stageGroups, clipsActual, sfpdData) {
    const st = window.KpiResultStore;
    const sheetSummary = (window.KPI_MASTER_DATA && Array.isArray(window.KPI_MASTER_DATA.kpiSummary)) ? window.KPI_MASTER_DATA.kpiSummary : [];
    
    // Month text: lấy từ dòng sheet hoặc mặc định Nov - 2026
    const monthText = (sheetSummary[0] && sheetSummary[0].month) ? sheetSummary[0].month : 'Nov - 2026';
    const teamText = 'SFPD';

    // 6 chỉ số tiêu chuẩn theo Sheet KPI Data (đã bổ sung Attendance)
    const baseIndicators = [
      { key: 'productivity', name: 'Productivity', unit: '%', l1: '< 88,05', l2: '>= 88,05', l3: '>= 90,36', l4: '>= 92,68', l5: '>= 95' },
      { key: 'clip', name: 'Clip (all plant)', unit: '%', l1: '< 85', l2: '>= 85', l3: '>= 88,8', l4: '>= 92,5', l5: '>= 95' },
      { key: 'blocked', name: 'Blocked batches (v1)', unit: 'pcs', l1: '> 3', l2: '<= 3', l3: '<= 2', l4: '<= 1', l5: '<= 0' },
      { key: 'remarks', name: 'Inspection remarks, %', unit: '%', l1: '< 91', l2: '>= 91', l3: '>= 94', l4: '>= 96', l5: '>= 98' },
      { key: 'scrap', name: 'Scrap, %', unit: '%', l1: '> 0,0427', l2: '<= 0,0427', l3: '<= 0,0417', l4: '<= 0,0407', l5: '<= 0,0387' },
      { key: 'attendance', name: 'Attendance', unit: '%', l1: '< 88,98', l2: '>= 88,98', l3: '>= 91,32', l4: '>= 93,66', l5: '>= 96' }
    ];

    // Dữ liệu Scrap thực tế từ Sheet KPI (Target: 0.0387%, Actual: 0.0369%)
    const sheetScrap = getScrapDataFromSheet();

    // Dữ liệu Blocked Batches theo tháng (e.g. 11.2026: Hard Test = 0, Assembly = 4)
    let activeMonthStr = '11.2026';
    if (st && st.fromDate && st.fromDate.length >= 7) {
      activeMonthStr = st.fromDate.substring(0, 7);
    }
    const htBlockedMonthCount = getBlockedBatchesCountForMonth(activeMonthStr, 'HARD_TEST');
    const asmBlockedMonthCount = getBlockedBatchesCountForMonth(activeMonthStr, 'ASSEMBLY');

    // 1. Hard Test Live Values
    const htTotalRow = allData.find(it => (it.district || '').trim().toLowerCase() === 'hard test' && ((it.stage || '').trim().toLowerCase() === 'total' || !(it.stage || '').trim()) && !(it.team || '').trim() && it.result);
    let htProdLive = (htTotalRow && htTotalRow.result) ? htTotalRow.result : '111,05%';
    
    const htClipLive = (clipsActual && clipsActual.str && clipsActual.str !== '-') ? clipsActual.str : '47,7%';
    const htBlockedInput = getMetricResultInput('blocked', 'Hard Test', 'HardTest', 'Ave', '');
    const htBlockedLive = htBlockedInput !== '' ? htBlockedInput : String(htBlockedMonthCount);
    
    let htRemLive = '98%';
    const htGroup = stageGroups.find(g => (g.stage || '').toLowerCase() === 'hardtest');
    if (htGroup) {
      const valid = htGroup.teams.map(t => parsePercentVal(getRemarksResultForTeam(t.team))).filter(v => v !== null);
      if (valid.length > 0) {
        const avg = Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 100) / 100;
        htRemLive = avg.toFixed(2).replace('.', ',') + '%';
      }
    }
    const htScrapInput = getMetricResultInput('scrap', 'Hard Test', 'HardTest', 'Ave', '');
    const htScrapLive = htScrapInput || (st.customScrapData && st.customScrapData.actual ? st.customScrapData.actual : sheetScrap.actual);
    const htAttInput = getMetricResultInput('att', 'Hard Test', 'HardTest', 'Ave', '');
    const htAttLive = htAttInput || '';

    // 2. Assembly Live Values
    const asmTotalRow = allData.find(it => (it.district || '').trim().toLowerCase() === 'assembly' && ((it.stage || '').trim().toLowerCase() === 'total' || !(it.stage || '').trim()) && !(it.team || '').trim() && it.result);
    let asmProdLive = (asmTotalRow && asmTotalRow.result) ? asmTotalRow.result : '96,57%';
    
    const asmClipLive = (clipsActual && clipsActual.str && clipsActual.str !== '-') ? clipsActual.str : '47,7%';
    const asmBlockedInput = getMetricResultInput('blocked', 'Assembly', 'Assembly', 'Ave', '');
    const asmBlockedLive = asmBlockedInput !== '' ? asmBlockedInput : String(asmBlockedMonthCount);
    
    let asmRemLive = '94,36%';
    const asmGroup = stageGroups.find(g => (g.stage || '').toLowerCase() === 'assembly');
    if (asmGroup) {
      const valid = asmGroup.teams.map(t => parsePercentVal(getRemarksResultForTeam(t.team))).filter(v => v !== null);
      if (valid.length > 0) {
        const avg = Math.round((valid.reduce((a, b) => a + b, 0) / valid.length) * 100) / 100;
        asmRemLive = avg.toFixed(2).replace('.', ',') + '%';
      }
    }
    const asmScrapInput = getMetricResultInput('scrap', 'Assembly', 'Assembly', 'Ave', '');
    const asmScrapLive = asmScrapInput || (st.customScrapData && st.customScrapData.actual ? st.customScrapData.actual : sheetScrap.actual);
    const asmAttInput = getMetricResultInput('att', 'Assembly', 'Assembly', 'Ave', '');
    const asmAttLive = asmAttInput || '';

    const liveDataMap = {
      'HARD_TEST': {
        productivity: htProdLive,
        clip: htClipLive,
        blocked: htBlockedLive,
        remarks: htRemLive,
        scrap: htScrapLive,
        attendance: htAttLive
      },
      'ASSEMBLY': {
        productivity: asmProdLive,
        clip: asmClipLive,
        blocked: asmBlockedLive,
        remarks: asmRemLive,
        scrap: asmScrapLive,
        attendance: asmAttLive
      }
    };

    const processes = [
      { key: 'HARD_TEST', label: 'HARD TEST', startIndex: 0 },
      { key: 'ASSEMBLY', label: 'ASSEMBLY', startIndex: 6 }
    ];

    const canEditKpi = window.UserAuth ? window.UserAuth.canEdit() : true;
    let rowsHtml = '';
    let globalRowIdx = 0;

    processes.forEach((proc, procIdx) => {
      baseIndicators.forEach((baseInd, indIdx) => {
        const sheetRow = sheetSummary[proc.startIndex + indIdx] || {};
        const indConfig = {
          key: baseInd.key,
          name: sheetRow.indicator || baseInd.name,
          unit: sheetRow.unit || baseInd.unit,
          l1: sheetRow.l1 || baseInd.l1,
          l2: sheetRow.l2 || baseInd.l2,
          l3: sheetRow.l3 || baseInd.l3,
          l4: sheetRow.l4 || baseInd.l4,
          l5: sheetRow.l5 || baseInd.l5
        };

        const manualKey = `summary_${proc.key}_${baseInd.key}`;
        const manualVal = (st.summaryResultsMap && st.summaryResultsMap[manualKey] !== undefined) ? st.summaryResultsMap[manualKey] : null;
        const autoLiveVal = liveDataMap[proc.key][baseInd.key] || '';
        const displayVal = (manualVal !== null && String(manualVal).trim() !== '') ? manualVal : autoLiveVal;

        const evalObj = evaluateKpiMetricLevel(baseInd.key, displayVal);
        const isLastInProc = (indIdx === baseIndicators.length - 1);
        const trClass = (isLastInProc && procIdx === 0) ? 'class="tr-divider-process"' : '';

        let rowContent = '';
        
        // Month cell (chỉ ở hàng đầu tiên của bảng)
        if (globalRowIdx === 0) {
          rowContent += `<td rowspan="${processes.length * baseIndicators.length}" class="td-month" style="font-size: 0.775rem; letter-spacing: 0.3px; vertical-align: middle;">${monthText}</td>`;
        }

        // Team cell
        rowContent += `<td class="td-team" style="font-size: 0.75rem; vertical-align: middle;">${teamText}</td>`;

        // Process cell (chỉ ở hàng đầu của mỗi Process)
        if (indIdx === 0) {
          const procClass = proc.key === 'HARD_TEST' ? 'td-proc-ht' : 'td-proc-asm';
          rowContent += `<td rowspan="${baseIndicators.length}" class="${procClass}" style="font-size: 0.775rem; letter-spacing: 0.3px; vertical-align: middle;">${proc.label}</td>`;
        }

        // Indicators & Unit & Levels
        rowContent += `
          <td class="td-indicator">${indConfig.name}</td>
          <td class="td-white" style="font-weight: 700; text-align: center;">${indConfig.unit}</td>
          <td class="td-level">${indConfig.l1}</td>
          <td class="td-level">${indConfig.l2}</td>
          <td class="td-level">${indConfig.l3}</td>
          <td class="td-level">${indConfig.l4}</td>
          <td class="td-level-5">${indConfig.l5}</td>
          <td class="td-yellow">
            <input type="text" class="kpi-summary-result-input font-mono ${evalObj.level === 5 ? 'kpi-res-ok' : (evalObj.level >= 1 && evalObj.level <= 4 ? 'kpi-res-ng' : '')}" 
                   data-process="${proc.key}" data-metric="${baseInd.key}" 
                   value="${displayVal}" 
                   ${canEditKpi ? `onchange="handleKpiSummaryResultChange(this, '${proc.key}', '${baseInd.key}')"` : 'disabled readonly style="pointer-events: none; opacity: 0.85; background: transparent; cursor: default;"'} 
                   title="${canEditKpi ? 'Nhập kết quả để tự động đánh giá Level và Kết Luận (click vào để sửa)' : 'Chế độ Chỉ Xem (Viewer)'}">
          </td>
          <td class="td-eval" id="eval_${proc.key}_${baseInd.key}">${evalObj.levelBadgeHtml}</td>
          <td class="td-concl" id="concl_${proc.key}_${baseInd.key}">
            ${evalObj.conclusionBadgeHtml}
          </td>
        `;

        rowsHtml += `<tr ${trClass}>${rowContent}</tr>`;
        globalRowIdx++;
      });
    });

    return `
      <!-- KHỐI TỔNG HỢP CÁC CHỈ SỐ KPI (THEO ĐÚNG CONCEPT ẢNH SỐ 1 - DARK GLASS TỐI ƯU) -->
      <div class="kpi-summary-container">
        
        <!-- Header Bar của Bảng Tổng Hợp KPI -->
        <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.75rem; margin-bottom: 0.65rem;">
          <div style="display: flex; align-items: center; gap: 0.6rem;">
            <span style="font-size: 1.15rem;">📋</span>
            <h4 style="font-size: 0.95rem; font-weight: 900; color: #f8fafc; margin: 0; text-transform: uppercase; letter-spacing: 0.5px;">
              TỔNG HỢP CÁC CHỈ SỐ KPI
            </h4>
            <span class="badge" style="background: rgba(56, 189, 248, 0.15); color: #38bdf8; border: 1px solid rgba(56, 189, 248, 0.35); font-size: 0.675rem; font-weight: 800; padding: 0.1rem 0.45rem;">
              LEVEL 1 - 5 EVALUATION
            </span>
            <span style="font-size: 0.7rem; color: #94a3b8; font-weight: 600;">
              (Đạt Level 5 ➔ <strong style="color: #34d399;">OK</strong>, còn lại ➔ <strong style="color: #f87171;">NG</strong>)
            </span>
          </div>

          <div style="display: flex; align-items: center; gap: 0.4rem;">
            <button type="button" class="btn btn-sm btn-outline" onclick="handleCopyKpiSummaryTable()" style="font-size: 0.725rem; font-weight: 700; padding: 0.25rem 0.6rem; color: #38bdf8; border-color: rgba(56, 189, 248, 0.4);" title="Copy bảng Tổng Hợp KPI vào clipboard (dán Google Sheets / Excel)">
              <span>📋 Copy Bảng KPI</span>
            </button>
            ${canEditKpi ? `
            <button type="button" class="btn btn-sm btn-outline" onclick="handleResetKpiSummaryOverrides()" style="font-size: 0.725rem; font-weight: 700; padding: 0.25rem 0.6rem; color: #94a3b8; border-color: rgba(148, 163, 184, 0.3);" title="Khôi phục lại các giá trị Result tự động từ dữ liệu cập nhật">
              <span>🔄 Reset Data Gốc</span>
            </button>
            ` : `
            <span class="badge" style="background: rgba(148, 163, 184, 0.1); color: #94a3b8; border: 1px solid rgba(148, 163, 184, 0.25); font-size: 0.7rem; font-weight: 700; padding: 0.2rem 0.5rem;">
              👁️ Viewer (Chỉ xem)
            </span>
            `}
          </div>
        </div>

        <!-- Bảng 13 Cột Chuẩn Image 1 - Giao diện Dark Glass tinh tế -->
        <div class="kpi-summary-table-wrap">
          <table class="kpi-summary-table" id="kpiSummaryLevelTable">
            <thead>
              <tr>
                <th class="th-cyan" style="width: 80px;">Month</th>
                <th class="th-cyan" style="width: 65px;">Team</th>
                <th class="th-cyan" style="width: 100px;">Process</th>
                <th class="th-cyan" style="min-width: 170px; text-align: left; padding-left: 0.75rem;">Indicators</th>
                <th class="th-cyan" style="width: 45px;"><></th>
                <th class="th-cyan" style="width: 80px;">Level 1</th>
                <th class="th-cyan" style="width: 80px;">Level 2</th>
                <th class="th-cyan" style="width: 80px;">Level 3</th>
                <th class="th-cyan" style="width: 80px;">Level 4</th>
                <th class="th-level-5" style="width: 85px;">Level 5 (Goal)</th>
                <th class="th-yellow" style="width: 100px;">Result</th>
                <th class="th-cyan" style="width: 95px;">Đánh Giá</th>
                <th class="th-magenta" style="width: 85px;">Kết Luận</th>
              </tr>
            </thead>
            <tbody>
              ${rowsHtml}
            </tbody>
          </table>
        </div>

      </div>
    `;
  }

  /**
   * Tra cứu số liệu Inspection remarks cho 1 team
   */
  function getRemarksResultForTeam(teamName) {
    if (!teamName) return null;
    const key = teamName.trim().replace(/\s+/g, ' ').toUpperCase();
    const val = window.KpiResultStore.remarksMap ? window.KpiResultStore.remarksMap[key] : null;
    return val || null;
  }

  /**
   * Parse số phần trăm từ chuỗi (vd "148,92%" -> 148.92)
   */
  function parsePercentVal(pctStr) {
    if (!pctStr || pctStr === '-') return null;
    let s = String(pctStr).replace('%', '').trim();
    s = s.replace(',', '.');
    const n = parseFloat(s);
    return isNaN(n) ? null : n;
  }

  /**
   * Lấy kết quả thực tế (Actual) của Clip (all plant) từ Tab Tra Cứu Clips All
   */
  function getClipsAllActualFromClipsTab() {
    const st = window.KpiResultStore;
    let targetMonth = '';
    if (st && st.fromDate && st.fromDate.length >= 7) {
      targetMonth = st.fromDate.substring(0, 7);
    } else if (st && st.toDate && st.toDate.length >= 7) {
      targetMonth = st.toDate.substring(0, 7);
    }

    // 1. Đồng bộ kỳ ngày sang ClipsPlanStore nếu có
    if (window.ClipsPlanStore && st) {
      if (st.fromDate) window.ClipsPlanStore.fromDate = st.fromDate;
      if (st.toDate) window.ClipsPlanStore.toDate = st.toDate;
      if (targetMonth) {
        window.ClipsPlanStore.selectedHistoryMonth = targetMonth;
      }
    }

    // 2. Thử lấy từ hàm buildClipsAllPlanData của Tab Tra Cứu Clips All
    if (typeof window.buildClipsAllPlanData === 'function') {
      try {
        const dataObj = window.buildClipsAllPlanData();
        if (dataObj && dataObj.stats) {
          const stats = dataObj.stats;
          const rateStr = stats.clipAllPlantRate || stats.clipsOverallRate;
          if (rateStr) {
            const num = parseFloat(String(rateStr).replace('%', '').replace(',', '.'));
            return {
              str: typeof rateStr === 'string' ? rateStr.replace('.', ',') : (num.toFixed(1).replace('.', ',') + '%'),
              val: !isNaN(num) ? num : 21.5,
              qtyAll: stats.qtyAllDevice || 246,
              qtyDone: stats.qtyDoneDevice || 53,
              plan: stats.sumClipsAllPlan || 485822,
              fact: stats.sumClipsAllFact || 59943,
              period: stats.clipsMasterPeriodName || 'Tháng 11/2026'
            };
          }
        }
      } catch (e) {
        console.warn('Lỗi gọi buildClipsAllPlanData:', e);
      }
    }

    // 2. Tra cứu theo snapshots lịch sử trong CLIPS_ALLS_HISTORY / CLIPS_ALLS_MASTER_DATA
    const history = window.CLIPS_ALLS_HISTORY || window.CLIPS_ALLS_MASTER_DATA?.history;
    const snapshots = (history && history.snapshots) ? history.snapshots : {};
    
    // Nếu tháng lọc của KPI là 2026-10 hoặc 2026-11
    const snap = (targetMonth && snapshots[targetMonth]) ? snapshots[targetMonth] : (window.CLIPS_ALLS_MASTER_DATA || snapshots['2026-11'] || snapshots['2026-10']);
    if (snap) {
      const rateStr = snap.clipAllPlant || (snap.clipAllPlantPct != null ? `${snap.clipAllPlantPct}%` : '21.5%');
      const num = snap.clipAllPlantPct != null ? snap.clipAllPlantPct : (parseFloat(String(rateStr).replace('%', '').replace(',', '.')) || 21.5);
      return {
        str: typeof rateStr === 'string' ? rateStr.replace('.', ',') : (num.toFixed(1).replace('.', ',') + '%'),
        val: num,
        qtyAll: snap.qtyAllDevice || 246,
        qtyDone: snap.qtyDoneDevice || 53,
        plan: snap.totalPlan || 485822,
        fact: snap.totalSheetFact || 59943,
        period: snap.periodName || snap.monthLabel || 'Tháng 11/2026'
      };
    }

    // 3. Fallback mặc định
    return {
      str: '21,5%',
      val: 21.5,
      qtyAll: 246,
      qtyDone: 53,
      plan: 485822,
      fact: 59943,
      period: 'Tháng 11/2026'
    };
  }

  /**
   * Xử lý bộ lọc Đánh Giá từ Header Cột
   */
  window.handleKpiEvalFilter = function(val, metric) {
    if (val === 'ALL') {
      window.KpiResultStore.evalFilter = 'ALL';
    } else if (metric === 'rem') {
      window.KpiResultStore.evalFilter = val === 'PASS' ? 'REM_PASS' : 'REM_FAIL';
    } else if (metric === 'clip') {
      window.KpiResultStore.evalFilter = val === 'PASS' ? 'CLIP_PASS' : 'CLIP_FAIL';
    } else {
      if (val === 'WARN') {
        window.KpiResultStore.evalFilter = 'PROD_WARN';
      } else {
        window.KpiResultStore.evalFilter = val === 'PASS' ? 'PROD_PASS' : 'PROD_FAIL';
      }
    }
    window.renderKpiResultView();
  };

  /**
   * Xử lý bộ lọc Đánh Giá từ Toolbar
   */
  window.handleKpiToolbarEvalFilter = function(val) {
    window.KpiResultStore.evalFilter = val;
    window.renderKpiResultView();
  };

  /**
   * Render toàn bộ giao diện của Tab KPI Result
   */
  window.renderKpiResultView = function(containerId) {
    const container = document.getElementById(containerId || 'kpiResultContainer');
    if (!container) return;

    const st = window.KpiResultStore;
    const canEditKpi = window.UserAuth ? window.UserAuth.canEdit() : true;
    const kpiDisAttr = canEditKpi ? '' : 'disabled readonly style="pointer-events: none; opacity: 0.85; background: transparent; cursor: default;"';
    const allData = getCurrentProductivityData();
    const activeRemarksList = getMasterRemarksList();
    st.remarksMap = buildRemarksLookupMap(activeRemarksList);

    // 1. Lọc tất cả các Team thuộc Workcell A và Workcell B
    const workcellTeams = allData.filter(item => isWorkcellAorB(item.team));

    // 2. Sắp xếp theo dòng chảy: Focus ➔ HardTest ➔ Assembly và Workcell A ➔ Workcell B
    const sortedTeams = [...workcellTeams].sort((a, b) => {
      const wStageA = getStageSortWeight(a.stage);
      const wStageB = getStageSortWeight(b.stage);
      if (wStageA !== wStageB) return wStageA - wStageB;

      const wTeamA = getTeamSortWeight(a.team);
      const wTeamB = getTeamSortWeight(b.team);
      if (wTeamA.rank !== wTeamB.rank) return wTeamA.rank - wTeamB.rank;
      return wTeamA.text.localeCompare(wTeamB.text);
    });

    const focusTeamsCount = sortedTeams.filter(it => (it.stage || '').toLowerCase() === 'focus').length;
    const htTeamsCount = sortedTeams.filter(it => (it.stage || '').toLowerCase() === 'hardtest').length;
    const asmTeamsCount = sortedTeams.filter(it => (it.stage || '').toLowerCase() === 'assembly').length;

    // 3. Lọc theo bộ lọc Stage nếu người dùng chọn
    const activeStageFilter = st.stageFilter || 'ALL';
    const stageFilteredTeams = sortedTeams.filter(item => {
      if (activeStageFilter !== 'ALL') {
        return (item.stage || '').toLowerCase() === activeStageFilter.toLowerCase();
      }
      return true;
    });

    // 4. Lọc theo BỘ LỌC ĐÁNH GIÁ (Đạt / Chưa đạt)
    const activeEvalFilter = st.evalFilter || 'ALL';
    const displayTeams = stageFilteredTeams.filter(item => {
      if (activeEvalFilter === 'ALL') return true;

      // Đánh giá Productivity của Team
      const prodTarget = getMetricTarget('prod', item.district, item.stage, item.team, 95);
      const prodNum = parsePercentVal(item.result);
      const hasProd = prodNum !== null;
      const isProdWarn = hasProd && (prodNum > 100);
      const isProdPass = hasProd && (prodNum >= prodTarget);
      const isProdFail = hasProd && (prodNum < prodTarget);

      // Đánh giá Remarks của Team
      const remTarget = getMetricTarget('rem', item.district, item.stage, item.team, 98);
      const remStr = getRemarksResultForTeam(item.team);
      const remNum = parsePercentVal(remStr);
      const hasRem = remNum !== null;
      const isRemPass = hasRem && (remNum >= remTarget);
      const isRemFail = hasRem && (remNum < remTarget);

      if (activeEvalFilter === 'PROD_WARN' || activeEvalFilter === 'WARN') {
        return isProdWarn;
      }
      if (activeEvalFilter === 'PROD_PASS' || activeEvalFilter === 'PASS') {
        return isProdPass;
      }
      if (activeEvalFilter === 'PROD_FAIL' || activeEvalFilter === 'FAIL') {
        return isProdFail;
      }
      if (activeEvalFilter === 'REM_PASS') {
        return isRemPass;
      }
      if (activeEvalFilter === 'REM_FAIL') {
        return isRemFail;
      }
      return true;
    });

    // 5. Nhóm theo Stage để chèn hàng Ave
    const stageGroups = [];
    const stageMap = new Map();
    displayTeams.forEach(item => {
      const stageKey = item.stage || 'Khác';
      if (!stageMap.has(stageKey)) {
        const group = {
          stage: stageKey,
          district: item.district || '',
          teams: []
        };
        stageMap.set(stageKey, group);
        stageGroups.push(group);
      }
      stageMap.get(stageKey).teams.push(item);
    });

    // 6. Giá trị dòng đầu tiên: SFPD | SFPD | ALL
    const clipsActual = getClipsAllActualFromClipsTab();
    const clipTarget = getMetricTarget('clip', 'SFPD', 'SFPD', 'ALL', 95);

    const hasLiveProd = hasValidWorkcellTeams(st.customProductivityData) || (window.KPI_MASTER_DATA && hasValidWorkcellTeams(window.KPI_MASTER_DATA.productivity));
    const totalProdRow = allData.find(it => (it.district || '').trim().toLowerCase() === 'total' && !(it.stage || '').trim() && !(it.team || '').trim() && it.result);
    const liveProdStr = (hasLiveProd && totalProdRow && totalProdRow.result) ? totalProdRow.result : '116,94%';
    const liveProdVal = parsePercentVal(liveProdStr);

    const hasLiveRemarks = (Array.isArray(st.customRemarksData) && st.customRemarksData.length > 0) || (window.KPI_MASTER_DATA && Array.isArray(window.KPI_MASTER_DATA.remarks) && window.KPI_MASTER_DATA.remarks.length > 0);
    const totalRemRow = activeRemarksList.find(it => (it.team || '').trim().toLowerCase() === 'total' && it.resultAve);
    const liveRemStr = (hasLiveRemarks && totalRemRow && totalRemRow.resultAve) ? String(totalRemRow.resultAve).replace(/\s+/g, '') : '98,45%';
    const liveRemVal = parsePercentVal(liveRemStr);

    // MỚI: Attendance cho SFPD
    const sfpdAttTarget = getMetricTarget('att', 'SFPD', 'SFPD', 'ALL', 95);
    const sfpdAttResultInput = getMetricResultInput('att', 'SFPD', 'SFPD', 'ALL', '');
    const sfpdAttTargetNum = parseNumericInput(sfpdAttTarget);
    const sfpdAttResultNum = parseNumericInput(sfpdAttResultInput);

    const sfpdScrapTarget = getMetricTarget('scrap', 'SFPD', 'SFPD', 'ALL', 0.0387);
    const sfpdScrapResultInput = getMetricResultInput('scrap', 'SFPD', 'SFPD', 'ALL', '');
    const sfpdScrapTargetNum = parseNumericInput(sfpdScrapTarget);
    const sfpdScrapResultNum = parseNumericInput(sfpdScrapResultInput);

    const sfpdBlockedTarget = getMetricTarget('blocked', 'SFPD', 'SFPD', 'ALL', 0);
    const sfpdBlockedResultInput = getMetricResultInput('blocked', 'SFPD', 'SFPD', 'ALL', '');
    const sfpdBlockedTargetNum = parseNumericInput(sfpdBlockedTarget);
    const sfpdBlockedResultNum = parseNumericInput(sfpdBlockedResultInput);

    const sfpdData = {
      district: 'SFPD',
      stage: 'SFPD',
      team: 'ALL',
      // 1. Productivity
      prodTarget: getMetricTarget('prod', 'SFPD', 'SFPD', 'ALL', 95),
      prodResult: liveProdStr,
      prodVal: liveProdVal !== null ? liveProdVal : 116.94,
      // 2. Remarks
      remTarget: getMetricTarget('rem', 'SFPD', 'SFPD', 'ALL', 98),
      remResult: liveRemStr,
      remVal: liveRemVal !== null ? liveRemVal : 98.45,
      // 3. Attendance (MỚI)
      attTarget: sfpdAttTarget,
      attResultInput: sfpdAttResultInput,
      attTargetNum: sfpdAttTargetNum,
      attVal: sfpdAttResultNum,
      // 4. Scrap (Tự động lấy Target Level 5 = 0.0387%)
      scrapTarget: sfpdScrapTarget,
      scrapResultInput: sfpdScrapResultInput,
      scrapTargetNum: sfpdScrapTargetNum,
      scrapVal: sfpdScrapResultNum,
      // 5. Blocked batches (Tự động lấy Target Level 5 = 0 pcs)
      blockedTarget: sfpdBlockedTarget,
      blockedResultInput: sfpdBlockedResultInput,
      blockedTargetNum: sfpdBlockedTargetNum,
      blockedVal: sfpdBlockedResultNum,
      // 6. Clip (Lấy kết quả thực tế từ Tab Tra Cứu Clips All)
      clipTarget: clipTarget,
      clipResult: clipsActual.str,
      clipVal: clipsActual.val,
      clipQtyDone: clipsActual.qtyDone,
      clipQtyAll: clipsActual.qtyAll,
      clipPlan: clipsActual.plan,
      clipFact: clipsActual.fact,
      clipPeriod: clipsActual.period
    };

    const sfpdProdPass = sfpdData.prodVal >= sfpdData.prodTarget;
    const sfpdRemPass = sfpdData.remVal >= sfpdData.remTarget;
    const sfpdHasAttEval = sfpdData.attVal !== null && sfpdData.attTargetNum !== null;
    const sfpdAttPass = sfpdHasAttEval ? (sfpdData.attVal >= sfpdData.attTargetNum) : null;
    const sfpdHasScrapEval = sfpdData.scrapVal !== null && sfpdData.scrapTargetNum !== null;
    const sfpdScrapPass = sfpdHasScrapEval ? (sfpdData.scrapVal <= sfpdData.scrapTargetNum) : null;
    const sfpdHasBlockedEval = sfpdData.blockedVal !== null && sfpdData.blockedTargetNum !== null;
    const sfpdBlockedPass = sfpdHasBlockedEval ? (sfpdData.blockedVal <= sfpdData.blockedTargetNum) : null;
    const sfpdClipPass = sfpdData.clipVal >= sfpdData.clipTarget;

    // Xác định xem dòng SFPD có hiển thị không dựa vào bộ lọc Đánh giá
    let showSfpdRow = true;
    if (activeEvalFilter === 'PROD_FAIL' || activeEvalFilter === 'FAIL') {
      showSfpdRow = !sfpdProdPass;
    } else if (activeEvalFilter === 'PROD_PASS' || activeEvalFilter === 'PASS') {
      showSfpdRow = sfpdProdPass;
    } else if (activeEvalFilter === 'REM_FAIL') {
      showSfpdRow = !sfpdRemPass;
    } else if (activeEvalFilter === 'REM_PASS') {
      showSfpdRow = sfpdRemPass;
    } else if (activeEvalFilter === 'CLIP_FAIL') {
      showSfpdRow = !sfpdClipPass;
    } else if (activeEvalFilter === 'CLIP_PASS') {
      showSfpdRow = sfpdClipPass;
    }

    // 7. Phần 6-7-8 đã được thay thế bằng khối "TỔNG HỢP KẾT QUẢ KPI" (Target measures PROD5 VTP) bên dưới

    container.innerHTML = `
      <div class="kpi-result-dashboard" style="display: flex; flex-direction: column; gap: 1.25rem; padding-bottom: 3rem;">
        
        <!-- ======================================================== -->
        <!-- TOP TOOLBAR: BỘ LỌC THỜI GIAN MẶC ĐỊNH (TỪ ĐẦU THÁNG ĐẾN HÔM TRƯỚC) -->
        <!-- ======================================================== -->
        <div class="card" style="padding: 0.85rem 1.15rem; background: var(--bg-card); border: 1px solid var(--border-glass); border-radius: var(--radius-md); box-shadow: 0 4px 12px rgba(0,0,0,0.15);">
          <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 1rem;">
            
            <div style="display: flex; align-items: center; gap: 0.75rem;">
              <div style="width: 38px; height: 38px; border-radius: 8px; background: rgba(245, 158, 11, 0.15); border: 1px solid rgba(245, 158, 11, 0.35); display: flex; align-items: center; justify-content: center; font-size: 1.25rem;">
                📊
              </div>
              <div style="display: flex; align-items: center; gap: 0.5rem;">
                <h2 style="font-size: 1.05rem; font-weight: 800; color: #f8fafc; margin: 0;">BÁO CÁO CHỈ SỐ VẬN HÀNH (KPI RESULT DASHBOARD)</h2>
                <span class="badge" style="background: rgba(16, 185, 129, 0.2); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.4); font-size: 0.7rem; font-weight: 700; padding: 0.15rem 0.5rem;">
                  🟢 DATA REAL-TIME
                </span>
                ${st.lastSyncedAt || (window.KPI_MASTER_DATA && window.KPI_MASTER_DATA.timestamp) ? `
                  <span style="font-size: 0.7rem; color: #94a3b8; font-weight: 600;">
                    Cập nhật Sheet: <strong style="color: #cbd5e1;">${st.lastSyncedAt || window.KPI_MASTER_DATA.timestamp}</strong>
                  </span>
                ` : ''}
              </div>
            </div>

            <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
              <div style="display: flex; align-items: center; gap: 0.35rem; background: rgba(15, 23, 42, 0.6); padding: 0.3rem 0.75rem; border-radius: 6px; border: 1px solid var(--border-glass);">
                <span style="font-size: 0.775rem; font-weight: 800; color: #60a5fa; display: flex; align-items: center; gap: 0.25rem;">
                  📅 Từ:
                </span>
                <input type="date" id="kpiFromDate" class="select-filter font-mono" value="${st.fromDate}" onchange="handleKpiDateChange()" style="padding: 0.2rem 0.45rem; font-size: 0.775rem;">
                <span style="font-size: 0.775rem; font-weight: 800; color: #60a5fa; margin-left: 0.25rem;">
                  Đến:
                </span>
                <input type="date" id="kpiToDate" class="select-filter font-mono" value="${st.toDate}" onchange="handleKpiDateChange()" style="padding: 0.2rem 0.45rem; font-size: 0.775rem;">
              </div>
            </div>

          </div>
        </div>

        <!-- ======================================================== -->
        <!-- BẢNG TỔNG HỢP 5 CHỈ SỐ (THEO ĐÚNG CONCEPT ẢNH SỐ 2)      -->
        <!-- ======================================================== -->
        <div class="section-card" id="kpiSecProductivity" style="background: var(--bg-card); border: 1px solid var(--border-glass); border-radius: var(--radius-md); overflow: hidden; box-shadow: 0 4px 16px rgba(0,0,0,0.2);">
          
          <!-- Header Bar -->
          <div class="section-header-row" style="background: rgba(15, 23, 42, 0.8); padding: 0.85rem 1.25rem; border-bottom: 1px solid var(--border-glass); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
            
            <div style="display: flex; align-items: center; gap: 0.75rem;">
              <span style="font-size: 1.25rem;">⚡</span>
              <h3 style="font-size: 1rem; font-weight: 800; color: #f8fafc; margin: 0; letter-spacing: 0.2px;">
                Bảng Tổng Hợp Chỉ Số Vận Hành Trọng Yếu
              </h3>
            </div>

            <!-- Toolbar: Filter Công đoạn + Filter Đánh giá + Copy cho Sheet + Xuất File + Upload -->
            <div style="display: flex; align-items: center; flex-wrap: wrap; gap: 0.5rem;">
              
              <!-- 1. Filter Dropdown Công đoạn -->
              <div style="display: flex; align-items: center; gap: 0.35rem; background: rgba(15, 23, 42, 0.7); padding: 0.25rem 0.6rem; border-radius: 6px; border: 1px solid var(--border-glass);">
                <span style="font-size: 0.75rem; color: #94a3b8; font-weight: 700;">🔍 Công đoạn:</span>
                <select id="kpiStageFilterSelect" onchange="handleKpiStageFilter(this.value)" style="background: transparent; color: #f8fafc; border: none; font-size: 0.75rem; font-weight: 700; outline: none; cursor: pointer;">
                  <option value="ALL" ${activeStageFilter === 'ALL' ? 'selected' : ''} style="background: #0f172a; color: #fff;">Tất Cả (${sortedTeams.length} Teams)</option>
                  <option value="Focus" ${activeStageFilter === 'Focus' ? 'selected' : ''} style="background: #0f172a; color: #fff;">Focus (${focusTeamsCount} Teams)</option>
                  <option value="HardTest" ${activeStageFilter === 'HardTest' ? 'selected' : ''} style="background: #0f172a; color: #fff;">HardTest (${htTeamsCount} Teams)</option>
                  <option value="Assembly" ${activeStageFilter === 'Assembly' ? 'selected' : ''} style="background: #0f172a; color: #fff;">Assembly (${asmTeamsCount} Teams)</option>
                </select>
              </div>

              <!-- 2. Filter Dropdown ĐÁNH GIÁ (Toolbar) -->
              <div style="display: flex; align-items: center; gap: 0.35rem; background: rgba(15, 23, 42, 0.7); padding: 0.25rem 0.6rem; border-radius: 6px; border: 1px solid var(--border-glass);">
                <span style="font-size: 0.75rem; color: #94a3b8; font-weight: 700;">⚖️ Đánh giá:</span>
                <select id="kpiToolbarEvalFilterSelect" onchange="handleKpiToolbarEvalFilter(this.value)" style="background: transparent; color: ${activeEvalFilter.includes('PASS') ? '#34d399' : (activeEvalFilter.includes('FAIL') ? '#f87171' : '#f8fafc')}; border: none; font-size: 0.75rem; font-weight: 700; outline: none; cursor: pointer;">
                  <option value="ALL" ${activeEvalFilter === 'ALL' ? 'selected' : ''} style="background: #0f172a; color: #fff;">Tất Cả</option>
                  <option value="PROD_PASS" ${activeEvalFilter === 'PROD_PASS' || activeEvalFilter === 'PASS' ? 'selected' : ''} style="background: #0f172a; color: #34d399;">🟢 Productivity Đạt</option>
                  <option value="PROD_FAIL" ${activeEvalFilter === 'PROD_FAIL' || activeEvalFilter === 'FAIL' ? 'selected' : ''} style="background: #0f172a; color: #f87171;">🔴 Productivity Chưa đạt</option>
                  <option value="REM_PASS" ${activeEvalFilter === 'REM_PASS' ? 'selected' : ''} style="background: #0f172a; color: #34d399;">🟢 Remarks Đạt</option>
                  <option value="REM_FAIL" ${activeEvalFilter === 'REM_FAIL' ? 'selected' : ''} style="background: #0f172a; color: #f87171;">🔴 Remarks Chưa đạt</option>
                  <option value="CLIP_PASS" ${activeEvalFilter === 'CLIP_PASS' ? 'selected' : ''} style="background: #0f172a; color: #34d399;">🟢 Clip (all plant) Đạt</option>
                  <option value="CLIP_FAIL" ${activeEvalFilter === 'CLIP_FAIL' ? 'selected' : ''} style="background: #0f172a; color: #f87171;">🔴 Clip (all plant) Chưa đạt</option>
                </select>
              </div>

              <!-- 3. Nút Copy Bảng (cho Sheets/Excel) -->
              <button type="button" class="btn btn-sm btn-outline" onclick="handleCopyKpiMasterTableForSheet()" style="font-size: 0.75rem; font-weight: 700; display: flex; align-items: center; gap: 0.35rem; padding: 0.3rem 0.65rem; color: #38bdf8; border-color: rgba(56, 189, 248, 0.4);" title="Copy bảng dưới dạng dữ liệu dán trực tiếp vào Google Sheets hoặc Excel">
                <span>📋 Copy cho Sheet</span>
              </button>

              <!-- 4. Nút Xuất File Sheet (CSV UTF-8 BOM) -->
              <button type="button" class="btn btn-sm btn-outline" onclick="handleExportKpiMasterTableCsv()" style="font-size: 0.75rem; font-weight: 700; display: flex; align-items: center; gap: 0.35rem; padding: 0.3rem 0.65rem; color: #34d399; border-color: rgba(52, 211, 153, 0.4);" title="Tải xuống tệp dữ liệu bảng cho Google Sheets / Excel">
                <span>📥 Xuất File Sheet</span>
              </button>

              <!-- 4b. Nút Tự Động Đẩy Target Level 5 Xuống Từng Team -->
              ${canEditKpi ? `
              <button type="button" class="btn btn-sm btn-outline" onclick="handleKpiApplyLevel5ToAllTeams()" style="font-size: 0.75rem; font-weight: 800; display: flex; align-items: center; gap: 0.35rem; padding: 0.3rem 0.65rem; color: #fbbf24; border-color: rgba(245, 158, 11, 0.45); background: rgba(245, 158, 11, 0.08);" title="Tự động đẩy Target Level 5 từ Bảng Tổng Hợp KPI xuống cho từng mục và từng Team">
                <span>🎯 Đẩy Target Level 5 Xuống Teams</span>
              </button>

              <!-- 5. Nút Upload Data -->
              <button type="button" class="btn btn-sm btn-primary" onclick="openKpiUploadModal()" style="font-size: 0.75rem; font-weight: 800; display: flex; align-items: center; gap: 0.35rem; padding: 0.3rem 0.75rem; box-shadow: 0 2px 6px rgba(59, 130, 246, 0.4);">
                <span>📤 Upload Data</span>
              </button>
              ` : `
              <span class="badge" style="background: rgba(148, 163, 184, 0.1); color: #94a3b8; border: 1px solid rgba(148, 163, 184, 0.25); font-size: 0.725rem; font-weight: 700; padding: 0.3rem 0.65rem;">
                👁️ Chế độ Viewer (Chỉ xem)
              </span>
              `}

              <!-- 6. Nút Thu gọn / Mở rộng mục Bảng Tổng Hợp Chỉ Số Vận Hành Trọng Yếu -->
              <button type="button" id="btnToggleKpiSecProductivityCollapse" onclick="window.toggleKpiSectionCollapse('mainSummaryCollapsed')" style="padding: 0.3rem 0.68rem; border-radius: 6px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(148, 163, 184, 0.16); color: #e2e8f0; border: 1px solid rgba(148, 163, 184, 0.4); white-space: nowrap;" title="Thu gọn hoặc mở rộng phần Bảng Tổng Hợp Chỉ Số Vận Hành Trọng Yếu">
                ${getKpiCollapseState().mainSummaryCollapsed ? '▼ Mở rộng' : '▲ Thu gọn'}
              </button>

            </div>

          </div>

          <div id="kpiSecProductivityBody" style="${getKpiCollapseState().mainSummaryCollapsed ? 'display: none;' : ''}">
          <!-- ======================================================== -->
          <!-- BẢNG TỔNG HỢP CÁC CHỈ SỐ KPI (THEO ĐÚNG CONCEPT ẢNH SỐ 1) -->
          <!-- ======================================================== -->
          ${buildKpiSummaryTableHtml(allData, stageGroups, clipsActual, sfpdData)}

          <!-- Bảng Master Table 2 Tầng Header (Co gọn về bên trái, mở rộng 5 nhóm chỉ số) -->
          <div style="overflow-x: auto; max-height: 600px; overflow-y: auto;">
            <table class="data-table" id="kpiMasterTableMain" style="width: 100%; border-collapse: collapse; font-size: 0.75rem; text-align: left;">
              <thead style="position: sticky; top: 0; z-index: 3; background: rgba(15, 23, 42, 0.98); backdrop-filter: blur(8px);">
                
                <!-- TẦNG 1: SUPER HEADERS (6 KHỐI CHỈ SỐ) -->
                <tr style="border-bottom: 1px solid var(--border-glass);">
                  <th colspan="3" style="padding: 0.4rem 0.6rem; font-size: 0.725rem; font-weight: 800; color: #cbd5e1; text-transform: uppercase; background: rgba(15, 23, 42, 0.95);">
                    THÔNG TIN ĐƠN VỊ
                  </th>
                  <th colspan="3" style="text-align: center; padding: 0.4rem 0.5rem; font-size: 0.75rem; font-weight: 800; color: #60a5fa; text-transform: uppercase; background: rgba(30, 58, 138, 0.3); border-left: 2px solid rgba(59, 130, 246, 0.4);">
                    Productivity
                  </th>
                  <th colspan="3" style="text-align: center; padding: 0.4rem 0.5rem; font-size: 0.75rem; font-weight: 800; color: #c084fc; text-transform: uppercase; background: rgba(88, 28, 135, 0.3); border-left: 2px solid rgba(168, 85, 247, 0.4);">
                    Inspection remarks, %
                  </th>
                  <th colspan="3" style="text-align: center; padding: 0.4rem 0.5rem; font-size: 0.75rem; font-weight: 800; color: #38bdf8; text-transform: uppercase; background: rgba(14, 116, 144, 0.3); border-left: 2px solid rgba(6, 182, 212, 0.4);">
                    Attendance, %
                  </th>
                  <th colspan="3" style="text-align: center; padding: 0.4rem 0.5rem; font-size: 0.75rem; font-weight: 800; color: #fbbf24; text-transform: uppercase; background: rgba(180, 83, 9, 0.3); border-left: 2px solid rgba(245, 158, 11, 0.4);">
                    Scrap, % All
                  </th>
                  <th colspan="3" style="text-align: center; padding: 0.4rem 0.5rem; font-size: 0.75rem; font-weight: 800; color: #f87171; text-transform: uppercase; background: rgba(190, 18, 60, 0.3); border-left: 2px solid rgba(244, 63, 94, 0.4);">
                    Blocked batches (v1)
                  </th>
                  <th colspan="3" style="text-align: center; padding: 0.4rem 0.5rem; font-size: 0.75rem; font-weight: 800; color: #34d399; text-transform: uppercase; background: rgba(6, 95, 70, 0.3); border-left: 2px solid rgba(16, 185, 129, 0.4);">
                    Clip (all plant)
                  </th>
                </tr>

                <!-- TẦNG 2: COLUMN HEADERS -->
                <tr style="border-bottom: 2px solid var(--border-glass); background: rgba(15, 23, 42, 0.95);">
                  <!-- Đơn vị -->
                  <th style="padding: 0.35rem 0.5rem; color: #94a3b8; font-size: 0.675rem; text-transform: uppercase; width: 75px;">District</th>
                  <th style="padding: 0.35rem 0.5rem; color: #94a3b8; font-size: 0.675rem; text-transform: uppercase; width: 70px;">Stage</th>
                  <th style="padding: 0.35rem 0.6rem; color: #94a3b8; font-size: 0.675rem; text-transform: uppercase; min-width: 175px;">Team</th>
                  
                  <!-- 1. Productivity -->
                  <th style="padding: 0.35rem 0.45rem; color: #fbbf24; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px; border-left: 2px solid rgba(59, 130, 246, 0.4);">Target (%)</th>
                  <th style="padding: 0.35rem 0.45rem; color: #38bdf8; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 85px;">Productivity %</th>
                  <th style="padding: 0.25rem 0.35rem; text-align: center; width: 85px;">
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 0.15rem;">
                      <span style="color: #cbd5e1; font-size: 0.65rem; text-transform: uppercase; font-weight: 700;">Đánh Giá</span>
                      <select id="kpiProdEvalFilterSelect" onchange="handleKpiEvalFilter(this.value, 'prod')" 
                              style="background: rgba(15, 23, 42, 0.95); color: ${(activeEvalFilter === 'PROD_WARN' || activeEvalFilter === 'WARN') ? '#facc15' : ((activeEvalFilter === 'PROD_PASS' || activeEvalFilter === 'PASS') ? '#34d399' : ((activeEvalFilter === 'PROD_FAIL' || activeEvalFilter === 'FAIL') ? '#f87171' : '#cbd5e1'))}; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 4px; font-size: 0.65rem; font-weight: 700; padding: 0.1rem 0.2rem; outline: none; cursor: pointer;"
                              title="Lọc các team Đạt, Cảnh báo (>100%) hoặc Chưa đạt theo Productivity">
                        <option value="ALL" ${activeEvalFilter === 'ALL' ? 'selected' : ''} style="background: #0f172a; color: #fff;">Tất cả ▾</option>
                        <option value="PASS" ${(activeEvalFilter === 'PROD_PASS' || activeEvalFilter === 'PASS') ? 'selected' : ''} style="background: #0f172a; color: #34d399;">🟢 Đạt</option>
                        <option value="WARN" ${(activeEvalFilter === 'PROD_WARN' || activeEvalFilter === 'WARN') ? 'selected' : ''} style="background: #0f172a; color: #facc15;">⚠️ > 100%</option>
                        <option value="FAIL" ${(activeEvalFilter === 'PROD_FAIL' || activeEvalFilter === 'FAIL') ? 'selected' : ''} style="background: #0f172a; color: #f87171;">🔴 Chưa đạt</option>
                      </select>
                    </div>
                  </th>

                  <!-- 2. Inspection remarks, % -->
                  <th style="padding: 0.35rem 0.45rem; color: #fbbf24; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px; border-left: 2px solid rgba(168, 85, 247, 0.4);">Target (%)</th>
                  <th style="padding: 0.35rem 0.45rem; color: #c084fc; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px;">Result Ave</th>
                  <th style="padding: 0.25rem 0.35rem; text-align: center; width: 85px;">
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 0.15rem;">
                      <span style="color: #cbd5e1; font-size: 0.65rem; text-transform: uppercase; font-weight: 700;">Đánh Giá</span>
                      <select id="kpiRemEvalFilterSelect" onchange="handleKpiEvalFilter(this.value, 'rem')" 
                              style="background: rgba(15, 23, 42, 0.95); color: ${activeEvalFilter === 'REM_PASS' ? '#34d399' : (activeEvalFilter === 'REM_FAIL' ? '#f87171' : '#cbd5e1')}; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 4px; font-size: 0.65rem; font-weight: 700; padding: 0.1rem 0.2rem; outline: none; cursor: pointer;"
                              title="Lọc các team Đạt hoặc Chưa đạt theo Inspection Remarks">
                        <option value="ALL" ${activeEvalFilter === 'ALL' ? 'selected' : ''} style="background: #0f172a; color: #fff;">Tất cả ▾</option>
                        <option value="PASS" ${activeEvalFilter === 'REM_PASS' ? 'selected' : ''} style="background: #0f172a; color: #34d399;">🟢 Đạt</option>
                        <option value="FAIL" ${activeEvalFilter === 'REM_FAIL' ? 'selected' : ''} style="background: #0f172a; color: #f87171;">🔴 Chưa đạt</option>
                      </select>
                    </div>
                  </th>

                  <!-- 3. Attendance, % (MỚI) -->
                  <th style="padding: 0.35rem 0.45rem; color: #fbbf24; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px; border-left: 2px solid rgba(6, 182, 212, 0.4);">Target (%)</th>
                  <th style="padding: 0.35rem 0.45rem; color: #38bdf8; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px;">Result Ave</th>
                  <th style="padding: 0.35rem 0.45rem; color: #cbd5e1; font-size: 0.675rem; text-transform: uppercase; text-align: center; width: 70px;">Đánh Giá</th>

                  <!-- 4. Scrap, % All -->
                  <th style="padding: 0.35rem 0.45rem; color: #fbbf24; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px; border-left: 2px solid rgba(245, 158, 11, 0.4);">Target (%)</th>
                  <th style="padding: 0.35rem 0.45rem; color: #fbbf24; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px;">Result Ave</th>
                  <th style="padding: 0.35rem 0.45rem; color: #cbd5e1; font-size: 0.675rem; text-transform: uppercase; text-align: center; width: 70px;">Đánh Giá</th>

                  <!-- 5. Blocked batches (v1) -->
                  <th style="padding: 0.35rem 0.45rem; color: #fbbf24; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px; border-left: 2px solid rgba(244, 63, 94, 0.4);">Target (%)</th>
                  <th style="padding: 0.35rem 0.45rem; color: #f87171; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px;">Result Ave</th>
                  <th style="padding: 0.35rem 0.45rem; color: #cbd5e1; font-size: 0.675rem; text-transform: uppercase; text-align: center; width: 70px;">Đánh Giá</th>

                  <!-- 6. Clip (all plant) -->
                  <th style="padding: 0.35rem 0.45rem; color: #fbbf24; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px; border-left: 2px solid rgba(16, 185, 129, 0.4);">Target (%)</th>
                  <th style="padding: 0.35rem 0.45rem; color: #34d399; font-size: 0.675rem; text-transform: uppercase; text-align: right; width: 75px;" title="Actual: Kết quả thực tế lấy trực tiếp từ Tab Tra Cứu Clips All">Actual</th>
                  <th style="padding: 0.25rem 0.35rem; text-align: center; width: 85px;">
                    <div style="display: flex; flex-direction: column; align-items: center; gap: 0.15rem;">
                      <span style="color: #cbd5e1; font-size: 0.65rem; text-transform: uppercase; font-weight: 700;">Đánh Giá</span>
                      <select id="kpiClipEvalFilterSelect" onchange="handleKpiEvalFilter(this.value, 'clip')" 
                              style="background: rgba(15, 23, 42, 0.95); color: ${activeEvalFilter === 'CLIP_PASS' ? '#34d399' : (activeEvalFilter === 'CLIP_FAIL' ? '#f87171' : '#cbd5e1')}; border: 1px solid rgba(255, 255, 255, 0.25); border-radius: 4px; font-size: 0.65rem; font-weight: 700; padding: 0.1rem 0.2rem; outline: none; cursor: pointer;"
                              title="Lọc Đạt hoặc Chưa đạt theo Clip (all plant)">
                        <option value="ALL" ${activeEvalFilter === 'ALL' ? 'selected' : ''} style="background: #0f172a; color: #fff;">Tất cả ▾</option>
                        <option value="PASS" ${activeEvalFilter === 'CLIP_PASS' ? 'selected' : ''} style="background: #0f172a; color: #34d399;">🟢 Đạt</option>
                        <option value="FAIL" ${activeEvalFilter === 'CLIP_FAIL' ? 'selected' : ''} style="background: #0f172a; color: #f87171;">🔴 Chưa đạt</option>
                      </select>
                    </div>
                  </th>
                </tr>

              </thead>
              <tbody>

                <!-- ======================================================== -->
                <!-- DÒNG ĐẦU TIÊN: SFPD | SFPD | ALL (NỀN XANH LÁ NHƯ ẢNH 2)  -->
                <!-- ======================================================== -->
                ${showSfpdRow ? `
                  <tr style="background: rgba(34, 197, 94, 0.28); border-bottom: 2px solid #22c55e; font-weight: 800;" 
                      data-is-sfpd="true"
                      data-prod-val="${sfpdData.prodVal}"
                      data-rem-val="${sfpdData.remVal}"
                      data-att-val="${sfpdData.attVal !== null ? sfpdData.attVal : ''}"
                      data-att-target="${sfpdData.attTargetNum !== null ? sfpdData.attTargetNum : ''}"
                      data-scrap-val="${sfpdData.scrapVal !== null ? sfpdData.scrapVal : ''}"
                      data-scrap-target="${sfpdData.scrapTargetNum !== null ? sfpdData.scrapTargetNum : ''}"
                      data-blocked-val="${sfpdData.blockedVal !== null ? sfpdData.blockedVal : ''}"
                      data-blocked-target="${sfpdData.blockedTargetNum !== null ? sfpdData.blockedTargetNum : ''}"
                      data-clip-val="${sfpdData.clipVal}">
                    
                    <!-- District -->
                    <td style="padding: 0.35rem 0.5rem; font-weight: 800; color: #ffffff; white-space: nowrap;">SFPD</td>
                    
                    <!-- Stage -->
                    <td style="padding: 0.35rem 0.5rem; font-weight: 800; color: #ffffff; white-space: nowrap;">SFPD</td>
                    
                    <!-- Team -->
                    <td style="padding: 0.35rem 0.6rem; font-weight: 800; color: #ffffff;">ALL</td>

                    <!-- 1. Productivity -->
                    <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(34, 197, 94, 0.6);">
                      <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                        <input type="number" step="0.1" value="${sfpdData.prodTarget}" class="font-mono"
                               ${kpiDisAttr}
                               oninput="handleKpiUniversalTargetChange(this, 'prod', 'SFPD', 'SFPD', 'ALL')"
                               style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                      </div>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: right; font-weight: 800; font-size: 0.75rem; white-space: nowrap;" class="font-mono">
                      <span style="color: #ffffff;">${sfpdData.prodResult}</span>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                      ${sfpdData.prodVal > 100 ?
                        `<span class="badge badge-amber kpi-eval-badge-prod" style="background: rgba(234, 179, 8, 0.22); color: #facc15; border: 1px solid rgba(234, 179, 8, 0.5); font-weight: 800;" title="Năng suất SFPD vượt 100% (${sfpdData.prodVal}%) - Cảnh báo kiểm tra">⚠️ > 100%</span>` :
                        (sfpdProdPass ?
                          `<span class="badge badge-green kpi-eval-badge-prod">🟢 Đạt</span>` :
                          `<span class="badge badge-red kpi-eval-badge-prod">🔴 Chưa đạt</span>`)
                      }
                    </td>

                    <!-- 2. Inspection remarks, % -->
                    <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(34, 197, 94, 0.6);">
                      <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                        <input type="number" step="0.1" value="${sfpdData.remTarget}" class="font-mono"
                               ${kpiDisAttr}
                               oninput="handleKpiUniversalTargetChange(this, 'rem', 'SFPD', 'SFPD', 'ALL')"
                               style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                      </div>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: right; font-weight: 800; font-size: 0.75rem; white-space: nowrap;" class="font-mono">
                      <span style="color: #ffffff;">${sfpdData.remResult}</span>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                      ${sfpdRemPass ?
                        `<span class="badge badge-green kpi-eval-badge-rem">🟢 Đạt</span>` :
                        `<span class="badge badge-red kpi-eval-badge-rem">🔴 Chưa đạt</span>`
                      }
                    </td>

                    <!-- 3. Attendance, % (MỚI - Tự input Result sau) -->
                    <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(34, 197, 94, 0.6);">
                      <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                        <input type="number" step="0.1" value="${sfpdData.attTarget}" class="font-mono kpi-target-input-att"
                               ${kpiDisAttr}
                               oninput="handleKpiUniversalTargetChange(this, 'att', 'SFPD', 'SFPD', 'ALL')"
                               style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                      </div>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap;">
                      <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                        <input type="number" step="any" value="${sfpdData.attResultInput}" class="font-mono kpi-result-input-att" placeholder="-"
                               ${kpiDisAttr}
                               oninput="handleKpiUniversalResultChange(this, 'att', 'SFPD', 'SFPD', 'ALL')"
                               title="Nhập kết quả Attendance (%) thực tế cho toàn nhà máy"
                               style="width: 50px; padding: 0.15rem 0.25rem; font-size: 0.725rem; font-weight: 800; color: ${sfpdAttPass === true ? '#34d399' : (sfpdAttPass === false ? '#f87171' : '#ffffff')}; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(6, 182, 212, 0.45); border-radius: 3px; text-align: right; outline: none;">
                      </div>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                      ${sfpdAttPass === true ?
                        `<span class="badge badge-green kpi-eval-badge-att">🟢 Đạt</span>` :
                        (sfpdAttPass === false ?
                          `<span class="badge badge-red kpi-eval-badge-att">🔴 Chưa đạt</span>` :
                          `<span class="kpi-eval-badge-att" style="color: var(--text-muted); font-size: 0.675rem;">-</span>`)
                      }
                    </td>

                    <!-- 4. Scrap, % All (Tự động lấy Target Level 5 = 0.0387%) -->
                    <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(34, 197, 94, 0.6);">
                      <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                        <input type="number" step="any" value="${sfpdData.scrapTarget}" class="font-mono kpi-target-input-scrap" placeholder="-"
                               ${kpiDisAttr}
                               oninput="handleKpiUniversalTargetChange(this, 'scrap', 'SFPD', 'SFPD', 'ALL')"
                               style="width: 48px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                      </div>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap;">
                      <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                        <input type="number" step="any" value="${sfpdData.scrapResultInput}" class="font-mono kpi-result-input-scrap" placeholder="-"
                               ${kpiDisAttr}
                               oninput="handleKpiUniversalResultChange(this, 'scrap', 'SFPD', 'SFPD', 'ALL')"
                               title="Nhập kết quả Scrap (%) thực tế"
                               style="width: 54px; padding: 0.15rem 0.25rem; font-size: 0.725rem; font-weight: 800; color: ${sfpdScrapPass === true ? '#34d399' : (sfpdScrapPass === false ? '#f87171' : '#ffffff')}; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.45); border-radius: 3px; text-align: right; outline: none;">
                      </div>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                      ${sfpdScrapPass === true ?
                        `<span class="badge badge-green kpi-eval-badge-scrap">🟢 Đạt</span>` :
                        (sfpdScrapPass === false ?
                          `<span class="badge badge-red kpi-eval-badge-scrap">🔴 Chưa đạt</span>` :
                          `<span class="kpi-eval-badge-scrap" style="color: var(--text-muted); font-size: 0.675rem;">-</span>`)
                      }
                    </td>

                    <!-- 5. Blocked batches (v1) (Tự động lấy Target Level 5 = 0 pcs) -->
                    <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(34, 197, 94, 0.6);">
                      <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                        <input type="number" step="1" value="${sfpdData.blockedTarget}" class="font-mono kpi-target-input-blocked" placeholder="-"
                               ${kpiDisAttr}
                               oninput="handleKpiUniversalTargetChange(this, 'blocked', 'SFPD', 'SFPD', 'ALL')"
                               style="width: 48px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                      </div>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap;">
                      <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                        <input type="number" step="any" value="${sfpdData.blockedResultInput}" class="font-mono kpi-result-input-blocked" placeholder="-"
                               ${kpiDisAttr}
                               oninput="handleKpiUniversalResultChange(this, 'blocked', 'SFPD', 'SFPD', 'ALL')"
                               title="Nhập kết quả Blocked batches thực tế"
                               style="width: 54px; padding: 0.15rem 0.25rem; font-size: 0.725rem; font-weight: 800; color: ${sfpdBlockedPass === true ? '#34d399' : (sfpdBlockedPass === false ? '#f87171' : '#ffffff')}; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(244, 63, 94, 0.45); border-radius: 3px; text-align: right; outline: none;">
                      </div>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                      ${sfpdBlockedPass === true ?
                        `<span class="badge badge-green kpi-eval-badge-blocked">🟢 Đạt</span>` :
                        (sfpdBlockedPass === false ?
                          `<span class="badge badge-red kpi-eval-badge-blocked">🔴 Chưa đạt</span>` :
                          `<span class="kpi-eval-badge-blocked" style="color: var(--text-muted); font-size: 0.675rem;">-</span>`)
                      }
                    </td>

                    <!-- 6. Clip (all plant) -->
                    <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(34, 197, 94, 0.6);">
                      <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                        <input type="number" step="0.1" value="${sfpdData.clipTarget}" class="font-mono"
                               ${kpiDisAttr}
                               oninput="handleKpiUniversalTargetChange(this, 'clip', 'SFPD', 'SFPD', 'ALL')"
                               style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                      </div>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: right; font-weight: 800; font-size: 0.75rem; white-space: nowrap;" class="font-mono">
                      <span style="color: ${sfpdData.clipVal >= sfpdData.clipTarget ? '#34d399' : '#f87171'};" 
                            title="Lấy trực tiếp từ Tab Tra Cứu Clips All: Total Done ${sfpdData.clipQtyDone}/${sfpdData.clipQtyAll} mã device (${sfpdData.clipResult})">
                        ${sfpdData.clipResult}
                      </span>
                    </td>
                    <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                      ${sfpdData.clipVal >= sfpdData.clipTarget ? 
                        `<span class="badge badge-green kpi-eval-badge-clip">🟢 Đạt</span>` : 
                        `<span class="badge badge-red kpi-eval-badge-clip" style="background: rgba(239, 68, 68, 0.2); color: #f87171; border: 1px solid rgba(239, 68, 68, 0.4);">🔴 Chưa đạt</span>`
                      }
                    </td>

                  </tr>
                ` : ''}

                <!-- ======================================================== -->
                <!-- CÁC DÒNG CỦA TỪNG STAGE & TEAM + HÀNG AVE                 -->
                <!-- ======================================================== -->
                ${stageGroups.length === 0 ? `
                  <tr>
                    <td colspan="21" style="padding: 2rem; text-align: center; color: var(--text-muted); font-size: 0.85rem; font-style: italic;">
                      Không có Team nào phù hợp với bộ lọc hiện tại.
                    </td>
                  </tr>
                ` : stageGroups.map(group => {
                  // 1. Tính toán Ave cho Productivity
                  const validProdList = group.teams
                    .map(it => parsePercentVal(it.result))
                    .filter(v => v !== null);

                  let aveProdNum = null;
                  let aveProdStr = '-';
                  if (validProdList.length > 0) {
                    const sum = validProdList.reduce((a, b) => a + b, 0);
                    aveProdNum = Math.round((sum / validProdList.length) * 100) / 100;
                    aveProdStr = aveProdNum.toFixed(2).replace('.', ',') + '%';
                  }

                  // 2. Tính toán Ave cho Remarks
                  const validRemList = group.teams
                    .map(it => parsePercentVal(getRemarksResultForTeam(it.team)))
                    .filter(v => v !== null);

                  let aveRemNum = null;
                  let aveRemStr = '-';
                  if (validRemList.length > 0) {
                    const sum = validRemList.reduce((a, b) => a + b, 0);
                    aveRemNum = Math.round((sum / validRemList.length) * 100) / 100;
                    aveRemStr = aveRemNum.toFixed(2).replace('.', ',') + '%';
                  }

                  // 3. Tính toán Ave cho Attendance (MỚI)
                  const aveAttTarget = getMetricTarget('att', group.district, group.stage, 'Ave', 95);
                  const validAttList = group.teams
                    .map(it => parseNumericInput(getMetricResultInput('att', it.district, it.stage, it.team, '')))
                    .filter(v => v !== null);
                  const autoAveAtt = validAttList.length > 0
                    ? Math.round((validAttList.reduce((a, b) => a + b, 0) / validAttList.length) * 100) / 100
                    : '';
                  const aveAttResultManual = getMetricResultInput('att', group.district, group.stage, 'Ave', '');
                  const aveAttResultInput = String(aveAttResultManual).trim() !== '' ? aveAttResultManual : (autoAveAtt !== '' ? String(autoAveAtt) : '');
                  const aveAttTargetNum = parseNumericInput(aveAttTarget);
                  const aveAttResultNum = parseNumericInput(aveAttResultInput);
                  const aveAttPass = (aveAttTargetNum !== null && aveAttResultNum !== null) ? (aveAttResultNum >= aveAttTargetNum) : null;

                  // Targets cho hàng Ave (Tự động lấy Level 5)
                  const aveProdTarget = getMetricTarget('prod', group.district, group.stage, 'Ave', 95);
                  const aveRemTarget = getMetricTarget('rem', group.district, group.stage, 'Ave', 98);
                  const aveScrapTarget = getMetricTarget('scrap', group.district, group.stage, 'Ave', 0.0387);
                  const aveBlockedTarget = getMetricTarget('blocked', group.district, group.stage, 'Ave', 0);
                  const aveClipTarget = getMetricTarget('clip', group.district, group.stage, 'Ave', 95);

                  // Giá trị nhập tay hoặc tự trung bình từ các team cho Scrap & Blocked ở hàng Ave
                  const validScrapList = group.teams
                    .map(it => parseNumericInput(getMetricResultInput('scrap', it.district, it.stage, it.team, '')))
                    .filter(v => v !== null);
                  const autoAveScrap = validScrapList.length > 0
                    ? Math.round((validScrapList.reduce((a, b) => a + b, 0) / validScrapList.length) * 100) / 100
                    : '';
                  const aveScrapResultManual = getMetricResultInput('scrap', group.district, group.stage, 'Ave', '');
                  const aveScrapResultInput = String(aveScrapResultManual).trim() !== '' ? aveScrapResultManual : (autoAveScrap !== '' ? String(autoAveScrap) : '');
                  const aveScrapTargetNum = parseNumericInput(aveScrapTarget);
                  const aveScrapResultNum = parseNumericInput(aveScrapResultInput);
                  const aveScrapPass = (aveScrapTargetNum !== null && aveScrapResultNum !== null) ? (aveScrapResultNum <= aveScrapTargetNum) : null;

                  const validBlockedList = group.teams
                    .map(it => parseNumericInput(getMetricResultInput('blocked', it.district, it.stage, it.team, '')))
                    .filter(v => v !== null);
                  const autoAveBlocked = validBlockedList.length > 0
                    ? Math.round((validBlockedList.reduce((a, b) => a + b, 0) / validBlockedList.length) * 100) / 100
                    : '';
                  const aveBlockedResultManual = getMetricResultInput('blocked', group.district, group.stage, 'Ave', '');
                  const aveBlockedResultInput = String(aveBlockedResultManual).trim() !== '' ? aveBlockedResultManual : (autoAveBlocked !== '' ? String(autoAveBlocked) : '');
                  const aveBlockedTargetNum = parseNumericInput(aveBlockedTarget);
                  const aveBlockedResultNum = parseNumericInput(aveBlockedResultInput);
                  const aveBlockedPass = (aveBlockedTargetNum !== null && aveBlockedResultNum !== null) ? (aveBlockedResultNum <= aveBlockedTargetNum) : null;

                  // Đánh giá hàng Ave Productivity & Remarks
                  let aveProdBadge = `<span style="color: var(--text-muted); font-size: 0.675rem;">-</span>`;
                  if (aveProdNum !== null) {
                    if (aveProdNum > 100) {
                      aveProdBadge = `<span class="badge badge-amber kpi-eval-badge-prod" style="background: rgba(234, 179, 8, 0.22); color: #facc15; border: 1px solid rgba(234, 179, 8, 0.5); font-weight: 800;" title="Năng suất trung bình vượt 100% (${aveProdNum}%) - Cảnh báo kiểm tra">⚠️ > 100%</span>`;
                    } else if (aveProdNum >= aveProdTarget) {
                      aveProdBadge = `<span class="badge badge-green kpi-eval-badge-prod">🟢 Đạt</span>`;
                    } else {
                      aveProdBadge = `<span class="badge badge-red kpi-eval-badge-prod">🔴 Chưa đạt</span>`;
                    }
                  }

                  let aveRemBadge = `<span style="color: var(--text-muted); font-size: 0.675rem;">-</span>`;
                  if (aveRemNum !== null) {
                    aveRemBadge = (aveRemNum >= aveRemTarget) ? 
                      `<span class="badge badge-green kpi-eval-badge-rem">🟢 Đạt</span>` : 
                      `<span class="badge badge-red kpi-eval-badge-rem">🔴 Chưa đạt</span>`;
                  }

                  // Render các hàng của Team thuộc Stage
                  const teamRowsHtml = group.teams.map((item, idx) => {
                    const prodTarget = getMetricTarget('prod', item.district, item.stage, item.team, 95);
                    const prodNum = parsePercentVal(item.result);
                    const hasProd = prodNum !== null;

                    let prodBadge = `<span style="color: var(--text-muted); font-size: 0.675rem;">-</span>`;
                    if (hasProd) {
                      if (prodNum > 100) {
                        prodBadge = `<span class="badge badge-amber kpi-eval-badge-prod" style="background: rgba(234, 179, 8, 0.22); color: #facc15; border: 1px solid rgba(234, 179, 8, 0.5); font-weight: 800;" title="Năng suất line vượt 100% (${prodNum}%) - Cảnh báo kiểm tra">⚠️ > 100%</span>`;
                      } else if (prodNum >= prodTarget) {
                        prodBadge = `<span class="badge badge-green kpi-eval-badge-prod">🟢 Đạt</span>`;
                      } else {
                        prodBadge = `<span class="badge badge-red kpi-eval-badge-prod">🔴 Chưa đạt</span>`;
                      }
                    }

                    // Remarks
                    const remStr = getRemarksResultForTeam(item.team);
                    const remNum = parsePercentVal(remStr);
                    const hasRem = remNum !== null;
                    const remTarget = getMetricTarget('rem', item.district, item.stage, item.team, 98);

                    let remBadge = `<span style="color: var(--text-muted); font-size: 0.675rem;">-</span>`;
                    if (hasRem) {
                      remBadge = (remNum >= remTarget) ? 
                        `<span class="badge badge-green kpi-eval-badge-rem">🟢 Đạt</span>` : 
                        `<span class="badge badge-red kpi-eval-badge-rem">🔴 Chưa đạt</span>`;
                    }

                    // Attendance (MỚI - Tự input data sau)
                    const attTarget = getMetricTarget('att', item.district, item.stage, item.team, 95);
                    const attResultInput = getMetricResultInput('att', item.district, item.stage, item.team, '');
                    const attTargetNum = parseNumericInput(attTarget);
                    const attResultNum = parseNumericInput(attResultInput);
                    const attPass = (attTargetNum !== null && attResultNum !== null) ? (attResultNum >= attTargetNum) : null;

                    // Scrap, Blocked, Clip (Tự động lấy Target Level 5)
                    const scrapTarget = getMetricTarget('scrap', item.district, item.stage, item.team, 0.0387);
                    const scrapResultInput = getMetricResultInput('scrap', item.district, item.stage, item.team, '');
                    const scrapTargetNum = parseNumericInput(scrapTarget);
                    const scrapResultNum = parseNumericInput(scrapResultInput);
                    const scrapPass = (scrapTargetNum !== null && scrapResultNum !== null) ? (scrapResultNum <= scrapTargetNum) : null;

                    const blockedTarget = getMetricTarget('blocked', item.district, item.stage, item.team, 0);
                    const blockedResultInput = getMetricResultInput('blocked', item.district, item.stage, item.team, '');
                    const blockedTargetNum = parseNumericInput(blockedTarget);
                    const blockedResultNum = parseNumericInput(blockedResultInput);
                    const blockedPass = (blockedTargetNum !== null && blockedResultNum !== null) ? (blockedResultNum <= blockedTargetNum) : null;

                    const clipTarget = getMetricTarget('clip', item.district, item.stage, item.team, 95);

                    const rowBg = idx % 2 === 0 ? 'background: rgba(255, 255, 255, 0.015);' : '';
                    const teamColor = item.team.toUpperCase().includes('WORKCELL A') ? '#60a5fa' : '#c084fc';

                    return `
                      <tr style="border-bottom: 1px solid var(--border-glass); ${rowBg}" 
                          data-is-team="true"
                          data-stage-group="${group.stage}"
                          data-district="${item.district}"
                          data-prod-val="${prodNum !== null ? prodNum : ''}"
                          data-rem-val="${remNum !== null ? remNum : ''}"
                          data-att-val="${attResultNum !== null ? attResultNum : ''}"
                          data-att-target="${attTargetNum !== null ? attTargetNum : ''}"
                          data-scrap-val="${scrapResultNum !== null ? scrapResultNum : ''}"
                          data-scrap-target="${scrapTargetNum !== null ? scrapTargetNum : ''}"
                          data-blocked-val="${blockedResultNum !== null ? blockedResultNum : ''}"
                          data-blocked-target="${blockedTargetNum !== null ? blockedTargetNum : ''}">
                        
                        <!-- District -->
                        <td style="padding: 0.35rem 0.5rem; font-weight: 600; color: #cbd5e1; white-space: nowrap;">
                          ${item.district || '-'}
                        </td>

                        <!-- Stage -->
                        <td style="padding: 0.35rem 0.5rem; white-space: nowrap;">
                          <span style="color: ${item.stage === 'Focus' ? '#38bdf8' : (item.stage === 'HardTest' ? '#fbbf24' : '#34d399')}; font-weight: 700;">
                            ${item.stage || '-'}
                          </span>
                        </td>

                        <!-- Team -->
                        <td style="padding: 0.35rem 0.6rem; font-weight: 600; color: ${teamColor}; white-space: nowrap;">
                          ${item.team}
                        </td>

                        <!-- 1. Productivity -->
                        <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(59, 130, 246, 0.25);">
                          <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                            <input type="number" step="0.1" value="${prodTarget}" class="font-mono"
                                   ${kpiDisAttr}
                                   oninput="handleKpiUniversalTargetChange(this, 'prod', '${item.district}', '${item.stage}', '${item.team}')"
                                   style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 3px; text-align: right; outline: none;">
                          </div>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: right; font-weight: 800; font-size: 0.75rem; white-space: nowrap;" class="font-mono">
                          <span style="color: ${hasProd ? (prodNum >= prodTarget ? '#34d399' : '#f87171') : 'var(--text-muted)'};">
                            ${item.result || '-'}
                          </span>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                          ${prodBadge}
                        </td>

                        <!-- 2. Inspection remarks, % -->
                        <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(168, 85, 247, 0.25);">
                          <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                            <input type="number" step="0.1" value="${remTarget}" class="font-mono"
                                   ${kpiDisAttr}
                                   oninput="handleKpiUniversalTargetChange(this, 'rem', '${item.district}', '${item.stage}', '${item.team}')"
                                   style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 3px; text-align: right; outline: none;">
                          </div>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: right; font-weight: 800; font-size: 0.75rem; white-space: nowrap;" class="font-mono">
                          <span style="color: ${hasRem ? (remNum >= remTarget ? '#34d399' : '#f87171') : 'var(--text-muted)'};">
                            ${remStr || '-'}
                          </span>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                          ${remBadge}
                        </td>

                        <!-- 3. Attendance, % (MỚI - Tự input Result sau) -->
                        <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(6, 182, 212, 0.25);">
                          <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                            <input type="number" step="0.1" value="${attTarget}" class="font-mono kpi-target-input-att"
                                   ${kpiDisAttr}
                                   oninput="handleKpiUniversalTargetChange(this, 'att', '${item.district}', '${item.stage}', '${item.team}')"
                                   style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 3px; text-align: right; outline: none;">
                          </div>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap;">
                          <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                            <input type="number" step="any" value="${attResultInput}" class="font-mono kpi-result-input-att" placeholder="-"
                                   ${kpiDisAttr}
                                   oninput="handleKpiUniversalResultChange(this, 'att', '${item.district}', '${item.stage}', '${item.team}')"
                                   title="Nhập kết quả Attendance (%) cho ${item.team}"
                                   style="width: 50px; padding: 0.15rem 0.25rem; font-size: 0.725rem; font-weight: 800; color: ${attPass === true ? '#34d399' : (attPass === false ? '#f87171' : '#f8fafc')}; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(6, 182, 212, 0.35); border-radius: 3px; text-align: right; outline: none;">
                          </div>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                          ${attPass === true ?
                            `<span class="badge badge-green kpi-eval-badge-att">🟢 Đạt</span>` :
                            (attPass === false ?
                              `<span class="badge badge-red kpi-eval-badge-att">🔴 Chưa đạt</span>` :
                              `<span class="kpi-eval-badge-att" style="color: var(--text-muted); font-size: 0.675rem;">-</span>`)
                          }
                        </td>

                        <!-- 4. Scrap, % All (Tự động lấy Target Level 5 = 0.0387%) -->
                        <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(245, 158, 11, 0.25);">
                          <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                            <input type="number" step="any" value="${scrapTarget}" class="font-mono kpi-target-input-scrap" placeholder="-"
                                   ${kpiDisAttr}
                                   oninput="handleKpiUniversalTargetChange(this, 'scrap', '${item.district}', '${item.stage}', '${item.team}')"
                                   style="width: 48px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 3px; text-align: right; outline: none;">
                          </div>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap;">
                          <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                            <input type="number" step="any" value="${scrapResultInput}" class="font-mono kpi-result-input-scrap" placeholder="-"
                                   ${kpiDisAttr}
                                   oninput="handleKpiUniversalResultChange(this, 'scrap', '${item.district}', '${item.stage}', '${item.team}')"
                                   title="Nhập kết quả Scrap (%) cho ${item.team}"
                                   style="width: 54px; padding: 0.15rem 0.25rem; font-size: 0.725rem; font-weight: 800; color: ${scrapPass === true ? '#34d399' : (scrapPass === false ? '#f87171' : '#f8fafc')}; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 3px; text-align: right; outline: none;">
                          </div>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                          ${scrapPass === true ?
                            `<span class="badge badge-green kpi-eval-badge-scrap">🟢 Đạt</span>` :
                            (scrapPass === false ?
                              `<span class="badge badge-red kpi-eval-badge-scrap">🔴 Chưa đạt</span>` :
                              `<span class="kpi-eval-badge-scrap" style="color: var(--text-muted); font-size: 0.675rem;">-</span>`)
                          }
                        </td>

                        <!-- 5. Blocked batches (v1) (Tự động lấy Target Level 5 = 0 pcs) -->
                        <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(244, 63, 94, 0.25);">
                          <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                            <input type="number" step="1" value="${blockedTarget}" class="font-mono kpi-target-input-blocked" placeholder="-"
                                   ${kpiDisAttr}
                                   oninput="handleKpiUniversalTargetChange(this, 'blocked', '${item.district}', '${item.stage}', '${item.team}')"
                                   style="width: 48px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 3px; text-align: right; outline: none;">
                          </div>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap;">
                          <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                            <input type="number" step="any" value="${blockedResultInput}" class="font-mono kpi-result-input-blocked" placeholder="-"
                                   ${kpiDisAttr}
                                   oninput="handleKpiUniversalResultChange(this, 'blocked', '${item.district}', '${item.stage}', '${item.team}')"
                                   title="Nhập kết quả Blocked batches cho ${item.team}"
                                   style="width: 54px; padding: 0.15rem 0.25rem; font-size: 0.725rem; font-weight: 800; color: ${blockedPass === true ? '#34d399' : (blockedPass === false ? '#f87171' : '#f8fafc')}; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(244, 63, 94, 0.35); border-radius: 3px; text-align: right; outline: none;">
                          </div>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                          ${blockedPass === true ?
                            `<span class="badge badge-green kpi-eval-badge-blocked">🟢 Đạt</span>` :
                            (blockedPass === false ?
                              `<span class="badge badge-red kpi-eval-badge-blocked">🔴 Chưa đạt</span>` :
                              `<span class="kpi-eval-badge-blocked" style="color: var(--text-muted); font-size: 0.675rem;">-</span>`)
                          }
                        </td>

                        <!-- 6. Clip (all plant) -->
                        <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(16, 185, 129, 0.25);">
                          <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                            <input type="number" step="0.1" value="${clipTarget}" class="font-mono" placeholder="-"
                                   ${kpiDisAttr}
                                   oninput="handleKpiUniversalTargetChange(this, 'clip', '${item.district}', '${item.stage}', '${item.team}')"
                                   style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.7); border: 1px solid rgba(245, 158, 11, 0.35); border-radius: 3px; text-align: right; outline: none;">
                          </div>
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: right; font-weight: 600; font-size: 0.75rem; color: var(--text-muted); white-space: nowrap;" class="font-mono">
                          -
                        </td>
                        <td style="padding: 0.35rem 0.45rem; text-align: center; color: var(--text-muted); font-size: 0.675rem; white-space: nowrap;">
                          -
                        </td>

                      </tr>
                    `;
                  }).join('');

                  // Render hàng Ave (Màu vàng nổi bật như ảnh số 2)
                  const aveRowHtml = `
                    <tr style="border-top: 1px solid rgba(234, 179, 8, 0.6); border-bottom: 2px solid rgba(234, 179, 8, 0.6); background: rgba(234, 179, 8, 0.18); font-weight: 800;" 
                        data-is-ave="true" 
                        data-stage-group="${group.stage}"
                        data-district="${group.district}"
                        data-prod-val="${aveProdNum !== null ? aveProdNum : ''}"
                        data-rem-val="${aveRemNum !== null ? aveRemNum : ''}"
                        data-att-val="${aveAttResultNum !== null ? aveAttResultNum : ''}"
                        data-att-target="${aveAttTargetNum !== null ? aveAttTargetNum : ''}"
                        data-scrap-val="${aveScrapResultNum !== null ? aveScrapResultNum : ''}"
                        data-scrap-target="${aveScrapTargetNum !== null ? aveScrapTargetNum : ''}"
                        data-blocked-val="${aveBlockedResultNum !== null ? aveBlockedResultNum : ''}"
                        data-blocked-target="${aveBlockedTargetNum !== null ? aveBlockedTargetNum : ''}">
                      
                      <!-- District -->
                      <td style="padding: 0.35rem 0.5rem; font-weight: 800; color: #fef08a; white-space: nowrap;">
                        ${group.district}
                      </td>

                      <!-- Stage -->
                      <td style="padding: 0.35rem 0.5rem; font-weight: 800; color: #fef08a; white-space: nowrap;">
                        ${group.stage}
                      </td>

                      <!-- Team: Ave -->
                      <td style="padding: 0.35rem 0.6rem; font-weight: 800; color: #fef08a;">
                        Ave
                      </td>

                      <!-- 1. Productivity Ave -->
                      <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(234, 179, 8, 0.5);">
                        <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                          <input type="number" step="0.1" value="${aveProdTarget}" class="font-mono"
                                 ${kpiDisAttr}
                                 oninput="handleKpiUniversalTargetChange(this, 'prod', '${group.district}', '${group.stage}', 'Ave')"
                                 style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                        </div>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: right; font-weight: 800; font-size: 0.75rem; white-space: nowrap;" class="font-mono">
                        <span style="color: ${aveProdNum !== null ? (aveProdNum >= aveProdTarget ? '#34d399' : '#f87171') : 'var(--text-muted)'};">
                          ${aveProdStr}
                        </span>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                        ${aveProdBadge}
                      </td>

                      <!-- 2. Remarks Ave -->
                      <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(234, 179, 8, 0.5);">
                        <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                          <input type="number" step="0.1" value="${aveRemTarget}" class="font-mono"
                                 ${kpiDisAttr}
                                 oninput="handleKpiUniversalTargetChange(this, 'rem', '${group.district}', '${group.stage}', 'Ave')"
                                 style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                        </div>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: right; font-weight: 800; font-size: 0.75rem; white-space: nowrap;" class="font-mono">
                        <span style="color: ${aveRemNum !== null ? (aveRemNum >= aveRemTarget ? '#34d399' : '#f87171') : 'var(--text-muted)'};">
                          ${aveRemStr}
                        </span>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                        ${aveRemBadge}
                      </td>

                      <!-- 3. Attendance Ave (MỚI) -->
                      <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(234, 179, 8, 0.5);">
                        <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                          <input type="number" step="0.1" value="${aveAttTarget}" class="font-mono kpi-target-input-att"
                                 ${kpiDisAttr}
                                 oninput="handleKpiUniversalTargetChange(this, 'att', '${group.district}', '${group.stage}', 'Ave')"
                                 style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                        </div>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap;">
                        <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                          <input type="number" step="any" value="${aveAttResultInput}" class="font-mono kpi-result-input-att" placeholder="-"
                                 ${kpiDisAttr}
                                 oninput="handleKpiUniversalResultChange(this, 'att', '${group.district}', '${group.stage}', 'Ave')"
                                 title="Nhập kết quả Attendance (%) trung bình cho Stage ${group.stage}"
                                 style="width: 50px; padding: 0.15rem 0.25rem; font-size: 0.725rem; font-weight: 800; color: ${aveAttPass === true ? '#34d399' : (aveAttPass === false ? '#f87171' : '#fef08a')}; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(6, 182, 212, 0.45); border-radius: 3px; text-align: right; outline: none;">
                        </div>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                        ${aveAttPass === true ?
                          `<span class="badge badge-green kpi-eval-badge-att">🟢 Đạt</span>` :
                          (aveAttPass === false ?
                            `<span class="badge badge-red kpi-eval-badge-att">🔴 Chưa đạt</span>` :
                            `<span class="kpi-eval-badge-att" style="color: var(--text-muted); font-size: 0.675rem;">-</span>`)
                        }
                      </td>

                      <!-- 4. Scrap Ave (Tự động lấy Target Level 5 = 0.0387%) -->
                      <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(234, 179, 8, 0.5);">
                        <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                          <input type="number" step="any" value="${aveScrapTarget}" class="font-mono kpi-target-input-scrap" placeholder="-"
                                 ${kpiDisAttr}
                                 oninput="handleKpiUniversalTargetChange(this, 'scrap', '${group.district}', '${group.stage}', 'Ave')"
                                 style="width: 48px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                        </div>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap;">
                        <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                          <input type="number" step="any" value="${aveScrapResultInput}" class="font-mono kpi-result-input-scrap" placeholder="-"
                                 ${kpiDisAttr}
                                 oninput="handleKpiUniversalResultChange(this, 'scrap', '${group.district}', '${group.stage}', 'Ave')"
                                 title="Nhập kết quả Scrap (%) trung bình cho Stage ${group.stage}"
                                 style="width: 54px; padding: 0.15rem 0.25rem; font-size: 0.725rem; font-weight: 800; color: ${aveScrapPass === true ? '#34d399' : (aveScrapPass === false ? '#f87171' : '#fef08a')}; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.45); border-radius: 3px; text-align: right; outline: none;">
                        </div>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                        ${aveScrapPass === true ?
                          `<span class="badge badge-green kpi-eval-badge-scrap">🟢 Đạt</span>` :
                          (aveScrapPass === false ?
                            `<span class="badge badge-red kpi-eval-badge-scrap">🔴 Chưa đạt</span>` :
                            `<span class="kpi-eval-badge-scrap" style="color: var(--text-muted); font-size: 0.675rem;">-</span>`)
                        }
                      </td>

                      <!-- 5. Blocked Ave (Tự động lấy Target Level 5 = 0 pcs) -->
                      <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(234, 179, 8, 0.5);">
                        <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                          <input type="number" step="1" value="${aveBlockedTarget}" class="font-mono kpi-target-input-blocked" placeholder="-"
                                 ${kpiDisAttr}
                                 oninput="handleKpiUniversalTargetChange(this, 'blocked', '${group.district}', '${group.stage}', 'Ave')"
                                 style="width: 48px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                        </div>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap;">
                        <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                          <input type="number" step="any" value="${aveBlockedResultInput}" class="font-mono kpi-result-input-blocked" placeholder="-"
                                 ${kpiDisAttr}
                                 oninput="handleKpiUniversalResultChange(this, 'blocked', '${group.district}', '${group.stage}', 'Ave')"
                                 title="Nhập kết quả Blocked batches trung bình cho Stage ${group.stage}"
                                 style="width: 54px; padding: 0.15rem 0.25rem; font-size: 0.725rem; font-weight: 800; color: ${aveBlockedPass === true ? '#34d399' : (aveBlockedPass === false ? '#f87171' : '#fef08a')}; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(244, 63, 94, 0.45); border-radius: 3px; text-align: right; outline: none;">
                        </div>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: center; white-space: nowrap;">
                        ${aveBlockedPass === true ?
                          `<span class="badge badge-green kpi-eval-badge-blocked">🟢 Đạt</span>` :
                          (aveBlockedPass === false ?
                            `<span class="badge badge-red kpi-eval-badge-blocked">🔴 Chưa đạt</span>` :
                            `<span class="kpi-eval-badge-blocked" style="color: var(--text-muted); font-size: 0.675rem;">-</span>`)
                        }
                      </td>

                      <!-- 6. Clip Ave -->
                      <td style="padding: 0.35rem 0.45rem; text-align: right; white-space: nowrap; border-left: 2px solid rgba(234, 179, 8, 0.5);">
                        <div style="display: inline-flex; align-items: center; justify-content: flex-end; gap: 0.2rem;">
                          <input type="number" step="0.1" value="${aveClipTarget}" class="font-mono" placeholder="-"
                                 ${kpiDisAttr}
                                 oninput="handleKpiUniversalTargetChange(this, 'clip', '${group.district}', '${group.stage}', 'Ave')"
                                 style="width: 44px; padding: 0.15rem 0.25rem; font-size: 0.7rem; font-weight: 800; color: #fbbf24; background: rgba(15, 23, 42, 0.85); border: 1px solid rgba(245, 158, 11, 0.5); border-radius: 3px; text-align: right; outline: none;">
                        </div>
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: right; font-weight: 600; font-size: 0.75rem; color: var(--text-muted); white-space: nowrap;" class="font-mono">
                        -
                      </td>
                      <td style="padding: 0.35rem 0.45rem; text-align: center; color: var(--text-muted); font-size: 0.675rem; white-space: nowrap;">
                        -
                      </td>

                    </tr>
                  `;

                  return teamRowsHtml + aveRowHtml;
                }).join('')}
              </tbody>
            </table>
          </div>
          </div>

        </div>

        <!-- ======================================================== -->
        <!-- TỔNG HỢP KẾT QUẢ KPI (SHEET "KPI DATA" -> TARGET MEASURES PROD5 VTP) -->
        <!-- ======================================================== -->
        <div id="kpiSecProd5Summary" class="section-card" style="background: var(--bg-card); border: 1.5px solid rgba(56, 189, 248, 0.35); border-radius: var(--radius-md); overflow: hidden; box-shadow: 0 4px 18px rgba(0,0,0,0.22);">
          ${renderKpiProd5SummaryInnerHtml()}
        </div>

      </div>

      <!-- ======================================================== -->
      <!-- MODAL UPLOAD DATA HÀNG NGÀY CHO CÁC CHỈ SỐ               -->
      <!-- ======================================================== -->
      <div id="kpiUploadModalOverlay" onclick="if(event.target===this) closeKpiUploadModal()" style="display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.75); backdrop-filter: blur(4px); z-index: 1000010; align-items: center; justify-content: center; padding: 1rem;">
        <div style="background: #0f172a; border: 1px solid rgba(59, 130, 246, 0.45); border-radius: 12px; width: 100%; max-width: 650px; max-height: 90vh; overflow-y: auto; box-shadow: 0 16px 40px rgba(0,0,0,0.65);">
          
          <div style="padding: 1rem 1.25rem; background: rgba(30, 41, 59, 0.8); border-bottom: 1px solid var(--border-glass); display: flex; justify-content: space-between; align-items: center;">
            <div style="display: flex; align-items: center; gap: 0.5rem;">
              <span style="font-size: 1.25rem;">📤</span>
              <h3 style="font-size: 1rem; font-weight: 800; color: #f8fafc; margin: 0;">Upload &amp; Cập Nhật Dữ Liệu KPI Mới Nhất</h3>
            </div>
            <button type="button" onclick="closeKpiUploadModal()" style="background: transparent; border: none; color: #94a3b8; font-size: 1.25rem; cursor: pointer;">✕</button>
          </div>

          <div style="padding: 1.25rem; display: flex; flex-direction: column; gap: 1rem;">
            
            <div style="background: rgba(16, 185, 129, 0.1); border: 1px solid rgba(16, 185, 129, 0.3); border-radius: 8px; padding: 0.85rem 1rem; display: flex; justify-content: space-between; align-items: center;">
              <div>
                <strong style="color: #34d399; font-size: 0.85rem; display: block;">🔄 Cách 1: Live Sync Từ Google Sheet "KPI Data"</strong>
                <span style="font-size: 0.725rem; color: var(--text-muted);">Tự động kéo dữ liệu KPI từ Google Spreadsheet</span>
              </div>
              <button type="button" id="btnKpiLiveSync" class="btn btn-sm btn-primary" onclick="handleKpiLiveSyncGoogleSheet()" style="font-weight: 700; font-size: 0.75rem; white-space: nowrap;">
                Đồng Bộ Ngay ⚡
              </button>
            </div>

            <div>
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                📋 Cách 2: Dán bảng dữ liệu copy từ Google Sheet / Excel:
              </label>
              <textarea id="kpiPasteTextarea" rows="6" class="font-mono" placeholder="Dán các cột từ Google Sheet vào đây..." style="width: 100%; box-sizing: border-box; background: rgba(15, 23, 42, 0.8); border: 1px solid var(--border-glass); border-radius: 6px; padding: 0.6rem; color: #f8fafc; font-size: 0.75rem; resize: vertical;"></textarea>
            </div>

            <div>
              <label style="display: block; font-size: 0.8rem; font-weight: 700; color: #cbd5e1; margin-bottom: 0.35rem;">
                📁 Cách 3: Hoặc chọn file CSV / Text xuất từ Sheet:
              </label>
              <input type="file" id="kpiFileInput" accept=".csv,.txt,.tsv" onchange="handleKpiFileInputChange(event)" style="font-size: 0.775rem; color: #94a3b8;">
            </div>

          </div>

          <div style="padding: 0.85rem 1.25rem; background: rgba(15, 23, 42, 0.9); border-top: 1px solid var(--border-glass); display: flex; justify-content: space-between; align-items: center;">
            <button type="button" class="btn btn-sm btn-outline" onclick="handleResetKpiProductivityDefault()" style="color: #f87171; border-color: rgba(239, 68, 68, 0.3); font-size: 0.75rem;">
              ↺ Khôi Phục Dữ Liệu Gốc
            </button>
            <div style="display: flex; gap: 0.5rem;">
              <button type="button" class="btn btn-sm btn-outline" onclick="closeKpiUploadModal()" style="font-size: 0.75rem;">Đóng</button>
              <button type="button" class="btn btn-sm btn-primary" onclick="handleApplyKpiPasteData()" style="font-size: 0.75rem; font-weight: 700;">✓ Cập Nhật Dữ Liệu</button>
            </div>
          </div>

        </div>
      </div>
    `;
  };

  /**
   * Bộ lọc nhanh Stage
   */
  window.handleKpiStageFilter = function(stage) {
    window.KpiResultStore.stageFilter = stage;
    window.renderKpiResultView();
  };

  /**
   * Thay đổi bộ lọc thời gian
   */
  window.handleKpiDateChange = function() {
    const from = document.getElementById('kpiFromDate')?.value;
    const to = document.getElementById('kpiToDate')?.value;
    if (from) window.KpiResultStore.fromDate = from;
    if (to) window.KpiResultStore.toDate = to;
    window.renderKpiResultView();
  };

  /**
   * Copy toàn bộ bảng Master cho Google Sheets hoặc Excel (18 cột khớp mẫu ảnh số 2)
   */
  window.handleCopyKpiMasterTableForSheet = function() {
    const table = document.getElementById('kpiMasterTableMain');
    if (!table) return;

    const headers = [
      'District', 'Stage', 'Team', 
      'Productivity Target (%)', 'Productivity %', 'Productivity Đánh Giá',
      'Remarks Target (%)', 'Remarks Result Ave', 'Remarks Đánh Giá',
      'Attendance Target (%)', 'Attendance Result Ave', 'Attendance Đánh Giá',
      'Scrap Target (%)', 'Scrap Result Ave', 'Scrap Đánh Giá',
      'Blocked Target (%)', 'Blocked Result Ave', 'Blocked Đánh Giá',
      'Clip Target (%)', 'Clip Actual', 'Clip Đánh Giá'
    ];
    const lines = [headers.join('\t')];

    const rows = table.querySelectorAll('tbody tr');
    rows.forEach(tr => {
      const tds = tr.querySelectorAll('td');
      if (tds.length >= 21) {
        const rowVals = [];
        rowVals.push(tds[0].textContent.trim());
        rowVals.push(tds[1].textContent.trim());
        rowVals.push(tds[2].textContent.trim());

        for (let colIdx = 3; colIdx < 21; colIdx += 3) {
          const targetInp = tds[colIdx].querySelector('input');
          const target = targetInp ? (targetInp.value.trim() || '-') : tds[colIdx].textContent.trim();
          const resInp = tds[colIdx + 1].querySelector('input');
          const result = resInp ? (resInp.value.trim() || '-') : tds[colIdx + 1].textContent.trim();
          const evalText = tds[colIdx + 2].textContent.trim();
          rowVals.push(target, result, evalText);
        }
        lines.push(rowVals.join('\t'));
      }
    });

    const tsvContent = lines.join('\n');

    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsvContent).then(() => {
        if (window.showToast) {
          window.showToast('success', '📋 Đã copy toàn bộ 21 cột bảng KPI! Hãy dán (Ctrl+V) vào Google Sheets hoặc Excel.');
        } else {
          alert('Đã copy bảng vào Clipboard! Bạn có thể dán (Ctrl+V) vào Google Sheets hoặc Excel.');
        }
      }).catch(() => {
        fallbackCopyText(tsvContent);
      });
    } else {
      fallbackCopyText(tsvContent);
    }
  };

  function fallbackCopyText(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      if (window.showToast) {
        window.showToast('success', '📋 Đã copy bảng cho Google Sheets / Excel!');
      } else {
        alert('Đã copy bảng vào Clipboard!');
      }
    } catch (e) {
      alert('Không thể copy tự động, vui lòng thử lại.');
    }
    document.body.removeChild(ta);
  }

  /**
   * Xuất file CSV UTF-8 BOM chuẩn cho Google Sheets / Excel
   */
  window.handleExportKpiMasterTableCsv = function() {
    const table = document.getElementById('kpiMasterTableMain');
    if (!table) return;

    const headers = [
      'District', 'Stage', 'Team', 
      'Productivity Target (%)', 'Productivity %', 'Productivity Đánh Giá',
      'Remarks Target (%)', 'Remarks Result Ave', 'Remarks Đánh Giá',
      'Attendance Target (%)', 'Attendance Result Ave', 'Attendance Đánh Giá',
      'Scrap Target (%)', 'Scrap Result Ave', 'Scrap Đánh Giá',
      'Blocked Target (%)', 'Blocked Result Ave', 'Blocked Đánh Giá',
      'Clip Target (%)', 'Clip Actual', 'Clip Đánh Giá'
    ];
    const csvRows = [headers.join(',')];

    const rows = table.querySelectorAll('tbody tr');
    rows.forEach(tr => {
      const tds = tr.querySelectorAll('td');
      if (tds.length >= 21) {
        const rowVals = [];
        rowVals.push(`"${tds[0].textContent.trim().replace(/"/g, '""')}"`);
        rowVals.push(`"${tds[1].textContent.trim().replace(/"/g, '""')}"`);
        rowVals.push(`"${tds[2].textContent.trim().replace(/"/g, '""')}"`);

        for (let colIdx = 3; colIdx < 21; colIdx += 3) {
          const targetInp = tds[colIdx].querySelector('input');
          const target = (targetInp ? (targetInp.value.trim() || '-') : tds[colIdx].textContent.trim()).replace(/"/g, '""');
          const resInp = tds[colIdx + 1].querySelector('input');
          const result = (resInp ? (resInp.value.trim() || '-') : tds[colIdx + 1].textContent.trim()).replace(/"/g, '""');
          const evalText = tds[colIdx + 2].textContent.trim().replace(/"/g, '""');
          rowVals.push(`"${target}"`, `"${result}"`, `"${evalText}"`);
        }
        csvRows.push(rowVals.join(','));
      }
    });

    const csvContent = '\uFEFF' + csvRows.join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const fromDate = window.KpiResultStore.fromDate || '';
    const toDate = window.KpiResultStore.toDate || '';
    link.setAttribute('href', url);
    link.setAttribute('download', `KPI_Master_Dashboard_${fromDate}_den_${toDate}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    if (window.showToast) window.showToast('success', '📥 Đã xuất file Sheet thành công!');
  };

  /**
   * Quản lý Modal Upload Data
   */
  window.openKpiUploadModal = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền nạp hoặc cập nhật dữ liệu KPI!');
      return;
    }
    // Gỡ bỏ bản cũ nếu renderKpiResultView đã sinh bản mới bên trong container
    const allOverlays = document.querySelectorAll('#kpiUploadModalOverlay');
    let m = allOverlays.length > 0 ? allOverlays[allOverlays.length - 1] : null;
    for (let i = 0; i < allOverlays.length - 1; i++) {
      if (allOverlays[i] && allOverlays[i].parentNode) {
        allOverlays[i].parentNode.removeChild(allOverlays[i]);
      }
    }
    if (m) {
      // Đưa modal ra trực tiếp <body> để miễn nhiễm với CSS zoom của .page-view (tránh bị mờ màn hình mà hộp thoại trôi xuống dưới)
      if (document.body && m.parentNode !== document.body) {
        document.body.appendChild(m);
      }
      m.style.zIndex = '1000010';
      m.style.display = 'flex';
    }
  };

  window.closeKpiUploadModal = function() {
    document.querySelectorAll('#kpiUploadModalOverlay').forEach(el => {
      el.style.display = 'none';
    });
  };

  /**
   * Chuẩn hóa dữ liệu 4 khối (Productivity, Remarks, FTT, Scrap) từ mảng rows CSV
   * Hỗ trợ fill-down District & Stage khi ô gộp trong Google Sheet bị trống
   */
  function parseKpiMasterFromRows(rows) {
    const parsedProd = [];
    const parsedRemarks = [];
    let scrapTarget = '';
    let scrapActual = '';
    let prodFilterNote = '';
    let remarksFilterNote = '';

    if (!rows || rows.length < 2) {
      return { productivity: parsedProd, remarks: parsedRemarks, scrap: null, meta: {} };
    }

    const r0 = rows[0] || [];
    for (let c = 27; c < r0.length - 1; c++) {
      const lbl = String(r0[c] || '').trim().toLowerCase();
      const val = String(r0[c + 1] || '').trim();
      if (lbl === 'target' && val) scrapTarget = val;
      if (lbl === 'actual' && val) scrapActual = val;
    }

    let curDist = '';
    let curStage = '';
    let prodStarted = false;
    let prodStopped = false;
    let remarksStarted = false;
    let remarksStopped = false;
    const parsedSummary = [];

    for (let i = 1; i < rows.length; i++) {
      const r = rows[i];
      if (!r || r.length === 0) continue;

      const c0 = String(r[0] || '').trim();
      const c1 = String(r[1] || '').trim();
      const c2 = String(r[2] || '').trim();

      // 0. Bảng Tổng Hợp Chỉ Số KPI ở đầu sheet
      if (!prodStarted) {
        if (c0.toLowerCase() === 'district') {
          prodStarted = true;
        } else if (r.length >= 10 && ['Productivity', 'Clip', 'Blocked', 'remarks', 'Scrap', 'Attendance'].some(k => (r[3] || '').toLowerCase().includes(k.toLowerCase()))) {
          parsedSummary.push({
            month: c0,
            team: c1,
            process: c2,
            indicator: r[3] ? String(r[3]).trim() : '',
            unit: r[4] ? String(r[4]).trim() : '',
            l1: r[5] ? String(r[5]).trim() : '',
            l2: r[6] ? String(r[6]).trim() : '',
            l3: r[7] ? String(r[7]).trim() : '',
            l4: r[8] ? String(r[8]).trim() : '',
            l5: r[9] ? String(r[9]).trim() : '',
            result: r[10] ? String(r[10]).trim() : '',
            eval: r[11] ? String(r[11]).trim() : '',
            conclusion: r[12] ? String(r[12]).trim() : ''
          });
        }
        if (!prodStarted) continue;
      }

      if (!prodStopped) {
        if (c0.startsWith('Applied filters') || c0.startsWith('[Param]')) {
          prodFilterNote = c0;
          prodStopped = true;
        } else if (c0.toLowerCase() !== 'district' && (c0 || c1 || c2)) {
          if (c0) {
            curDist = c0;
            if (c1.toLowerCase() === 'total' || !c1) curStage = '';
          }
          if (c1 && c1.toLowerCase() !== 'total') {
            curStage = c1;
          }
          const useDist = c0 || curDist;
          const useStage = c1 || curStage;
          if (useDist) {
            parsedProd.push({
              id: `prod_live_${parsedProd.length + 1}`,
              district: useDist,
              stage: useStage,
              team: c2,
              fact: r[3] ? String(r[3]).trim() : '',
              normH: r[4] ? String(r[4]).trim() : '',
              haveH: r[5] ? String(r[5]).trim() : '',
              result: r[6] ? String(r[6]).trim() : (r.length <= 6 && r[4] ? String(r[4]).trim() : '')
            });
          }
        }
      }

      const c14 = String(r[14] || '').trim();
      const c15 = String(r[15] || '').trim();
      const c16 = String(r[16] || '').trim();
      if (!remarksStopped) {
        if (c14.toLowerCase().startsWith('otvrukovod') || c14.toLowerCase() === 'date') {
          remarksStarted = true;
        } else if (c14.startsWith('Applied filters')) {
          remarksFilterNote = c14;
          remarksStopped = true;
        } else if (remarksStarted && c14) {
          parsedRemarks.push({
            team: c14,
            resultAve: c15,
            count: c16
          });
        }
      }
    }

    const scrapObj = (scrapTarget || scrapActual) ? { target: scrapTarget, actual: scrapActual } : null;
    return {
      productivity: parsedProd,
      remarks: parsedRemarks,
      scrap: scrapObj,
      kpiSummary: parsedSummary,
      meta: { prodFilterNote, remarksFilterNote }
    };
  }

  function applySyncedKpiPayload(payload) {
    const prodList = payload && Array.isArray(payload.productivity) ? payload.productivity : [];
    const remList = payload && Array.isArray(payload.remarks) ? payload.remarks : [];
    const scrapObj = (payload && payload.scrap) ? payload.scrap : null;
    const summaryList = (payload && Array.isArray(payload.kpiSummary)) ? payload.kpiSummary : [];
    const syncTs = (payload && payload.timestamp) || new Date().toLocaleString('vi-VN');
    const filterNote = (payload && payload.meta && (payload.meta.remarksFilterNote || payload.meta.prodFilterNote)) || '';

    if (!hasValidWorkcellTeams(prodList)) {
      throw new Error('Không tìm thấy dữ liệu team Workcell A/B hợp lệ từ Sheet KPI Data');
    }

    if (summaryList.length > 0) {
      if (!window.KPI_MASTER_DATA) window.KPI_MASTER_DATA = {};
      window.KPI_MASTER_DATA.kpiSummary = summaryList;
    }

    window.KpiResultStore.customProductivityData = prodList;
    window.KpiResultStore.lastSyncedAt = syncTs;
    if (filterNote) window.KpiResultStore.filterNote = filterNote;
    try {
      localStorage.setItem('AJAX_PROPLAN_KPI_PRODUCTIVITY_CUSTOM_DATA', JSON.stringify(prodList));
      localStorage.setItem('AJAX_PROPLAN_KPI_META_CUSTOM_DATA', JSON.stringify({ timestamp: syncTs, filterNote }));
    } catch (e) {}

    if (remList.length > 0) {
      window.KpiResultStore.customRemarksData = remList;
      window.KpiResultStore.remarksMap = buildRemarksLookupMap(remList);
      try {
        localStorage.setItem('AJAX_PROPLAN_KPI_REMARKS_CUSTOM_DATA', JSON.stringify(remList));
      } catch (e) {}
    }

    if (scrapObj && (scrapObj.actual || scrapObj.target)) {
      window.KpiResultStore.customScrapData = scrapObj;
      try {
        localStorage.setItem('AJAX_PROPLAN_KPI_SCRAP_CUSTOM_DATA', JSON.stringify(scrapObj));
      } catch (e) {}
    }

    return prodList.filter(it => isWorkcellAorB(it.team)).length;
  }

  /**
   * Live Sync trực tiếp từ Google Sheet "KPI Data" (gid=56968671)
   * Ưu tiên gọi API /api/sync-kpi trên máy chủ local, fallback sang CSV Google Sheets
   */
  window.handleKpiLiveSyncGoogleSheet = async function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền đồng bộ dữ liệu KPI!');
      return;
    }
    const btn = document.getElementById('btnKpiLiveSync');
    if (btn) {
      btn.disabled = true;
      btn.textContent = 'Đang đồng bộ... ⏳';
    }

    try {
      // 1. Ưu tiên gọi máy chủ local (/api/sync-kpi) để tải trọn vẹn trực tiếp từ Sheet gid=56968671
      try {
        const apiResp = await fetch('/api/sync-kpi?t=' + Date.now(), { method: 'GET', cache: 'no-cache' });
        if (apiResp && apiResp.ok) {
          const apiData = await apiResp.json();
          if (apiData && apiData.success && hasValidWorkcellTeams(apiData.productivity)) {
            const wcCount = applySyncedKpiPayload(apiData);
            if (window.SyncService && typeof window.SyncService.reloadScriptFile === 'function') {
              await window.SyncService.reloadScriptFile('js/kpi-data.js');
            }
            window.closeKpiUploadModal();
            window.renderKpiResultView();
            if (window.showToast) {
              window.showToast('success', `✅ Đã đồng bộ KPI mới nhất từ Google Sheet (${wcCount} Workcell Teams)!`);
            }
            return;
          }
        }
      } catch (apiErr) {
        console.warn('API /api/sync-kpi không khả dụng, chuyển sang tải CSV trực tiếp:', apiErr);
      }

      // 2. Fallback trình duyệt trực tiếp (GitHub Pages / tĩnh)
      const sheetId = '1wtuLHVwH4U4OfJ3bKQjTgC13g8EZfZePOyLnqnWzfl4';
      const kpiGid = '56968671';
      const candidateUrls = [
        `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&gid=${kpiGid}`,
        `https://docs.google.com/spreadsheets/d/${sheetId}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent('KPI Data')}`,
        `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${kpiGid}`,
        `https://api.allorigins.win/raw?url=${encodeURIComponent(`https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${kpiGid}`)}`
      ];

      let parsedOk = false;
      for (const u of candidateUrls) {
        try {
          const resp = await fetch(u, { cache: 'no-cache' });
          if (!resp || !resp.ok) continue;
          const csvText = await resp.text();
          if (!csvText || csvText.trim().startsWith('<!DOCTYPE') || csvText.trim().startsWith('<html')) continue;
          const rows = parseCsvText(csvText);
          const parsed = parseKpiMasterFromRows(rows);
          if (hasValidWorkcellTeams(parsed.productivity)) {
            const wcCount = applySyncedKpiPayload({
              ...parsed,
              timestamp: new Date().toLocaleString('vi-VN')
            });
            window.closeKpiUploadModal();
            window.renderKpiResultView();
            if (window.showToast) {
              window.showToast('success', `✅ Đã đồng bộ thành công dữ liệu KPI mới nhất (${wcCount} Teams)!`);
            }
            parsedOk = true;
            break;
          }
        } catch (uErr) {
          continue;
        }
      }

      if (!parsedOk) {
        throw new Error('Không thể bóc tách dữ liệu từ Sheet KPI Data');
      }
    } catch (err) {
      console.error('Live Sync Error:', err);
      if (window.showToast) window.showToast('error', 'Không thể kết nối trực tiếp Google Sheets. Bạn có thể dán bảng vào ô bên dưới!');
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = 'Đồng Bộ Ngay ⚡';
      }
    }
  };

  /**
   * Xử lý đọc file CSV upload
   */
  window.handleKpiFileInputChange = function(event) {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền nạp file KPI!');
      return;
    }
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = function(e) {
      const text = e.target.result;
      const textarea = document.getElementById('kpiPasteTextarea');
      if (textarea) textarea.value = text;
    };
    reader.readAsText(file);
  };

  /**
   * Áp dụng dữ liệu dán từ textarea
   */
  window.handleApplyKpiPasteData = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền áp dụng dữ liệu KPI!');
      return;
    }
    const textarea = document.getElementById('kpiPasteTextarea');
    const text = textarea?.value?.trim();
    if (!text) {
      alert('Vui lòng dán dữ liệu hoặc chọn tải tệp.');
      return;
    }

    const rows = parseCsvText(text);
    if (rows.length < 2) {
      alert('Dữ liệu không đủ dòng để xử lý.');
      return;
    }

    const parsed = parseKpiMasterFromRows(rows);
    let parsedList = parsed.productivity;

    // Fallback nếu user chỉ dán bảng 3-5 cột không có header chuẩn Sheet
    if (!hasValidWorkcellTeams(parsedList)) {
      parsedList = [];
      let curDist = '';
      let curStage = '';
      const startIndex = (rows[0][0] || '').toLowerCase().includes('district') ? 1 : 0;
      for (let i = startIndex; i < rows.length; i++) {
        const r = rows[i];
        if (r.length >= 3) {
          const c0 = (r[0] || '').trim();
          const c1 = (r[1] || '').trim();
          const c2 = (r[2] || '').trim();
          if (c0.startsWith('Applied filters')) break;
          if (c0) {
            curDist = c0;
            if (c1.toLowerCase() === 'total' || !c1) curStage = '';
          }
          if (c1 && c1.toLowerCase() !== 'total') curStage = c1;
          parsedList.push({
            id: `prod_custom_${i}`,
            district: c0 || curDist,
            stage: c1 || curStage,
            team: c2,
            fact: r[3] ? r[3].trim() : '',
            result: r[6] ? r[6].trim() : (r[4] ? r[4].trim() : '')
          });
        }
      }
    }

    if (parsedList.length > 0 && hasValidWorkcellTeams(parsedList)) {
      const wcCount = applySyncedKpiPayload({
        productivity: parsedList,
        remarks: parsed.remarks,
        scrap: parsed.scrap,
        meta: parsed.meta,
        timestamp: new Date().toLocaleString('vi-VN')
      });
      window.closeKpiUploadModal();
      window.renderKpiResultView();
      if (window.showToast) window.showToast('success', `✅ Đã cập nhật thành công ${wcCount} Teams từ dữ liệu dán!`);
    } else if (parsedList.length > 0) {
      window.KpiResultStore.customProductivityData = parsedList;
      try {
        localStorage.setItem('AJAX_PROPLAN_KPI_PRODUCTIVITY_CUSTOM_DATA', JSON.stringify(parsedList));
      } catch (e) {}
      window.closeKpiUploadModal();
      window.renderKpiResultView();
      if (window.showToast) window.showToast('success', `✅ Đã cập nhật thành công ${parsedList.length} dòng dữ liệu KPI mới!`);
    } else {
      alert('Không nhận diện được định dạng dữ liệu.');
    }
  };

  /**
   * Khôi phục dữ liệu gốc
   */
  window.handleResetKpiProductivityDefault = function() {
    if (window.UserAuth && !window.UserAuth.canEdit()) {
      if (window.showToast) window.showToast('warning', '⚠️ Bạn đang ở chế độ Chỉ Xem (Viewer). Không có quyền khôi phục dữ liệu KPI!');
      return;
    }
    window.KpiResultStore.customProductivityData = null;
    window.KpiResultStore.customRemarksData = null;
    window.KpiResultStore.customScrapData = null;
    window.KpiResultStore.lastSyncedAt = (window.KPI_MASTER_DATA && window.KPI_MASTER_DATA.timestamp) || null;
    window.KpiResultStore.remarksMap = buildRemarksLookupMap((window.KPI_MASTER_DATA && window.KPI_MASTER_DATA.remarks) || RAW_KPI_REMARKS_DATA);
    try {
      localStorage.removeItem('AJAX_PROPLAN_KPI_PRODUCTIVITY_CUSTOM_DATA');
      localStorage.removeItem('AJAX_PROPLAN_KPI_REMARKS_CUSTOM_DATA');
      localStorage.removeItem('AJAX_PROPLAN_KPI_SCRAP_CUSTOM_DATA');
      localStorage.removeItem('AJAX_PROPLAN_KPI_META_CUSTOM_DATA');
    } catch (e) {}
    window.closeKpiUploadModal();
    window.renderKpiResultView();
    if (window.showToast) window.showToast('info', 'Đã khôi phục dữ liệu chuẩn từ Sheet KPI Data!');
  };

  /**
   * Tiện ích parse CSV/TSV hỗ trợ xuống dòng bên trong dấu nháy kép ("Applied filters:\n...")
   */
  function parseCsvText(text) {
    if (!text) return [];
    const sampleLine = text.split(/\r?\n/, 1)[0] || '';
    if (sampleLine.includes('\t')) {
      return text.split(/\r?\n/).filter(l => l.trim().length > 0).map(line =>
        line.split('\t').map(c => c.trim().replace(/^"|"$/g, ''))
      );
    }

    const rows = [];
    let row = [];
    let cur = '';
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      const next = text[i + 1];

      if (c === '"') {
        if (inQuotes && next === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (c === ',' && !inQuotes) {
        row.push(cur.trim());
        cur = '';
      } else if ((c === '\r' || c === '\n') && !inQuotes) {
        if (c === '\r' && next === '\n') i++;
        row.push(cur.trim());
        if (row.some(cell => cell.length > 0)) {
          rows.push(row);
        }
        row = [];
        cur = '';
      } else {
        cur += c;
      }
    }
    if (cur.length > 0 || row.length > 0) {
      row.push(cur.trim());
      if (row.some(cell => cell.length > 0)) {
        rows.push(row);
      }
    }
    return rows;
  }

  // =========================================================================
  // THU GỌN / MỞ RỘNG CÁC MỤC TRONG TAB BÁO CÁO KPI KẾT QUẢ
  // =========================================================================
  const KPI_COLLAPSE_STORAGE_KEY = 'AJAX_KPI_COLLAPSE_STATE_V1';
  function getKpiCollapseState() {
    if (!window.__KpiCollapseState) {
      let parsed = {};
      try {
        const raw = localStorage.getItem(KPI_COLLAPSE_STORAGE_KEY);
        if (raw) parsed = JSON.parse(raw) || {};
      } catch (e) {}
      window.__KpiCollapseState = {
        mainSummaryCollapsed: Boolean(parsed.mainSummaryCollapsed),
        prod5Collapsed: Boolean(parsed.prod5Collapsed)
      };
    }
    return window.__KpiCollapseState;
  }

  window.toggleKpiSectionCollapse = function(key) {
    const cs = getKpiCollapseState();
    cs[key] = !cs[key];
    try {
      localStorage.setItem(KPI_COLLAPSE_STORAGE_KEY, JSON.stringify(cs));
    } catch (e) {}
    if (key === 'mainSummaryCollapsed') {
      const bodyEl = document.getElementById('kpiSecProductivityBody');
      const btnEl = document.getElementById('btnToggleKpiSecProductivityCollapse');
      if (bodyEl) bodyEl.style.display = cs.mainSummaryCollapsed ? 'none' : '';
      if (btnEl) btnEl.textContent = cs.mainSummaryCollapsed ? '▼ Mở rộng' : '▲ Thu gọn';
    } else if (key === 'prod5Collapsed') {
      const bodyEl = document.getElementById('kpiSecProd5Body');
      const btnEl = document.getElementById('btnToggleKpiProd5Collapse');
      if (bodyEl) bodyEl.style.display = cs.prod5Collapsed ? 'none' : '';
      if (btnEl) btnEl.textContent = cs.prod5Collapsed ? '▼ Mở rộng' : '▲ Thu gọn';
    }
  };

  // =========================================================================
  // TỔNG HỢP KẾT QUẢ KPI — SHEET "KPI DATA" -> "TARGET MEASURES PROD5 VTP"
  // =========================================================================
  window.KpiProd5FilterState = window.KpiProd5FilterState || {
    department: 'PRODUCTION', // Mặc định tập trung nhóm Production (Workcell); ETD/QD/WH ở nhóm Tham khảo
    district: 'ALL',
    position: 'ALL',
    indicator: 'ALL',
    bonusLevel: 'ALL',        // 'ALL' | 'ALERT_123' | 'level 1' .. 'level 5'
    matrixFilter: null,       // null | { type: 'INDICATOR' | 'WORKCELL', key: string, level: 'level 1'..'level 5' }
    search: '',
    showAllRows: false
  };

  const PROD5_CORE_INDICATOR_GROUPS = [
    'Productivity',
    'Clip (all plant)',
    'Blocked batches (v1)',
    'Inspection remarks, %',
    'Scrap, %',
    'Attendance'
  ];

  const PROD5_WORKCELL_ORDER = [
    'Workcell UEA',
    'Workcell A',
    'Workcell B',
    'Workcell Fire',
    'Workcell Video',
    'Workcell DRD'
  ];

  const PROD5_LEVEL_KEYS = ['level 1', 'level 2', 'level 3', 'level 4', 'level 5'];

  function mapProd5IndicatorToCoreGroup(indName) {
    const low = String(indName || '').trim().toLowerCase();
    if (low.startsWith('productivity')) return 'Productivity';
    if (low.includes('clip')) return 'Clip (all plant)';
    if (low.includes('blocked batches')) return 'Blocked batches (v1)';
    if (low.includes('inspection remarks')) return 'Inspection remarks, %';
    if (low.includes('scrap')) return 'Scrap, %';
    if (low.includes('attendance')) return 'Attendance';
    return '';
  }

  function isProd5ProductionDept(dept) {
    return /^workcell/i.test(String(dept || '').trim());
  }

  function matchesProd5DepartmentFilter(rowDept, filterVal) {
    if (!filterVal || filterVal === 'ALL') return true;
    if (filterVal === 'PRODUCTION') return isProd5ProductionDept(rowDept);
    if (filterVal === 'REFERENCE') return !isProd5ProductionDept(rowDept);
    return rowDept === filterVal;
  }

  function matchesProd5BonusLevel(rowLvl, filterVal) {
    if (!filterVal || filterVal === 'ALL') return true;
    const low = String(rowLvl || '').trim().toLowerCase();
    if (filterVal === 'ALERT_123') {
      return low === 'level 1' || low === 'level 2' || low === 'level 3';
    }
    return low === String(filterVal).trim().toLowerCase();
  }

  function matchesProd5MatrixFilter(row, mf) {
    if (!mf) return true;
    const rowLvl = String(row.bonusLevel || '').trim().toLowerCase();
    if (mf.level && rowLvl !== mf.level) return false;
    if (mf.type === 'INDICATOR') {
      return mapProd5IndicatorToCoreGroup(row.indicator) === mf.key;
    }
    if (mf.type === 'WORKCELL') {
      return row.department === mf.key;
    }
    return true;
  }

  function escProd5Html(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getProd5BonusLevelBadge(rawLvl) {
    const val = String(rawLvl || '').trim();
    if (!val) return '<span style="color:#64748b;">—</span>';
    const low = val.toLowerCase();
    let style = 'background: rgba(148,163,184,0.16); color: #cbd5e1; border: 1px solid rgba(148,163,184,0.35);';
    let lvlCls = '';
    if (low.includes('5')) {
      style = 'background: rgba(16,185,129,0.22); color: #6ee7b7; border: 1px solid rgba(16,185,129,0.55);';
      lvlCls = 'kpi-lvl-badge kpi-lvl-5';
    } else if (low.includes('4')) {
      style = 'background: rgba(56,189,248,0.2); color: #7dd3fc; border: 1px solid rgba(56,189,248,0.5);';
      lvlCls = 'kpi-lvl-badge kpi-lvl-4';
    } else if (low.includes('3')) {
      style = 'background: rgba(245,158,11,0.2); color: #fde047; border: 1px solid rgba(245,158,11,0.5);';
      lvlCls = 'kpi-lvl-badge kpi-lvl-3';
    } else if (low.includes('2')) {
      style = 'background: rgba(249,115,22,0.22); color: #fdba74; border: 1px solid rgba(249,115,22,0.5);';
      lvlCls = 'kpi-lvl-badge kpi-lvl-2';
    } else if (low.includes('1')) {
      style = 'background: rgba(239,68,68,0.2); color: #fca5a5; border: 1px solid rgba(239,68,68,0.5);';
      lvlCls = 'kpi-lvl-badge kpi-lvl-1';
    }
    return `<span class="${lvlCls}" style="display:inline-block; padding: 0.14rem 0.5rem; border-radius: 5px; font-size: 0.72rem; font-weight: 800; white-space: nowrap; ${style}">${escProd5Html(val)}</span>`;
  }

  function getFilteredProd5Data() {
    const tm = (window.KPI_MASTER_DATA && window.KPI_MASTER_DATA.targetMeasuresProd5) || null;
    const allRows = (tm && Array.isArray(tm.rows)) ? tm.rows : [];
    const fs = window.KpiProd5FilterState;

    const prodDeptSet = new Set();
    const refDeptSet = new Set();
    const distSet = new Set();
    const posSet = new Set();
    const indSet = new Set();
    const lvlSet = new Set();

    allRows.forEach(r => {
      if (r.department) {
        if (isProd5ProductionDept(r.department)) prodDeptSet.add(r.department);
        else refDeptSet.add(r.department);
      }
      if (matchesProd5DepartmentFilter(r.department, fs.department)) {
        if (r.district) distSet.add(r.district);
        if (r.position) posSet.add(r.position);
        if (r.indicator) indSet.add(r.indicator);
      }
      if (r.bonusLevel) lvlSet.add(r.bonusLevel);
    });

    const q = String(fs.search || '').trim().toLowerCase();

    // Tập dòng thuộc phạm vi bộ phận/khu vực/chức vụ/chỉ số/tìm kiếm (TRƯỚC khi lọc Level / Matrix)
    const scopeRows = allRows.filter(r => {
      if (!matchesProd5DepartmentFilter(r.department, fs.department)) return false;
      if (fs.district !== 'ALL' && r.district !== fs.district) return false;
      if (fs.position !== 'ALL' && r.position !== fs.position) return false;
      if (fs.indicator !== 'ALL' && r.indicator !== fs.indicator) return false;
      if (q) {
        const hay = `${r.department} ${r.district} ${r.position} ${r.fullName} ${r.indicator} ${r.bonusLevel} ${r.fact}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    // Bảng ma trận 1 (Ảnh 2 - Trái): Indicators x Level 1..5 (đếm số lượng unique Full name trong scopeRows)
    const indicatorMatrix = PROD5_CORE_INDICATOR_GROUPS.map(grp => {
      const counts = {};
      PROD5_LEVEL_KEYS.forEach(lv => { counts[lv] = new Set(); });
      scopeRows.forEach(r => {
        if (mapProd5IndicatorToCoreGroup(r.indicator) !== grp) return;
        const lv = String(r.bonusLevel || '').trim().toLowerCase();
        const nm = String(r.fullName || '').trim();
        if (nm && counts[lv]) counts[lv].add(nm);
      });
      const obj = { key: grp };
      PROD5_LEVEL_KEYS.forEach(lv => { obj[lv] = counts[lv].size; });
      return obj;
    });

    // Bảng ma trận 2 (Ảnh 2 - Phải): Workcell x Level 1..5 (đếm số lượng unique Full name theo từng Workcell)
    const workcellPoolRows = allRows.filter(r => {
      if (!isProd5ProductionDept(r.department)) return false;
      if (fs.district !== 'ALL' && r.district !== fs.district) return false;
      if (fs.position !== 'ALL' && r.position !== fs.position) return false;
      if (fs.indicator !== 'ALL' && r.indicator !== fs.indicator) return false;
      if (q) {
        const hay = `${r.department} ${r.district} ${r.position} ${r.fullName} ${r.indicator} ${r.bonusLevel} ${r.fact}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const extraWcs = Array.from(prodDeptSet).filter(w => !PROD5_WORKCELL_ORDER.includes(w)).sort();
    const wcOrder = [...PROD5_WORKCELL_ORDER.filter(w => prodDeptSet.has(w)), ...extraWcs];
    const workcellMatrix = wcOrder.map(wc => {
      const counts = {};
      PROD5_LEVEL_KEYS.forEach(lv => { counts[lv] = new Set(); });
      workcellPoolRows.forEach(r => {
        if (r.department !== wc) return;
        const lv = String(r.bonusLevel || '').trim().toLowerCase();
        const nm = String(r.fullName || '').trim();
        if (nm && counts[lv]) counts[lv].add(nm);
      });
      const obj = { key: wc };
      PROD5_LEVEL_KEYS.forEach(lv => { obj[lv] = counts[lv].size; });
      return obj;
    });

    // Thống kê tổng Level 1-2-3 cho dropdown Level
    const l123Set = new Set();
    scopeRows.forEach(r => {
      const lv = String(r.bonusLevel || '').trim().toLowerCase();
      const nm = String(r.fullName || '').trim();
      if (nm && (lv === 'level 1' || lv === 'level 2' || lv === 'level 3')) l123Set.add(nm);
    });

    // Tập dòng sau khi áp dụng lọc Bonus Level và Matrix Cell
    const baseForTable = (fs.matrixFilter && fs.matrixFilter.type === 'WORKCELL') ? workcellPoolRows : scopeRows;
    const filtered = baseForTable.filter(r =>
      matchesProd5BonusLevel(r.bonusLevel, fs.bonusLevel) &&
      matchesProd5MatrixFilter(r, fs.matrixFilter)
    );
    const uniquePeople = new Set(filtered.map(r => String(r.fullName || '').trim()).filter(Boolean));
    const scopePeople = new Set(scopeRows.map(r => String(r.fullName || '').trim()).filter(Boolean));

    // Danh sách chi tiết theo từng Full name khi đang chọn 1 ô ma trận hoặc lọc Level cảnh báo
    const showPeoplePanel = Boolean(fs.matrixFilter) || fs.bonusLevel === 'level 1' || fs.bonusLevel === 'level 2' || fs.bonusLevel === 'level 3' || fs.bonusLevel === 'ALERT_123';
    const alertPeopleMap = new Map();
    if (showPeoplePanel) {
      filtered.forEach(r => {
        const nameKey = String(r.fullName || '').trim();
        if (!nameKey) return;
        let entry = alertPeopleMap.get(nameKey);
        if (!entry) {
          entry = {
            fullName: nameKey,
            departments: new Set(),
            districts: new Set(),
            position: r.position || '',
            adjPremium: r.adjustedPremium || r.personAdjustedPremium || '',
            items: []
          };
          alertPeopleMap.set(nameKey, entry);
        }
        if (r.department) entry.departments.add(r.department);
        if (r.district) entry.districts.add(r.district);
        if (!entry.adjPremium && (r.adjustedPremium || r.personAdjustedPremium)) {
          entry.adjPremium = r.adjustedPremium || r.personAdjustedPremium;
        }
        entry.items.push({
          district: r.district,
          indicator: r.indicator,
          fact: r.fact,
          bonusLevel: r.bonusLevel
        });
      });
    }
    const alertPeopleList = Array.from(alertPeopleMap.values()).sort((a, b) => {
      const dA = Array.from(a.departments)[0] || '';
      const dB = Array.from(b.departments)[0] || '';
      if (dA !== dB) return dA.localeCompare(dB);
      return a.fullName.localeCompare(b.fullName);
    });

    const prodDepts = Array.from(prodDeptSet).sort((a, b) => {
      const rank = (name) => {
        if (name === 'Workcell A') return 1;
        if (name === 'Workcell B') return 2;
        return 10;
      };
      const ra = rank(a), rb = rank(b);
      if (ra !== rb) return ra - rb;
      return a.localeCompare(b);
    });
    const refDepts = Array.from(refDeptSet).sort((a, b) => a.localeCompare(b));

    return {
      tm,
      allRows,
      scopeRows,
      scopePeopleCount: scopePeople.size,
      filtered,
      uniquePeopleCount: uniquePeople.size,
      prodDepts,
      refDepts,
      departments: [...prodDepts, ...refDepts],
      districts: Array.from(distSet).sort((a, b) => a.localeCompare(b)),
      positions: Array.from(posSet).sort((a, b) => a.localeCompare(b)),
      indicators: Array.from(indSet).sort((a, b) => a.localeCompare(b)),
      levels: Array.from(lvlSet).sort((a, b) => b.localeCompare(a)),
      indicatorMatrix,
      workcellMatrix,
      l123PeopleCount: l123Set.size,
      showPeoplePanel,
      alertPeopleList
    };
  }

  function renderProd5MatrixCellHtml(type, rowKey, lvlKey, count, activeMf) {
    const isActive = activeMf && activeMf.type === type && activeMf.key === rowKey && activeMf.level === lvlKey;
    const encKey = encodeURIComponent(rowKey);
    const encLvl = encodeURIComponent(lvlKey);
    if (!count) {
      return `<td class="font-mono" style="padding: 0.36rem 0.45rem; text-align: center; color: #475569; font-size: 0.76rem; border-left: 1px solid rgba(51,65,85,0.45);">0</td>`;
    }
    const colorMap = {
      'level 1': { fg: '#fca5a5', bg: 'rgba(239, 68, 68, 0.2)', activeBg: 'rgba(239, 68, 68, 0.45)', bd: '#f87171' },
      'level 2': { fg: '#fdba74', bg: 'rgba(249, 115, 22, 0.2)', activeBg: 'rgba(249, 115, 22, 0.45)', bd: '#fb923c' },
      'level 3': { fg: '#fde047', bg: 'rgba(245, 158, 11, 0.18)', activeBg: 'rgba(245, 158, 11, 0.42)', bd: '#fbbf24' },
      'level 4': { fg: '#7dd3fc', bg: 'rgba(56, 189, 248, 0.16)', activeBg: 'rgba(56, 189, 248, 0.4)', bd: '#38bdf8' },
      'level 5': { fg: '#6ee7b7', bg: 'rgba(16, 185, 129, 0.16)', activeBg: 'rgba(16, 185, 129, 0.4)', bd: '#34d399' }
    };
    const cm = colorMap[lvlKey] || colorMap['level 3'];
    const lvlNumMatch = String(lvlKey || '').match(/[1-5]/);
    const lvlNum = lvlNumMatch ? lvlNumMatch[0] : '3';
    return `
      <td style="padding: 0.24rem 0.3rem; text-align: center; border-left: 1px solid rgba(51,65,85,0.45);">
        <button
          type="button"
          onclick="window.toggleKpiProd5MatrixCell('${type}', decodeURIComponent('${encKey}'), decodeURIComponent('${encLvl}'))"
          title="Bấm để xem danh sách ${count} Full name (${escProd5Html(rowKey)} • ${escProd5Html(lvlKey)})"
          class="font-mono kpi-matrix-btn kpi-lvl-${lvlNum} ${isActive ? 'is-active' : ''}"
          style="width: 100%; min-width: 42px; padding: 0.22rem 0.35rem; border-radius: 6px; font-size: 0.8rem; font-weight: 900; cursor: pointer; background: ${isActive ? cm.activeBg : cm.bg}; color: ${isActive ? '#ffffff' : cm.fg}; border: ${isActive ? `2px solid ${cm.bd}` : `1px solid ${cm.bd}66`}; box-shadow: ${isActive ? `0 0 10px ${cm.bd}66` : 'none'}; transition: all 0.12s;"
        >
          ${count}
        </button>
      </td>
    `;
  }

  function renderKpiProd5SummaryInnerHtml() {
    const data = getFilteredProd5Data();
    const tm = data.tm;
    const fs = window.KpiProd5FilterState;
    const cs = getKpiCollapseState();
    const periodLabel = (tm && tm.period) ? tm.period : '01-27.12.2026';
    const targetMonthLabel = (tm && tm.targetMonth) ? tm.targetMonth : 'Target measures PROD5 VTP';

    const DEFAULT_LIMIT = 200;
    const isNarrowed = Boolean(fs.matrixFilter) || fs.district !== 'ALL' || fs.position !== 'ALL' || fs.indicator !== 'ALL' || fs.bonusLevel !== 'ALL' || String(fs.search || '').trim() !== '' || (fs.department !== 'ALL' && fs.department !== 'PRODUCTION');
    const displayRows = (isNarrowed || fs.showAllRows) ? data.filtered : data.filtered.slice(0, DEFAULT_LIMIT);
    const hiddenCount = Math.max(0, data.filtered.length - displayRows.length);

    const scopeLabel = fs.department === 'PRODUCTION'
      ? `🏭 Production (${data.prodDepts.length} Workcell)`
      : (fs.department === 'REFERENCE'
        ? `📋 Tham khảo (${data.refDepts.join(' / ')})`
        : (fs.department === 'ALL' ? '🌐 Toàn nhà máy' : `🏢 ${fs.department}`));

    let peoplePanelTitle = '⚠️ DANH SÁCH FULL NAME THEO BỘ LỌC';
    if (fs.matrixFilter) {
      const lvLabel = String(fs.matrixFilter.level || '').toUpperCase();
      peoplePanelTitle = `📊 DANH SÁCH FULL NAME: ${fs.matrixFilter.key} • ${lvLabel}`;
    } else if (fs.bonusLevel === 'level 1') {
      peoplePanelTitle = '🔴 DANH SÁCH FULL NAME ĐANG BỊ LEVEL 1';
    } else if (fs.bonusLevel === 'level 2') {
      peoplePanelTitle = '🟠 DANH SÁCH FULL NAME ĐANG BỊ LEVEL 2';
    } else if (fs.bonusLevel === 'level 3') {
      peoplePanelTitle = '🟡 DANH SÁCH FULL NAME ĐANG BỊ LEVEL 3';
    } else if (fs.bonusLevel === 'ALERT_123') {
      peoplePanelTitle = '⚠️ DANH SÁCH FULL NAME ĐANG BỊ CẢNH BÁO LEVEL 1 – 2 – 3';
    }

    // Nhóm các dòng liền kề theo (department + district + position + fullName) để gộp cột Adjusted % chuẩn như Ảnh số 3
    const blocks = [];
    for (let i = 0; i < displayRows.length; i++) {
      const r = displayRows[i];
      const key = `${r.department}|||${r.district}|||${r.position}|||${r.fullName}`;
      if (blocks.length > 0 && blocks[blocks.length - 1].key === key) {
        blocks[blocks.length - 1].rows.push(r);
        if (!blocks[blocks.length - 1].adjVal && (r.adjustedPremium || r.personAdjustedPremium)) {
          blocks[blocks.length - 1].adjVal = r.adjustedPremium || r.personAdjustedPremium;
        }
      } else {
        blocks.push({
          key,
          adjVal: r.adjustedPremium || r.personAdjustedPremium || '',
          rows: [r]
        });
      }
    }

    let tbodyHtml = '';
    if (displayRows.length === 0) {
      tbodyHtml = `
        <tr>
          <td colspan="14" style="padding: 2rem; text-align: center; color: #94a3b8; font-size: 0.85rem;">
            ${data.allRows.length === 0
              ? '⏳ Chưa có dữ liệu Target measures PROD5 VTP. Hãy bấm nút <strong>Upload Data → Đồng bộ Sheet KPI Data</strong>.'
              : '🔎 Không tìm thấy kết quả KPI nào khớp bộ lọc hiện tại. Thử xóa từ khóa hoặc bấm Đặt lại.'}
          </td>
        </tr>
      `;
    } else {
      tbodyHtml = blocks.map((blk, bIdx) => {
        const span = blk.rows.length;
        const blockBg = bIdx % 2 === 0 ? 'rgba(15, 23, 42, 0.48)' : 'rgba(30, 41, 59, 0.35)';
        const adjNum = parseFloat(String(blk.adjVal || '').replace(',', '.'));
        const adjColor = !isNaN(adjNum)
          ? (adjNum >= 90 ? '#34d399' : (adjNum >= 70 ? '#38bdf8' : (adjNum >= 50 ? '#fbbf24' : '#f87171')))
          : '#cbd5e1';

        return blk.rows.map((r, rIdx) => {
          const topBorder = rIdx === 0 ? 'border-top: 2px solid rgba(56, 189, 248, 0.38);' : 'border-top: 1px solid rgba(51, 65, 85, 0.45);';
          const lvLowRow = String(r.bonusLevel || '').toLowerCase();
          const factStatusCls = lvLowRow.includes('5') ? 'kpi-prod5-fact-ok' : (/[1-4]/.test(lvLowRow) ? 'kpi-prod5-fact-ng' : '');
          const adjStatusCls = !isNaN(adjNum) ? (adjNum >= 100 ? 'kpi-prod5-adj-ok' : 'kpi-prod5-adj-ng') : '';
          return `
            <tr style="background: ${blockBg}; ${topBorder}">
              <td style="padding: 0.42rem 0.55rem; color: #93c5fd; font-weight: 700; white-space: nowrap;">${escProd5Html(r.department)}</td>
              <td style="padding: 0.42rem 0.55rem; color: #e2e8f0; font-weight: 600; white-space: nowrap;">${escProd5Html(r.district)}</td>
              <td style="padding: 0.42rem 0.55rem; color: #cbd5e1; white-space: nowrap;">${escProd5Html(r.position)}</td>
              <td style="padding: 0.42rem 0.6rem; color: #f8fafc; font-weight: 800; white-space: nowrap;">${escProd5Html(r.fullName)}</td>
              <td style="padding: 0.42rem 0.6rem; color: #fde047; font-weight: 700; white-space: nowrap;">${escProd5Html(r.indicator)}</td>
              <td style="padding: 0.42rem 0.45rem; text-align: center; color: #94a3b8; font-weight: 700;">${escProd5Html(r.unit)}</td>
              <td class="font-mono kpi-border-1" style="padding: 0.42rem 0.45rem; text-align: right; color: #fca5a5; white-space: nowrap;">${escProd5Html(r.b1)}</td>
              <td class="font-mono kpi-border-2" style="padding: 0.42rem 0.45rem; text-align: right; color: #fdba74; white-space: nowrap;">${escProd5Html(r.b2)}</td>
              <td class="font-mono kpi-border-3" style="padding: 0.42rem 0.45rem; text-align: right; color: #fde047; white-space: nowrap;">${escProd5Html(r.b3)}</td>
              <td class="font-mono kpi-border-4" style="padding: 0.42rem 0.45rem; text-align: right; color: #7dd3fc; white-space: nowrap;">${escProd5Html(r.b4)}</td>
              <td class="font-mono kpi-border-5" style="padding: 0.42rem 0.45rem; text-align: right; color: #6ee7b7; white-space: nowrap;">${escProd5Html(r.b5)}</td>
              <td class="font-mono ${factStatusCls}" style="padding: 0.42rem 0.55rem; text-align: right; font-weight: 900; color: #ffffff; background: rgba(250, 204, 21, 0.08); border-left: 1px solid rgba(250, 204, 21, 0.28); border-right: 1px solid rgba(250, 204, 21, 0.28); white-space: nowrap;">${escProd5Html(r.fact !== undefined && r.fact !== null && String(r.fact).trim() !== '' ? r.fact : '—')}</td>
              <td style="padding: 0.42rem 0.5rem; text-align: center; white-space: nowrap;">${getProd5BonusLevelBadge(r.bonusLevel)}</td>
              ${rIdx === 0 ? `
                <td rowspan="${span}" class="font-mono ${adjStatusCls}" style="padding: 0.45rem 0.6rem; text-align: center; vertical-align: middle; font-size: 0.92rem; font-weight: 900; color: ${adjColor}; background: rgba(15, 23, 42, 0.72); border-left: 1px solid rgba(71, 85, 105, 0.55); white-space: nowrap;">
                  ${blk.adjVal ? `${escProd5Html(blk.adjVal)}%` : '—'}
                </td>
              ` : ''}
            </tr>
          `;
        }).join('');
      }).join('');
    }

    return `
      <!-- Header Bar -->
      <div class="section-header-row" style="background: linear-gradient(135deg, rgba(15, 23, 42, 0.95), rgba(30, 41, 59, 0.9)); padding: 0.9rem 1.2rem; border-bottom: 1px solid rgba(56, 189, 248, 0.35); display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 0.75rem;">
        <div style="display: flex; align-items: center; gap: 0.7rem; flex-wrap: wrap;">
          <span style="font-size: 1.35rem;">🏆</span>
          <div>
            <div style="display: flex; align-items: center; gap: 0.5rem; flex-wrap: wrap;">
              <h3 style="font-size: 1.02rem; font-weight: 900; color: #38bdf8; margin: 0; letter-spacing: 0.3px;">
                TỔNG HỢP KẾT QUẢ KPI
              </h3>
              <span style="font-size: 0.72rem; font-weight: 800; padding: 0.16rem 0.55rem; border-radius: 999px; background: rgba(250, 204, 21, 0.18); color: #fde047; border: 1px solid rgba(250, 204, 21, 0.5);">
                📅 Kỳ: ${escProd5Html(periodLabel)}
              </span>
              <span style="font-size: 0.72rem; font-weight: 800; padding: 0.16rem 0.55rem; border-radius: 999px; background: rgba(59, 130, 246, 0.2); color: #93c5fd; border: 1px solid rgba(59, 130, 246, 0.45);">
                ${escProd5Html(scopeLabel)}
              </span>
              <span style="font-size: 0.72rem; font-weight: 800; padding: 0.16rem 0.55rem; border-radius: 999px; background: rgba(16, 185, 129, 0.18); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.45);">
                👥 ${data.uniquePeopleCount} nhân sự • ${data.filtered.length.toLocaleString('vi-VN')} / ${data.scopeRows.length.toLocaleString('vi-VN')} dòng
              </span>
            </div>
            <span style="font-size: 0.74rem; color: #94a3b8; margin-top: 0.15rem; display: block;">
              Nguồn dữ liệu trực tiếp từ Sheet <strong>KPI Data</strong> → <strong>Target measures PROD5 VTP</strong> (${escProd5Html(targetMonthLabel)}) — Bấm vào bất kỳ ô số nào trên 2 bảng tổng hợp bên dưới để xem danh sách Full name chi tiết.
            </span>
          </div>
        </div>

        <div style="display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
          <button type="button" onclick="window.copyKpiProd5ToSheet()" style="padding: 0.34rem 0.72rem; border-radius: 7px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(16, 185, 129, 0.18); color: #34d399; border: 1px solid rgba(16, 185, 129, 0.45);">
            📋 Copy Google Sheet
          </button>
          <button type="button" onclick="window.resetKpiProd5Filters()" style="padding: 0.34rem 0.68rem; border-radius: 7px; font-size: 0.75rem; font-weight: 700; cursor: pointer; background: rgba(148, 163, 184, 0.14); color: #cbd5e1; border: 1px solid rgba(148, 163, 184, 0.35);">
            ↺ Đặt lại
          </button>
          <button type="button" class="btn-section-fs" data-fs-target="#kpiSecProd5Summary" onclick="window.toggleSectionFullscreen('#kpiSecProd5Summary', 'Tổng Hợp Kết Quả KPI (PROD5 VTP)')" style="padding: 0.34rem 0.72rem; border-radius: 7px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(245, 158, 11, 0.16); color: #fde047; border: 1px solid rgba(245, 158, 11, 0.45);">
            ⛶ Mở rộng toàn màn hình
          </button>
          <button type="button" id="btnToggleKpiProd5Collapse" onclick="window.toggleKpiSectionCollapse('prod5Collapsed')" style="padding: 0.34rem 0.68rem; border-radius: 7px; font-size: 0.75rem; font-weight: 800; cursor: pointer; background: rgba(148, 163, 184, 0.16); color: #e2e8f0; border: 1px solid rgba(148, 163, 184, 0.4); white-space: nowrap;" title="Thu gọn hoặc mở rộng phần Tổng Hợp Kết Quả KPI">
            ${cs.prod5Collapsed ? '▼ Mở rộng' : '▲ Thu gọn'}
          </button>
        </div>
      </div>

      <div id="kpiSecProd5Body" style="${cs.prod5Collapsed ? 'display: none;' : ''}">
      <!-- 2 BẢNG MA TRẬN TỔNG HỢP THEO ẢNH SỐ 2: (1) INDICATORS x LEVEL 1..5 & (2) WORKCELL x LEVEL 1..5 -->
      <div id="kpiProd5SummaryMatrices" style="padding: 0.8rem 1.15rem; background: rgba(15, 23, 42, 0.78); border-bottom: 1px solid rgba(71, 85, 105, 0.45); display: grid; grid-template-columns: repeat(auto-fit, minmax(430px, 1fr)); gap: 0.9rem;">
        <!-- Bảng Trái: Indicators x Level 1..5 -->
        <div style="background: rgba(2, 6, 23, 0.72); border: 1px solid rgba(56, 189, 248, 0.35); border-radius: 10px; overflow: hidden;">
          <div style="overflow-x: auto;">
            <table id="kpiProd5IndicatorMatrixTable" style="width: 100%; border-collapse: collapse; font-size: 0.76rem;">
              <thead>
                <tr style="background: rgba(30, 41, 59, 0.95); border-bottom: 1.5px solid rgba(56, 189, 248, 0.4);">
                  <th style="padding: 0.48rem 0.65rem; text-align: left; color: #fde047; font-weight: 900; white-space: nowrap;">Indicators (Số Full name)</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #fca5a5; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 1</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #fdba74; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 2</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #fde047; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 3</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #7dd3fc; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 4</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #6ee7b7; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 5</th>
                </tr>
              </thead>
              <tbody>
                ${data.indicatorMatrix.map((row, idx) => `
                  <tr style="border-top: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.45)' : 'rgba(30,41,59,0.28)'};">
                    <td style="padding: 0.38rem 0.65rem; font-weight: 800; color: #f8fafc; white-space: nowrap;">${escProd5Html(row.key)}</td>
                    ${PROD5_LEVEL_KEYS.map(lv => renderProd5MatrixCellHtml('INDICATOR', row.key, lv, row[lv], fs.matrixFilter)).join('')}
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>

        <!-- Bảng Phải: Workcell x Level 1..5 -->
        <div style="background: rgba(2, 6, 23, 0.72); border: 1px solid rgba(168, 85, 247, 0.38); border-radius: 10px; overflow: hidden;">
          <div style="overflow-x: auto;">
            <table id="kpiProd5WorkcellMatrixTable" style="width: 100%; border-collapse: collapse; font-size: 0.76rem;">
              <thead>
                <tr style="background: rgba(30, 41, 59, 0.95); border-bottom: 1.5px solid rgba(168, 85, 247, 0.42);">
                  <th style="padding: 0.48rem 0.65rem; text-align: left; color: #93c5fd; font-weight: 900; white-space: nowrap;">Workcell (Số Full name)</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #fca5a5; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 1</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #fdba74; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 2</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #fde047; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 3</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #7dd3fc; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 4</th>
                  <th style="padding: 0.48rem 0.4rem; text-align: center; color: #6ee7b7; font-weight: 800; border-left: 1px solid rgba(51,65,85,0.5);">Level 5</th>
                </tr>
              </thead>
              <tbody>
                ${data.workcellMatrix.map((row, idx) => `
                  <tr style="border-top: 1px solid rgba(51,65,85,0.45); background: ${idx % 2 === 0 ? 'rgba(15,23,42,0.45)' : 'rgba(30,41,59,0.28)'};">
                    <td style="padding: 0.38rem 0.65rem; font-weight: 800; color: #93c5fd; white-space: nowrap;">${escProd5Html(row.key)}</td>
                    ${PROD5_LEVEL_KEYS.map(lv => renderProd5MatrixCellHtml('WORKCELL', row.key, lv, row[lv], fs.matrixFilter)).join('')}
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- DANH SÁCH FULL NAME CHI TIẾT (HIỆN TỨC THÌ KHI BẤM VÀO Ô SỐ TRÊN 2 BẢNG MA TRẬN HOẶC LỌC LEVEL) -->
      ${data.showPeoplePanel ? `
        <div id="kpiProd5AlertPeoplePanel" style="padding: 0.8rem 1.15rem; background: linear-gradient(135deg, rgba(30, 27, 75, 0.55), rgba(15, 23, 42, 0.94)); border-bottom: 1.5px solid rgba(248, 113, 113, 0.45);">
          <div style="display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.6rem;">
            <div style="font-size: 0.82rem; font-weight: 900; color: #fde047; display: flex; align-items: center; gap: 0.45rem; flex-wrap: wrap;">
              <span>${escProd5Html(peoplePanelTitle)}</span>
              <span style="font-size: 0.72rem; padding: 0.12rem 0.5rem; border-radius: 999px; background: rgba(239, 68, 68, 0.22); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.5);">
                ${data.alertPeopleList.length} Full name
              </span>
            </div>
            <div style="display: flex; align-items: center; gap: 0.4rem;">
              <button type="button" onclick="window.copyKpiProd5AlertPeople()" style="padding: 0.24rem 0.62rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: rgba(16, 185, 129, 0.2); color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.45);">
                📋 Copy DS Full Name
              </button>
              <button type="button" onclick="window.clearKpiProd5MatrixAndAlert()" style="padding: 0.24rem 0.62rem; border-radius: 6px; font-size: 0.72rem; font-weight: 800; cursor: pointer; background: rgba(239, 68, 68, 0.2); color: #fca5a5; border: 1px solid rgba(239, 68, 68, 0.45);">
                ✕ Bỏ chọn ô
              </button>
            </div>
          </div>

          ${data.alertPeopleList.length === 0 ? `
            <div style="padding: 0.75rem; text-align: center; font-size: 0.8rem; color: #34d399; font-weight: 700;">
              ✅ Không có nhân sự nào ở mức này trong phạm vi đang lọc!
            </div>
          ` : `
            <div style="display: grid; grid-template-columns: repeat(auto-fill, minmax(275px, 1fr)); gap: 0.5rem; max-height: 290px; overflow-y: auto; padding-right: 0.2rem;">
              ${data.alertPeopleList.map((p, idx) => {
                const deptsTxt = Array.from(p.departments).join(', ');
                const distsTxt = Array.from(p.districts).join(', ');
                const encName = encodeURIComponent(p.fullName);
                const seenInd = new Set();
                const uniqueInds = [];
                p.items.forEach(it => {
                  const k = `${it.indicator}|||${it.bonusLevel}|||${it.fact}`;
                  if (!seenInd.has(k)) {
                    seenInd.add(k);
                    uniqueInds.push(it);
                  }
                });
                return `
                  <div onclick="window.selectKpiProd5AlertPerson(decodeURIComponent('${encName}'))" title="Bấm để xem toàn bộ chỉ số của ${escProd5Html(p.fullName)} trong bảng chi tiết bên dưới" style="cursor: pointer; padding: 0.52rem 0.68rem; border-radius: 8px; background: rgba(15, 23, 42, 0.88); border: 1px solid rgba(71, 85, 105, 0.6); display: flex; flex-direction: column; gap: 0.28rem;">
                    <div style="display: flex; justify-content: space-between; align-items: center; gap: 0.35rem;">
                      <span style="font-size: 0.8rem; font-weight: 900; color: #f8fafc;">${idx + 1}. ${escProd5Html(p.fullName)}</span>
                      <span class="font-mono" style="font-size: 0.75rem; font-weight: 900; color: #fbbf24; background: rgba(245,158,11,0.16); padding: 0.08rem 0.38rem; border-radius: 4px;">
                        ${p.adjPremium ? `${escProd5Html(p.adjPremium)}%` : '—'}
                      </span>
                    </div>
                    <div style="font-size: 0.69rem; color: #93c5fd; font-weight: 700;">
                      ${escProd5Html(deptsTxt)}${distsTxt ? ` • <span style="color:#cbd5e1;">${escProd5Html(distsTxt)}</span>` : ''}${p.position ? ` • <span style="color:#94a3b8;">${escProd5Html(p.position)}</span>` : ''}
                    </div>
                    <div style="display: flex; flex-wrap: wrap; gap: 0.22rem;">
                      ${uniqueInds.slice(0, 5).map(it => {
                        const lvLow = String(it.bonusLevel || '').toLowerCase();
                        const cStyle = lvLow.includes('1')
                          ? 'background:rgba(239,68,68,0.2); color:#fca5a5; border:1px solid rgba(239,68,68,0.45);'
                          : (lvLow.includes('2')
                            ? 'background:rgba(249,115,22,0.22); color:#fdba74; border:1px solid rgba(249,115,22,0.45);'
                            : (lvLow.includes('3')
                              ? 'background:rgba(245,158,11,0.2); color:#fde047; border:1px solid rgba(245,158,11,0.45);'
                              : (lvLow.includes('4')
                                ? 'background:rgba(56,189,248,0.18); color:#7dd3fc; border:1px solid rgba(56,189,248,0.45);'
                                : 'background:rgba(16,185,129,0.18); color:#6ee7b7; border:1px solid rgba(16,185,129,0.45);')));
                        return `<span style="font-size: 0.66rem; font-weight: 700; padding: 0.08rem 0.35rem; border-radius: 4px; ${cStyle}">${escProd5Html(it.indicator)}: <b>${escProd5Html(it.fact)}</b> (${escProd5Html(it.bonusLevel)})</span>`;
                      }).join('')}
                      ${uniqueInds.length > 5 ? `<span style="font-size:0.65rem; color:#94a3b8;">+${uniqueInds.length - 5} chỉ số</span>` : ''}
                    </div>
                  </div>
                `;
              }).join('')}
            </div>
          `}
        </div>
      ` : ''}

      <!-- Filter Bar tra cứu nhanh -->
      <div style="padding: 0.75rem 1.15rem; background: rgba(2, 6, 23, 0.55); border-bottom: 1px solid rgba(71, 85, 105, 0.45); display: flex; flex-wrap: wrap; align-items: center; gap: 0.55rem;">
        <div style="display: inline-flex; align-items: center; gap: 0.3rem;">
          <span style="font-size: 0.73rem; font-weight: 700; color: #93c5fd;">🏢 Department:</span>
          <select id="kpiProd5DeptSelect" onchange="window.updateKpiProd5Filter('department', this.value)" style="padding: 0.34rem 0.55rem; border-radius: 7px; font-size: 0.76rem; font-weight: 800; background: #0f172a; color: #f8fafc; border: 1px solid rgba(96, 165, 250, 0.55); cursor: pointer;">
            <optgroup label="🏭 PRODUCTION (SẢN XUẤT — WORKCELL)">
              <option value="PRODUCTION" ${fs.department === 'PRODUCTION' ? 'selected' : ''}>🏭 Production — Tất cả Workcell (${data.prodDepts.length})</option>
              ${data.prodDepts.map(d => `<option value="${escProd5Html(d)}" ${fs.department === d ? 'selected' : ''}>&nbsp;&nbsp;↳ ${escProd5Html(d)}</option>`).join('')}
            </optgroup>
            <optgroup label="📋 THAM KHẢO (ETD / QD / WH)">
              <option value="REFERENCE" ${fs.department === 'REFERENCE' ? 'selected' : ''}>📋 Tham khảo — Tất cả (${data.refDepts.join(', ')})</option>
              ${data.refDepts.map(d => `<option value="${escProd5Html(d)}" ${fs.department === d ? 'selected' : ''}>&nbsp;&nbsp;↳ ${escProd5Html(d)}</option>`).join('')}
            </optgroup>
            <optgroup label="🌐 TOÀN NHÀ MÁY">
              <option value="ALL" ${fs.department === 'ALL' ? 'selected' : ''}>🌐 Tất cả Department (${data.departments.length})</option>
            </optgroup>
          </select>
        </div>

        <div style="display: inline-flex; align-items: center; gap: 0.3rem;">
          <span style="font-size: 0.73rem; font-weight: 700; color: #cbd5e1;">📍 District:</span>
          <select onchange="window.updateKpiProd5Filter('district', this.value)" style="padding: 0.34rem 0.55rem; border-radius: 7px; font-size: 0.76rem; font-weight: 700; background: #0f172a; color: #f8fafc; border: 1px solid rgba(100, 116, 139, 0.5); max-width: 175px; cursor: pointer;">
            <option value="ALL" ${fs.district === 'ALL' ? 'selected' : ''}>Tất cả District (${data.districts.length})</option>
            ${data.districts.map(d => `<option value="${escProd5Html(d)}" ${fs.district === d ? 'selected' : ''}>${escProd5Html(d)}</option>`).join('')}
          </select>
        </div>

        <div style="display: inline-flex; align-items: center; gap: 0.3rem;">
          <span style="font-size: 0.73rem; font-weight: 700; color: #cbd5e1;">👤 Position:</span>
          <select onchange="window.updateKpiProd5Filter('position', this.value)" style="padding: 0.34rem 0.55rem; border-radius: 7px; font-size: 0.76rem; font-weight: 700; background: #0f172a; color: #f8fafc; border: 1px solid rgba(100, 116, 139, 0.5); max-width: 160px; cursor: pointer;">
            <option value="ALL" ${fs.position === 'ALL' ? 'selected' : ''}>Tất cả Chức vụ</option>
            ${data.positions.map(p => `<option value="${escProd5Html(p)}" ${fs.position === p ? 'selected' : ''}>${escProd5Html(p)}</option>`).join('')}
          </select>
        </div>

        <div style="display: inline-flex; align-items: center; gap: 0.3rem;">
          <span style="font-size: 0.73rem; font-weight: 700; color: #fde047;">📌 Indicator:</span>
          <select onchange="window.updateKpiProd5Filter('indicator', this.value)" style="padding: 0.34rem 0.55rem; border-radius: 7px; font-size: 0.76rem; font-weight: 700; background: #0f172a; color: #fde047; border: 1px solid rgba(245, 158, 11, 0.4); max-width: 185px; cursor: pointer;">
            <option value="ALL" ${fs.indicator === 'ALL' ? 'selected' : ''}>Tất cả Chỉ số (${data.indicators.length})</option>
            ${data.indicators.map(ind => `<option value="${escProd5Html(ind)}" ${fs.indicator === ind ? 'selected' : ''}>${escProd5Html(ind)}</option>`).join('')}
          </select>
        </div>

        <div style="display: inline-flex; align-items: center; gap: 0.3rem;">
          <span style="font-size: 0.73rem; font-weight: 700; color: #6ee7b7;">🏅 Level:</span>
          <select onchange="window.updateKpiProd5Filter('bonusLevel', this.value)" style="padding: 0.34rem 0.55rem; border-radius: 7px; font-size: 0.76rem; font-weight: 700; background: #0f172a; color: #6ee7b7; border: 1px solid rgba(16, 185, 129, 0.45); cursor: pointer;">
            <option value="ALL" ${fs.bonusLevel === 'ALL' ? 'selected' : ''}>Tất cả Level</option>
            <option value="ALERT_123" ${fs.bonusLevel === 'ALERT_123' ? 'selected' : ''}>⚠️ Cảnh báo Level 1–2–3 (${data.l123PeopleCount} người)</option>
            ${data.levels.map(lv => `<option value="${escProd5Html(lv)}" ${fs.bonusLevel === lv ? 'selected' : ''}>${escProd5Html(lv)}</option>`).join('')}
          </select>
        </div>

        <div style="flex: 1; min-width: 220px;">
          <input
            type="text"
            id="kpiProd5SearchInput"
            value="${escProd5Html(fs.search || '')}"
            oninput="window.handleKpiProd5Search(this.value)"
            placeholder="🔎 Tìm theo Họ tên (VD: Duong Dinh Can), Bộ phận, Chỉ số..."
            style="width: 100%; box-sizing: border-box; padding: 0.38rem 0.72rem; border-radius: 7px; font-size: 0.78rem; font-weight: 600; background: #020617; color: #f8fafc; border: 1px solid rgba(56, 189, 248, 0.5);"
          />
        </div>
      </div>

      <!-- Bảng Tổng Hợp Kết Quả KPI (Khớp cấu trúc 14 cột Ảnh số 3) -->
      <div style="overflow-x: auto; max-height: 680px; overflow-y: auto;">
        <table style="width: 100%; border-collapse: collapse; font-size: 0.77rem;">
          <thead style="position: sticky; top: 0; z-index: 15;">
            <tr style="background: #0b1224; border-bottom: 1px solid rgba(71, 85, 105, 0.5);">
              <th colspan="11" style="padding: 0.25rem 0.5rem; text-align: left; font-size: 0.7rem; color: #94a3b8; font-weight: 700;">
                ${escProd5Html(targetMonthLabel)}
              </th>
              <th style="padding: 0.3rem 0.5rem; text-align: center; background: #facc15; color: #0f172a; font-weight: 900; font-size: 0.75rem; border: 1.5px solid #2563eb; white-space: nowrap;">
                ${escProd5Html(periodLabel)}
              </th>
              <th colspan="2" style="padding: 0.25rem 0.5rem; text-align: center; font-size: 0.7rem; color: #94a3b8; font-weight: 700;">
                Đánh Giá Mức Thưởng KPI
              </th>
            </tr>
            <tr style="background: #0f172a; border-bottom: 2px solid rgba(56, 189, 248, 0.45); color: #cbd5e1; font-size: 0.73rem;">
              <th style="padding: 0.52rem 0.55rem; text-align: left; white-space: nowrap;">Department</th>
              <th style="padding: 0.52rem 0.55rem; text-align: left; white-space: nowrap;">District</th>
              <th style="padding: 0.52rem 0.55rem; text-align: left; white-space: nowrap;">Position</th>
              <th style="padding: 0.52rem 0.6rem; text-align: left; color: #f8fafc; white-space: nowrap;">Full name</th>
              <th style="padding: 0.52rem 0.6rem; text-align: left; color: #fde047; white-space: nowrap;">Indicator</th>
              <th style="padding: 0.52rem 0.45rem; text-align: center; white-space: nowrap;">Unit of target</th>
              <th style="padding: 0.52rem 0.45rem; text-align: right; color: #fca5a5; white-space: nowrap;">1 border</th>
              <th style="padding: 0.52rem 0.45rem; text-align: right; color: #fdba74; white-space: nowrap;">2 border</th>
              <th style="padding: 0.52rem 0.45rem; text-align: right; color: #fde047; white-space: nowrap;">3 border</th>
              <th style="padding: 0.52rem 0.45rem; text-align: right; color: #7dd3fc; white-space: nowrap;">4 border</th>
              <th style="padding: 0.52rem 0.45rem; text-align: right; color: #6ee7b7; white-space: nowrap;">5 border</th>
              <th style="padding: 0.52rem 0.55rem; text-align: right; color: #fde047; background: rgba(250, 204, 21, 0.14); white-space: nowrap;">Fact</th>
              <th style="padding: 0.52rem 0.5rem; text-align: center; color: #38bdf8; white-space: nowrap;">Bonus level for<br>each indicator</th>
              <th style="padding: 0.52rem 0.6rem; text-align: center; color: #34d399; white-space: nowrap;">Adjusted % of<br>premium for<br>ALL indicators</th>
            </tr>
          </thead>
          <tbody>
            ${tbodyHtml}
          </tbody>
        </table>
      </div>

      ${hiddenCount > 0 ? `
        <div style="padding: 0.65rem 1rem; background: rgba(15, 23, 42, 0.85); border-top: 1px solid rgba(71, 85, 105, 0.45); display: flex; justify-content: center; align-items: center; gap: 0.75rem; flex-wrap: wrap;">
          <span style="font-size: 0.76rem; color: #94a3b8;">
            Đang hiển thị <strong>${displayRows.length}</strong> / <strong>${data.filtered.length.toLocaleString('vi-VN')}</strong> dòng (hãy chọn Workcell / gõ Họ tên để tra cứu tức thì hoặc bấm nút bên cạnh):
          </span>
          <button type="button" onclick="window.toggleKpiProd5ShowAll()" style="padding: 0.32rem 0.85rem; border-radius: 7px; font-size: 0.76rem; font-weight: 800; cursor: pointer; background: rgba(56, 189, 248, 0.2); color: #7dd3fc; border: 1px solid rgba(56, 189, 248, 0.5);">
            📂 Hiển thị tất cả ${data.filtered.length.toLocaleString('vi-VN')} dòng (+${hiddenCount})
          </button>
        </div>
      ` : ''}
      </div>
    `;
  }

  function rerenderKpiProd5Only(preserveSearchFocus = false) {
    let caret = null;
    if (preserveSearchFocus) {
      const inp = document.getElementById('kpiProd5SearchInput');
      if (inp) caret = typeof inp.selectionStart === 'number' ? inp.selectionStart : inp.value.length;
    }
    const secEl = document.getElementById('kpiSecProd5Summary');
    if (secEl) {
      secEl.innerHTML = renderKpiProd5SummaryInnerHtml();
    }
    if (preserveSearchFocus) {
      const inp2 = document.getElementById('kpiProd5SearchInput');
      if (inp2) {
        inp2.focus();
        if (caret !== null) {
          try { inp2.setSelectionRange(caret, caret); } catch (e) {}
        }
      }
    }
  }

  window.updateKpiProd5Filter = function(key, val) {
    window.KpiProd5FilterState[key] = val;
    window.KpiProd5FilterState.matrixFilter = null;
    if (key === 'department') {
      window.KpiProd5FilterState.district = 'ALL';
    }
    rerenderKpiProd5Only(false);
  };

  window.toggleKpiProd5MatrixCell = function(type, rowKey, lvlKey) {
    const cur = window.KpiProd5FilterState.matrixFilter;
    if (cur && cur.type === type && cur.key === rowKey && cur.level === lvlKey) {
      window.KpiProd5FilterState.matrixFilter = null;
    } else {
      window.KpiProd5FilterState.matrixFilter = { type, key: rowKey, level: lvlKey };
      window.KpiProd5FilterState.bonusLevel = 'ALL';
    }
    rerenderKpiProd5Only(false);
  };

  window.clearKpiProd5MatrixAndAlert = function() {
    window.KpiProd5FilterState.matrixFilter = null;
    window.KpiProd5FilterState.bonusLevel = 'ALL';
    rerenderKpiProd5Only(false);
  };

  window.toggleKpiProd5LevelAlert = function(targetLvl) {
    window.KpiProd5FilterState.matrixFilter = null;
    const cur = window.KpiProd5FilterState.bonusLevel;
    if (targetLvl === 'ALL' || cur === targetLvl) {
      window.KpiProd5FilterState.bonusLevel = 'ALL';
    } else {
      window.KpiProd5FilterState.bonusLevel = targetLvl;
    }
    rerenderKpiProd5Only(false);
  };

  window.selectKpiProd5AlertPerson = function(fullName) {
    if (!fullName) return;
    window.KpiProd5FilterState.search = fullName;
    window.KpiProd5FilterState.bonusLevel = 'ALL';
    window.KpiProd5FilterState.matrixFilter = null;
    rerenderKpiProd5Only(false);
  };

  window.copyKpiProd5AlertPeople = function() {
    const data = getFilteredProd5Data();
    const lines = ['STT\tFull name\tDepartment\tDistrict\tPosition\tAdjusted %\tCác chỉ số'];
    data.alertPeopleList.forEach((p, idx) => {
      const inds = p.items.map(it => `${it.indicator}=${it.fact} (${it.bonusLevel})`).join(' | ');
      lines.push([
        idx + 1,
        p.fullName,
        Array.from(p.departments).join(', '),
        Array.from(p.districts).join(', '),
        p.position,
        p.adjPremium ? `${p.adjPremium}%` : '',
        inds
      ].join('\t'));
    });
    const tsv = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        if (window.showToast) window.showToast('success', `📋 Đã copy danh sách ${data.alertPeopleList.length} Full name vào bộ nhớ tạm!`);
      }).catch(() => {});
    }
  };

  window.handleKpiProd5Search = function(val) {
    window.KpiProd5FilterState.search = val || '';
    rerenderKpiProd5Only(true);
  };

  window.resetKpiProd5Filters = function() {
    window.KpiProd5FilterState = {
      department: 'PRODUCTION',
      district: 'ALL',
      position: 'ALL',
      indicator: 'ALL',
      bonusLevel: 'ALL',
      matrixFilter: null,
      search: '',
      showAllRows: false
    };
    rerenderKpiProd5Only(false);
  };

  window.toggleKpiProd5ShowAll = function() {
    window.KpiProd5FilterState.showAllRows = !window.KpiProd5FilterState.showAllRows;
    rerenderKpiProd5Only(false);
  };

  window.copyKpiProd5ToSheet = function() {
    const data = getFilteredProd5Data();
    const header = [
      'Department', 'District', 'Position', 'Full name', 'Indicator', 'Unit of target',
      '1 border', '2 border', '3 border', '4 border', '5 border',
      `Fact (${(data.tm && data.tm.period) || ''})`,
      'Bonus level for each indicator', 'Adjusted % of premium for ALL indicators'
    ];
    const lines = [header.join('\t')];
    data.filtered.forEach(r => {
      lines.push([
        r.department, r.district, r.position, r.fullName, r.indicator, r.unit,
        r.b1, r.b2, r.b3, r.b4, r.b5, r.fact, r.bonusLevel,
        r.adjustedPremium || r.personAdjustedPremium || ''
      ].join('\t'));
    });
    const tsv = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(tsv).then(() => {
        if (window.showToast) window.showToast('success', `📋 Đã copy ${data.filtered.length} dòng Tổng Hợp Kết Quả KPI vào bộ nhớ tạm!`);
      }).catch(() => {});
    }
  };

})();
