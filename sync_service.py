#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AJAX PROPLAN MES - GOOGLE SHEETS LIVE DATA SYNC SERVICE
Fetches Data_Mass from Google Sheets, parses Master Production Schedule,
and generates js/datamass-data.js with clean weekly cycles and model quantities.
"""

import csv
import io
import json
import os
import ssl
import sys
import time
import urllib.parse
import urllib.request

SHEET_ID = '1wtuLHVwH4U4OfJ3bKQjTgC13g8EZfZePOyLnqnWzfl4'
DATA_MASS_WCB_GID = '1404131818'
DATA_MASS_WCA_GID = '251923726'
DATA_MASS_GID = DATA_MASS_WCB_GID
MANPOWER_GID = '1491986705'
INVENTORY_1C_GID = '629613225'
MASS_HISTORY_GID = '568706266'
CLIPS_ALLS_GID = '997908205'
KPI_DATA_GID = '56968671'
WORKSPACE_DIR = os.path.dirname(os.path.abspath(__file__))
DATAMASS_V00_JSON_FILE = os.path.join(WORKSPACE_DIR, 'datamass_data_v00.json')
DATAMASS_V01_JSON_FILE = os.path.join(WORKSPACE_DIR, 'datamass_data_v01.json')
OUTPUT_FILE = os.path.join(WORKSPACE_DIR, 'js', 'datamass-data.js')
MANPOWER_JSON_FILE = os.path.join(WORKSPACE_DIR, 'manpower_data.json')
INVENTORY_1C_JSON_FILE = os.path.join(WORKSPACE_DIR, 'inventory_1c_data.json')
INVENTORY_1C_JS_FILE = os.path.join(WORKSPACE_DIR, 'js', 'inventory-1c-data.js')
MASS_HISTORY_JSON_FILE = os.path.join(WORKSPACE_DIR, 'mass_history_data.json')
MASS_HISTORY_JS_FILE = os.path.join(WORKSPACE_DIR, 'js', 'mass-history-data.js')
HARDTEST_JSON_FILE = os.path.join(WORKSPACE_DIR, 'hardtest_data.json')
HARDTEST_JS_FILE = os.path.join(WORKSPACE_DIR, 'js', 'hardtest-capacity-data.js')
CLIPS_ALLS_JSON_FILE = os.path.join(WORKSPACE_DIR, 'clips_alls_data.json')
CLIPS_ALLS_HISTORY_JSON_FILE = os.path.join(WORKSPACE_DIR, 'clips_alls_history.json')
CLIPS_ALLS_JS_FILE = os.path.join(WORKSPACE_DIR, 'js', 'clips-alls-data.js')
KPI_JSON_FILE = os.path.join(WORKSPACE_DIR, 'kpi_data.json')
KPI_JS_FILE = os.path.join(WORKSPACE_DIR, 'js', 'kpi-data.js')
ISSUE_RECORD_JSON_FILE = os.path.join(WORKSPACE_DIR, 'issue_record_data.json')
ISSUE_RECORD_JS_FILE = os.path.join(WORKSPACE_DIR, 'js', 'issue-record-data.js')
STATUS_FILE = os.path.join(WORKSPACE_DIR, 'sync_status.json')

def fetch_and_parse_manpower(ctx):
    """
    Tải và bóc tách dữ liệu nhân lực theo thời gian thực từ sheet 'Man-SFPD'.
    - Bóc tách ĐỘNG (Dynamic Header Scanning): Tự động quét dòng 'Line' để nhận diện các Line và Kíp A/B/C/D.
    - Quy tắc: Nếu cột thuộc Shift A/B/C/D -> đi theo kíp (Assembly & Hard Test của kíp đó).
              Nếu cột thuộc phần Hành chính -> tính là Line hành chính (HC).
    - Tự động lấy nhân lực trực tiếp từ dòng 'Nhân Lực Trực Tiếp' và tổng gross từ dòng 'TOTAL'.
    """
    urls = [
        f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid={MANPOWER_GID}',
        f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&gid={MANPOWER_GID}'
    ]
    content = None
    for url in urls:
        for attempt in range(2):
            try:
                req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
                with urllib.request.urlopen(req, context=ctx, timeout=25) as resp:
                    content = resp.read().decode('utf-8', errors='ignore')
                    if content and len(content.splitlines()) >= 10:
                        break
            except Exception as e:
                pass
        if content and len(content.splitlines()) >= 10:
            break

    if not content or len(content.splitlines()) < 10:
        if os.path.exists(MANPOWER_JSON_FILE):
            with open(MANPOWER_JSON_FILE, 'r', encoding='utf-8') as mf:
                return json.load(mf)
        return {}

    reader = list(csv.reader(content.splitlines()))

    def parse_num(v):
        if not v:
            return 0.0
        try:
            return float(str(v).strip().replace(',', ''))
        except:
            return 0.0

    # 1. Tìm các hàng trọng yếu theo nhãn
    rows_by_label = {}
    row_line = None
    for r in reader:
        for col_idx in range(min(5, len(r))):
            lbl = r[col_idx].strip()
            if lbl:
                if lbl == 'Line' and not row_line:
                    row_line = r
                if lbl not in rows_by_label:
                    rows_by_label[lbl] = r

    row_direct = rows_by_label.get('Nhân Lực Trực Tiếp', [])
    row_total  = rows_by_label.get('TOTAL', [])
    row_leader = rows_by_label.get('SFPD Line Leader', [])
    row_feeder = rows_by_label.get('Hard Test Feeder', [])
    row_cr     = rows_by_label.get('Cleanroom Operator', [])
    row_ht_op  = rows_by_label.get('Hard Test Operator', [])

    if not row_line:
        if os.path.exists(MANPOWER_JSON_FILE):
            with open(MANPOWER_JSON_FILE, 'r', encoding='utf-8') as mf:
                return json.load(mf)
        return {}

    result = {
        'A': {'shift': 'A', 'name': 'Shift A', 'lines': [], 'assyDirect': 0.0, 'assyTotal': 0.0, 'assyLinesDirect': {}, 'assyLinesTotal': {}, 'htDirect': 0.0, 'htTotal': 0.0, 'htBreakdown': {'cleanroom': 0.0, 'operator': 0.0, 'feeder': 0.0, 'leader': 0.0}},
        'B': {'shift': 'B', 'name': 'Shift B', 'lines': [], 'assyDirect': 0.0, 'assyTotal': 0.0, 'assyLinesDirect': {}, 'assyLinesTotal': {}, 'htDirect': 0.0, 'htTotal': 0.0, 'htBreakdown': {'cleanroom': 0.0, 'operator': 0.0, 'feeder': 0.0, 'leader': 0.0}},
        'C': {'shift': 'C', 'name': 'Shift C', 'lines': [], 'assyDirect': 0.0, 'assyTotal': 0.0, 'assyLinesDirect': {}, 'assyLinesTotal': {}, 'htDirect': 0.0, 'htTotal': 0.0, 'htBreakdown': {'cleanroom': 0.0, 'operator': 0.0, 'feeder': 0.0, 'leader': 0.0}},
        'D': {'shift': 'D', 'name': 'Shift D', 'lines': [], 'assyDirect': 0.0, 'assyTotal': 0.0, 'assyLinesDirect': {}, 'assyLinesTotal': {}, 'htDirect': 0.0, 'htTotal': 0.0, 'htBreakdown': {'cleanroom': 0.0, 'operator': 0.0, 'feeder': 0.0, 'leader': 0.0}},
        'HC': {'shift': 'HC', 'name': 'Hành Chính', 'lines': [], 'assyDirect': 0.0, 'assyTotal': 0.0, 'assyLinesDirect': {}, 'assyLinesTotal': {}, 'htDirect': 0.0, 'htTotal': 0.0, 'htBreakdown': {'cleanroom': 0.0, 'operator': 0.0, 'feeder': 0.0, 'leader': 0.0}, 'workShift': 'Day', 'workingDays': 'Mon-Fri'}
    }

    current_section = 'A'
    for col_idx in range(2, len(row_line)):
        header = row_line[col_idx].strip()
        header_clean = ' '.join(header.split()).lower()
        
        # Nhận diện mốc chuyển Section ca
        if 'shift a' in header_clean or 'kíp a' in header_clean:
            current_section = 'B'
            continue
        elif 'shift b' in header_clean or 'kíp b' in header_clean:
            current_section = 'C'
            continue
        elif 'shift c' in header_clean or 'kíp c' in header_clean:
            current_section = 'D'
            continue
        elif 'shift d' in header_clean or 'kíp d' in header_clean:
            current_section = 'HC'
            continue
        elif 'hành chính' in header_clean or header_clean == 'hc':
            current_section = 'HC'
            d_val = parse_num(row_direct[col_idx]) if col_idx < len(row_direct) else 0.0
            t_val = parse_num(row_total[col_idx]) if col_idx < len(row_total) else 0.0
            if d_val > 0 or t_val > 0:
                result['HC']['assyDirect'] = d_val
                result['HC']['assyTotal'] = t_val
                if 'HC' not in result['HC']['lines']:
                    result['HC']['lines'].append('HC')
                result['HC']['assyLinesDirect']['HC'] = d_val
                result['HC']['assyLinesTotal']['HC'] = t_val
            continue

        if not header:
            continue

        d_val = parse_num(row_direct[col_idx]) if col_idx < len(row_direct) else 0.0
        t_val = parse_num(row_total[col_idx]) if col_idx < len(row_total) else 0.0

        # Kiểm tra nếu là cột Hard Test
        if 'hard test' in header_clean:
            target_shift = current_section
            if target_shift in ['A', 'B', 'C', 'D']:
                result[target_shift]['htDirect'] = d_val
                result[target_shift]['htTotal'] = t_val
                result[target_shift]['htBreakdown'] = {
                    'cleanroom': parse_num(row_cr[col_idx]) if col_idx < len(row_cr) else 0.0,
                    'operator': parse_num(row_ht_op[col_idx]) if col_idx < len(row_ht_op) else 0.0,
                    'feeder': parse_num(row_feeder[col_idx]) if col_idx < len(row_feeder) else 0.0,
                    'leader': parse_num(row_leader[col_idx]) if col_idx < len(row_leader) else 0.0
                }
            continue

        # Kiểm tra nếu là cột Assembly
        if 'assembly' in header_clean or 'line' in header_clean:
            parts = header.split()
            line_id = parts[-1].upper() if parts else header.upper()
            
            # Phân loại Kíp hay Hành Chính:
            # "Nếu là Shift A/B/C/D là đi theo kíp , Nếu bên phần Hành chính thì tính là Line hành chính"
            if current_section == 'HC' or 'hành chính' in header_clean or 'hc' in header_clean:
                target_shift = 'HC'
            elif line_id.endswith('A') and current_section == 'A':
                target_shift = 'A'
            elif line_id.endswith('B') and current_section == 'B':
                target_shift = 'B'
            elif line_id.endswith('C') and current_section == 'C':
                target_shift = 'C'
            elif line_id.endswith('D') and current_section == 'D':
                target_shift = 'D'
            else:
                target_shift = current_section

            if target_shift in result:
                if line_id not in result[target_shift]['lines']:
                    result[target_shift]['lines'].append(line_id)
                result[target_shift]['assyLinesDirect'][line_id] = d_val
                result[target_shift]['assyLinesTotal'][line_id] = t_val
                result[target_shift]['assyDirect'] += d_val
                result[target_shift]['assyTotal'] += t_val

    # Đảm bảo dữ liệu hợp lệ (nếu bất kỳ shift nào bị rỗng, giữ fallback an toàn)
    if not result['A']['lines']:
        if os.path.exists(MANPOWER_JSON_FILE):
            with open(MANPOWER_JSON_FILE, 'r', encoding='utf-8') as mf:
                return json.load(mf)

    return result

    return result

def fetch_and_parse_inventory_1c(ctx):
    """
    Tải và bóc tách dữ liệu tồn kho WIP theo thời gian thực từ sheet 'Inventory 1C'.
    Đặc biệt: Lấy chính xác dữ liệu từ cột 'Final balance' theo từng mặt hàng và từng kho.
    Hỗ trợ tra cứu nhanh cả theo Mã Code (Material Code) và Tên Nomenclature.
    """
    import urllib.parse
    url = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('Inventory 1C')
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=45) as resp:
            content = resp.read().decode('utf-8', errors='ignore')
    except Exception as e:
        print(f"Lưu ý: Không tải được sheet=Inventory 1C ({e}), thử export qua GID...")
        url_fb = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid={INVENTORY_1C_GID}'
        req_fb = urllib.request.Request(url_fb, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req_fb, context=ctx, timeout=35) as resp_fb:
            content = resp_fb.read().decode('utf-8', errors='ignore')

    reader = csv.reader(content.splitlines())
    inv_by_nomen = {}
    inv_by_code = {}
    all_nomens = set()
    current_wh = ''
    total_stock_all = 0.0
    final_bal_idx = 6  # Cột Final balance chuẩn trong sheet Inventory 1C (cột G, 0-indexed = 6)
    code_idx = 2       # Cột Code trong sheet Inventory 1C (cột C, 0-indexed = 2)
    sheet_update_date_raw = ''
    sheet_update_time_raw = ''

    for r in reader:
        if not r:
            continue
        col0_check = r[0].strip() if len(r) > 0 else ''
        # Nhận diện dòng thời gian cập nhật của Sheet Inventory 1C: ['Update:', '12/8/2026', '', 'Time', '3:12:00 AM']
        if col0_check.lower().startswith('update'):
            if len(r) > 1 and r[1].strip():
                sheet_update_date_raw = r[1].strip()
            for idx_c, cell_v in enumerate(r):
                if cell_v.strip().lower().startswith('time'):
                    for nxt in r[idx_c + 1:]:
                        if nxt.strip():
                            sheet_update_time_raw = nxt.strip()
                            break
                    break
            if not sheet_update_time_raw and len(r) > 4 and r[4].strip():
                sheet_update_time_raw = r[4].strip()
            continue

        # Bỏ qua dòng tiêu đề phụ 'Warehouse' / 'Nomenclature'
        if col0_check.lower() in ('warehouse', 'nomenclature'):
            lower_row_chk = [c.strip().lower() for c in r]
            if any('final balance' in c for c in lower_row_chk):
                for i, c in enumerate(r):
                    c_low = c.strip().lower()
                    if 'final balance' in c_low:
                        final_bal_idx = i
                    elif c_low.startswith('code'):
                        code_idx = i
            continue

        # Tự động nhận diện cột Final balance và Code từ hàng tiêu đề
        lower_row = [c.strip().lower() for c in r]
        if any('final balance' in c for c in lower_row):
            for i, c in enumerate(r):
                c_low = c.strip().lower()
                if 'final balance' in c_low:
                    final_bal_idx = i
                elif c_low.startswith('code'):
                    code_idx = i
            continue

        col0 = r[0].strip()
        if not col0:
            continue

        unit_str = r[1].strip() if len(r) > 1 else ''
        code_raw = r[code_idx].strip() if len(r) > code_idx else ''
        arr_str = r[4].strip() if len(r) > 4 else ''
        exp_str = r[5].strip() if len(r) > 5 else ''
        val_str = r[final_bal_idx].replace(',', '').strip() if len(r) > final_bal_idx else ''

        # Quy tắc nhận diện dòng Header phân tách kho:
        # Tên kho ở cột 0, không có đơn vị (unit) và không có mã code, có số tổng ở các cột Arrival/Expense/Final balance
        if not unit_str and not code_raw and (arr_str or exp_str or val_str):
            current_wh = col0
            continue

        all_nomens.add(col0)
        nomen = col0

        if not val_str:
            continue
        try:
            val = float(val_str)
        except:
            continue
        if val == 0:
            continue

        # 1. Lưu theo Tên Nomenclature
        if nomen not in inv_by_nomen:
            inv_by_nomen[nomen] = {
                'nomen': nomen,
                'code': code_raw,
                'total': 0.0,
                'warehouses': {}
            }
        inv_by_nomen[nomen]['total'] = round(inv_by_nomen[nomen]['total'] + val, 2)
        inv_by_nomen[nomen]['warehouses'][current_wh] = round(inv_by_nomen[nomen]['warehouses'].get(current_wh, 0.0) + val, 2)
        if code_raw and not inv_by_nomen[nomen]['code']:
            inv_by_nomen[nomen]['code'] = code_raw

        # 2. Lưu theo Mã Code (đệm số 9 chữ số và dạng thường)
        if code_raw:
            code_clean = code_raw.lstrip('0')
            code_pad9 = code_clean.zfill(9) if code_clean.isdigit() else code_raw
            for k in set([code_raw, code_clean, code_pad9]):
                if k not in inv_by_code:
                    inv_by_code[k] = {
                        'nomen': nomen,
                        'code': code_raw,
                        'total': 0.0,
                        'warehouses': {}
                    }
                inv_by_code[k]['total'] = round(inv_by_code[k]['total'] + val, 2)
                inv_by_code[k]['warehouses'][current_wh] = round(inv_by_code[k]['warehouses'].get(current_wh, 0.0) + val, 2)

        total_stock_all += val

    # Bổ sung trường tiện ích phân tách rõ theo WCA (A workcell), WCB (B workcell) và kho chung
    for m in [inv_by_nomen, inv_by_code]:
        for k, v in m.items():
            whs = v.get('warehouses', {})
            wh_asm_a = 0.0
            wh_ht_a = 0.0
            wh_pkg_a = 0.0
            wh_lt_a = 0.0
            wh_rep_semi_a = 0.0
            wh_total_a = 0.0

            wh_asm_b = 0.0
            wh_ht_b = 0.0
            wh_pkg_b = 0.0
            wh_rep_semi_b = 0.0
            wh_total_b = 0.0

            wh_rep_board_uea = 0.0
            wh_components = 0.0

            for wn, wq in whs.items():
                wl = wn.lower()
                qf = float(wq or 0.0)
                if wl.startswith('a workcell'):
                    wh_total_a += qf
                    if 'assembly' in wl:
                        wh_asm_a += qf
                    elif 'hard test' in wl:
                        wh_ht_a += qf
                    elif 'pkg' in wl:
                        wh_pkg_a += qf
                    elif 'long test' in wl:
                        wh_lt_a += qf
                    elif 'repair' in wl and 'semi' in wl:
                        wh_rep_semi_a += qf
                elif wl.startswith('b workcell'):
                    wh_total_b += qf
                    if 'assembly' in wl:
                        wh_asm_b += qf
                    elif 'hard test' in wl:
                        wh_ht_b += qf
                    elif 'pkg' in wl:
                        wh_pkg_b += qf
                    elif 'repair' in wl and 'semi' in wl:
                        wh_rep_semi_b += qf
                elif 'repair of board' in wl:
                    wh_rep_board_uea += qf
                elif wl == 'wh of components vtp':
                    wh_components += qf

            v['whAsmA'] = round(wh_asm_a, 2)
            v['whHardTestA'] = round(wh_ht_a, 2)
            v['whPkgA'] = round(wh_pkg_a, 2)
            v['whLongTestA'] = round(wh_lt_a, 2)
            v['whRepairSemiA'] = round(wh_rep_semi_a, 2)
            v['whTotalA'] = round(wh_total_a, 2)

            v['whAsmB'] = round(wh_asm_b, 2)
            v['whHardTestB'] = round(wh_ht_b, 2)
            v['whPkgB'] = round(wh_pkg_b, 2)
            v['whRepairSemiB'] = round(wh_rep_semi_b, 2)
            v['whTotalB'] = round(wh_total_b, 2)

            v['whComponents'] = round(wh_components, 2)

            # Giữ tương thích ngược với các trường tổng hợp cũ (cộng cả WCA + WCB + tên kho cũ nếu có)
            v['whAssembly'] = round(wh_asm_a + wh_asm_b + float(whs.get('WH ASSEMBLY_VTP', 0.0) or 0.0), 2)
            v['whPkg'] = round(wh_pkg_a + wh_pkg_b + float(whs.get('PKG_VTP', 0.0) or 0.0), 2)
            v['whHardTest'] = round(wh_ht_a + wh_ht_b + float(whs.get('WH of Hard Test_VTP', 0.0) or 0.0), 2)
            v['whRepairSemi'] = round(wh_rep_semi_a + wh_rep_semi_b + float(whs.get('Repair of semi-finished products_VTP', 0.0) or 0.0), 2)
            v['whRepairBoard'] = round(wh_rep_board_uea, 2)

    # Kết hợp mapping để tra cứu nhanh bằng cả Code và Nomen
    combined_master_map = dict(inv_by_nomen)
    for k, v in inv_by_code.items():
        if k not in combined_master_map:
            combined_master_map[k] = v

    # Chuẩn hóa Ngày & Giờ cập nhật từ dòng 1 của Sheet Inventory 1C (VD: '12/8/2026' + '9:08:16 PM' -> '08/12/2026 • 21:08:16 (9:08:16 PM)')
    sheet_update_date_vn = sheet_update_date_raw
    if sheet_update_date_raw and '/' in sheet_update_date_raw:
        d_parts = [p.strip() for p in sheet_update_date_raw.split('/')]
        if len(d_parts) == 3 and all(p.isdigit() for p in d_parts):
            p0, p1, p2 = int(d_parts[0]), int(d_parts[1]), int(d_parts[2])
            if p2 < 100:
                p2 += 2000
            # Sheet Google sử dụng định dạng M/D/YYYY (12/8/2026 = ngày 08 tháng 12 năm 2026)
            if p0 <= 12:
                sheet_update_date_vn = f"{p1:02d}/{p0:02d}/{p2:04d}"
            else:
                sheet_update_date_vn = f"{p0:02d}/{p1:02d}/{p2:04d}"

    sheet_update_time_24 = sheet_update_time_raw
    if sheet_update_time_raw:
        for fmt in ('%I:%M:%S %p', '%I:%M %p', '%H:%M:%S', '%H:%M'):
            try:
                parsed_t = time.strptime(sheet_update_time_raw.upper(), fmt)
                sheet_update_time_24 = time.strftime('%H:%M:%S', parsed_t)
                break
            except Exception:
                pass

    sheet_update_stamp = f"{sheet_update_date_raw}|{sheet_update_time_raw}".strip('|')
    if sheet_update_date_vn and sheet_update_time_raw:
        if sheet_update_time_24 and sheet_update_time_24 != sheet_update_time_raw:
            sheet_update_display = f"{sheet_update_date_vn} • {sheet_update_time_24} ({sheet_update_time_raw})"
        else:
            sheet_update_display = f"{sheet_update_date_vn} • {sheet_update_time_raw}"
    else:
        sheet_update_display = sheet_update_date_vn or sheet_update_time_raw or ''

    synced_now = time.strftime('%Y-%m-%d %H:%M:%S')
    inv_meta = {
        'updateDate': sheet_update_date_vn,
        'updateDateRaw': sheet_update_date_raw,
        'updateTime': sheet_update_time_raw,
        'updateTime24': sheet_update_time_24,
        'updateStamp': sheet_update_stamp,
        'displayText': sheet_update_display,
        'totalItems': len(inv_by_nomen),
        'totalStock': round(total_stock_all, 2),
        'lastSyncedAt': synced_now
    }

    return {
        'items': combined_master_map,
        'meta': inv_meta,
        'byNomen': inv_by_nomen,
        'byCode': inv_by_code,
        'allNomens': list(all_nomens),
        'totalItems': len(inv_by_nomen),
        'totalCodes': len(inv_by_code),
        'totalStock': round(total_stock_all, 2),
        'sheetUpdateDate': sheet_update_date_vn,
        'sheetUpdateDateRaw': sheet_update_date_raw,
        'sheetUpdateTime': sheet_update_time_raw,
        'sheetUpdateTime24': sheet_update_time_24,
        'sheetUpdateStamp': sheet_update_stamp,
        'sheetUpdateDisplay': sheet_update_display,
        'lastUpdated': synced_now
    }

def _parse_history_csv_rows(content, default_factory, history_source):
    """Bóc tách danh sách bản ghi nguyên nhân âm từ CSV của Sheet Mass-History hoặc WC A-History."""
    reader = list(csv.reader(content.splitlines()))
    if len(reader) < 2:
        return []

    def parse_float(val):
        try:
            return float(str(val).replace(',', '').strip())
        except Exception:
            return 0.0

    records = []
    for r in reader[1:]:
        if len(r) < 11:
            continue
        date_raw = r[1].strip()
        if not date_raw:
            continue

        d_parts = date_raw.split('/')
        iso_date = ''
        if len(d_parts) == 3:
            try:
                m, d, y = int(d_parts[0]), int(d_parts[1]), int(d_parts[2])
                iso_date = f'{y:04d}-{m:02d}-{d:02d}'
            except Exception:
                iso_date = date_raw
        else:
            iso_date = date_raw

        shift = r[2].strip().lower() # 'day' or 'night'
        raw_wc = r[3].strip() if len(r) > 3 else ''
        workcell = 'WCA' if (default_factory == 'WCA' or raw_wc.upper() in ('A', 'WCA')) else raw_wc
        line = r[4].strip() if len(r) > 4 else ''
        process = r[5].strip() if len(r) > 5 else ''
        model = r[6].strip() if len(r) > 6 else ''
        spec_code = r[7].strip() if len(r) > 7 else ''

        plan = parse_float(r[8]) if len(r) > 8 else 0.0
        fact = parse_float(r[9]) if len(r) > 9 else 0.0
        gap = parse_float(r[10]) if len(r) > 10 else 0.0

        reason = r[14].strip() if len(r) > 14 else ''
        quality = r[15].strip() if len(r) > 15 else ''
        corrective = r[17].strip() if len(r) > 17 else ''
        status = r[20].strip() if len(r) > 20 else ''

        if reason or gap < 0 or quality:
            records.append({
                'date': iso_date,
                'rawDate': date_raw,
                'shift': shift,
                'workcell': workcell,
                'factory': default_factory,
                'historySource': history_source,
                'line': line,
                'process': process,
                'model': model,
                'specCode': spec_code,
                'plan': plan,
                'fact': fact,
                'gap': gap,
                'reason': reason,
                'qualityIssue': quality,
                'correctiveAction': corrective,
                'status': status
            })

    return records


def fetch_and_parse_mass_history(ctx):
    """
    Tải và bóc tách dữ liệu lịch sử sản xuất & nguyên nhân thiếu hụt sản lượng từ:
    1) Sheet Mass-History (gid: 568706266) -> WCB & dữ liệu lịch sử tổng hợp trước tách xưởng
    2) Sheet WC A-History (tên sheet: 'WC A-History') -> Dữ liệu nguyên nhân âm riêng của Xưởng WCA
    """
    all_records = []

    # 1. Tải Sheet Mass-History
    mh_content = ''
    url = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&gid={MASS_HISTORY_GID}'
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=40) as resp:
            mh_content = resp.read().decode('utf-8', errors='ignore')
    except Exception as e:
        print(f"Lưu ý: Không tải được Mass-History qua GID ({e}), thử sheet=Mass-History...")
        url_fb = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('Mass-History')
        req_fb = urllib.request.Request(url_fb, headers={'User-Agent': 'Mozilla/5.0'})
        with urllib.request.urlopen(req_fb, context=ctx, timeout=40) as resp_fb:
            mh_content = resp_fb.read().decode('utf-8', errors='ignore')

    if mh_content:
        all_records.extend(_parse_history_csv_rows(mh_content, 'WCB', 'Mass-History'))

    # 2. Tải thêm Sheet WC A-History cho xưởng WCA
    try:
        wca_url = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('WC A-History')
        req_wca = urllib.request.Request(wca_url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
        with urllib.request.urlopen(req_wca, context=ctx, timeout=40) as resp_wca:
            wca_content = resp_wca.read().decode('utf-8', errors='ignore')
        wca_records = _parse_history_csv_rows(wca_content, 'WCA', 'WC A-History')
        all_records.extend(wca_records)
        print(f"✅ Đã tải thêm Sheet WC A-History: {len(wca_records)} bản ghi nguyên nhân âm WCA")
    except Exception as wca_err:
        print(f"⚠️ Lưu ý: Không tải được Sheet WC A-History ({wca_err})")

    return all_records

def fetch_and_parse_assembly_capacity(ctx):
    """
    Tải và bóc tách dữ liệu định mức Cycle time & Performance từng Line từ sheet 'Assembly Data'.
    - Cột Norm: Cycle time tiêu chuẩn (giây/chiếc - seconds/pc)
    - Cột 1 đến 12: Hiệu suất (Performance) của Line đó đối với Group Model / Bo mạch
    - Actual Cycle Time = Norm / Performance
    - Plan Tiêu Chuẩn / Ngày (21.41h) = (21.41 * 3600) / Norm = 77076 / Norm
      (Trong đó: Ca Ngày 10.83h = 38988s | Ca Đêm 10.58h = 38088s)
    - Plan Thực Tế / Ngày trên Line L = Plan Tiêu Chuẩn * Performance(L)
    - Tên Line lấy chuẩn xác theo sheet: 1A, 2A, 1B, 2B, 1C, 2C, 1D, 2D, 3A, 3B...
    - Thêm Product Name 1C từ sheet As Form
    """
    # 1. Tải trước Sheet As Form để lấy ánh xạ Product Name 1C
    as_form_url = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('As Form')
    as_form_map = {}
    as_form_lines_map = {}
    try:
        req_af = urllib.request.Request(as_form_url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
        with urllib.request.urlopen(req_af, context=ctx, timeout=20) as resp_af:
            af_content = resp_af.read().decode('utf-8', errors='ignore')
            for row in csv.reader(af_content.splitlines()):
                if len(row) > 3 and row[1].strip() and row[3].strip():
                    c1 = row[1].strip()
                    c3 = row[3].strip()
                    if c3 not in ['Cập Nhật Data ở đây Model', 'TỔNG', 'Max Capa']:
                        as_form_map[c1] = c3
                        if len(row) > 9 and row[9].strip():
                            as_form_lines_map[c1] = row[9].strip()
    except Exception as e:
        print(f"Lưu ý: Không tải được sheet As Form: {e}")

    # 2. Tải Sheet (Nor) để lấy Cycle time tiêu chuẩn (Norm / Xtimer ASM - cột CY/103 hoặc 101)
    nor_url = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('(Nor)')
    nor_map = {}
    try:
        req_nor = urllib.request.Request(nor_url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
        with urllib.request.urlopen(req_nor, context=ctx, timeout=25) as resp_nor:
            nor_content = resp_nor.read().decode('utf-8', errors='ignore')
            for nrow in list(csv.reader(nor_content.splitlines()))[6:]:
                if len(nrow) > 2 and nrow[2].strip():
                    nbrd = nrow[2].strip().lower()
                    ngrp = nrow[1].strip().lower()
                    # Col 103 or 101 (Xtimer ASM / Col CY)
                    nval = nrow[103].strip() if len(nrow) > 103 and nrow[103].strip() else (nrow[101].strip() if len(nrow) > 101 and nrow[101].strip() else '')
                    # Fallback for PreAsm (col 96)
                    if not nval and 'preasm' in nbrd and len(nrow) > 96 and nrow[96].strip():
                        nval = nrow[96].strip()
                    if nval:
                        try:
                            fval = float(nval.replace(',', ''))
                            if fval > 0:
                                nor_map[nbrd] = fval
                                if ngrp:
                                    nor_map[f'{ngrp} - {nbrd}'] = fval
                        except:
                            pass
    except Exception as e:
        print(f"Lưu ý: Không tải được sheet (Nor): {e}")

    # 3. Tải Sheet Assembly Data (Ưu tiên export CSV gid=20428534 để lấy đủ 100% dòng & bảng Ma trận Line từ dòng 86+)
    ASSEMBLY_DATA_GID = '20428534'
    url_export = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid={ASSEMBLY_DATA_GID}'
    url_gviz = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('Assembly Data')
    content = ''
    for try_url in (url_export, url_gviz):
        try:
            req = urllib.request.Request(try_url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
            with urllib.request.urlopen(req, context=ctx, timeout=30) as resp:
                txt = resp.read().decode('utf-8', errors='ignore')
                if txt and len(txt.splitlines()) >= 10:
                    content = txt
                    break
        except Exception as e_dl:
            print(f"⚠️ Tải Assembly Data ({try_url[:60]}...) lỗi: {e_dl}")

    reader = list(csv.reader(content.splitlines())) if content else []
    if len(reader) < 3:
        return {'items': [], 'groups': [], 'lines': []}

    # 3b. Bóc tách Bảng Ma Trận Line Mới Nhất (vùng bôi vàng từ dòng 86+: "current capacity of Assy lines")
    import re
    yellow_start_idx = len(reader)
    yellow_item_row_idx = -1
    yellow_updated_by = ''
    for idx, row in enumerate(reader):
        c0 = row[0].strip().lower() if len(row) > 0 else ''
        c1 = row[1].strip().lower() if len(row) > 1 else ''
        if c1 == 'updated by:' and idx >= 50:
            yellow_start_idx = min(yellow_start_idx, idx)
            if len(row) > 3 and row[3].strip():
                yellow_updated_by = row[3].strip()
        if 'current capacity of assy lines' in c0:
            yellow_start_idx = min(yellow_start_idx, idx)
        if c1 == 'item' and idx >= 50:
            yellow_item_row_idx = idx
            yellow_start_idx = min(yellow_start_idx, idx)
            break

    yellow_col_headers = {}     # col_idx -> header str (e.g. 'MCO', 'Hub 2 Plus, Hub 4G')
    yellow_col_wc = {}          # col_idx -> 'WCA' | 'WCB'
    yellow_col_uph = {}         # col_idx -> float UPH design
    yellow_line_perfs = {}      # col_idx -> { line_id: perf_float }
    yellow_line_meta = {}       # line_id -> { gld, leader, fullLabel, startDate, updatedDate }
    yellow_latest_dates = set()

    if yellow_item_row_idx >= 0:
        hdr_row = reader[yellow_item_row_idx]
        wc_row = reader[yellow_item_row_idx - 1] if yellow_item_row_idx > 0 else []
        uph_row = reader[yellow_item_row_idx + 1] if yellow_item_row_idx + 1 < len(reader) else []

        # Xác định các cột Model (từ cột 5 đến trước cột 'Ngày Update' / 'Viết tắt')
        last_wc = ''
        for c_idx in range(5, len(hdr_row)):
            h_val = hdr_row[c_idx].strip()
            if not h_val:
                continue
            h_low = h_val.lower()
            if any(stop in h_low for stop in ('ngày update', 'viết tắt', 'tên cụ thể')):
                break
            yellow_col_headers[c_idx] = h_val
            wc_val = wc_row[c_idx].strip().upper() if c_idx < len(wc_row) else ''
            if wc_val == 'A':
                last_wc = 'WCA'
            elif wc_val == 'B':
                last_wc = 'WCB'
            if last_wc:
                yellow_col_wc[c_idx] = last_wc
            if c_idx < len(uph_row) and uph_row[c_idx].strip():
                try:
                    yellow_col_uph[c_idx] = float(uph_row[c_idx].strip().replace(',', ''))
                except Exception:
                    pass
            yellow_line_perfs[c_idx] = {}

        # Quét các dòng Line thực tế (1A - Thanh, 2A - Hoà, ..., 3D - Hạnh Coach)
        for r_i in range(yellow_item_row_idx + 2, len(reader)):
            row = reader[r_i]
            c3 = row[3].strip() if len(row) > 3 else ''
            m_line = re.match(r'^([1-3][A-Da-d])\s*[-–]\s*(.+)$', c3)
            if not m_line:
                continue
            lid = m_line.group(1).upper()
            leader_name = m_line.group(2).strip()
            gld_name = row[2].strip() if len(row) > 2 else ''
            start_dt = row[4].strip() if len(row) > 4 else ''
            upd_dt = row[25].strip() if len(row) > 25 else ''
            if upd_dt:
                yellow_latest_dates.add(upd_dt)
            yellow_line_meta[lid] = {
                'id': lid,
                'leader': leader_name,
                'gld': gld_name,
                'fullLabel': c3,
                'startDate': start_dt,
                'updatedDate': upd_dt
            }
            for c_idx in yellow_col_headers.keys():
                if c_idx < len(row) and row[c_idx].strip():
                    raw_p = row[c_idx].strip().replace('%', '').replace(',', '.')
                    try:
                        pct = float(raw_p)
                        perf = pct / 100.0 if pct > 1.0 else pct
                        if perf > 0:
                            yellow_line_perfs[c_idx][lid] = perf
                    except Exception:
                        pass

    def _find_yellow_col_for_item(group_name, board_name):
        """Ánh xạ chuẩn Group Model & Board sang cột Model viết tắt (theo bảng chú thích Viết tắt của User)."""
        if not yellow_col_headers:
            return None
        g = re.sub(r'\s+', ' ', (group_name or '').strip().lower())
        b = (board_name or '').strip().lower()

        target_codes = []
        if g in ('hub 2 plus', 'hub 4g'):
            target_codes = ['hub 2 plus, hub 4g', 'hub 2 plus', 'hub 4g']
        elif g in ('hub 2 4g', 'hub 2 4g prosegur'):
            target_codes = ['hub 2 4g']
        elif g == 'hub 2':
            target_codes = ['hub 2']
        elif g == 'nvr':
            target_codes = ['nvr']
        elif g.startswith('motioncam hdr'):
            target_codes = ['mchdr', 'mc hdr']
        elif g.startswith('waterstop'):
            if 'tap' in b:
                target_codes = ['ws tap']
            else:
                target_codes = ['ws main']
        elif g.startswith('motioncam outdoor'):
            target_codes = ['mco']
        elif g.startswith('motionprotect outdoor'):
            target_codes = ['mpo']
        elif g.startswith('leaksprotect'):
            target_codes = ['lp']
        elif g.startswith('doorprotect plus'):
            target_codes = ['dpp']
        elif g.startswith('doorprotect'):
            target_codes = ['dp']
        elif g.startswith('motionprotect plus'):
            target_codes = ['mpp']
        elif g == 'motionprotect':
            target_codes = ['mp']
        elif g.startswith('combiprotect'):
            target_codes = ['cp']
        elif g.startswith('streetsiren'):
            target_codes = ['ss']
        elif g.startswith('homesiren'):
            target_codes = ['hs']
        elif g.startswith('dualcurtain outdoor'):
            target_codes = ['dco']
        elif g.startswith('keypad touchscreen'):
            target_codes = ['kpt']
        elif g == 'keypad':
            target_codes = ['kp']

        for tc in target_codes:
            for c_idx, h_val in yellow_col_headers.items():
                if re.sub(r'\s+', ' ', h_val.strip().lower()) == tc:
                    return c_idx
        return None

    # Bảng ánh xạ cột sang tên Line thực tế của nhà máy: 1A, 2A, 1B, 2B, 1C, 2C, 1D, 2D, 3A, 3B, 3C, 3D, Line Support
    LINE_NAMES_MAP = {
        8: '1A', 9: '2A', 10: '1B', 11: '2B',
        12: '1C', 13: '2C', 14: '1D', 15: '2D',
        16: '3A', 17: '3B', 18: '3C', 19: '3D',
        20: 'Support'
    }

    line_cols = {}
    for c_idx in range(8, 21):
        if c_idx in LINE_NAMES_MAP:
            line_id = LINE_NAMES_MAP[c_idx]
            line_cols[c_idx] = {'id': line_id, 'name': line_id}

    TOTAL_DAY_SECONDS = 77076.0      # 21.41 * 3600 (Ngày 10.83h + Đêm 10.58h)
    DAY_SHIFT_SECONDS = 38988.0      # 10.83 * 3600
    NIGHT_SHIFT_SECONDS = 38088.0    # 10.58 * 3600

    def _build_perf_obj(norm_sec, perf_val):
        act_ct = round(norm_sec / perf_val, 2) if perf_val > 0 and norm_sec > 0 else 0.0
        act_uph = round(3600.0 / act_ct, 1) if act_ct > 0 else 0.0
        act_day_cap = round(TOTAL_DAY_SECONDS / act_ct) if act_ct > 0 else 0
        act_day_shift_cap = round(DAY_SHIFT_SECONDS / act_ct) if act_ct > 0 else 0
        act_night_shift_cap = round(NIGHT_SHIFT_SECONDS / act_ct) if act_ct > 0 else 0
        return {
            'perf': perf_val,
            'perfPct': round(perf_val * 100, 1),
            'actualCycleTime': act_ct,
            'actualUph': act_uph,
            'actualShiftCapacity': act_day_cap,  # tương thích ngược
            'actualDayCapacity': act_day_cap,
            'actualDayShiftCapacity': act_day_shift_cap,
            'actualNightShiftCapacity': act_night_shift_cap
        }

    items = []
    groups_map = {}

    for r_idx in range(2, min(len(reader), yellow_start_idx)):
        r = reader[r_idx]
        group = r[1].strip() if len(r) > 1 else ''
        board = r[2].strip() if len(r) > 2 else ''
        norm_str = r[3].strip() if len(r) > 3 else ''
        if not group or not board:
            continue
        if group.lower() in ('item', 'updated by:', 'uph design', 'line place', 'tổng', 'max capa', 'group model', 'model'):
            continue

        try:
            norm = float(norm_str.replace(',', ''))
        except:
            norm = 0.0

        if norm <= 0:
            board_key = board.lower()
            group_board_key = f'{group.lower()} - {board_key}'
            norm = nor_map.get(board_key, 0.0) or nor_map.get(group_board_key, 0.0)

        if norm <= 0:
            continue

        uph_std = round(3600.0 / norm, 1) if norm > 0 else 0.0
        day_cap_std = round(TOTAL_DAY_SECONDS / norm) if norm > 0 else 0
        day_shift_cap_std = round(DAY_SHIFT_SECONDS / norm) if norm > 0 else 0
        night_shift_cap_std = round(NIGHT_SHIFT_SECONDS / norm) if norm > 0 else 0

        # Ánh xạ Product Name 1C
        pname1c = as_form_map.get(f'{group} - {board}', '')
        if not pname1c and board:
            for ak, val in as_form_map.items():
                if board.lower() in ak.lower():
                    pname1c = val
                    break
        if not pname1c:
            pname1c = f'Ajax {group} (напівфабрикат)'

        y_col = _find_yellow_col_for_item(group, board)
        line_perfs = {}
        item_workcell = ''
        item_short_code = ''

        if y_col is not None and yellow_line_meta:
            # Ưu tiên lấy 100% dữ liệu hiệu suất các Line sản xuất (1A..3D) từ bảng mới nhất (Row 86+)
            item_workcell = yellow_col_wc.get(y_col, '')
            item_short_code = yellow_col_headers.get(y_col, '')
            for lid, perf_val in yellow_line_perfs.get(y_col, {}).items():
                if perf_val > 0:
                    line_perfs[lid] = _build_perf_obj(norm, perf_val)
            # Giữ thêm cột Support (cột 20) từ bảng trên nếu có để không mất dữ liệu Support
            if 20 < len(r) and r[20].strip():
                try:
                    pct_s = float(r[20].strip().replace('%', ''))
                    perf_s = pct_s / 100.0 if pct_s > 1.0 else pct_s
                    if perf_s > 0:
                        sup_data = _build_perf_obj(norm, perf_s)
                        line_perfs['Support'] = sup_data
                        line_perfs['Support 1'] = dict(sup_data)
                        line_perfs['Support 2'] = dict(sup_data)
                        line_perfs['Support 3'] = dict(sup_data)
                except Exception:
                    pass
        else:
            # Fallback bảng trên cho các model chưa nằm trong bảng dòng 86+ (VD: Doorbell, IndoorCam)
            for c_idx, l_info in line_cols.items():
                if c_idx < len(r) and r[c_idx].strip():
                    val_str = r[c_idx].strip().replace('%', '')
                    try:
                        pct = float(val_str)
                        perf = pct / 100.0 if pct > 1.0 else pct
                        if perf <= 0:
                            continue
                        perf_data = _build_perf_obj(norm, perf)
                        if l_info['id'] == 'Support':
                            line_perfs['Support'] = perf_data
                            line_perfs['Support 1'] = dict(perf_data)
                            line_perfs['Support 2'] = dict(perf_data)
                            line_perfs['Support 3'] = dict(perf_data)
                        else:
                            line_perfs[l_info['id']] = perf_data
                    except:
                        pass

        assigned_line = as_form_lines_map.get(f'{group} - {board}', '')
        if not assigned_line and board:
            for ak, lval in as_form_lines_map.items():
                if board.lower() in ak.lower():
                    assigned_line = lval
                    break

        item = {
            'id': f'asm_{r_idx}',
            'group': group,
            'board': board,
            'productName1C': pname1c,
            'asFormLine': assigned_line,
            'workcell': item_workcell,
            'shortCode': item_short_code,
            'matrixSource': 'row86+' if (y_col is not None and yellow_line_meta) else 'top_table',
            'norm': norm,
            'uphStandard': uph_std,
            'shiftCapacityStandard': day_cap_std,   # tương thích ngược
            'dayCapacityStandard': day_cap_std,
            'dayShiftCapacityStandard': day_shift_cap_std,
            'nightShiftCapacityStandard': night_shift_cap_std,
            'lines': line_perfs
        }
        items.append(item)

        if group not in groups_map:
            groups_map[group] = {
                'group': group,
                'boardsCount': 0,
                'norms': set(),
                'linesSupported': set()
            }
        groups_map[group]['boardsCount'] += 1
        if norm > 0:
            groups_map[group]['norms'].add(norm)
        for lid in line_perfs.keys():
            groups_map[group]['linesSupported'].add(lid)

    # Format summary list of groups
    groups_summary = []
    for g_name, g_info in sorted(groups_map.items()):
        groups_summary.append({
            'group': g_name,
            'boardsCount': g_info['boardsCount'],
            'norms': sorted(list(g_info['norms'])),
            'avgNorm': round(sum(g_info['norms']) / len(g_info['norms']), 2) if g_info['norms'] else 0.0,
            'linesSupported': sorted(list(g_info['linesSupported']))
        })

    lines_summary = []
    for c_idx in sorted(line_cols.keys()):
        lid = line_cols[c_idx]['id']
        if lid == 'Support':
            for s_id in ['Support 1', 'Support 2', 'Support 3']:
                supported_items = [it for it in items if s_id in it['lines']]
                avg_perf = 0.0
                if supported_items:
                    avg_perf = round(sum(it['lines'][s_id]['perfPct'] for it in supported_items) / len(supported_items), 1)
                lines_summary.append({
                    'id': s_id,
                    'name': s_id,
                    'supportedBoardsCount': len(supported_items),
                    'supportedGroupsCount': len(set(it['group'] for it in supported_items)),
                    'avgPerfPct': avg_perf
                })
        else:
            supported_items = [it for it in items if lid in it['lines']]
            avg_perf = 0.0
            if supported_items:
                avg_perf = round(sum(it['lines'][lid]['perfPct'] for it in supported_items) / len(supported_items), 1)
            l_meta = yellow_line_meta.get(lid, {})
            lines_summary.append({
                'id': lid,
                'name': line_cols[c_idx]['name'],
                'leader': l_meta.get('leader', ''),
                'gld': l_meta.get('gld', ''),
                'startDate': l_meta.get('startDate', ''),
                'updatedDate': l_meta.get('updatedDate', ''),
                'supportedBoardsCount': len(supported_items),
                'supportedGroupsCount': len(set(it['group'] for it in supported_items)),
                'avgPerfPct': avg_perf
            })

    KIP_LINE_ORDER = ['1A', '2A', '3A', '1B', '2B', '3B', '1C', '2C', '3C', '1D', '2D', '3D', 'Support 1', 'Support 2', 'Support 3']
    lines_summary.sort(key=lambda x: KIP_LINE_ORDER.index(x['id']) if x['id'] in KIP_LINE_ORDER else 999)

    latest_dates_sorted = sorted(list(yellow_latest_dates), reverse=True)
    return {
        'stage': 'ASSEMBLY',
        'items': items,
        'groups': groups_summary,
        'lines': lines_summary,
        'asFormLines': as_form_lines_map,
        'matrixSource': 'Assembly Data (Row 86+)',
        'matrixUpdatedBy': yellow_updated_by,
        'matrixLatestUpdate': latest_dates_sorted[0] if latest_dates_sorted else yellow_updated_by,
        'totalItems': len(items),
        'totalGroups': len(groups_summary)
    }

def fetch_and_parse_hardtest_capacity(ctx):
    """
    Tải và bóc tách dữ liệu định mức Năng Lực Cụm Hard Test từ sheet 'Hardtest Data'.
    Gồm các mục: Hardtest / OPTICS ASM / FOCUS.
    Quy chuẩn theo yêu cầu:
    1. Lấy theo norming group / board or operation.
    2. 'Cyclle Time on NOR 1 Test Block' -> là thời gian tiêu chuẩn.
    3. 'Số Lượng TB Test Block Q'ty' -> là số lượng thiết bị tương ứng (xử lý chuẩn trộn ô / merged cells).
    4. Tính UPH -> Capa day shift (10.83 giờ) -> Capa night shift (10.58 giờ).
    5. FTT là tỉ lệ pass của từng loại sản phẩm.
    6. Cột Downtime (Máy + Vật tư).
    7. CT Thực Tế = CT_nor * (1 + (1 - FTT) + Downtime).
    """
    url = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('Hardtest Data')
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
    
    content = None
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=30) as resp:
            content = resp.read().decode('utf-8', errors='ignore')
    except Exception as e:
        print(f"Lưu ý: Không tải được sheet Hardtest Data qua gviz: {e}")
        try:
            fallback_url = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid=1614030832'
            req_fb = urllib.request.Request(fallback_url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
            with urllib.request.urlopen(req_fb, context=ctx, timeout=30) as resp_fb:
                content = resp_fb.read().decode('utf-8', errors='ignore')
        except Exception as e2:
            print(f"Fallback GID Hardtest Data cũng lỗi: {e2}")

    if not content:
        if os.path.exists(HARDTEST_JSON_FILE):
            try:
                with open(HARDTEST_JSON_FILE, 'r', encoding='utf-8') as cf:
                    return json.load(cf)
            except:
                pass
        return {'stage': 'TOTAL_HARDTEST', 'items': [], 'groups': [], 'subStages': [], 'totalItems': 0, 'totalGroups': 0}

    reader = list(csv.reader(content.splitlines()))
    if len(reader) < 2:
        return {'stage': 'TOTAL_HARDTEST', 'items': [], 'groups': [], 'subStages': [], 'totalItems': 0, 'totalGroups': 0}

    def parse_num(v):
        if not v: return 0.0
        v = v.strip().replace(',', '').replace('%', '')
        try:
            return float(v)
        except:
            return 0.0

    def parse_pct(v):
        if not v: return 0.0
        v = v.strip().replace(',', '')
        is_pct = '%' in v
        try:
            val = float(v.replace('%', ''))
            return val / 100.0 if (is_pct or val > 1.0) else val
        except:
            return 0.0

    TOTAL_DAY_SECONDS = 77076.0      # 21.41 * 3600 (Ngày 10.83h + Đêm 10.58h)
    DAY_SHIFT_SECONDS = 38988.0      # 10.83 * 3600
    NIGHT_SHIFT_SECONDS = 38088.0    # 10.58 * 3600

    # Định vị động các cột FTT % và Total DownTime theo tên tiêu đề sheet 'Hardtest Data' (có fallback đúng vị trí cũ)
    header_norm = [str(c).strip().lower() for c in reader[0]]
    def find_ht_col(candidates, default_idx):
        for cand in candidates:
            for c_idx, h_val in enumerate(header_norm):
                if h_val == cand:
                    return c_idx
        return default_idx

    ftt_col_idx = find_ht_col(['ftt %', 'ftt%'], 10)
    dt_mch_col_idx = find_ht_col(['downtimemachine', 'downtime machine'], 11)
    dt_mat_col_idx = find_ht_col(['downtimematerial', 'downtime material'], 12)
    dt_total_col_idx = find_ht_col(['total downtime', 'total_downtime'], 13)
    note_col_idx = find_ht_col(['ghi chú', 'ghi chu'], 16)
    stage_col_idx = note_col_idx + 1

    items = []
    groups_map = {}
    current_shared_tb_qty = 0
    current_shared_pool_id = None
    current_shared_pool_note = ''
    last_norming_group = ''

    for r_idx in range(1, len(reader)):
        r = reader[r_idx]
        alt_group = r[3].strip() if len(r) > 3 else ''
        norming = r[4].strip() if len(r) > 4 else ''
        board = r[5].strip() if len(r) > 5 else ''
        
        if not norming and not board:
            continue
            
        if norming:
            last_norming_group = norming
        else:
            norming = last_norming_group

        col6_str = r[6].strip() if len(r) > 6 else ''
        col7_str = r[7].strip() if len(r) > 7 else ''
        note_cell = r[note_col_idx].strip() if len(r) > note_col_idx else ''
        col_stage = r[stage_col_idx].strip().upper() if len(r) > stage_col_idx else ''

        # Merged cell handling cho Số lượng thiết bị Test Block & Nhóm Dùng Chung (cột G & cột Q)
        if 'dùng chung' in note_cell.lower():
            current_shared_pool_id = f'ht_pool_shared_{r_idx}'
            current_shared_pool_note = note_cell
            current_shared_tb_qty = parse_num(col7_str) if col7_str else parse_num(col6_str)
            is_shared = True
            pool_id = current_shared_pool_id
            note = current_shared_pool_note
            tb_qty = current_shared_tb_qty
        elif col6_str == '' and current_shared_pool_id is not None:
            tb_qty = parse_num(col7_str) if col7_str else current_shared_tb_qty
            if tb_qty == 0 and current_shared_tb_qty > 0:
                tb_qty = current_shared_tb_qty
            is_shared = True
            pool_id = current_shared_pool_id
            note = current_shared_pool_note or 'Dùng Chung'
        else:
            current_shared_pool_id = None
            current_shared_pool_note = ''
            if col6_str:
                current_shared_tb_qty = parse_num(col7_str) if col7_str else parse_num(col6_str)
            tb_qty = parse_num(col7_str) if col7_str else parse_num(col6_str)
            is_shared = False
            pool_id = f'ht_pool_solo_{r_idx}'
            note = note_cell or 'Riêng'

        ct_norm = parse_num(r[8]) if len(r) > 8 else 0.0
        sheet_ct_act = parse_num(r[9]) if len(r) > 9 else 0.0
        ftt = parse_pct(r[ftt_col_idx]) if (len(r) > ftt_col_idx and r[ftt_col_idx].strip()) else 1.0
        dt_mch = parse_pct(r[dt_mch_col_idx]) if len(r) > dt_mch_col_idx else 0.0
        dt_mat = parse_pct(r[dt_mat_col_idx]) if len(r) > dt_mat_col_idx else 0.0
        has_total_dt_cell = (len(r) > dt_total_col_idx and bool(r[dt_total_col_idx].strip()))
        dt_total = parse_pct(r[dt_total_col_idx]) if has_total_dt_cell else (dt_mch + dt_mat)

        sub_stage = 'HARD TEST'
        if 'FOCUS' in col_stage:
            sub_stage = 'FOCUS'
        elif 'OPTICS' in col_stage:
            sub_stage = 'OPTICS ASM'

        # Cycle Time Thực tế theo công thức chuẩn: CT_nor * (1 + (1 - FTT) + dt_mch + dt_mat)
        calc_ct_act = round(ct_norm * (1.0 + (1.0 - ftt) + dt_total), 2) if ct_norm > 0 else 0.0
        effective_ct_act = sheet_ct_act if sheet_ct_act > 0 else calc_ct_act

        # 1. UPH Tiêu Chuẩn & UPH Thực Tế
        uph_std = round((3600.0 * tb_qty) / ct_norm, 1) if (ct_norm > 0 and tb_qty > 0) else (round(3600.0 / ct_norm, 1) if ct_norm > 0 else 0.0)
        uph_act = round((3600.0 * tb_qty) / effective_ct_act, 1) if (effective_ct_act > 0 and tb_qty > 0) else (round(3600.0 / effective_ct_act, 1) if effective_ct_act > 0 else 0.0)

        # 2. Capa Ca Ngày (10.83 giờ = 38,988s)
        day_shift_std = round((DAY_SHIFT_SECONDS * tb_qty) / ct_norm) if (ct_norm > 0 and tb_qty > 0) else 0
        day_shift_act = round((DAY_SHIFT_SECONDS * tb_qty) / effective_ct_act) if (effective_ct_act > 0 and tb_qty > 0) else 0

        # 3. Capa Ca Đêm (10.58 giờ = 38,088s)
        night_shift_std = round((NIGHT_SHIFT_SECONDS * tb_qty) / ct_norm) if (ct_norm > 0 and tb_qty > 0) else 0
        night_shift_act = round((NIGHT_SHIFT_SECONDS * tb_qty) / effective_ct_act) if (effective_ct_act > 0 and tb_qty > 0) else 0

        # 4. Capa Cả Ngày (Tổng 21.41 giờ = 77,076s)
        total_day_std = day_shift_std + night_shift_std
        total_day_act = day_shift_act + night_shift_act

        item = {
            'id': f'ht_{r_idx}',
            'rowIdx': r_idx,
            'poolId': pool_id,
            'stage': sub_stage,
            'group': norming,
            'altGroup': alt_group,
            'board': board,
            'tbQty': int(tb_qty),
            'tbQtyOriginal': parse_num(col6_str) if col6_str else None,
            'isShared': is_shared,
            'note': note,
            'ctNorm': ct_norm,
            'ctActual': effective_ct_act,
            'calcCtActual': calc_ct_act,
            'ftt': ftt,
            'fttPct': round(ftt * 100, 2),
            'dtMachinePct': round(dt_mch * 100, 2),
            'dtMaterialPct': round(dt_mat * 100, 2),
            'dtTotalPct': round(dt_total * 100, 2),
            'uphStandard': uph_std,
            'uphActual': uph_act,
            'dayShiftCapacityStandard': day_shift_std,
            'dayShiftCapacityActual': day_shift_act,
            'nightShiftCapacityStandard': night_shift_std,
            'nightShiftCapacityActual': night_shift_act,
            'totalDayCapacityStandard': total_day_std,
            'totalDayCapacityActual': total_day_act
        }
        items.append(item)

        if norming not in groups_map:
            groups_map[norming] = {
                'group': norming,
                'boardsCount': 0,
                'tbQtyMax': 0,
                'stages': set()
            }
        groups_map[norming]['boardsCount'] += 1
        groups_map[norming]['tbQtyMax'] = max(groups_map[norming]['tbQtyMax'], int(tb_qty))
        groups_map[norming]['stages'].add(sub_stage)

    # Format summary list of groups
    groups_summary = []
    for g_name, g_info in sorted(groups_map.items()):
        groups_summary.append({
            'group': g_name,
            'boardsCount': g_info['boardsCount'],
            'tbQty': g_info['tbQtyMax'],
            'stages': sorted(list(g_info['stages']))
        })

    sub_stages_summary = [
        {'id': 'ALL', 'name': 'Tất cả Công Đoạn', 'count': len(items)},
        {'id': 'HARD TEST', 'name': 'Hard Test', 'count': len([i for i in items if i['stage'] == 'HARD TEST'])},
        {'id': 'OPTICS ASM', 'name': 'Optics ASM', 'count': len([i for i in items if i['stage'] == 'OPTICS ASM'])},
        {'id': 'FOCUS', 'name': 'Focus', 'count': len([i for i in items if i['stage'] == 'FOCUS'])}
    ]

    total_tb = sum(g['tbQty'] for g in groups_summary)

    result = {
        'stage': 'TOTAL_HARDTEST',
        'title': 'Total Hardtest (Hard Test / Optics ASM / Focus)',
        'items': items,
        'groups': groups_summary,
        'subStages': sub_stages_summary,
        'totalItems': len(items),
        'totalGroups': len(groups_summary),
        'totalTbQty': total_tb
    }

    try:
        new_valid_ct = sum(1 for x in items if float(x.get('ctNorm') or 0) > 0)
        should_write_ht = len(items) > 0
        if should_write_ht and os.path.exists(HARDTEST_JSON_FILE):
            try:
                with open(HARDTEST_JSON_FILE, 'r', encoding='utf-8') as prev_cf:
                    prev_ht_obj = json.load(prev_cf)
                prev_ct_cnt = sum(1 for x in (prev_ht_obj.get('items') or []) if float(x.get('ctNorm') or 0) > 0)
                if prev_ct_cnt >= 20 and new_valid_ct < max(5, int(prev_ct_cnt * 0.5)):
                    should_write_ht = False
            except Exception:
                pass
        if should_write_ht:
            with open(HARDTEST_JSON_FILE, 'w', encoding='utf-8') as cf:
                json.dump(result, cf, indent=2, ensure_ascii=False)
    except:
        pass

    return result

def fetch_and_parse_clips_alls(ctx):
    """
    Tải và bóc tách dữ liệu Kế hoạch tổng thể từ sheet Clip Alls trong Google Sheets.
    Cung cấp Plan cho công đoạn Clips All và tổng hợp số lượng mã có plan, >90%, <90%.
    Ưu tiên tải qua endpoint export?format=csv&gid=997908205 để lấy trọn vẹn 100% dòng
    không bị ảnh hưởng bởi bộ lọc (Filter View) tạm thời trên giao diện Google Sheets.
    """
    import urllib.parse
    content = None

    # 1. Thử tải qua export?format=csv (Lấy đủ 289 dòng, bỏ qua UI filter trên sheet)
    try:
        url_export = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid={CLIPS_ALLS_GID}'
        req = urllib.request.Request(url_export, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
        with urllib.request.urlopen(req, context=ctx, timeout=30) as resp:
            content = resp.read().decode('utf-8', errors='ignore')
    except Exception as e_exp:
        print(f"⚠️ export?format=csv thất bại ({e_exp}), chuyển sang gviz/tq...")

    # 2. Fallback qua gviz/tq nếu export bị lỗi
    if not content or len(content.splitlines()) < 20:
        try:
            url_gviz = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&gid={CLIPS_ALLS_GID}'
            req = urllib.request.Request(url_gviz, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
            with urllib.request.urlopen(req, context=ctx, timeout=30) as resp:
                content = resp.read().decode('utf-8', errors='ignore')
        except Exception as e_gviz:
            url_name = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('Clip Alls')
            req = urllib.request.Request(url_name, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
            with urllib.request.urlopen(req, context=ctx, timeout=30) as resp:
                content = resp.read().decode('utf-8', errors='ignore')

    reader = list(csv.reader(content.splitlines()))
    items = []
    by_device = {}
    total_plan = 0.0
    total_fact = 0.0
    done_count = 0

    for r in reader[8:]:
        if len(r) > 4:
            device = r[3].strip() if len(r) > 3 else ''
            cat = r[0].strip() if len(r) > 0 else ''
            grp = r[1].strip() if len(r) > 1 else ''
            agg = r[2].strip() if len(r) > 2 else ''
            if device and not any(k in device for k in ['Усього', 'Загальний', 'dim_products', 'Device', 'nomenclature_name']) and not any(k in agg for k in ['Усього', 'Загальний']):
                try:
                    p = float(r[4].replace(',', '').replace(' ', '')) if r[4] else 0.0
                except:
                    p = 0.0
                try:
                    f = float(r[5].replace(',', '').replace(' ', '')) if len(r) > 5 and r[5] else 0.0
                except:
                    f = 0.0

                # Cột Done Device (r[6]): 1 là hoàn thành >90%, 0 là chưa đạt
                done_val = 0
                if len(r) > 6 and r[6].strip():
                    try:
                        done_val = int(float(r[6].strip().replace(',', '')))
                    except:
                        done_val = 1 if (p > 0 and (f / p) >= 0.9) else 0
                else:
                    done_val = 1 if (p > 0 and (f / p) >= 0.9) else 0

                is_done = (done_val == 1)
                if is_done:
                    done_count += 1

                total_plan += p
                total_fact += f

                it = {
                    'category': cat,
                    'group': grp,
                    'agg': agg,
                    'device': device,
                    'plan': p,
                    'sheetFact': f,
                    'done': done_val,
                    'isDone': is_done
                }
                items.append(it)
                by_device[device] = it

    total_devices = len(items) # 247 mã
    not_done_count = total_devices - done_count # 61 mã
    rate_pct = (done_count / total_devices * 100) if total_devices > 0 else 0.0 # 75.3%
    rate_str = f"{rate_pct:.1f}%"

    has_plan = [it for it in items if it['plan'] > 0]

    return {
        'items': items,
        'byDevice': by_device,
        'totalItems': total_devices,
        'qtyAllDevice': total_devices,
        'qtyDoneDevice': done_count,
        'qtyNotDoneDevice': not_done_count,
        'clipAllPlant': rate_str,
        'clipAllPlantPct': round(rate_pct, 1),
        'totalPlan': total_plan,
        'totalSheetFact': total_fact,
        'hasPlanCount': len(has_plan),
        'gt90Count': done_count,
        'lt90Count': not_done_count
    }

def fetch_and_parse_bom(ctx):
    """
    Tải và bóc tách dữ liệu Định Mức Nguyên Vật Liệu (BOM) từ sheet 'BOM-Plan' trong Google Sheets.
    - Cấu trúc cột:
      * Specification code: Mã quy cách sản phẩm (bỏ số 0 ở đầu)
      * Specification: Tên thành phẩm
      * Manufacturing stage: Công đoạn (ASSEMBLY, PKG...)
      * Code sub: Mã nguyên vật liệu (Material Code)
      * Specification sub: Tên/Quy cách nguyên vật liệu (Nomenclature)
      * Qty sub: Định mức (Quantity)
      * Các ô được bôi màu (#6fa8dc) chính là SFG, còn lại là Material.
    """
    import urllib.parse, io, csv, re
    bom_by_product = {}
    BOM_PLAN_GID = '433347313'
    url_html = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/htmlview/sheet?headers=true&gid={BOM_PLAN_GID}'
    req = urllib.request.Request(url_html, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
    
    try:
        with urllib.request.urlopen(req, context=ctx, timeout=45) as resp:
            html = resp.read().decode('utf-8', errors='ignore')

        styles = {}
        for m in re.finditer(r'\.([a-zA-Z0-9_\-]+)\s*\{([^}]+)\}', html):
            cls = m.group(1)
            body = m.group(2)
            bg_m = re.search(r'background-color:\s*([^;]+)', body)
            if bg_m:
                styles[cls] = bg_m.group(1).strip().lower()

        sfg_classes = set()
        for c, col in styles.items():
            if col in ['#6fa8dc', 'rgb(111, 168, 220)', 'rgb(111,168,220)']:
                sfg_classes.add(c)

        tr_pattern = re.compile(r'<tr[^>]*>(.*?)</tr>', re.DOTALL)
        td_pattern = re.compile(r'<td[^>]*class=\"([^\"]*)\"[^>]*>(.*?)</td>', re.DOTALL)

        for tr_m in tr_pattern.finditer(html):
            tr_content = tr_m.group(1)
            tds = []
            has_sfg_class = False
            for td_m in td_pattern.finditer(tr_content):
                clss = td_m.group(1).split()
                val = re.sub(r'<[^>]+>', '', td_m.group(2)).strip()
                is_sfg_cell = any(c in sfg_classes for c in clss)
                if is_sfg_cell:
                    has_sfg_class = True
                tds.append({'text': val, 'is_sfg': is_sfg_cell})

            texts = [td['text'] for td in tds]
            if len(texts) < 9 or 'Specification code' in texts:
                continue

            offset = 1 if texts[0].isdigit() and len(texts) > 10 else 0
            spec_code_raw = texts[offset + 3]
            spec_name = texts[offset + 4]
            stage = texts[offset + 5]
            code_sub = texts[offset + 6]
            spec_sub = texts[offset + 7]
            qty_sub_str = texts[offset + 8]

            if not spec_code_raw or not code_sub:
                continue

            try:
                qty_sub = float(qty_sub_str.replace(',', '').strip())
            except:
                qty_sub = 1.0

            # Quy tắc chuẩn: Cột Nomenclature (spec_sub) có chữ "Ajax" ở đầu thì đó mới là SFG
            is_ajax_sfg = spec_sub.strip().lower().startswith('ajax')
            cat = 'SFG' if is_ajax_sfg else 'Material'
            clean_code = spec_code_raw.lstrip('0') or spec_code_raw
            pad_code = clean_code.zfill(9) if clean_code.isdigit() else clean_code

            mat_item = {
                'materialCode': code_sub,
                'nomenclature': spec_sub,
                'spec': spec_sub,
                'quantity': qty_sub,
                'category': cat,
                'process': stage,
                'stage': stage
            }

            if clean_code not in bom_by_product:
                bom_by_product[clean_code] = {
                    'productCode': clean_code,
                    'specCode': clean_code,
                    'productName': spec_name,
                    'stage': stage,
                    'process': stage,
                    'materials': []
                }
            bom_by_product[clean_code]['materials'].append(mat_item)

            if pad_code != clean_code and pad_code not in bom_by_product:
                bom_by_product[pad_code] = bom_by_product[clean_code]

        # 2. Tải thêm từ Sheet 'BOM' để bổ sung các mã chưa có trong 'BOM-Plan' (ví dụ mã 57257)
        try:
            url_bom_csv = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=BOM'
            req_bom = urllib.request.Request(url_bom_csv, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
            with urllib.request.urlopen(req_bom, context=ctx, timeout=30) as resp_bom:
                content_bom = resp_bom.read().decode('utf-8', errors='ignore')
            reader_bom = csv.reader(io.StringIO(content_bom))
            rows_bom = list(reader_bom)
            added_from_bom_sheet = set()
            for r in rows_bom[1:]:
                if len(r) < 6:
                    continue
                prod_code_raw = r[0].strip()
                if not prod_code_raw or 'Product_code' in prod_code_raw:
                    continue
                clean_code = prod_code_raw.lstrip('0') or prod_code_raw
                pad_code = clean_code.zfill(9) if clean_code.isdigit() else clean_code

                # Nếu mã này đã có trong BOM-Plan (không phải do BOM sheet thêm vào) và có danh sách materials > 0 -> giữ nguyên BOM-Plan
                if clean_code in bom_by_product and clean_code not in added_from_bom_sheet and len(bom_by_product[clean_code].get('materials', [])) > 0:
                    continue

                stage = r[1].strip() if len(r) > 1 else ''
                pname = r[3].strip() if len(r) > 3 else ''
                mat_code = r[4].strip() if len(r) > 4 else ''
                nom = r[5].strip() if len(r) > 5 else ''
                spec = r[6].strip() if len(r) > 6 else nom
                qty_str = r[7].strip() if len(r) > 7 else '1'
                try:
                    qty = float(qty_str.replace(',', '').strip())
                except:
                    qty = 1.0

                cat = r[8].strip() if len(r) > 8 else ''
                if not cat:
                    cat = 'SFG' if nom.strip().lower().startswith('ajax') else 'Material'

                if clean_code not in bom_by_product:
                    bom_by_product[clean_code] = {
                        'productCode': clean_code,
                        'specCode': clean_code,
                        'productName': pname,
                        'stage': stage,
                        'process': stage,
                        'materials': [],
                        'source': 'BOM'
                    }
                    added_from_bom_sheet.add(clean_code)

                bom_by_product[clean_code]['materials'].append({
                    'materialCode': mat_code,
                    'nomenclature': nom,
                    'spec': spec,
                    'quantity': qty,
                    'category': cat,
                    'process': stage,
                    'stage': stage
                })

                if pad_code != clean_code:
                    bom_by_product[pad_code] = bom_by_product[clean_code]

            print(f"✅ Đã kết hợp thêm {len(added_from_bom_sheet)} mã sản phẩm từ Sheet BOM (trong đó có mã 57257)!")
        except Exception as bom_err:
            print(f"⚠️ Lỗi kết hợp Sheet BOM: {bom_err}")

        # Sắp xếp các SFG (có tên bắt đầu bằng 'Ajax') lên đầu danh sách nguyên vật liệu của mỗi sản phẩm
        for prod in bom_by_product.values():
            if 'materials' in prod and prod['materials']:
                prod['materials'].sort(
                    key=lambda m: 0 if (m.get('nomenclature') or m.get('spec') or '').strip().lower().startswith('ajax') else 1
                )

        print(f"✅ Đã tổng hợp Sheet BOM-Plan & Sheet BOM: {len(bom_by_product)} mã sản phẩm (Đã xếp SFG lên đầu)")
    except Exception as e:
        print(f"⚠️ Lỗi tải Sheet BOM: {e}")
        bom_json_path = os.path.join(WORKSPACE_DIR, 'bom_data.json')
        if os.path.exists(bom_json_path):
            with open(bom_json_path, 'r', encoding='utf-8') as bf:
                bom_by_product = json.load(bf)

    if bom_by_product:
        # Bổ sung các mã quy cách cũ đã đổi (ví dụ 46798 -> 69262) để luôn tra cứu được BOM
        known_aliases = {
            '46798': '69262',
            '000046798': '69262'
        }
        for old_c, target_c in known_aliases.items():
            if target_c in bom_by_product and old_c not in bom_by_product:
                bom_by_product[old_c] = bom_by_product[target_c]
        bom_json_path = os.path.join(WORKSPACE_DIR, 'bom_data.json')
        bom_js_path = os.path.join(WORKSPACE_DIR, 'js', 'bom-data.js')
        with open(bom_json_path, 'w', encoding='utf-8') as bf:
            json.dump(bom_by_product, bf, ensure_ascii=False, indent=2)
        with open(bom_js_path, 'w', encoding='utf-8') as jf:
            jf.write('window.BOM_MASTER_DATA = ' + json.dumps(bom_by_product, ensure_ascii=False) + ';\n')
    return bom_by_product

def _lookup_inventory_1c_for_item(inventory_1c_data, stage, pname, pnameEng, normKeyShort):
    matched_stock = 0.0
    matched_whs = {}
    if not inventory_1c_data or 'items' not in inventory_1c_data:
        return matched_stock, matched_whs

    inv_map = inventory_1c_data['items']
    all_nomens_set = set(inventory_1c_data.get('allNomens', []))
    matched_inv = None

    if pname in inv_map:
        matched_inv = inv_map[pname]
    elif pnameEng and pnameEng in inv_map:
        matched_inv = inv_map[pnameEng]
    elif pname in all_nomens_set or (pnameEng and pnameEng in all_nomens_set):
        matched_inv = None
    else:
        pname_clean = pname.replace('(BOT)', '').replace('(TOP)', '').strip()
        if pname_clean in inv_map:
            matched_inv = inv_map[pname_clean]
        elif pname_clean in all_nomens_set:
            matched_inv = None
        elif normKeyShort and normKeyShort != '-':
            st = stage.upper()
            if 'SMD' in st or 'LAQ' in st or 'DIP' in st:
                for n, data_obj in inv_map.items():
                    if normKeyShort in n:
                        if ('SMD' in st or 'LAQ' in st) and ('board with components' in n or 'плата з комп' in n):
                            matched_inv = data_obj
                            break
                        elif 'DIP' in st and ('_DIP' in n):
                            matched_inv = data_obj
                            break
    if matched_inv:
        matched_stock = matched_inv.get('total', 0.0)
        matched_whs = matched_inv.get('warehouses', {})
    return matched_stock, matched_whs


def _parse_datamass_item_metadata(r):
    if len(r) > 8 and r[8].strip().lower() in ['plan', 'fact']:
        stage = r[0].strip()
        pname = r[1].strip()
        pnameEng = r[2].strip() if len(r) > 2 else ''
        specCode = r[3].strip() if len(r) > 3 else ''
        fpArticule = r[5].strip() if len(r) > 5 else ''
        lastStep = r[6].strip() if len(r) > 6 else ''
        model = r[7].strip() if len(r) > 7 else ''
        pkey = r[8].strip().lower()
        normKey = r[9].strip() if len(r) > 9 else ''
        normName = r[10].strip() if len(r) > 10 else ''
        try:
            norm = float(r[11].replace(',', '').strip()) if len(r) > 11 else 0.0
        except Exception:
            norm = 0.0
    else:
        stage = r[0].strip() if len(r) > 0 else ''
        pname = r[1].strip() if len(r) > 1 else ''
        pnameEng = r[2].strip() if len(r) > 2 else ''
        specCode = r[3].strip() if len(r) > 3 else ''
        fpArticule = r[4].strip() if len(r) > 4 else ''
        lastStep = r[5].strip() if len(r) > 5 else ''
        model = r[6].strip() if len(r) > 6 else ''
        pkey = r[7].strip().lower() if len(r) > 7 else ''
        normKey = r[8].strip() if len(r) > 8 else ''
        normName = r[9].strip() if len(r) > 9 else ''
        try:
            norm = float(r[10].replace(',', '').strip()) if len(r) > 10 else 0.0
        except Exception:
            norm = 0.0
    return stage, pname, pnameEng, specCode, fpArticule, lastStep, model, pkey, normKey, normName, norm


def _empty_item_branches():
    return {'plan': {}, 'fact': {}, 'planDay': {}, 'planNight': {}, 'factDay': {}, 'factNight': {}}


def sync_datamass(push_github=True):
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE

    t0 = time.time()
    
    # 0. Đồng bộ Sheet Manpower (Bảo toàn dữ liệu cũ nếu mạng lag hoặc timeout)
    try:
        manpower_sheet_data = fetch_and_parse_manpower(ctx)
        if manpower_sheet_data and len(manpower_sheet_data) > 0 and 'A' in manpower_sheet_data:
            with open(MANPOWER_JSON_FILE, 'w', encoding='utf-8') as mf:
                json.dump(manpower_sheet_data, mf, indent=2, ensure_ascii=False)
        else:
            raise ValueError("Sheet Manpower trả về rỗng")
    except Exception as me:
        print(f"⚠️ Không thể tải Sheet Manpower: {me} -> Đang giữ dữ liệu ca kíp hiện có")
        if os.path.exists(MANPOWER_JSON_FILE):
            try:
                with open(MANPOWER_JSON_FILE, 'r', encoding='utf-8') as mf:
                    manpower_sheet_data = json.load(mf)
            except:
                manpower_sheet_data = {}
        else:
            manpower_sheet_data = {}

    def _load_prev_js_object(js_path, prefix):
        if not os.path.exists(js_path):
            return None
        try:
            with open(js_path, 'r', encoding='utf-8') as pf:
                raw_txt = pf.read().strip()
            idx = raw_txt.find(prefix)
            if idx == -1:
                return None
            json_part = raw_txt[idx + len(prefix):].strip()
            if json_part.endswith(';'):
                json_part = json_part[:-1].strip()
            return json.loads(json_part)
        except Exception:
            return None

    # 0b. Đồng bộ Sheet Assembly Data (Capacity & Line Performance) — có khiên chống ghi đè rỗng
    prev_asm_cap = _load_prev_js_object(os.path.join(WORKSPACE_DIR, 'js', 'assembly-capacity-data.js'), 'window.ASSEMBLY_CAPACITY_DATA =')
    try:
        assembly_capacity_data = fetch_and_parse_assembly_capacity(ctx)
        if not assembly_capacity_data or len(assembly_capacity_data.get('items') or []) == 0:
            if prev_asm_cap and len(prev_asm_cap.get('items') or []) > 0:
                print(f"⚠️ Sheet Assembly Data trả về 0 mã (lỗi tạm thời Google Sheets) -> Bảo toàn dữ liệu cũ ({len(prev_asm_cap['items'])} mã)!")
                assembly_capacity_data = prev_asm_cap
    except Exception as ce:
        print(f"⚠️ Không thể tải Sheet Assembly Data: {ce}")
        if prev_asm_cap and len(prev_asm_cap.get('items') or []) > 0:
            print(f"🛡️ Bảo toàn dữ liệu Assembly Capacity cũ ({len(prev_asm_cap['items'])} mã)")
            assembly_capacity_data = prev_asm_cap
        else:
            assembly_capacity_data = {'stage': 'ASSEMBLY', 'items': [], 'groups': [], 'lines': [], 'totalItems': 0, 'totalGroups': 0}

    # 0b2. Đồng bộ Sheet Hardtest Data (Total Hardtest: Hardtest, Optics ASM, Focus) — có khiên chống ghi đè rỗng / CT=0
    prev_ht_cap = _load_prev_js_object(HARDTEST_JS_FILE, 'window.HARDTEST_CAPACITY_DATA =')
    if not prev_ht_cap and os.path.exists(HARDTEST_JSON_FILE):
        try:
            with open(HARDTEST_JSON_FILE, 'r', encoding='utf-8') as phf:
                prev_ht_cap = json.load(phf)
        except Exception:
            prev_ht_cap = None
    prev_ht_items = (prev_ht_cap.get('items') or []) if isinstance(prev_ht_cap, dict) else []
    prev_ht_valid_ct = sum(1 for x in prev_ht_items if float(x.get('ctNorm') or 0) > 0)
    try:
        hardtest_capacity_data = fetch_and_parse_hardtest_capacity(ctx)
        new_ht_items = (hardtest_capacity_data.get('items') or []) if isinstance(hardtest_capacity_data, dict) else []
        new_ht_valid_ct = sum(1 for x in new_ht_items if float(x.get('ctNorm') or 0) > 0)
        if (len(new_ht_items) == 0 and len(prev_ht_items) > 0) or (prev_ht_valid_ct >= 20 and new_ht_valid_ct < max(5, int(prev_ht_valid_ct * 0.5))):
            print(f"⚠️ Sheet Hardtest Data trả về dữ liệu thiếu CT Norm ({new_ht_valid_ct}/{len(new_ht_items)} mã có CT > 0, bản cũ {prev_ht_valid_ct}/{len(prev_ht_items)}) -> Bảo toàn bản cũ chuẩn!")
            hardtest_capacity_data = prev_ht_cap
        else:
            print(f"✅ Đã đồng bộ Sheet Hardtest Data: {hardtest_capacity_data['totalItems']} mã ({hardtest_capacity_data['totalGroups']} groups, {hardtest_capacity_data['totalTbQty']} test blocks, {new_ht_valid_ct} mã có CT > 0)")
    except Exception as he:
        print(f"⚠️ Không thể tải Sheet Hardtest Data: {he}")
        if prev_ht_cap and len(prev_ht_items) > 0:
            print(f"🛡️ Bảo toàn dữ liệu Hardtest Capacity cũ ({len(prev_ht_items)} mã)")
            hardtest_capacity_data = prev_ht_cap
        else:
            hardtest_capacity_data = {'stage': 'TOTAL_HARDTEST', 'items': [], 'groups': [], 'subStages': [], 'totalItems': 0, 'totalGroups': 0, 'totalTbQty': 0}

    # 0c. Đồng bộ Sheet Inventory 1C (Tồn kho WIP cập nhật đầu ngày)
    inventory_1c_data = None
    try:
        inventory_1c_data = fetch_and_parse_inventory_1c(ctx)
        if inventory_1c_data and inventory_1c_data['totalItems'] > 0:
            with open(INVENTORY_1C_JSON_FILE, 'w', encoding='utf-8') as inv_f:
                json.dump(inventory_1c_data, inv_f, indent=2, ensure_ascii=False)
            with open(INVENTORY_1C_JS_FILE, 'w', encoding='utf-8') as inv_js:
                inv_js.write('// Tự động sinh từ Google Sheet Inventory 1C - Cập nhật theo thời gian thực\n')
                inv_js.write('window.INVENTORY_1C_META = ' + json.dumps(inventory_1c_data.get('meta', {}), ensure_ascii=False) + ';\n')
                inv_js.write('window.INVENTORY_1C_MASTER_DATA = ' + json.dumps(inventory_1c_data['items'], ensure_ascii=False) + ';\n')
            print(f"✅ Đã đồng bộ Sheet Inventory 1C: {inventory_1c_data['totalItems']} mặt hàng ({inventory_1c_data['totalStock']:,.0f} pcs) [Update: {inventory_1c_data.get('sheetUpdateDisplay', '')}]")
    except Exception as ie:
        print(f"⚠️ Không thể tải Sheet Inventory 1C: {ie}")
        if os.path.exists(INVENTORY_1C_JSON_FILE):
            try:
                with open(INVENTORY_1C_JSON_FILE, 'r', encoding='utf-8') as inv_f:
                    inventory_1c_data = json.load(inv_f)
            except:
                inventory_1c_data = None

    # 0d. Đồng bộ Sheet Mass-History (Lịch sử thiếu hụt & nguyên nhân âm theo ca và ngày)
    mass_history_data = []
    try:
        mass_history_data = fetch_and_parse_mass_history(ctx)
        if mass_history_data and len(mass_history_data) > 0:
            with open(MASS_HISTORY_JSON_FILE, 'w', encoding='utf-8') as mh_f:
                json.dump(mass_history_data, mh_f, ensure_ascii=False)
            with open(MASS_HISTORY_JS_FILE, 'w', encoding='utf-8') as mh_js:
                mh_js.write('// Tự động sinh từ Google Sheet Mass-History - Cập nhật nguyên nhân âm sản lượng theo ca & ngày\n')
                mh_js.write('window.MASS_HISTORY_DATA = ' + json.dumps(mass_history_data, ensure_ascii=False) + ';\n')
            print(f"✅ Đã đồng bộ Sheet Mass-History: {len(mass_history_data)} bản ghi thiếu hụt / nguyên nhân âm")
    except Exception as mhe:
        print(f"⚠️ Không thể tải Sheet Mass-History: {mhe}")
        if os.path.exists(MASS_HISTORY_JSON_FILE):
            try:
                with open(MASS_HISTORY_JSON_FILE, 'r', encoding='utf-8') as mh_f:
                    mass_history_data = json.load(mh_f)
            except:
                mass_history_data = []

    # 0e. Đồng bộ Sheet Clip Alls (Kế hoạch tổng thể & chỉ tiêu công đoạn Clip All)
    clips_alls_data = None
    try:
        clips_alls_data = fetch_and_parse_clips_alls(ctx)
        if clips_alls_data and clips_alls_data['totalItems'] > 0:
            # 1. Nạp lịch sử các tháng đã lưu trước đó (Bảo toàn vĩnh viễn tháng 10 và các tháng cũ)
            history_data = {'months': ['2026-10'], 'snapshots': {}}
            if os.path.exists(CLIPS_ALLS_HISTORY_JSON_FILE):
                try:
                    with open(CLIPS_ALLS_HISTORY_JSON_FILE, 'r', encoding='utf-8') as h_f:
                        history_data = json.load(h_f)
                except Exception as ex_h:
                    print(f"⚠️ Không thể đọc lịch sử Clips All: {ex_h}")

            # 2. Xác định kỳ tháng của dữ liệu đồng bộ
            now_t = time.localtime()
            cur_month_key = f"{now_t.tm_year}-{now_t.tm_mon:02d}"

            # Lưu snapshot cho kỳ hiện tại vào history_data
            snapshot_cur = {
                'month': cur_month_key,
                'monthLabel': f"Tháng {now_t.tm_mon:02d}/{now_t.tm_year}",
                'archivedAt': time.strftime('%Y-%m-%d %H:%M:%S'),
                'totalItems': clips_alls_data.get('totalItems', 0),
                'totalPlan': clips_alls_data.get('totalPlan', 0.0),
                'totalSheetFact': clips_alls_data.get('totalSheetFact', 0.0),
                'qtyAllDevice': clips_alls_data.get('qtyAllDevice', 0),
                'qtyDoneDevice': clips_alls_data.get('qtyDoneDevice', 0),
                'qtyNotDoneDevice': clips_alls_data.get('qtyNotDoneDevice', 0),
                'clipAllPlant': clips_alls_data.get('clipAllPlant', '0.0%'),
                'items': clips_alls_data.get('items', []),
                'byDevice': clips_alls_data.get('byDevice', {})
            }

            if 'snapshots' not in history_data:
                history_data['snapshots'] = {}
            history_data['snapshots'][cur_month_key] = snapshot_cur
            if cur_month_key not in history_data.get('months', []):
                history_data.setdefault('months', []).append(cur_month_key)

            # Gắn trường history vào clips_alls_data
            clips_alls_data['history'] = history_data

            # 3. Ghi ra tệp JSON lịch sử và tệp JS
            with open(CLIPS_ALLS_HISTORY_JSON_FILE, 'w', encoding='utf-8') as h_f:
                json.dump(history_data, h_f, indent=2, ensure_ascii=False)
            with open(CLIPS_ALLS_JSON_FILE, 'w', encoding='utf-8') as ca_f:
                json.dump(clips_alls_data, ca_f, indent=2, ensure_ascii=False)
            with open(CLIPS_ALLS_JS_FILE, 'w', encoding='utf-8') as ca_js:
                ca_js.write('// Tự động sinh từ Google Sheet Clip Alls - Kế hoạch tổng thể công đoạn Clips All\n')
                ca_js.write('// Đã lưu trữ lịch sử Plan theo từng tháng (Tháng 10/2026: 01/Oct - 31/Oct, Tháng 11/2026...)\n')
                ca_js.write('window.CLIPS_ALLS_HISTORY = ' + json.dumps(history_data, ensure_ascii=False) + ';\n')
                ca_js.write('window.CLIPS_ALLS_MASTER_DATA = ' + json.dumps(clips_alls_data, ensure_ascii=False) + ';\n')
                ca_js.write('if (window.CLIPS_ALLS_MASTER_DATA) { window.CLIPS_ALLS_MASTER_DATA.history = window.CLIPS_ALLS_HISTORY; }\n')

            print(f"✅ Đã đồng bộ Sheet Clip Alls: {clips_alls_data['totalItems']} mặt hàng (Plan: {clips_alls_data['totalPlan']:,.0f} pcs, {clips_alls_data['hasPlanCount']} có plan). Đã lưu lịch sử {len(history_data.get('months', []))} tháng.")
    except Exception as cae:
        print(f"⚠️ Không thể tải Sheet Clip Alls: {cae}")
        if os.path.exists(CLIPS_ALLS_JSON_FILE):
            try:
                with open(CLIPS_ALLS_JSON_FILE, 'r', encoding='utf-8') as ca_f:
                    clips_alls_data = json.load(ca_f)
            except:
                clips_alls_data = None

    # 0f. Đồng bộ Sheet BOM (Định mức nguyên vật liệu)
    try:
        fetch_and_parse_bom(ctx)
    except Exception as bome:
        print(f"⚠️ Lỗi khi đồng bộ BOM: {bome}")

    # 0g. Đồng bộ Sheet KPI Data (gid: 56968671 - Productivity, Remarks, FTT, Scrap)
    try:
        fetch_and_parse_kpi_data(ctx)
    except Exception as kpie:
        print(f"⚠️ Lỗi khi đồng bộ KPI Data: {kpie}")

    # 0h. Đồng bộ Sheet Issue Record
    try:
        fetch_and_parse_issue_record(ctx)
    except Exception as ire:
        print(f"⚠️ Lỗi khi đồng bộ Issue Record: {ire}")

    # 1. Tải cả 2 sheet Data_Mass WCB (GID: 1404131818) và Data_Mass WCA (GID: 251923726)
    url_wcb = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid={DATA_MASS_WCB_GID}'
    url_wca = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid={DATA_MASS_WCA_GID}'
    
    content_wcb = None
    content_wca = None
    scratch_wcb = os.path.join(WORKSPACE_DIR, 'scratch', 'datamass_wcb.csv')
    scratch_wca = os.path.join(WORKSPACE_DIR, 'scratch', 'datamass_wca.csv')
    os.makedirs(os.path.join(WORKSPACE_DIR, 'scratch'), exist_ok=True)

    try:
        req_b = urllib.request.Request(url_wcb, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
        with urllib.request.urlopen(req_b, context=ctx, timeout=45) as resp_b:
            content_wcb = resp_b.read().decode('utf-8', errors='ignore')
            with open(scratch_wcb, 'w', encoding='utf-8') as sf_b:
                sf_b.write(content_wcb)
    except Exception as eb:
        print(f"⚠️ Lỗi tải Sheet Data_Mass WCB online ({eb}) -> Dùng cache")
        if os.path.exists(scratch_wcb):
            with open(scratch_wcb, 'r', encoding='utf-8') as sf_b:
                content_wcb = sf_b.read()

    try:
        req_a = urllib.request.Request(url_wca, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
        with urllib.request.urlopen(req_a, context=ctx, timeout=45) as resp_a:
            content_wca = resp_a.read().decode('utf-8', errors='ignore')
            with open(scratch_wca, 'w', encoding='utf-8') as sf_a:
                sf_a.write(content_wca)
    except Exception as ea:
        print(f"⚠️ Lỗi tải Sheet Data_Mass WCA online ({ea}) -> Dùng cache")
        if os.path.exists(scratch_wca):
            with open(scratch_wca, 'r', encoding='utf-8') as sf_a:
                content_wca = sf_a.read()

    if not content_wcb:
        raise ValueError('Không thể tải dữ liệu Sheet Data_Mass WCB từ Google Sheet hoặc cache.')

    content = content_wcb
    t_down = time.time()

    reader = csv.reader(content.splitlines())
    try:
        r1 = next(reader)
        r2 = next(reader)
        r3 = next(reader)
    except StopIteration:
        raise ValueError('Google Sheet CSV rỗng hoặc không đúng cấu trúc.')

    # 1. Phát hiện các chu kỳ tuần và các ca làm việc
    weeks = []
    currentDays = []
    for c in range(13, len(r2)):
        val = r2[c].strip()
        if not val:
            continue
        if 'deviation' in val:
            label = val.replace('deviation', '').strip()
            if len(currentDays) >= 5:
                weeks.append({'label': label, 'summaryCol': c, 'days': currentDays})
            currentDays = []
        elif '/' in val:
            shift = r3[c].strip() if c < len(r3) else ''
            currentDays.append({'date': val, 'col': c, 'shift': shift})

    # Nhóm các ngày còn lại từ 22/10 trở đi thành các chu kỳ 7 ngày (14 ca)
    if len(currentDays) > 0:
        chunk_size = 14
        for i in range(0, len(currentDays), chunk_size):
            chunk = currentDays[i:i + chunk_size]
            d_first = chunk[0]['date'].split('/')
            d_last = chunk[-1]['date'].split('/')
            label = f'{int(d_first[1]):02d}/{int(d_first[0]):02d}-{int(d_last[1]):02d}/{int(d_last[0]):02d}'
            weeks.append({'label': label, 'summaryCol': chunk[-1]['col'], 'days': chunk})

    validDates = []
    seen = set()
    for w in weeks:
        for d in w['days']:
            if d['date'] not in seen:
                seen.add(d['date'])
                validDates.append(d['date'])

    all_rows = list(reader)

    # 2. Bóc tách dữ liệu Nhân lực (Hàng 4 đến 40, index 0 đến 36)
    manpower = []
    for r_idx in range(len(all_rows)):
        row_num = r_idx + 4
        if row_num > 40:
            break
        r = all_rows[r_idx]
        stage = r[0].strip() if len(r) > 0 else ''
        metric = r[1].strip() if len(r) > 1 else ''
        if not stage:
            continue

        mpItem = {'stage': stage, 'metric': metric or 'People', 'daily': {}}
        for w in weeks:
            for d in w['days']:
                c = d['col']
                if c < len(r):
                    raw = r[c].replace(',', '').strip()
                    num = 0.0
                    if raw:
                        try:
                            num = float(raw)
                        except:
                            num = 0.0
                    rounded = round(num, 1)
                    if d['shift'] in ['Day', 'Night']:
                        mpItem['daily'][d['date'] + '_' + d['shift']] = rounded
                        mpItem['daily'][d['date']] = round(mpItem['daily'].get(d['date'], 0.0) + rounded, 1)
                    else:
                        if rounded != 0:
                            mpItem['daily'][d['date']] = rounded
                            d_val = round(rounded * 0.6, 1)
                            mpItem['daily'][d['date'] + '_Day'] = d_val
                            mpItem['daily'][d['date'] + '_Night'] = round(rounded - d_val, 1)
        manpower.append(mpItem)

    # 3. Bóc tách sản lượng chi tiết theo Model (Hàng 41 trở xuống, index 37 trở đi)
    itemsDict = {}
    for r_idx in range(len(all_rows)):
        row_num = r_idx + 4
        if row_num < 41:
            continue
        r = all_rows[r_idx]
        stage, pname, pnameEng, specCode, fpArticule, lastStep, model, pkey, normKey, normName, norm = _parse_datamass_item_metadata(r)

        if not stage or not pname or pkey not in ['plan', 'fact']:
            continue
        # Bỏ qua các hàng nhãn nhân lực / tổng hợp bị lẫn
        if pname.lower() in ['people', 'hours']:
            continue

        # Tách Norm Key: ví dụ "DoorProtect - DP.011.MBR.001v3" -> lấy sau dấu - thành "DP.011.MBR.001v3"
        normKeyShort = normKey.split(' - ')[-1].strip() if ' - ' in normKey else normKey.strip()
        matched_stock, matched_whs = _lookup_inventory_1c_for_item(inventory_1c_data, stage, pname, pnameEng, normKeyShort)

        key = f'{stage}|||{model}|||{pname}'
        if key not in itemsDict:
            itemsDict[key] = {
                'stage': stage,
                'model': model,
                'productName1C': pname,
                'productNameEnglish': pnameEng,
                'specCode': specCode,
                'fpArticule': fpArticule,
                'normKey': normKey,
                'normKeyShort': normKeyShort,
                'lastStep': lastStep,
                'norm': norm,
                'normName': normName,
                'stock1C': matched_stock,
                'stock1CWarehouses': matched_whs,
                **_empty_item_branches()
            }
        else:
            if lastStep and not itemsDict[key].get('lastStep'):
                itemsDict[key]['lastStep'] = lastStep
            if normKey and not itemsDict[key].get('normKey'):
                itemsDict[key]['normKey'] = normKey
                itemsDict[key]['normKeyShort'] = normKeyShort

        for w in weeks:
            for d in w['days']:
                c = d['col']
                if c < len(r):
                    raw = r[c].replace(',', '').strip()
                    if raw:
                        try:
                            num = float(raw)
                            if num > 0:
                                rounded = round(num)
                                if d['shift'] == 'Day':
                                    itemsDict[key][f'{pkey}Day'][d['date']] = itemsDict[key][f'{pkey}Day'].get(d['date'], 0) + rounded
                                    itemsDict[key][pkey][d['date']] = itemsDict[key][pkey].get(d['date'], 0) + rounded
                                elif d['shift'] == 'Night':
                                    itemsDict[key][f'{pkey}Night'][d['date']] = itemsDict[key][f'{pkey}Night'].get(d['date'], 0) + rounded
                                    itemsDict[key][pkey][d['date']] = itemsDict[key][pkey].get(d['date'], 0) + rounded
                                else:
                                    itemsDict[key][pkey][d['date']] = itemsDict[key][pkey].get(d['date'], 0) + rounded
                                    d_val = round(rounded * 0.6)
                                    itemsDict[key][f'{pkey}Day'][d['date']] = itemsDict[key][f'{pkey}Day'].get(d['date'], 0) + d_val
                                    itemsDict[key][f'{pkey}Night'][d['date']] = itemsDict[key][f'{pkey}Night'].get(d['date'], 0) + (rounded - d_val)
                        except:
                            pass

    items = [it for it in itemsDict.values() if len(it['plan']) > 0 or len(it['fact']) > 0]

    v_timestamp = int(time.strftime('%Y%m%d%H%M'))
    
    # Dataset Version 00 (V00) - Hoàn toàn nguyên bản từ Data_Mass WCB
    data_v00 = {
        'version': 'V00',
        'dates': validDates,
        'weeks': weeks,
        'manpower': manpower,
        'manpowerSheet': manpower_sheet_data,
        'items': items,
        'assemblyCapacity': assembly_capacity_data,
        'hardtestCapacity': hardtest_capacity_data,
        'massHistory': mass_history_data,
        'clipsAlls': clips_alls_data,
        '_v': v_timestamp
    }

    # =========================================================================
    # XÂY DỰNG DATASET VERSION 01 (V01) - KẾT HỢP ĐỘC LẬP DATA_MASS WCB + DATA_MASS WCA
    # Từ 27/11/2026 trở đi: Data_Mass WCB là kế hoạch riêng WCB, Data_Mass WCA là kế hoạch riêng WCA
    # Không trừ ngược WCA khỏi WCB; bản Tổng (ALL) = WCB + WCA!
    # =========================================================================
    data_v01 = dict(data_v00)
    data_v01['version'] = 'V01'

    if content_wca:
        try:
            reader_wca = list(csv.reader(content_wca.splitlines()))
            r2_a = reader_wca[1] if len(reader_wca) > 1 else []
            r3_a = reader_wca[2] if len(reader_wca) > 2 else []

            def _normalize_wca_date(val_str):
                s = (val_str or '').strip()
                if not s or 'deviation' in s.lower():
                    return ''
                if '.' in s:
                    parts = s.split('.')
                    if len(parts) == 3 and parts[0].isdigit():
                        d, m, y = int(parts[0]), int(parts[1]), int(parts[2])
                        return f'{m}/{d}/{y}'
                elif '/' in s:
                    parts = s.split('/')
                    if len(parts) == 3 and parts[0].isdigit():
                        m, d, y = int(parts[0]), int(parts[1]), int(parts[2])
                        return f'{m}/{d}/{y}'
                return ''

            def _to_std_d(d_str):
                parts = d_str.split('/')
                if len(parts) == 3:
                    return f'{int(parts[2]):04d}-{int(parts[0]):02d}-{int(parts[1]):02d}'
                return d_str

            def _norm_mp_stage(stg_name):
                s_clean = (stg_name or '').strip()
                if s_clean.upper() == 'UF PRINT':
                    return 'UF Print'
                return s_clean

            # Map date columns của WCA thành định dạng M/D/YYYY (hỗ trợ cả DD.MM.YYYY và M/D/YYYY)
            wca_date_cols = {}
            wca_all_dates_ordered = []
            wca_seen_dates = set()
            for c in range(13, len(r2_a)):
                dt_fmt = _normalize_wca_date(r2_a[c])
                if not dt_fmt:
                    continue
                shift = r3_a[c].strip() if c < len(r3_a) else ''
                wca_date_cols[(dt_fmt, shift)] = c
                if dt_fmt not in wca_seen_dates:
                    wca_seen_dates.add(dt_fmt)
                    wca_all_dates_ordered.append(dt_fmt)

            # Bổ sung các ngày mới có ở WCA (nếu vượt ra sau ngày cuối của WCB) vào validDates / weeks cho V01
            validDates_v01 = list(validDates)
            seen_v01 = set(validDates_v01)
            extra_wca_days = []
            for dt_fmt in wca_all_dates_ordered:
                if dt_fmt not in seen_v01:
                    seen_v01.add(dt_fmt)
                    validDates_v01.append(dt_fmt)
                    extra_wca_days.append({'date': dt_fmt, 'col': -1, 'shift': ''})
            validDates_v01.sort(key=_to_std_d)

            weeks_v01 = [dict(w, days=[dict(d) for d in w.get('days', [])]) for w in weeks]
            if extra_wca_days:
                for i in range(0, len(extra_wca_days), 7):
                    chunk = extra_wca_days[i:i + 7]
                    d_first = chunk[0]['date'].split('/')
                    d_last = chunk[-1]['date'].split('/')
                    lbl = f'{int(d_first[1]):02d}/{int(d_first[0]):02d}-{int(d_last[1]):02d}/{int(d_last[0]):02d}'
                    weeks_v01.append({'label': lbl, 'summaryCol': -1, 'days': chunk})

            SPLIT_CUTOFF_STD = '2026-11-27'
            ITEM_SPLIT_CUTOFF_STD = '2026-11-26'

            # Tự động nhận diện ranh giới giữa khối Nhân lực và khối Model Items trong Data_Mass WCA (hiện bắt đầu Model từ hàng 24!)
            first_wca_item_idx = len(reader_wca)
            for idx_scan in range(3, len(reader_wca)):
                r_scan = reader_wca[idx_scan]
                st_s, pnm_s, _, _, _, _, _, pk_s, _, _, _ = _parse_datamass_item_metadata(r_scan)
                if st_s and pnm_s and pk_s in ['plan', 'fact'] and pnm_s.lower() not in ['people', 'hours']:
                    first_wca_item_idx = idx_scan
                    break

            # 1. Bóc tách Nhân lực WCA (từ hàng 4 đến ngay trước dòng Model đầu tiên)
            wca_mp = {}
            wca_split_dates_with_shift = set()
            for r_idx in range(3, first_wca_item_idx):
                r = reader_wca[r_idx]
                stage = _norm_mp_stage(r[0] if len(r) > 0 else '')
                metric = (r[1].strip() if len(r) > 1 else '') or 'People'
                if not stage:
                    continue
                k = (stage, metric)
                if k not in wca_mp:
                    wca_mp[k] = {}
                for (dt_fmt, shift), col_a in wca_date_cols.items():
                    if _to_std_d(dt_fmt) < SPLIT_CUTOFF_STD:
                        continue
                    if col_a < len(r):
                        raw = r[col_a].replace(',', '').strip()
                        if raw:
                            try:
                                num = float(raw)
                                if num > 0:
                                    rounded = round(num, 1)
                                    if shift in ['Day', 'Night']:
                                        wca_mp[k][f'{dt_fmt}_{shift}'] = rounded
                                        wca_mp[k][dt_fmt] = round(wca_mp[k].get(dt_fmt, 0.0) + rounded, 1)
                                        wca_split_dates_with_shift.add((k, dt_fmt))
                                    else:
                                        wca_mp[k][dt_fmt] = rounded
                                        d_val = round(rounded * 0.6, 1)
                                        wca_mp[k][f'{dt_fmt}_Day'] = d_val
                                        wca_mp[k][f'{dt_fmt}_Night'] = round(rounded - d_val, 1)
                            except Exception:
                                pass

            # Đảm bảo ca còn lại của ngày chỉ chạy 1 ca trong WCA được ghi nhận 0.0 (tránh bị fallback 0.4 * Day)
            for (k_mp, dt_fmt) in wca_split_dates_with_shift:
                entry = wca_mp.get(k_mp, {})
                if f'{dt_fmt}_Day' in entry and f'{dt_fmt}_Night' not in entry:
                    entry[f'{dt_fmt}_Night'] = 0.0
                if f'{dt_fmt}_Night' in entry and f'{dt_fmt}_Day' not in entry:
                    entry[f'{dt_fmt}_Day'] = 0.0

            # 2. Bóc tách TOÀN BỘ Model Items trong WCA (từ first_wca_item_idx = hàng 24 trở đi!)
            wca_items_dict = {}
            for r_idx in range(first_wca_item_idx, len(reader_wca)):
                r = reader_wca[r_idx]
                stage, pname, pnameEng, specCode, fpArticule, lastStep, model, pkey, normKey, normName, norm = _parse_datamass_item_metadata(r)
                if not stage or not pname or pkey not in ['plan', 'fact']:
                    continue
                if pname.lower() in ['people', 'hours']:
                    continue

                normKeyShort = normKey.split(' - ')[-1].strip() if ' - ' in normKey else normKey.strip()
                k_full = f'{stage}|||{model}|||{pname}'
                if k_full not in wca_items_dict:
                    matched_stock, matched_whs = _lookup_inventory_1c_for_item(inventory_1c_data, stage, pname, pnameEng, normKeyShort)
                    wca_items_dict[k_full] = {
                        'stage': stage,
                        'model': model,
                        'productName1C': pname,
                        'productNameEnglish': pnameEng,
                        'specCode': specCode,
                        'fpArticule': fpArticule,
                        'normKey': normKey,
                        'normKeyShort': normKeyShort,
                        'lastStep': lastStep,
                        'norm': norm,
                        'normName': normName,
                        'stock1C': matched_stock,
                        'stock1CWarehouses': matched_whs,
                        **_empty_item_branches()
                    }
                else:
                    if lastStep and not wca_items_dict[k_full].get('lastStep'):
                        wca_items_dict[k_full]['lastStep'] = lastStep
                    if normKey and not wca_items_dict[k_full].get('normKey'):
                        wca_items_dict[k_full]['normKey'] = normKey
                        wca_items_dict[k_full]['normKeyShort'] = normKeyShort
                    if (not wca_items_dict[k_full].get('norm')) and norm > 0:
                        wca_items_dict[k_full]['norm'] = norm

                for (dt_fmt, shift), col_a in wca_date_cols.items():
                    if _to_std_d(dt_fmt) < ITEM_SPLIT_CUTOFF_STD:
                        continue
                    if col_a < len(r):
                        raw = r[col_a].replace(',', '').strip()
                        if raw:
                            try:
                                num = float(raw)
                                if num > 0:
                                    rnd = round(num)
                                    if shift == 'Day':
                                        wca_items_dict[k_full][f'{pkey}Day'][dt_fmt] = wca_items_dict[k_full][f'{pkey}Day'].get(dt_fmt, 0) + rnd
                                        wca_items_dict[k_full][pkey][dt_fmt] = wca_items_dict[k_full][pkey].get(dt_fmt, 0) + rnd
                                    elif shift == 'Night':
                                        wca_items_dict[k_full][f'{pkey}Night'][dt_fmt] = wca_items_dict[k_full][f'{pkey}Night'].get(dt_fmt, 0) + rnd
                                        wca_items_dict[k_full][pkey][dt_fmt] = wca_items_dict[k_full][pkey].get(dt_fmt, 0) + rnd
                                    else:
                                        wca_items_dict[k_full][pkey][dt_fmt] = wca_items_dict[k_full][pkey].get(dt_fmt, 0) + rnd
                                        d_val = round(rnd * 0.6)
                                        wca_items_dict[k_full][f'{pkey}Day'][dt_fmt] = wca_items_dict[k_full][f'{pkey}Day'].get(dt_fmt, 0) + d_val
                                        wca_items_dict[k_full][f'{pkey}Night'][dt_fmt] = wca_items_dict[k_full][f'{pkey}Night'].get(dt_fmt, 0) + (rnd - d_val)
                            except Exception:
                                pass

            def _is_wcb_priority_shared_stage(stg_name):
                norm_st = (stg_name or '').strip().upper().replace(' ', '')
                return norm_st in ('FOCUS', 'OPTICSASM', 'HARDTEST', 'SUMHARDTEST')

            def _norm_shared_stage(stg_name):
                norm_st = (stg_name or '').strip().upper().replace(' ', '')
                if norm_st == 'SUMHARDTEST':
                    return 'HARDTEST'
                return norm_st

            # Chỉ mục phụ theo (stage, productName1C) phòng trường hợp tên Model nhóm khác nhẹ giữa WCA & WCB
            wca_by_full = {k: v for k, v in wca_items_dict.items() if len(v['plan']) > 0 or len(v['fact']) > 0}
            wca_by_pname = {}
            wca_by_norm_pname = {}
            for k_wca, obj_wca in wca_by_full.items():
                kp = f"{obj_wca['stage']}|||{obj_wca['productName1C']}"
                wca_by_pname.setdefault(kp, []).append((k_wca, obj_wca))
                knp = f"{_norm_shared_stage(obj_wca['stage'])}|||{obj_wca['productName1C'].strip().lower()}"
                wca_by_norm_pname.setdefault(knp, []).append((k_wca, obj_wca))

            exact_wca_keys = {
                f"{it['stage']}|||{it['model']}|||{it['productName1C']}"
                for it in items
                if f"{it['stage']}|||{it['model']}|||{it['productName1C']}" in wca_by_full
            }

            # 3. Tạo items V01: Giữ nguyên WCB từ Data_Mass WCB, cộng chính xác WCA từ Data_Mass WCA, và thêm toàn bộ model riêng của WCA!
            # Riêng tại FOCUS / OPTICS ASM / HARDTEST: nếu model xuất hiện trên cả 2 sheet Data_Mass WCA và Data_Mass WCB thì lấy theo Plan & Fact của WCB.
            items_v01 = []
            matched_wca_keys = set()

            for it in items:
                it_v01 = dict(it)
                wca_branch = _empty_item_branches()
                wcb_branch = _empty_item_branches()
                all_plan, all_fact = {}, {}
                all_planDay, all_planNight = {}, {}
                all_factDay, all_factNight = {}, {}

                stg, mdl, pnm = it['stage'], it['model'], it['productName1C']
                k_exact = f'{stg}|||{mdl}|||{pnm}'
                wca_match = wca_by_full.get(k_exact)
                if wca_match is not None and k_exact not in matched_wca_keys:
                    matched_wca_keys.add(k_exact)
                else:
                    wca_match = None
                    for kc, oc in wca_by_pname.get(f'{stg}|||{pnm}', []):
                        if kc not in exact_wca_keys and kc not in matched_wca_keys:
                            matched_wca_keys.add(kc)
                            wca_match = oc
                            break
                    if wca_match is None:
                        knp_list = wca_by_norm_pname.get(f"{_norm_shared_stage(stg)}|||{(pnm or '').strip().lower()}", [])
                        for kc, oc in knp_list:
                            if kc not in exact_wca_keys and kc not in matched_wca_keys:
                                matched_wca_keys.add(kc)
                                wca_match = oc
                                break

                use_wcb_only_for_shared = bool(wca_match is not None and _is_wcb_priority_shared_stage(stg))

                all_dates_set = set(it['plan'].keys()).union(set(it['fact'].keys()))
                if wca_match:
                    all_dates_set = all_dates_set.union(set(wca_match['plan'].keys())).union(set(wca_match['fact'].keys()))

                for d in all_dates_set:
                    std_d = _to_std_d(d)
                    b_pd = it['planDay'].get(d, 0)
                    b_pn = it['planNight'].get(d, 0)
                    b_p = it['plan'].get(d, 0)
                    b_fd = it['factDay'].get(d, 0)
                    b_fn = it['factNight'].get(d, 0)
                    b_f = it['fact'].get(d, 0)

                    if std_d < ITEM_SPLIT_CUTOFF_STD:
                        if b_pd: wcb_branch['planDay'][d] = b_pd; all_planDay[d] = b_pd
                        if b_pn: wcb_branch['planNight'][d] = b_pn; all_planNight[d] = b_pn
                        if b_p:  wcb_branch['plan'][d] = b_p;       all_plan[d] = b_p
                        if b_fd: wcb_branch['factDay'][d] = b_fd;   all_factDay[d] = b_fd
                        if b_fn: wcb_branch['factNight'][d] = b_fn; all_factNight[d] = b_fn
                        if b_f:  wcb_branch['fact'][d] = b_f;       all_fact[d] = b_f
                    else:
                        a_pd = wca_match['planDay'].get(d, 0) if wca_match else 0
                        a_pn = wca_match['planNight'].get(d, 0) if wca_match else 0
                        a_p  = wca_match['plan'].get(d, 0) if wca_match else 0
                        a_fd = wca_match['factDay'].get(d, 0) if wca_match else 0
                        a_fn = wca_match['factNight'].get(d, 0) if wca_match else 0
                        a_f  = wca_match['fact'].get(d, 0) if wca_match else 0

                        if a_pd > 0: wca_branch['planDay'][d] = a_pd
                        if a_pn > 0: wca_branch['planNight'][d] = a_pn
                        if a_p  > 0: wca_branch['plan'][d] = a_p
                        if a_fd > 0: wca_branch['factDay'][d] = a_fd
                        if a_fn > 0: wca_branch['factNight'][d] = a_fn
                        if a_f  > 0: wca_branch['fact'][d] = a_f

                        if b_pd > 0: wcb_branch['planDay'][d] = b_pd
                        if b_pn > 0: wcb_branch['planNight'][d] = b_pn
                        if b_p  > 0: wcb_branch['plan'][d] = b_p
                        if b_fd > 0: wcb_branch['factDay'][d] = b_fd
                        if b_fn > 0: wcb_branch['factNight'][d] = b_fn
                        if b_f  > 0: wcb_branch['fact'][d] = b_f

                        if use_wcb_only_for_shared:
                            if b_pd > 0: all_planDay[d] = b_pd
                            if b_pn > 0: all_planNight[d] = b_pn
                            if b_p  > 0: all_plan[d] = b_p
                            if b_fd > 0: all_factDay[d] = b_fd
                            if b_fn > 0: all_factNight[d] = b_fn
                            if b_f  > 0: all_fact[d] = b_f
                        else:
                            # Ngày 26/11 (trước mốc tách kế hoạch 27/11): tránh cộng đôi Plan nếu cùng xuất hiện trên cả 2 sheet
                            pre_split_shared_plan = (std_d < SPLIT_CUTOFF_STD and b_p > 0 and a_p > 0)
                            if pre_split_shared_plan:
                                if b_pd > 0: all_planDay[d] = b_pd
                                if b_pn > 0: all_planNight[d] = b_pn
                                if b_p  > 0: all_plan[d] = b_p
                            else:
                                if b_pd + a_pd > 0: all_planDay[d] = b_pd + a_pd
                                if b_pn + a_pn > 0: all_planNight[d] = b_pn + a_pn
                                if b_p  + a_p  > 0: all_plan[d] = b_p + a_p
                            if b_fd + a_fd > 0: all_factDay[d] = b_fd + a_fd
                            if b_fn + a_fn > 0: all_factNight[d] = b_fn + a_fn
                            if b_f  + a_f  > 0: all_fact[d] = b_f + a_f

                if use_wcb_only_for_shared:
                    it_v01['sharedStageUseWcbOnly'] = True
                it_v01['plan'] = all_plan
                it_v01['fact'] = all_fact
                it_v01['planDay'] = all_planDay
                it_v01['planNight'] = all_planNight
                it_v01['factDay'] = all_factDay
                it_v01['factNight'] = all_factNight
                it_v01['wca'] = wca_branch
                it_v01['wcb'] = wcb_branch
                items_v01.append(it_v01)

            # Bổ sung toàn bộ Model chỉ có trong Data_Mass WCA (ví dụ Hub 2, Keypad, NVR...) vào V01!
            wca_only_added = 0
            for k_wca, wca_obj in wca_by_full.items():
                if k_wca in matched_wca_keys:
                    continue
                it_wca_only = dict(wca_obj)
                it_wca_only['wca'] = {
                    'plan': dict(wca_obj['plan']),
                    'fact': dict(wca_obj['fact']),
                    'planDay': dict(wca_obj['planDay']),
                    'planNight': dict(wca_obj['planNight']),
                    'factDay': dict(wca_obj['factDay']),
                    'factNight': dict(wca_obj['factNight']),
                }
                it_wca_only['wcb'] = _empty_item_branches()
                items_v01.append(it_wca_only)
                wca_only_added += 1

            # 4. Tạo Manpower V01: kết hợp đầy đủ các dòng & tất cả ngày của Data_Mass WCB + Data_Mass WCA
            wcb_mp_by_key = {}
            ordered_mp_keys = []
            for m in manpower:
                k_mp = (_norm_mp_stage(m['stage']), m['metric'])
                wcb_mp_by_key[k_mp] = m
                if k_mp not in ordered_mp_keys:
                    ordered_mp_keys.append(k_mp)
            for k_wca_mp in wca_mp.keys():
                if k_wca_mp not in ordered_mp_keys:
                    ordered_mp_keys.append(k_wca_mp)

            # Ghi nhận thêm ngày có mặt trên sheet WCB có phân ca Day/Night để không bị fallback 0.4 khi Night=0
            manpower_v01 = []
            for k_mp in ordered_mp_keys:
                stg, met = k_mp
                wcb_raw = (wcb_mp_by_key.get(k_mp) or {}).get('daily', {})
                wca_raw = wca_mp.get(k_mp, {})
                m_v01 = {'stage': stg, 'metric': met, 'daily': {}, 'daily_wca': {}, 'daily_wcb': {}}

                all_d_keys = set(wcb_raw.keys()).union(set(wca_raw.keys()))
                for d_key in all_d_keys:
                    base_d = d_key.split('_')[0]
                    std_d = _to_std_d(base_d)
                    wcb_v = wcb_raw.get(d_key)
                    if std_d < SPLIT_CUTOFF_STD:
                        if wcb_v is not None:
                            m_v01['daily_wcb'][d_key] = wcb_v
                            m_v01['daily'][d_key] = wcb_v
                    else:
                        wca_v = wca_raw.get(d_key)
                        if wcb_v is not None:
                            m_v01['daily_wcb'][d_key] = round(float(wcb_v), 1)
                        if wca_v is not None:
                            m_v01['daily_wca'][d_key] = round(float(wca_v), 1)
                        b_num = float(wcb_v) if wcb_v is not None else 0.0
                        a_num = float(wca_v) if wca_v is not None else 0.0
                        if (wcb_v is not None or wca_v is not None):
                            m_v01['daily'][d_key] = round(b_num + a_num, 1)

                manpower_v01.append(m_v01)

            data_v01['dates'] = validDates_v01
            data_v01['weeks'] = weeks_v01
            data_v01['items'] = items_v01
            data_v01['manpower'] = manpower_v01
            print(f"✅ Đã tạo Dataset V01 chuẩn xác: {len(items_v01)} items (+{wca_only_added} WCA-only), {len(manpower_v01)} manpower records (WCB & WCA độc lập từ 27/11/2026)")
        except Exception as v01_err:
            import traceback
            traceback.print_exc()
            print(f"⚠️ Lỗi xử lý Dataset V01 ({v01_err}) -> Giữ data_v01 = data_v00")
            data_v01 = dict(data_v00)
            data_v01['version'] = 'V01'

    # Lưu file JSON phục vụ kiểm tra và API
    try:
        with open(DATAMASS_V00_JSON_FILE, 'w', encoding='utf-8') as f_v00:
            json.dump(data_v00, f_v00, ensure_ascii=False)
        with open(DATAMASS_V01_JSON_FILE, 'w', encoding='utf-8') as f_v01:
            json.dump(data_v01, f_v01, ensure_ascii=False)
    except Exception as j_err:
        print(f"⚠️ Lỗi lưu JSON version: {j_err}")

    data = data_v00

    os.makedirs(os.path.dirname(OUTPUT_FILE), exist_ok=True)
    with open(OUTPUT_FILE, 'w', encoding='utf-8') as f:
        f.write('window.DATAMASS_DATA_V00 = ' + json.dumps(data_v00, ensure_ascii=False) + ';\n')
        f.write('window.DEFAULT_DATAMASS_DATA = window.DATAMASS_DATA_V00;\n')
        f.write('window.DATAMASS_DATA_V01 = ' + json.dumps(data_v01, ensure_ascii=False) + ';\n')
        f.write('window.MANPOWER_MASTER_DATA = ' + json.dumps(manpower_sheet_data, ensure_ascii=False) + ';\n')
        f.write('window.ASSEMBLY_CAPACITY_DATA = ' + json.dumps(assembly_capacity_data, ensure_ascii=False) + ';\n')
        f.write('window.HARDTEST_CAPACITY_DATA = ' + json.dumps(hardtest_capacity_data, ensure_ascii=False) + ';\n')
        f.write('window.MASS_HISTORY_DATA = ' + json.dumps(mass_history_data, ensure_ascii=False) + ';\n')
        if clips_alls_data:
            f.write('window.CLIPS_ALLS_MASTER_DATA = ' + json.dumps(clips_alls_data, ensure_ascii=False) + ';\n')

    cap_file = os.path.join(WORKSPACE_DIR, 'js', 'assembly-capacity-data.js')
    with open(cap_file, 'w', encoding='utf-8') as cf:
        cf.write('window.ASSEMBLY_CAPACITY_DATA = ' + json.dumps(assembly_capacity_data, ensure_ascii=False) + ';\n')

    hardtest_cap_file = os.path.join(WORKSPACE_DIR, 'js', 'hardtest-capacity-data.js')
    with open(hardtest_cap_file, 'w', encoding='utf-8') as hf:
        hf.write('window.HARDTEST_CAPACITY_DATA = ' + json.dumps(hardtest_capacity_data, ensure_ascii=False) + ';\n')

    status = {
        'success': True,
        'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'),
        'version': v_timestamp,
        'download_seconds': round(t_down - t0, 2),
        'total_seconds': round(time.time() - t0, 2),
        'items_count': len(items),
        'dates_count': len(validDates),
        'weeks_count': len(weeks),
        'inventory_items_count': inventory_1c_data['totalItems'] if inventory_1c_data else 0,
        'inventory_total_stock': inventory_1c_data['totalStock'] if inventory_1c_data else 0,
        'inventory_update_date': inventory_1c_data.get('sheetUpdateDate', '') if inventory_1c_data else '',
        'inventory_update_time': inventory_1c_data.get('sheetUpdateTime', '') if inventory_1c_data else '',
        'inventory_update_stamp': inventory_1c_data.get('sheetUpdateStamp', '') if inventory_1c_data else '',
        'inventory_update_display': inventory_1c_data.get('sheetUpdateDisplay', '') if inventory_1c_data else '',
        'mass_history_count': len(mass_history_data),
        'hardtest_items_count': hardtest_capacity_data.get('totalItems', 0)
    }

    with open(STATUS_FILE, 'w', encoding='utf-8') as f:
        json.dump(status, f, indent=2, ensure_ascii=False)

    if push_github:
        try:
            from github_sync_helper import auto_push_data_to_github
            gh_res = auto_push_data_to_github()
            status['github_sync'] = gh_res
        except Exception as gh_ex:
            print(f"⚠️ [GitHub Auto-Sync Warning]: {gh_ex}")

    return status

def sync_clips_alls_only(target_month='2026-11', period_name='01/Nov - 30/Nov', month_label='Tháng 11/2026 (01/Nov - 30/Nov)', from_date='2026-11-01', to_date='2026-11-30'):
    """
    Đồng bộ độc lập Kế hoạch Clips All từ sheet 'Clip Alls' trên Google Sheets.
    Lưu snapshot cho tháng mới (ví dụ Tháng 11/2026) mà không làm mất lịch sử Tháng 10.
    """
    t0 = time.time()
    ctx = ssl._create_unverified_context()
    clips_alls_data = fetch_and_parse_clips_alls(ctx)
    if not clips_alls_data or clips_alls_data.get('totalItems', 0) == 0:
        return {'success': False, 'error': 'Không thể tải hoặc sheet Clip Alls rỗng'}

    # 1. Nạp lịch sử các tháng đã lưu trước đó (Bảo toàn tháng 10 và các kỳ cũ)
    history_data = {'months': ['2026-10'], 'snapshots': {}}
    if os.path.exists(CLIPS_ALLS_HISTORY_JSON_FILE):
        try:
            with open(CLIPS_ALLS_HISTORY_JSON_FILE, 'r', encoding='utf-8') as h_f:
                history_data = json.load(h_f)
        except Exception as ex_h:
            print(f"⚠️ Không thể đọc lịch sử Clips All: {ex_h}")

    if 'snapshots' not in history_data:
        history_data['snapshots'] = {}
    if 'months' not in history_data:
        history_data['months'] = []

    # 2. Tạo snapshot cho kỳ mới
    snapshot_new = {
        'month': target_month,
        'monthLabel': month_label or f"Tháng {target_month}",
        'fromDate': from_date or f"{target_month}-01",
        'toDate': to_date or f"{target_month}-30",
        'periodName': period_name or f"Kỳ {target_month}",
        'archivedAt': time.strftime('%Y-%m-%d %H:%M:%S'),
        'totalItems': clips_alls_data.get('totalItems', 0),
        'totalPlan': clips_alls_data.get('totalPlan', 0.0),
        'totalSheetFact': clips_alls_data.get('totalSheetFact', 0.0),
        'qtyAllDevice': clips_alls_data.get('qtyAllDevice', 0),
        'qtyDoneDevice': clips_alls_data.get('qtyDoneDevice', 0),
        'qtyNotDoneDevice': clips_alls_data.get('qtyNotDoneDevice', 0),
        'clipAllPlant': clips_alls_data.get('clipAllPlant', '0.0%'),
        'clipAllPlantPct': clips_alls_data.get('clipAllPlantPct', 0.0),
        'items': clips_alls_data.get('items', []),
        'byDevice': clips_alls_data.get('byDevice', {})
    }

    history_data['snapshots'][target_month] = snapshot_new
    if target_month not in history_data['months']:
        history_data['months'].append(target_month)

    # Gắn trường history vào clips_alls_data
    clips_alls_data['history'] = history_data

    # 3. Ghi ra các file JSON và JS
    with open(CLIPS_ALLS_HISTORY_JSON_FILE, 'w', encoding='utf-8') as h_f:
        json.dump(history_data, h_f, indent=2, ensure_ascii=False)
    with open(CLIPS_ALLS_JSON_FILE, 'w', encoding='utf-8') as ca_f:
        json.dump(clips_alls_data, ca_f, indent=2, ensure_ascii=False)
    with open(CLIPS_ALLS_JS_FILE, 'w', encoding='utf-8') as ca_js:
        ca_js.write('// Tự động sinh từ Google Sheet Clip Alls - Kế hoạch tổng thể công đoạn Clips All\n')
        ca_js.write('// Đã lưu trữ lịch sử Plan theo từng tháng (Tháng 10/2026: 01/Oct - 31/Oct, Tháng 11/2026...)\n')
        ca_js.write('window.CLIPS_ALLS_HISTORY = ' + json.dumps(history_data, ensure_ascii=False) + ';\n')
        ca_js.write('window.CLIPS_ALLS_MASTER_DATA = ' + json.dumps(clips_alls_data, ensure_ascii=False) + ';\n')
        ca_js.write('if (window.CLIPS_ALLS_MASTER_DATA) { window.CLIPS_ALLS_MASTER_DATA.history = window.CLIPS_ALLS_HISTORY; }\n')

    elapsed = round(time.time() - t0, 2)
    print(f"✅ [Sync Clips All Only] Đã nạp thành công kỳ {target_month}: {clips_alls_data['totalItems']} mã, Plan {clips_alls_data['totalPlan']:,.0f} pcs trong {elapsed}s.")

    try:
        from github_sync_helper import auto_push_data_to_github
        auto_push_data_to_github()
    except Exception as gh_ex:
        print(f"⚠️ [GitHub Auto-Sync Warning]: {gh_ex}")

    return {
        'success': True,
        'targetMonth': target_month,
        'monthLabel': snapshot_new['monthLabel'],
        'periodName': snapshot_new['periodName'],
        'totalItems': clips_alls_data['totalItems'],
        'totalPlan': clips_alls_data['totalPlan'],
        'totalSheetFact': clips_alls_data['totalSheetFact'],
        'qtyAllDevice': clips_alls_data['qtyAllDevice'],
        'qtyDoneDevice': clips_alls_data['qtyDoneDevice'],
        'qtyNotDoneDevice': clips_alls_data['qtyNotDoneDevice'],
        'clipAllPlant': clips_alls_data['clipAllPlant'],
        'months': history_data['months'],
        'elapsed': elapsed,
        'history': history_data,
        'clipsMaster': clips_alls_data
    }

def fetch_and_parse_kpi_data(ctx):
    """
    Tải và bóc tách dữ liệu từ sheet 'KPI Data' (gid=56968671):
    1. Productivity (cột A-M, fill-down District & Stage khi ô gộp trống)
    2. Inspection remarks, % (cột O-Q)
    3. FTT (cột S-AA)
    4. SCRAP (cột AC-AJ)
    """
    import io, urllib.parse
    content = None
    urls = [
        f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/export?format=csv&gid={KPI_DATA_GID}',
        f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&gid={KPI_DATA_GID}',
        f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('KPI Data')
    ]
    for u in urls:
        try:
            req = urllib.request.Request(u, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
            with urllib.request.urlopen(req, context=ctx, timeout=30) as resp:
                txt = resp.read().decode('utf-8', errors='ignore')
                if txt and len(txt.splitlines()) > 5:
                    content = txt
                    break
        except Exception:
            continue

    if not content:
        raise ValueError('Không thể tải sheet KPI Data từ Google Sheets')

    rows = list(csv.reader(io.StringIO(content)))
    if len(rows) < 3:
        raise ValueError('Sheet KPI Data rỗng hoặc thiếu dữ liệu')

    productivity = []
    remarks = []
    ftt_items = []
    scrap_items = []
    scrap_target = ''
    scrap_actual = ''
    total_productivity = ''
    total_remarks = ''
    prod_filter_note = ''
    remarks_filter_note = ''

    # Đọc Target / Actual SCRAP (tìm qua 25 hàng đầu ở các cột 27..len)
    for r_check in rows[:25]:
        for idx_c in range(27, len(r_check) - 1):
            lbl = (r_check[idx_c] or '').strip().lower()
            val = (r_check[idx_c + 1] or '').strip()
            if lbl == 'target' and val and not scrap_target:
                scrap_target = val
            elif lbl == 'actual' and val and not scrap_actual:
                scrap_actual = val

    cur_dist = ''
    cur_stage = ''
    prod_started = False
    prod_stopped = False
    remarks_started = False
    remarks_stopped = False
    ftt_started = False
    scrap_started = False
    kpi_summary_rows = []

    for r_idx in range(1, len(rows)):
        r = rows[r_idx]
        c0 = r[0].strip() if len(r) > 0 else ''
        c1 = r[1].strip() if len(r) > 1 else ''
        c2 = r[2].strip() if len(r) > 2 else ''

        # 0. Bảng Tổng Hợp Chỉ Số KPI (ở đầu sheet)
        if not prod_started:
            if c0.lower() == 'district':
                prod_started = True
            elif len(r) >= 10 and any(k.lower() in (r[3] if len(r)>3 else '').lower() for k in ['Productivity', 'Clip', 'Blocked', 'remarks', 'Scrap', 'Attendance']):
                kpi_summary_rows.append({
                    'month': c0,
                    'team': c1,
                    'process': c2,
                    'indicator': r[3] if len(r) > 3 else '',
                    'unit': r[4] if len(r) > 4 else '',
                    'l1': r[5] if len(r) > 5 else '',
                    'l2': r[6] if len(r) > 6 else '',
                    'l3': r[7] if len(r) > 7 else '',
                    'l4': r[8] if len(r) > 8 else '',
                    'l5': r[9] if len(r) > 9 else '',
                    'result': r[10] if len(r) > 10 else '',
                    'eval': r[11] if len(r) > 11 else '',
                    'conclusion': r[12] if len(r) > 12 else ''
                })
            # Nếu chưa gặp dòng tiêu đề 'District' thì chưa đọc khối Productivity
            if not prod_started:
                continue

        # 1. Productivity (cols 0..12)
        if not prod_stopped:
            if c0.startswith('Applied filters') or c0.startswith('[Param]'):
                prod_filter_note = c0
                prod_stopped = True
            elif c0.lower() != 'district' and (c0 or c1 or c2):
                if c0:
                    cur_dist = c0
                    if c1.lower() == 'total' or not c1:
                        cur_stage = ''
                if c1 and c1.lower() != 'total':
                    cur_stage = c1
                use_dist = c0 if c0 else cur_dist
                use_stage = c1 if c1 else cur_stage
                res_pct = r[6].strip() if len(r) > 6 else ''
                if use_dist:
                    rec = {
                        'id': f'prod_{len(productivity) + 1}',
                        'district': use_dist,
                        'stage': use_stage,
                        'team': c2,
                        'fact': r[3].strip() if len(r) > 3 else '',
                        'normH': r[4].strip() if len(r) > 4 else '',
                        'haveH': r[5].strip() if len(r) > 5 else '',
                        'result': res_pct,
                        'retest': r[7].strip() if len(r) > 7 else '',
                        'downtime': r[11].strip() if len(r) > 11 else '',
                        'downtimePct': r[12].strip() if len(r) > 12 else ''
                    }
                    productivity.append(rec)
                    if use_dist.lower() == 'total' and not use_stage and not c2 and res_pct:
                        total_productivity = res_pct

        # 2. Inspection remarks, % (cols 14..16)
        c14 = r[14].strip() if len(r) > 14 else ''
        c15 = r[15].strip() if len(r) > 15 else ''
        c16 = r[16].strip() if len(r) > 16 else ''
        if not remarks_stopped:
            if c14.lower().startswith('otvrukovod') or c14.lower() == 'date':
                remarks_started = True
            elif c14.startswith('Applied filters'):
                remarks_filter_note = c14
                remarks_stopped = True
            elif remarks_started and c14:
                remarks.append({
                    'team': c14,
                    'resultAve': c15,
                    'count': c16
                })
                if c14.lower() == 'total' and c15:
                    total_remarks = c15

        # 3. FTT (cols 18..26)
        c18 = r[18].strip() if len(r) > 18 else ''
        if c18.lower() == 'product name':
            ftt_started = True
        elif ftt_started and c18 and not c18.startswith('Applied filters'):
            ftt_items.append({
                'productName': c18,
                'allDevices': r[19].strip() if len(r) > 19 else '',
                'ftt': r[20].strip() if len(r) > 20 else '',
                'fttPct': r[21].strip() if len(r) > 21 else '',
                'allTest': r[22].strip() if len(r) > 22 else '',
                'finOK': r[23].strip() if len(r) > 23 else '',
                'finNOK': r[24].strip() if len(r) > 24 else '',
                'retest': r[25].strip() if len(r) > 25 else '',
                'retestPct': r[26].strip() if len(r) > 26 else ''
            })

        # 4. SCRAP (cols 28..35)
        c28 = r[28].strip() if len(r) > 28 else ''
        if c28.lower() == 'item':
            scrap_started = True
        elif scrap_started and c28 and not c28.startswith('Applied filters'):
            scrap_items.append({
                'item': c28,
                'code': r[29].strip() if len(r) > 29 else '',
                'rejectQty': r[30].strip() if len(r) > 30 else '',
                'itemPrice': r[31].strip() if len(r) > 31 else '',
                'qty': r[32].strip() if len(r) > 32 else '',
                'rejectionRate': r[33].strip() if len(r) > 33 else '',
                'rejectCost': r[34].strip() if len(r) > 34 else '',
                'dumpQty': r[35].strip() if len(r) > 35 else ''
            })

    # 5. Blocked batches (v1) (cols 37..47)
    blocked_batches = []
    for r_idx in range(14, len(rows)):
        r = rows[r_idx]
        if len(r) > 37 and r[37].strip():
            d = r[37].strip()
            if 'date' in d.lower() or 'ngày' in d.lower():
                continue
            blocked_batches.append({
                'date': d,
                'unblockDate': r[38].strip() if len(r) > 38 else '',
                'device': r[39].strip() if len(r) > 39 else '',
                'area': r[40].strip() if len(r) > 40 else '',
                'cl': r[41].strip() if len(r) > 41 else '',
                'generator': r[42].strip() if len(r) > 42 else '',
                'responsible': r[43].strip() if len(r) > 43 else '',
                'nonConformance': r[44].strip() if len(r) > 44 else '',
                'qty': r[45].strip() if len(r) > 45 else '',
                'detectedQty': r[46].strip() if len(r) > 46 else '',
                'defectPct': r[47].strip() if len(r) > 47 else ''
            })

    # 5. Bóc tách khối "Target measures PROD5 VTP" (Tổng hợp kết quả KPI theo nhân sự / bộ phận)
    target_measures_prod5 = {
        'period': '',
        'targetMonth': '',
        'departments': [],
        'districts': [],
        'positions': [],
        'indicators': [],
        'totalRows': 0,
        'totalPeople': 0,
        'rows': []
    }
    try:
        tm_header_r = -1
        tm_col_dept = -1
        for ri in range(min(45, len(rows))):
            r_scan = rows[ri]
            for ci in range(len(r_scan)):
                if (r_scan[ci] or '').strip().lower() == 'department':
                    # Xác nhận đúng bảng Target measures PROD5 VTP (có cột Full name & Indicator bên cạnh)
                    nearby = [(r_scan[k] or '').strip().lower() for k in range(ci, min(ci + 8, len(r_scan)))]
                    if 'full name' in nearby and 'indicator' in nearby:
                        tm_header_r = ri
                        tm_col_dept = ci
                        break
            if tm_header_r != -1:
                break

        if tm_header_r != -1 and tm_col_dept != -1:
            hdr = rows[tm_header_r]
            def _find_tm_col(exact_names, contains_names=None, start_c=tm_col_dept, end_c=None):
                lim = min(end_c or len(hdr), len(hdr))
                for c_i in range(start_c, lim):
                    v = (hdr[c_i] or '').strip().lower()
                    if v in exact_names:
                        return c_i
                if contains_names:
                    for c_i in range(start_c, lim):
                        v = (hdr[c_i] or '').strip().lower()
                        if any(cn in v for cn in contains_names):
                            return c_i
                return -1

            c_dept = tm_col_dept
            c_dist = _find_tm_col({'district'}, ['district'], start_c=c_dept, end_c=c_dept + 6)
            c_pos = _find_tm_col({'position'}, ['position'], start_c=c_dept, end_c=c_dept + 6)
            c_name = _find_tm_col({'full name'}, ['full name'], start_c=c_dept, end_c=c_dept + 8)
            c_ind = _find_tm_col({'indicator'}, ['indicator'], start_c=c_dept, end_c=c_dept + 10)
            c_unit = _find_tm_col({'unit of target'}, ['unit'], start_c=c_dept, end_c=c_dept + 12)
            c_b1 = _find_tm_col({'1 border'}, ['1 border'], start_c=c_dept, end_c=c_dept + 15)
            c_b2 = _find_tm_col({'2 border'}, ['2 border'], start_c=c_dept, end_c=c_dept + 15)
            c_b3 = _find_tm_col({'3 border'}, ['3 border'], start_c=c_dept, end_c=c_dept + 15)
            c_b4 = _find_tm_col({'4 border'}, ['4 border'], start_c=c_dept, end_c=c_dept + 15)
            c_b5 = _find_tm_col({'5 border'}, ['5 border'], start_c=c_dept, end_c=c_dept + 15)

            # Tìm cột Fact chuẩn cho cả export CSV lẫn gviz CSV (gviz có thể gộp "01-27.12.2026 Fact")
            c_fact = _find_tm_col({'fact'}, start_c=c_dept + 10, end_c=c_dept + 45)
            if c_fact == -1:
                for c_i in range(c_dept + 10, min(c_dept + 45, len(hdr))):
                    hv = (hdr[c_i] or '').strip().lower()
                    if hv.endswith('fact') and 'old fact' not in hv and 'new fact' not in hv and 'changes' not in hv:
                        c_fact = c_i
                        break
            if c_fact == -1 and (c_dept + 23) < len(hdr):
                c_fact = c_dept + 23

            c_lvl = _find_tm_col({'bonus level for each indicator'}, ['bonus level'], start_c=c_dept + 20)
            c_adj = _find_tm_col({'adjusted % of premium for all indicators'}, ['adjusted % of premium', 'adjusted %'], start_c=c_dept + 20)
            if c_adj == -1 and (c_dept + 50) < len(hdr):
                c_adj = c_dept + 50

            period_row = rows[tm_header_r - 1] if tm_header_r > 0 else []
            tm_period = (period_row[c_fact].strip() if (c_fact != -1 and c_fact < len(period_row)) else '')
            if not tm_period and c_fact != -1 and c_fact < len(hdr):
                m_per = re.search(r'\d{2}[-./]\d{2}[-./]\d{2,4}(?:\.\d{4})?', hdr[c_fact] or '')
                if m_per:
                    tm_period = m_per.group(0)
            tm_target_month = (period_row[c_b1].strip() if (c_b1 != -1 and c_b1 < len(period_row)) else '')

            def _cell(row_arr, idx):
                return row_arr[idx].strip() if (idx != -1 and idx < len(row_arr) and row_arr[idx]) else ''

            tm_rows = []
            dept_set, dist_set, pos_set, ind_set, people_set = set(), set(), set(), set(), set()
            person_adj_map = {}

            for ri in range(tm_header_r + 1, len(rows)):
                rr = rows[ri]
                d_val = _cell(rr, c_dept)
                dist_val = _cell(rr, c_dist)
                pos_val = _cell(rr, c_pos)
                name_val = _cell(rr, c_name)
                ind_val = _cell(rr, c_ind)

                # Bỏ qua dòng tiêu đề phụ tiếng Ukraina (Деп., Дільниця, Посада, ПІБ)
                if d_val.lower() in ('деп.', 'department') or name_val.lower() in ('піб', 'full name'):
                    continue
                if not ind_val or (not name_val and not d_val):
                    continue

                adj_raw = _cell(rr, c_adj)
                p_key = f"{d_val}|||{name_val}"
                if adj_raw:
                    person_adj_map[p_key] = adj_raw

                tm_rows.append({
                    'department': d_val,
                    'district': dist_val,
                    'position': pos_val,
                    'fullName': name_val,
                    'indicator': ind_val,
                    'unit': _cell(rr, c_unit),
                    'b1': _cell(rr, c_b1),
                    'b2': _cell(rr, c_b2),
                    'b3': _cell(rr, c_b3),
                    'b4': _cell(rr, c_b4),
                    'b5': _cell(rr, c_b5),
                    'fact': _cell(rr, c_fact),
                    'bonusLevel': _cell(rr, c_lvl),
                    'adjustedPremium': adj_raw
                })
                if d_val: dept_set.add(d_val)
                if dist_val: dist_set.add(dist_val)
                if pos_val: pos_set.add(pos_val)
                if ind_val: ind_set.add(ind_val)
                if name_val: people_set.add(name_val)

            # Bổ sung giá trị Adjusted % theo từng người (ưu tiên theo dept+name, fallback theo name nếu người đó quản lý nhiều workcell)
            name_only_adj_map = {}
            for item in tm_rows:
                if item['adjustedPremium'] and item['fullName']:
                    name_only_adj_map[item['fullName']] = item['adjustedPremium']
            for item in tm_rows:
                p_key = f"{item['department']}|||{item['fullName']}"
                item['personAdjustedPremium'] = person_adj_map.get(p_key) or name_only_adj_map.get(item['fullName']) or item['adjustedPremium']

            fact_filled = sum(1 for x in tm_rows if x.get('fact'))
            adj_filled = sum(1 for x in tm_rows if x.get('personAdjustedPremium'))

            target_measures_prod5 = {
                'period': tm_period,
                'targetMonth': tm_target_month,
                'departments': sorted(dept_set),
                'districts': sorted(dist_set),
                'positions': sorted(pos_set),
                'indicators': sorted(ind_set),
                'totalRows': len(tm_rows),
                'totalPeople': len(people_set),
                'rows': tm_rows
            }
            print(f"✅ Đã bóc tách Target measures PROD5 VTP: {len(tm_rows)} dòng, {len(people_set)} nhân sự, Fact={fact_filled}, Adj%={adj_filled}, kỳ {tm_period}")
    except Exception as tm_err:
        print(f"⚠️ Lỗi bóc tách Target measures PROD5 VTP: {tm_err}")

    # Khiên bảo vệ: không cho phép ghi đè targetMeasuresProd5 bằng dữ liệu thiếu Fact / Adjusted %
    if os.path.exists(KPI_JSON_FILE):
        try:
            cur_tm_rows = target_measures_prod5.get('rows') or []
            cur_fact_cnt = sum(1 for x in cur_tm_rows if x.get('fact'))
            cur_adj_cnt = sum(1 for x in cur_tm_rows if x.get('personAdjustedPremium'))
            if len(cur_tm_rows) == 0 or cur_fact_cnt == 0 or cur_adj_cnt == 0:
                with open(KPI_JSON_FILE, 'r', encoding='utf-8') as prev_kf:
                    prev_kpi_obj = json.load(prev_kf)
                prev_tm = prev_kpi_obj.get('targetMeasuresProd5') or {}
                prev_tm_rows = prev_tm.get('rows') or []
                prev_fact_cnt = sum(1 for x in prev_tm_rows if x.get('fact'))
                if prev_fact_cnt > 0:
                    print(f"🛡️ Bảo toàn Target measures PROD5 VTP cũ ({len(prev_tm_rows)} dòng, Fact={prev_fact_cnt}) thay vì bản thiếu Fact/Adj%")
                    target_measures_prod5 = prev_tm
        except Exception:
            pass

    workcell_count = sum(
        1 for it in productivity
        if 'WORKCELL A' in it['team'].upper() or 'WORKCEL A' in it['team'].upper()
        or 'WORKCELL B' in it['team'].upper() or 'WORKCEL B' in it['team'].upper()
    )

    kpi_payload = {
        'success': True,
        'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'),
        'version': int(time.strftime('%Y%m%d%H%M%S')),
        'kpiSummary': kpi_summary_rows,
        'targetMeasuresProd5': target_measures_prod5,
        'productivity': productivity,
        'remarks': remarks,
        'ftt': ftt_items,
        'scrap': {
            'target': scrap_target,
            'actual': scrap_actual,
            'items': scrap_items
        },
        'blockedBatches': blocked_batches,
        'summary': {
            'totalProductivity': total_productivity,
            'totalRemarks': total_remarks,
            'scrapTarget': scrap_target,
            'scrapActual': scrap_actual,
            'workcellTeamsCount': workcell_count
        },
        'meta': {
            'prodFilterNote': prod_filter_note,
            'remarksFilterNote': remarks_filter_note
        }
    }

    with open(KPI_JSON_FILE, 'w', encoding='utf-8') as kf:
        json.dump(kpi_payload, kf, ensure_ascii=False, indent=2)
    with open(KPI_JS_FILE, 'w', encoding='utf-8') as kjf:
        kjf.write('// Tự động sinh từ Google Sheet KPI Data (gid=56968671)\n')
        kjf.write('window.KPI_MASTER_DATA = ' + json.dumps(kpi_payload, ensure_ascii=False) + ';\n')

    print(f"✅ Đã đồng bộ Sheet KPI Data: {workcell_count} Workcell teams, Total Prod={total_productivity}, Remarks={total_remarks}, Scrap={scrap_actual}")
    return kpi_payload

def fetch_and_parse_issue_record(ctx):
    """
    Tải và bóc tách dữ liệu từ sheet 'Issue Record' trên Google Sheets.
    Phân loại theo Bộ phận (SFPD, FPD, SMT, OTHER) và Công đoạn.
    """
    url = f'https://docs.google.com/spreadsheets/d/{SHEET_ID}/gviz/tq?tqx=out:csv&sheet=' + urllib.parse.quote('Issue Record')
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
    with urllib.request.urlopen(req, context=ctx, timeout=30) as resp:
        content = resp.read().decode('utf-8', errors='ignore')

    reader = list(csv.reader(io.StringIO(content)))
    valid_rows = [r for r in reader if len(r) > 1 and r[0].strip() and r[0] != 'ID']

    sfpd_locations = {'HARD TEST', 'ASSEMBLY', 'OPTICS ASM', 'A IMP ASM', 'FOCUS'}
    fpd_locations = {'LONG TEST', 'TEST ROOM', 'QC', 'PKG', 'COM PKG', 'COM PKG AUTO', 'MB'}

    items = []
    for r in valid_rows:
        loc = (r[4] if len(r) > 4 else '').strip()
        wc = (r[3] if len(r) > 3 else '').strip()
        loc_u = loc.upper()

        if loc_u in sfpd_locations or wc in ['Workcell A', 'Workcell B']:
            dept_scope = 'SFPD'
            stage_group = 'HARD TEST' if any(k in loc_u for k in ['HARD', 'FOCUS', 'OPTIC', 'IMP']) else 'ASSEMBLY'
        elif loc_u in fpd_locations:
            dept_scope = 'FPD'
            stage_group = loc_u if loc_u in fpd_locations else 'FPD'
        elif 'SMT' in wc or 'SMD' in loc_u:
            dept_scope = 'SMT'
            stage_group = 'SMT'
        else:
            dept_scope = 'OTHER'
            stage_group = loc_u or 'OTHER'

        items.append({
            'id': r[0].strip(),
            'date': r[1].strip() if len(r) > 1 else '',
            'shift': r[2].strip() if len(r) > 2 else '',
            'workcell': wc,
            'location': loc,
            'product': r[5].strip() if len(r) > 5 else '',
            'priority': r[6].strip() if len(r) > 6 else '',
            'category': r[7].strip() if len(r) > 7 else '',
            'fourM': r[8].strip() if len(r) > 8 else '',
            'issueName': r[9].strip() if len(r) > 9 else '',
            'description': r[10].strip() if len(r) > 10 else '',
            'impact': r[11].strip() if len(r) > 11 else '',
            'impactDate': r[12].strip() if len(r) > 12 else '',
            'reporter': r[13].strip() if len(r) > 13 else '',
            'department': r[14].strip() if len(r) > 14 else '',
            'corrective': r[16].strip() if len(r) > 16 else '',
            'status': r[17].strip() if len(r) > 17 else '',
            'correctiveOwner': r[18].strip() if len(r) > 18 else '',
            'correctiveDate': r[19].strip() if len(r) > 19 else '',
            'preventive': r[20].strip() if len(r) > 20 else '',
            'preventiveStatus': r[21].strip() if len(r) > 21 else '',
            'agingTime': r[28].strip() if len(r) > 28 else '',
            'deviationNo': r[30].strip() if len(r) > 30 else '',
            'weekNo': r[31].strip() if len(r) > 31 else '',
            'dateOnly': r[33].strip() if len(r) > 33 else '',
            'deptScope': dept_scope,
            'stageGroup': stage_group
        })

    payload = {
        'success': True,
        'timestamp': time.strftime('%Y-%m-%d %H:%M:%S'),
        'version': int(time.strftime('%Y%m%d%H%M%S')),
        'totalItems': len(items),
        'items': items
    }

    with open(ISSUE_RECORD_JSON_FILE, 'w', encoding='utf-8') as f:
        json.dump(payload, f, ensure_ascii=False, indent=2)

    with open(ISSUE_RECORD_JS_FILE, 'w', encoding='utf-8') as f:
        f.write('// Tự động sinh từ Google Sheet Issue Record\n')
        f.write('window.ISSUE_RECORD_DATA = ' + json.dumps(payload, ensure_ascii=False) + ';\n')

    print(f"✅ Đã đồng bộ Sheet Issue Record: {len(items)} sự cố ghi nhận ({sum(1 for i in items if i['deptScope']=='SFPD')} SFPD, {sum(1 for i in items if i['deptScope']=='FPD')} FPD)")
    return payload

def sync_kpi_only():
    t0 = time.time()
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    res = fetch_and_parse_kpi_data(ctx)
    res['elapsed'] = round(time.time() - t0, 2)
    return res

if __name__ == '__main__':
    print('Starting manual Google Sheets Data_Mass sync...')
    res = sync_datamass()
    print('Sync result:', json.dumps(res, indent=2, ensure_ascii=False))
