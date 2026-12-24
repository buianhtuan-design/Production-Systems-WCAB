#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
AJAX PROPLAN MES - SERVER WITH LIVE GOOGLE SHEETS AUTO-SYNC
Serves the web app on port 8088 and provides:
1. /api/sync endpoint for on-demand sync from Google Sheets
2. /api/status endpoint to check last sync time
3. Background daemon thread that auto-syncs every 5 minutes
"""

import http.server
import json
import os
import socket
import sys
import threading
import time

from datetime import datetime, timedelta
from sync_service import sync_datamass

PORT = 8088
SYNC_INTERVAL_SECONDS = 120  # 2 minutes
WORKSPACE_DIR = os.path.dirname(os.path.abspath(__file__))

is_syncing_lock = threading.Lock()


def get_local_lan_ip():
    """Detect active LAN IPv4 address dynamically instead of relying on hardcoded IPs."""
    s = None
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('8.8.8.8', 80))
        ip = s.getsockname()[0]
        if ip and not ip.startswith('127.'):
            return ip
    except Exception:
        pass
    finally:
        if s:
            try:
                s.close()
            except Exception:
                pass
    try:
        ip = socket.gethostbyname(socket.gethostname())
        if ip and not ip.startswith('127.'):
            return ip
    except Exception:
        pass
    return '127.0.0.1'

def background_sync_worker():
    time.sleep(10)  # Chờ 10 giây sau khi khởi động trước khi bắt đầu chu kỳ đầu tiên
    while True:
        try:
            print(f"[{time.strftime('%H:%M:%S')}] [Auto-Sync] Bắt đầu tự động đồng bộ Google Sheets...")
            with is_syncing_lock:
                import importlib
                import sync_service
                importlib.reload(sync_service)
                res = sync_service.sync_datamass()
            print(f"[{time.strftime('%H:%M:%S')}] [Auto-Sync] ✅ Thành công! Cập nhật {res.get('items_count')} models trong {res.get('total_seconds')}s.")
        except Exception as e:
            print(f"[{time.strftime('%H:%M:%S')}] [Auto-Sync] ⚠️ Lỗi đồng bộ: {e}")
        time.sleep(SYNC_INTERVAL_SECONDS)

class AppRequestHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=WORKSPACE_DIR, **kwargs)

    def do_GET(self):
        clean_path = self.path.split('?')[0].rstrip('/')
        if clean_path == '/api/sync':
            self.handle_api_sync()
        elif clean_path == '/api/sync-clips':
            self.handle_api_sync_clips()
        elif clean_path == '/api/sync-kpi':
            self.handle_api_sync_kpi()
        elif clean_path == '/api/status':
            self.handle_api_status()
        elif clean_path == '/api/completed-plan':
            self.handle_api_get_completed_plan()
        elif clean_path == '/api/overtime-adjustment':
            self.handle_api_get_overtime_adjustment()
        elif clean_path == '/api/cloud-sync-config':
            self.handle_api_get_cloud_sync_config()
        elif clean_path == '/api/users':
            self.handle_api_get_users()
        elif clean_path == '/api/user-requests':
            self.handle_api_get_user_requests()
        elif clean_path == '/api/product-repair-history':
            self.handle_api_get_product_repair_history()
        elif clean_path == '/api/export-repair-history-sheet':
            self.handle_api_export_repair_history_sheet()
        elif clean_path == '/api/ot-planning-permission':
            self.handle_api_get_ot_planning_permission()
        elif clean_path == '/api/repair-delete-requests':
            self.handle_api_get_repair_delete_requests()
        elif clean_path == '/api/material-photo-catalog':
            self.handle_api_get_material_photo_catalog()
        elif clean_path == '/api/material-photo-requests':
            self.handle_api_get_material_photo_requests()
        elif clean_path == '/api/internal-orders':
            self.handle_api_get_internal_orders()
        elif clean_path == '/api/internal-order-roles':
            self.handle_api_get_internal_order_roles()
        elif clean_path == '/api/partial-materials':
            self.handle_api_get_partial_materials()
        elif clean_path == '/api/visual-styles':
            self.handle_api_get_visual_styles()
        else:
            super().do_GET()

    def do_POST(self):
        clean_path = self.path.split('?')[0].rstrip('/')
        if clean_path == '/api/completed-plan':
            self.handle_api_post_completed_plan()
        elif clean_path == '/api/overtime-adjustment':
            self.handle_api_post_overtime_adjustment()
        elif clean_path == '/api/cloud-sync-config':
            self.handle_api_post_cloud_sync_config()
        elif clean_path == '/api/users':
            self.handle_api_post_users()
        elif clean_path == '/api/user-requests':
            self.handle_api_post_user_requests()
        elif clean_path == '/api/product-repair-history':
            self.handle_api_post_product_repair_history()
        elif clean_path == '/api/ot-planning-permission':
            self.handle_api_post_ot_planning_permission()
        elif clean_path == '/api/repair-delete-requests':
            self.handle_api_post_repair_delete_requests()
        elif clean_path == '/api/material-photo-catalog':
            self.handle_api_post_material_photo_catalog()
        elif clean_path == '/api/material-photo-requests':
            self.handle_api_post_material_photo_requests()
        elif clean_path == '/api/visual-styles':
            self.handle_api_post_visual_styles()
        elif clean_path == '/api/internal-orders':
            self.handle_api_post_internal_orders()
        elif clean_path == '/api/internal-order-roles':
            self.handle_api_post_internal_order_roles()
        elif clean_path == '/api/partial-materials':
            self.handle_api_post_partial_materials()
        elif clean_path == '/api/ocr-internal-label':
            self.handle_api_post_ocr_internal_label()
        elif clean_path == '/api/ocr-partial-slip':
            self.handle_api_post_ocr_partial_slip()
        else:
            self.send_response(404)
            self.end_headers()

    def do_HEAD(self):
        clean_path = self.path.split('?')[0].rstrip('/')
        if clean_path.startswith('/api/'):
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
        else:
            super().do_HEAD()

    def do_OPTIONS(self):
        self.send_response(200)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, DELETE, PUT')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type, Authorization')
        self.end_headers()

    def end_headers(self):
        # Tuyệt đối không lưu cache các API hoặc file code/data để mọi thay đổi lập tức có hiệu lực
        clean_path = self.path.split('?')[0].lower()
        if clean_path.startswith('/api/') or clean_path.endswith(('.js', '.json', '.html', '.css')) or clean_path == '/' or clean_path == '':
            self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
            self.send_header('Pragma', 'no-cache')
            self.send_header('Expires', '0')
        self.send_header('Access-Control-Allow-Origin', '*')
        super().end_headers()

    def handle_api_sync(self):
        try:
            with is_syncing_lock:
                import importlib
                import sync_service
                importlib.reload(sync_service)
                res = sync_service.sync_datamass()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))

    def handle_api_sync_clips(self):
        try:
            import urllib.parse
            parsed = urllib.parse.urlparse(self.path)
            params = urllib.parse.parse_qs(parsed.query)
            target_month = params.get('month', ['2026-11'])[0]
            month_label = params.get('label', [f"Tháng {target_month}"])[0]
            period_name = params.get('period', ['01/Nov - 30/Nov'])[0]

            with is_syncing_lock:
                import importlib
                import sync_service
                importlib.reload(sync_service)
                res = sync_service.sync_clips_alls_only(
                    target_month=target_month,
                    period_name=period_name,
                    month_label=month_label
                )
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))

    def handle_api_sync_kpi(self):
        try:
            with is_syncing_lock:
                import importlib
                import sync_service
                importlib.reload(sync_service)
                res = sync_service.sync_kpi_only()
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))

    def handle_api_status(self):
        status_file = os.path.join(WORKSPACE_DIR, 'sync_status.json')
        lan_ip = get_local_lan_ip()
        data = {
            'running': True,
            'interval_minutes': SYNC_INTERVAL_SECONDS // 60,
            'lanIp': lan_ip,
            'lanUrl': f"http://{lan_ip}:{PORT}"
        }
        if os.path.exists(status_file):
            try:
                with open(status_file, 'r', encoding='utf-8') as f:
                    data.update(json.load(f))
            except:
                pass
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_completed_plan(self):
        latest_file = os.path.join(WORKSPACE_DIR, 'assembly_completed_plan_latest.json')
        history_file = os.path.join(WORKSPACE_DIR, 'assembly_plan_history.json')
        latest_plan = None
        history = []
        if os.path.exists(latest_file):
            try:
                with open(latest_file, 'r', encoding='utf-8') as f:
                    latest_plan = json.load(f)
            except Exception as e:
                print(f"[Error reading latest plan]: {e}")
        if os.path.exists(history_file):
            try:
                with open(history_file, 'r', encoding='utf-8') as f:
                    history = json.load(f)
                if not isinstance(history, list):
                    history = []
            except Exception as e:
                print(f"[Error reading plan history]: {e}")

        lan_ip = get_local_lan_ip()
        data = {
            'success': True,
            'hasPlan': latest_plan is not None,
            'latestPlan': latest_plan,
            'history': history,
            'lanIp': lan_ip,
            'lanUrl': f"http://{lan_ip}:{PORT}",
            'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')
        }
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_cloud_sync_config(self):
        cfg_file = os.path.join(WORKSPACE_DIR, 'cloud_sync_config.json')
        lan_ip = get_local_lan_ip()
        cfg = {'cloudPlanSyncUrl': '', 'lanUrl': f"http://{lan_ip}:{PORT}", 'updatedAt': ''}
        if os.path.exists(cfg_file):
            try:
                with open(cfg_file, 'r', encoding='utf-8') as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    cfg.update(loaded)
            except Exception:
                pass
        cfg['lanUrl'] = f"http://{lan_ip}:{PORT}"
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps({'success': True, **cfg}, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_cloud_sync_config(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body or '{}')
            cloud_url = str(payload.get('cloudPlanSyncUrl') or '').strip()
            if cloud_url and not (cloud_url.startswith('https://') or cloud_url.startswith('http://')):
                raise ValueError('URL đồng bộ Cloud phải bắt đầu bằng https:// hoặc http://')

            lan_ip = get_local_lan_ip()
            cfg = {
                'cloudPlanSyncUrl': cloud_url,
                'lanUrl': f"http://{lan_ip}:{PORT}",
                'updatedAt': time.strftime('%Y-%m-%d %H:%M:%S')
            }
            cfg_file = os.path.join(WORKSPACE_DIR, 'cloud_sync_config.json')
            tmp_file = cfg_file + '.tmp'
            with open(tmp_file, 'w', encoding='utf-8') as f:
                json.dump(cfg, f, ensure_ascii=False, indent=2)
            os.replace(tmp_file, cfg_file)

            def _push_cfg_async():
                try:
                    from github_sync_helper import auto_push_data_to_github
                    auto_push_data_to_github()
                except Exception as push_err:
                    print(f"[Cloud Sync Config Push] ⚠️ {push_err}")

            threading.Thread(target=_push_cfg_async, daemon=True).start()

            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps({'success': True, **cfg}, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps({'success': False, 'error': str(e)}, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_completed_plan(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body)
            plan = payload.get('plan') or payload
            if not plan:
                raise ValueError("Payload missing plan object")

            latest_file = os.path.join(WORKSPACE_DIR, 'assembly_completed_plan_latest.json')
            history_file = os.path.join(WORKSPACE_DIR, 'assembly_plan_history.json')

            # Lưu bản mới nhất (atomic write để tránh đọc dở khi polling)
            latest_tmp = latest_file + '.tmp'
            with open(latest_tmp, 'w', encoding='utf-8') as f:
                json.dump(plan, f, ensure_ascii=False, indent=2)
            os.replace(latest_tmp, latest_file)

            # Cập nhật danh sách lịch sử
            history = []
            if os.path.exists(history_file):
                try:
                    with open(history_file, 'r', encoding='utf-8') as f:
                        history = json.load(f)
                    if not isinstance(history, list):
                        history = []
                except:
                    history = []

            # Tránh trùng id
            history = [h for h in history if h.get('id') != plan.get('id')]
            history.insert(0, plan)
            history = history[:50]  # Giữ tối đa 50 bản ghi lịch sử

            history_tmp = history_file + '.tmp'
            with open(history_tmp, 'w', encoding='utf-8') as f:
                json.dump(history, f, ensure_ascii=False, indent=2)
            os.replace(history_tmp, history_file)

            # Tự động đẩy bản kế hoạch vừa hoàn thành lên GitHub ở background để User truy cập GitHub Pages cũng đồng bộ được
            def _push_completed_plan_async():
                try:
                    from github_sync_helper import auto_push_data_to_github
                    auto_push_data_to_github()
                except Exception as push_err:
                    print(f"[Completed Plan GitHub Sync] ⚠️ {push_err}")

            threading.Thread(target=_push_completed_plan_async, daemon=True).start()

            res = {
                'success': True,
                'id': plan.get('id'),
                'planner': plan.get('planner'),
                'savedAt': time.strftime('%Y-%m-%d %H:%M:%S'),
                'githubSyncStarted': True,
                'message': 'Đã lưu và đồng bộ kế hoạch thành công lên máy chủ!'
            }
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_overtime_adjustment(self):
        latest_file = os.path.join(WORKSPACE_DIR, 'overtime_adjustment_latest.json')
        history_file = os.path.join(WORKSPACE_DIR, 'overtime_adjustment_history.json')
        latest_plan = None
        history = []
        if os.path.exists(latest_file):
            try:
                with open(latest_file, 'r', encoding='utf-8') as f:
                    latest_plan = json.load(f)
            except Exception as e:
                print(f"[Error reading latest overtime plan]: {e}")
        if os.path.exists(history_file):
            try:
                with open(history_file, 'r', encoding='utf-8') as f:
                    history = json.load(f)
                if not isinstance(history, list):
                    history = []
            except Exception as e:
                print(f"[Error reading overtime plan history]: {e}")

        lan_ip = get_local_lan_ip()
        data = {
            'success': True,
            'hasPlan': latest_plan is not None,
            'latestPlan': latest_plan,
            'history': history,
            'lanIp': lan_ip,
            'lanUrl': f"http://{lan_ip}:{PORT}",
            'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')
        }
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_overtime_adjustment(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body)

            latest_file = os.path.join(WORKSPACE_DIR, 'overtime_adjustment_latest.json')
            history_file = os.path.join(WORKSPACE_DIR, 'overtime_adjustment_history.json')

            # Hỗ trợ đồng bộ xóa 1 bản ghi lịch sử lên máy chủ & GitHub
            if payload.get('action') == 'delete_history':
                del_id = payload.get('id')
                history = []
                if os.path.exists(history_file):
                    try:
                        with open(history_file, 'r', encoding='utf-8') as f:
                            history = json.load(f)
                        if not isinstance(history, list):
                            history = []
                    except Exception:
                        history = []
                if del_id:
                    history = [h for h in history if h.get('id') != del_id]

                history_tmp = history_file + '.tmp'
                with open(history_tmp, 'w', encoding='utf-8') as f:
                    json.dump(history, f, ensure_ascii=False, indent=2)
                os.replace(history_tmp, history_file)

                # Nếu bản mới nhất vừa bị xóa thì cập nhật latest sang history[0] (nếu còn)
                if os.path.exists(latest_file):
                    try:
                        with open(latest_file, 'r', encoding='utf-8') as f:
                            cur_latest = json.load(f)
                        if isinstance(cur_latest, dict) and cur_latest.get('id') == del_id and history:
                            latest_tmp = latest_file + '.tmp'
                            with open(latest_tmp, 'w', encoding='utf-8') as f:
                                json.dump(history[0], f, ensure_ascii=False, indent=2)
                            os.replace(latest_tmp, latest_file)
                    except Exception:
                        pass

                github_res = {'pushed': False}
                try:
                    import importlib
                    import github_sync_helper
                    importlib.reload(github_sync_helper)
                    github_res = github_sync_helper.push_overtime_plan_to_github(
                        planner_name='Delete History',
                        stage_name='OVERTIME',
                    )
                except Exception as push_err:
                    print(f"[Overtime Delete GitHub Sync] ⚠️ {push_err}")
                    github_res = {'pushed': False, 'error': str(push_err)}

                res = {
                    'success': True,
                    'deletedId': del_id,
                    'remainingHistoryCount': len(history),
                    'githubPushed': bool(github_res.get('pushed')),
                    'githubSha': github_res.get('sha', ''),
                    'githubError': github_res.get('error', ''),
                }
                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.end_headers()
                self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
                return

            plan = payload.get('plan') or payload
            if not plan or not isinstance(plan, dict):
                raise ValueError("Payload missing plan object")

            # Lưu bản mới nhất (atomic write)
            latest_tmp = latest_file + '.tmp'
            with open(latest_tmp, 'w', encoding='utf-8') as f:
                json.dump(plan, f, ensure_ascii=False, indent=2)
            os.replace(latest_tmp, latest_file)

            # Cập nhật danh sách lịch sử (ưu tiên danh sách sạch từ client nếu có gửi kèm)
            client_history = payload.get('history')
            if isinstance(client_history, list) and len(client_history) > 0:
                history = [h for h in client_history if isinstance(h, dict) and h.get('id') and h.get('id') != plan.get('id')]
                history.insert(0, plan)
                history = history[:50]
            else:
                history = []
                if os.path.exists(history_file):
                    try:
                        with open(history_file, 'r', encoding='utf-8') as f:
                            history = json.load(f)
                        if not isinstance(history, list):
                            history = []
                    except Exception:
                        history = []
                history = [h for h in history if h.get('id') != plan.get('id')]
                history.insert(0, plan)
                history = history[:50]

            history_tmp = history_file + '.tmp'
            with open(history_tmp, 'w', encoding='utf-8') as f:
                json.dump(history, f, ensure_ascii=False, indent=2)
            os.replace(history_tmp, history_file)

            # Đẩy trực tiếp 2 file JSON kế hoạch Overtime lên GitHub qua GitHub API (nhanh ~1-2s, không bị chặn bởi UI Local hay .git/index.lock)
            github_res = {'pushed': False}
            try:
                import importlib
                import github_sync_helper
                importlib.reload(github_sync_helper)
                github_res = github_sync_helper.push_overtime_plan_to_github(
                    planner_name=plan.get('planner', ''),
                    stage_name=plan.get('stage', ''),
                    ot_count=plan.get('otCount'),
                )
            except Exception as push_err:
                print(f"[Overtime Plan GitHub Sync] ⚠️ {push_err}")
                github_res = {'pushed': False, 'error': str(push_err)}

            res = {
                'success': True,
                'id': plan.get('id'),
                'planner': plan.get('planner'),
                'stage': plan.get('stage'),
                'savedAt': time.strftime('%Y-%m-%d %H:%M:%S'),
                'githubSyncStarted': True,
                'githubPushed': bool(github_res.get('pushed')),
                'githubSha': github_res.get('sha', ''),
                'githubError': github_res.get('error', ''),
                'historyCount': len(history),
                'message': 'Đã lưu và đồng bộ kế hoạch điều chỉnh Overtime thành công lên máy chủ & GitHub!'
                           if github_res.get('pushed')
                           else 'Đã lưu lên máy chủ Local (đang chờ kết nối GitHub).'
            }
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))

    @staticmethod
    def _resolve_repair_prod_date_shift(r):
        if r.get('_manualDateOverride') and r.get('date'):
            sh = 'NIGHT' if str(r.get('shift', 'DAY')).upper() == 'NIGHT' else 'DAY'
            return str(r.get('date', '')), str(r.get('shiftName') or ('Ca Đêm' if sh == 'NIGHT' else 'Ca Ngày'))
        ts_str = str(r.get('scanTime') or r.get('timestamp') or r.get('completedTime') or '').strip()
        if ts_str:
            for fmt in ('%Y-%m-%d %H:%M:%S', '%Y-%m-%d %H:%M', '%Y-%m-%dT%H:%M:%S'):
                try:
                    dt = datetime.strptime(ts_str[:19], fmt)
                    prod_dt = dt - timedelta(days=1) if dt.hour < 8 else dt
                    shift_name = 'Ca Ngày' if 8 <= dt.hour < 20 else 'Ca Đêm'
                    return prod_dt.strftime('%Y-%m-%d'), shift_name
                except Exception:
                    pass
        return str(r.get('date', '')), str(r.get('shiftName', r.get('shift', '')))

    def handle_api_export_repair_history_sheet(self):
        file_path = os.path.join(WORKSPACE_DIR, 'product_repair_history.json')
        records = []
        if os.path.exists(file_path):
            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    records = json.load(f)
                if not isinstance(records, list):
                    records = []
            except Exception as e:
                print(f"[Error reading product_repair_history.json]: {e}")

        headers = [
            'STT', 'Model', 'QR Code', 'Nội Dung Lỗi', 'Nguyên Nhân',
            'Cách Xử Lý', 'Kết Quả', 'Hiện trạng', 'Công Đoạn',
            'Workcell', 'Line', 'Ngày', 'Ca', 'Người Sửa Chữa', 'Ghi Chú',
            'TG Scan QR', 'TG Sửa OK / Chuyển Trạng Thái', 'Thời Gian Ghi Nhận'
        ]
        csv_rows = [','.join([f'"{h}"' for h in headers])]
        for idx, r in enumerate(records):
            scan_time = str(r.get('scanTime') or r.get('timestamp') or '')
            ok_or_status_time = str(r.get('completedTime') or r.get('statusUpdatedAt') or '')
            eff_date, eff_shift_name = self._resolve_repair_prod_date_shift(r)
            row = [
                str(idx + 1),
                str(r.get('model', '')).replace('"', '""'),
                str(r.get('qrCode', '')).replace('"', '""'),
                str(r.get('defectDesc', '')).replace('"', '""'),
                str(r.get('rootCause', '')).replace('"', '""'),
                str(r.get('action', '')).replace('"', '""'),
                str(r.get('result', '')).replace('"', '""'),
                str(r.get('status', '')).replace('"', '""'),
                str(r.get('stage', '')).replace('"', '""'),
                str(r.get('workcell', 'WCA')).replace('"', '""'),
                str(r.get('line', '')).replace('"', '""'),
                eff_date.replace('"', '""'),
                eff_shift_name.replace('"', '""'),
                str(r.get('repairer', '')).replace('"', '""'),
                str(r.get('note', '')).replace('"', '""'),
                scan_time.replace('"', '""'),
                ok_or_status_time.replace('"', '""'),
                str(r.get('timestamp', '')).replace('"', '""')
            ]
            csv_rows.append(','.join([f'"{v}"' for v in row]))

        csv_content = '\ufeff' + '\r\n'.join(csv_rows)
        csv_bytes = csv_content.encode('utf-8')

        self.send_response(200)
        self.send_header('Content-Type', 'text/csv; charset=utf-8')
        self.send_header('Content-Disposition', 'attachment; filename="Repair_history_export.csv"')
        self.send_header('Content-Length', str(len(csv_bytes)))
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(csv_bytes)

    @staticmethod
    def _dedup_simultaneous_repair_records(records):
        if not isinstance(records, list) or len(records) <= 1:
            return records if isinstance(records, list) else []
        from datetime import datetime as _dt

        def _parse_ts(val):
            if not val:
                return None
            s = str(val).strip()
            for fmt in ('%Y-%m-%d %H:%M:%S', '%Y-%m-%dT%H:%M:%S.%fZ', '%Y-%m-%dT%H:%M:%S+07:00', '%Y-%m-%dT%H:%M:%S'):
                try:
                    return _dt.strptime(s[:26], fmt)
                except Exception:
                    pass
            try:
                return _dt.fromisoformat(s.replace('Z', '+00:00')).replace(tzinfo=None)
            except Exception:
                return None

        def _richness(r):
            sc = 0
            res = str(r.get('result') or '')
            st = str(r.get('status') or '')
            if res not in ('Đang sửa', 'Chờ linh kiện') and st not in ('Đang sửa', 'Chờ test lại'):
                sc += 100
            if res == 'OK' or st == 'Input Line':
                sc += 50
            if str(r.get('rootCause') or '').strip():
                sc += 15
            if str(r.get('action') or '').strip():
                sc += 15
            if str(r.get('completedTime') or '').strip():
                sc += 10
            return sc

        by_qr = {}
        no_qr = []
        for idx, r in enumerate(records):
            if not isinstance(r, dict):
                continue
            if str(r.get('line') or '').strip().lower() == 'line support':
                r['line'] = 'Line Common'
            qr = str(r.get('qrCode') or '').strip().lower()
            if not qr:
                no_qr.append((idx, r))
            else:
                by_qr.setdefault(qr, []).append((idx, r))

        kept = list(no_qr)
        for grp in by_qr.values():
            if len(grp) == 1:
                kept.append(grp[0])
                continue
            grp_sorted = sorted(grp, key=lambda pair: str(pair[1].get('createdAt') or pair[1].get('scannedAt') or pair[1].get('scanTime') or pair[1].get('timestamp') or ''))
            clusters = []
            for pair in grp_sorted:
                rec = pair[1]
                r_scan = str(rec.get('scanTime') or rec.get('scannedAt') or '').strip()
                r_dt = _parse_ts(rec.get('createdAt') or rec.get('scannedAt') or rec.get('scanTime') or rec.get('timestamp'))
                r_stg = str(rec.get('stage') or '').strip().lower()
                r_def = str(rec.get('defectDesc') or '').strip().lower()
                r_ktv = str(rec.get('repairerUsername') or rec.get('repairer') or '').strip().lower()
                if clusters:
                    prev = clusters[-1][-1][1]
                    p_scan = str(prev.get('scanTime') or prev.get('scannedAt') or '').strip()
                    p_dt = _parse_ts(prev.get('createdAt') or prev.get('scannedAt') or prev.get('scanTime') or prev.get('timestamp'))
                    p_stg = str(prev.get('stage') or '').strip().lower()
                    p_def = str(prev.get('defectDesc') or '').strip().lower()
                    p_ktv = str(prev.get('repairerUsername') or prev.get('repairer') or '').strip().lower()
                    same_ktv = (not r_ktv or not p_ktv or r_ktv == p_ktv)
                    same_scan = bool(r_scan and p_scan and r_scan == p_scan)
                    within_60s = bool(r_dt and p_dt and abs((r_dt - p_dt).total_seconds()) <= 60)
                    same_ctx = (not r_stg or not p_stg or r_stg == p_stg) and (not r_def or not p_def or r_def == p_def)
                    if same_ktv and (same_scan or (within_60s and same_ctx)):
                        clusters[-1].append(pair)
                        continue
                clusters.append([pair])
            for cl in clusters:
                best = max(cl, key=lambda pair: (_richness(pair[1]), str(pair[1].get('timestamp') or pair[1].get('createdAt') or '')))
                kept.append(best)

        kept.sort(key=lambda pair: pair[0])
        return [pair[1] for pair in kept]

    def handle_api_get_product_repair_history(self):
        file_path = os.path.join(WORKSPACE_DIR, 'product_repair_history.json')
        records = []
        if os.path.exists(file_path):
            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    records = json.load(f)
                if not isinstance(records, list):
                    records = []
            except Exception as e:
                print(f"[Error reading product_repair_history.json]: {e}")
        records = self._dedup_simultaneous_repair_records(records)
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        data = {'success': True, 'records': records, 'total': len(records)}
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_product_repair_history(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body)

            file_path = os.path.join(WORKSPACE_DIR, 'product_repair_history.json')
            records = []
            if os.path.exists(file_path):
                try:
                    with open(file_path, 'r', encoding='utf-8') as f:
                        records = json.load(f)
                    if not isinstance(records, list):
                        records = []
                except Exception:
                    records = []

            action = payload.get('action', 'save')
            if action == 'delete':
                record_id = payload.get('id')
                if record_id:
                    records = [r for r in records if r.get('id') != record_id]
            elif action == 'delete_batch':
                raw_ids = payload.get('ids') or []
                id_set = {str(x) for x in raw_ids if x}
                if id_set:
                    records = [r for r in records if r.get('id') not in id_set]
            elif action == 'save' or action == 'create':
                record = payload.get('record') or payload
                if not record.get('id'):
                    record['id'] = f"PRH_{int(time.time() * 1000)}"
                if not record.get('createdAt'):
                    record['createdAt'] = time.strftime('%Y-%m-%dT%H:%M:%S+07:00')
                if not record.get('timestamp'):
                    record['timestamp'] = time.strftime('%Y-%m-%d %H:%M:%S')

                existing_idx = next((i for i, r in enumerate(records) if r.get('id') == record.get('id')), -1)
                if existing_idx >= 0:
                    records[existing_idx] = record
                else:
                    records.insert(0, record)
            elif action == 'save_batch':
                batch_records = payload.get('records') or []
                if isinstance(batch_records, list):
                    for idx_b, rec in enumerate(reversed(batch_records)):
                        if not isinstance(rec, dict):
                            continue
                        if not rec.get('id'):
                            rec['id'] = f"PRH_{int(time.time() * 1000)}_{idx_b}"
                        if not rec.get('createdAt'):
                            rec['createdAt'] = time.strftime('%Y-%m-%dT%H:%M:%S+07:00')
                        if not rec.get('timestamp'):
                            rec['timestamp'] = time.strftime('%Y-%m-%d %H:%M:%S')
                        existing_idx = next((i for i, r in enumerate(records) if r.get('id') == rec.get('id')), -1)
                        if existing_idx >= 0:
                            records[existing_idx] = rec
                        else:
                            records.insert(0, rec)
            elif action == 'bulk_replace':
                if isinstance(payload.get('records'), list):
                    records = payload.get('records')

            records = self._dedup_simultaneous_repair_records(records)

            tmp_file = file_path + '.tmp'
            with open(tmp_file, 'w', encoding='utf-8') as f:
                json.dump(records, f, ensure_ascii=False, indent=2)
            os.replace(tmp_file, file_path)

            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps({'success': True, 'records': records, 'total': len(records)}, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps({'success': False, 'error': str(e)}, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_repair_delete_requests(self):
        file_path = os.path.join(WORKSPACE_DIR, 'repair_delete_requests.json')
        requests = []
        if os.path.exists(file_path):
            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    requests = json.load(f)
                if not isinstance(requests, list):
                    requests = []
            except Exception as e:
                print(f"[Error reading repair_delete_requests.json]: {e}")
        pending_count = sum(1 for r in requests if r.get('status', 'PENDING') == 'PENDING')
        data = {'success': True, 'requests': requests, 'pendingCount': pending_count}
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_repair_delete_requests(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body)
            action = payload.get('action', 'submit')

            file_path = os.path.join(WORKSPACE_DIR, 'repair_delete_requests.json')
            requests = []
            if os.path.exists(file_path):
                try:
                    with open(file_path, 'r', encoding='utf-8') as f:
                        requests = json.load(f)
                    if not isinstance(requests, list):
                        requests = []
                except Exception:
                    requests = []

            if action == 'submit':
                req = payload.get('request') or payload
                if not req.get('id'):
                    req['id'] = f"DEL_REQ_{int(time.time() * 1000)}"
                req['status'] = 'PENDING'
                if not req.get('createdAt'):
                    req['createdAt'] = time.strftime('%Y-%m-%d %H:%M:%S')
                requests.insert(0, req)
            elif action == 'approve':
                req_id = payload.get('requestId')
                admin_name = payload.get('adminName', 'Admin')
                target_req = next((r for r in requests if r.get('id') == req_id), None)
                if target_req:
                    target_req['status'] = 'APPROVED'
                    target_req['reviewedBy'] = admin_name
                    target_req['reviewedAt'] = time.strftime('%Y-%m-%d %H:%M:%S')
                    rec_id = target_req.get('recordId')
                    # Xóa bản ghi trong product_repair_history.json
                    if rec_id:
                        prh_path = os.path.join(WORKSPACE_DIR, 'product_repair_history.json')
                        if os.path.exists(prh_path):
                            try:
                                with open(prh_path, 'r', encoding='utf-8') as pf:
                                    prh_records = json.load(pf)
                                if isinstance(prh_records, list):
                                    prh_records = [r for r in prh_records if r.get('id') != rec_id]
                                    tmp_prh = prh_path + '.tmp'
                                    with open(tmp_prh, 'w', encoding='utf-8') as pf:
                                        json.dump(prh_records, pf, ensure_ascii=False, indent=2)
                                    os.replace(tmp_prh, prh_path)
                            except Exception as pe:
                                print(f"[Error deleting record on approve]: {pe}")
            elif action == 'reject':
                req_id = payload.get('requestId')
                admin_name = payload.get('adminName', 'Admin')
                reject_reason = payload.get('rejectReason', '')
                target_req = next((r for r in requests if r.get('id') == req_id), None)
                if target_req:
                    target_req['status'] = 'REJECTED'
                    target_req['reviewedBy'] = admin_name
                    target_req['reviewedAt'] = time.strftime('%Y-%m-%d %H:%M:%S')
                    target_req['rejectReason'] = reject_reason

            tmp_file = file_path + '.tmp'
            with open(tmp_file, 'w', encoding='utf-8') as f:
                json.dump(requests, f, ensure_ascii=False, indent=2)
            os.replace(tmp_file, file_path)

            pending_count = sum(1 for r in requests if r.get('status', 'PENDING') == 'PENDING')
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps({'success': True, 'requests': requests, 'pendingCount': pending_count}, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps({'success': False, 'error': str(e)}, ensure_ascii=False).encode('utf-8'))


    def handle_api_get_user_requests(self):
        requests_file = os.path.join(WORKSPACE_DIR, 'user_access_requests.json')
        requests = []
        if os.path.exists(requests_file):
            try:
                with open(requests_file, 'r', encoding='utf-8') as f:
                    requests = json.load(f)
                if not isinstance(requests, list):
                    requests = []
            except Exception as e:
                print(f"[Error reading user_access_requests.json]: {e}")
        
        pending_count = sum(1 for r in requests if r.get('status', 'PENDING') == 'PENDING')
        data = {
            'success': True,
            'requests': requests,
            'pendingCount': pending_count,
            'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')
        }
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_user_requests(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body)
            action = payload.get('action', 'submit')  # submit, approve, reject, delete

            requests_file = os.path.join(WORKSPACE_DIR, 'user_access_requests.json')
            requests = []
            if os.path.exists(requests_file):
                try:
                    with open(requests_file, 'r', encoding='utf-8') as f:
                        requests = json.load(f)
                    if not isinstance(requests, list):
                        requests = []
                except Exception:
                    requests = []

            users_file = os.path.join(WORKSPACE_DIR, 'users_config.json')
            current_users = []
            if os.path.exists(users_file):
                try:
                    with open(users_file, 'r', encoding='utf-8') as f:
                        current_users = json.load(f)
                    if not isinstance(current_users, list):
                        current_users = []
                except Exception:
                    current_users = []

            if action == 'submit':
                req = payload.get('request') or payload
                raw_uname = str(req.get('username', '')).strip()
                if not raw_uname:
                    raise ValueError("Vui lòng nhập Tên đăng nhập (Username)!")
                
                # Kiểm tra trùng username trong users_config
                if any(u.get('username', '').strip().lower() == raw_uname.lower() for u in current_users):
                    raise ValueError(f"Tên đăng nhập '{raw_uname}' đã tồn tại và đã được kích hoạt trên hệ thống!")

                # Kiểm tra xem có yêu cầu nào đang PENDING không
                if any(r.get('username', '').strip().lower() == raw_uname.lower() and r.get('status') == 'PENDING' for r in requests):
                    raise ValueError(f"Tài khoản '{raw_uname}' đã có yêu cầu cấp quyền đang chờ Admin phê duyệt!")

                req_obj = {
                    "id": f"REQ_{int(time.time() * 1000)}",
                    "fullName": str(req.get('fullName', '')).strip(),
                    "employeeId": str(req.get('employeeId', '')).strip(),
                    "position": str(req.get('position', '')).strip(),
                    "team": str(req.get('team', '')).strip(),
                    "username": raw_uname,
                    "password": str(req.get('password', '123456')).strip(),
                    "requestedRole": str(req.get('requestedRole', 'editor')).strip(),
                    "note": str(req.get('note', '')).strip(),
                    "status": "PENDING",
                    "assignedRole": "",
                    "reviewedBy": "",
                    "reviewedAt": "",
                    "rejectReason": "",
                    "createdAt": time.strftime('%Y-%m-%d %H:%M:%S')
                }
                requests.insert(0, req_obj)

            elif action == 'approve':
                req_id = payload.get('requestId')
                raw_roles = payload.get('assignedRoles') if payload.get('assignedRoles') is not None else payload.get('assignedRole', 'editor')
                assigned_roles = self._normalize_user_roles(raw_roles, 'editor')
                assigned_role = self._get_primary_user_role(assigned_roles)
                reviewed_by = payload.get('reviewedBy', 'Bùi Anh Tuấn (Admin)').strip()

                target_req = next((r for r in requests if r.get('id') == req_id), None)
                if not target_req:
                    raise ValueError("Không tìm thấy yêu cầu cấp quyền!")

                target_req['status'] = 'APPROVED'
                target_req['assignedRole'] = assigned_role
                target_req['assignedRoles'] = assigned_roles
                target_req['reviewedBy'] = reviewed_by
                target_req['reviewedAt'] = time.strftime('%Y-%m-%d %H:%M:%S')

                # Tạo / Cập nhật người dùng chính thức trong users_config.json
                uname = target_req['username']
                desc = f"{target_req.get('position', '')} - {target_req.get('team', '')}".strip(' -')
                existing_user = next((u for u in current_users if u.get('username', '').strip().lower() == uname.lower()), None)
                if existing_user:
                    existing_user['role'] = assigned_role
                    existing_user['roles'] = assigned_roles
                    existing_user['fullName'] = target_req.get('fullName') or existing_user.get('fullName', uname)
                    existing_user['employeeId'] = target_req.get('employeeId', '')
                    existing_user['position'] = target_req.get('position', '')
                    existing_user['team'] = target_req.get('team', '')
                    existing_user['password'] = target_req.get('password') or existing_user.get('password', '123456')
                    existing_user['description'] = desc
                    existing_user['updatedAt'] = time.strftime('%Y-%m-%dT%H:%M:%S.000Z')
                else:
                    new_user_entry = {
                        "username": uname,
                        "fullName": target_req.get('fullName') or uname,
                        "employeeId": target_req.get('employeeId', ''),
                        "position": target_req.get('position', ''),
                        "team": target_req.get('team', ''),
                        "role": assigned_role,
                        "roles": assigned_roles,
                        "password": target_req.get('password') or '123456',
                        "status": "active",
                        "createdAt": time.strftime('%Y-%m-%dT%H:%M:%S.000Z'),
                        "description": desc
                    }
                    current_users.append(new_user_entry)

                # Lưu users_config.json
                tmp_users = users_file + '.tmp'
                with open(tmp_users, 'w', encoding='utf-8') as f:
                    json.dump(current_users, f, ensure_ascii=False, indent=2)
                os.replace(tmp_users, users_file)

            elif action == 'reject':
                req_id = payload.get('requestId')
                reason = payload.get('reason', 'Không phù hợp phân công nhiệm vụ').strip()
                reviewed_by = payload.get('reviewedBy', 'Bùi Anh Tuấn (Admin)').strip()

                target_req = next((r for r in requests if r.get('id') == req_id), None)
                if not target_req:
                    raise ValueError("Không tìm thấy yêu cầu cấp quyền!")

                target_req['status'] = 'REJECTED'
                target_req['rejectReason'] = reason
                target_req['reviewedBy'] = reviewed_by
                target_req['reviewedAt'] = time.strftime('%Y-%m-%d %H:%M:%S')

            elif action == 'delete':
                req_id = payload.get('requestId')
                requests = [r for r in requests if r.get('id') != req_id]

            tmp_reqs = requests_file + '.tmp'
            with open(tmp_reqs, 'w', encoding='utf-8') as f:
                json.dump(requests, f, ensure_ascii=False, indent=2)
            os.replace(tmp_reqs, requests_file)

            try:
                from github_sync_helper import auto_push_data_to_github
                threading.Thread(target=auto_push_data_to_github, kwargs={'commit_msg': f"Cập nhật yêu cầu cấp quyền người dùng [{action}]"}, daemon=True).start()
            except Exception as e:
                print(f"[auto_push_data_to_github error]: {e}")

            pending_count = sum(1 for r in requests if r.get('status') == 'PENDING')
            res = {
                'success': True,
                'message': 'Thao tác thành công!',
                'requests': requests,
                'pendingCount': pending_count
            }
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))


    def handle_api_get_ot_planning_permission(self):
        perm_file = os.path.join(WORKSPACE_DIR, 'ot_planning_permissions.json')
        data = {
            'approvedUsers': [],
            'requests': []
        }
        if os.path.exists(perm_file):
            try:
                with open(perm_file, 'r', encoding='utf-8') as f:
                    content = json.load(f)
                    if isinstance(content, dict):
                        data['approvedUsers'] = content.get('approvedUsers', [])
                        data['requests'] = content.get('requests', [])
            except Exception as e:
                print(f"[Error reading ot_planning_permissions.json]: {e}")
        
        pending_count = sum(1 for r in data['requests'] if r.get('status') == 'PENDING')
        res = {
            'success': True,
            'approvedUsers': data['approvedUsers'],
            'requests': data['requests'],
            'pendingCount': pending_count,
            'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')
        }
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Access-Control-Allow-Origin', '*')
        self.end_headers()
        self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_ot_planning_permission(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body)
            action = payload.get('action', 'request')  # request, approve, reject, revoke, add_approved

            perm_file = os.path.join(WORKSPACE_DIR, 'ot_planning_permissions.json')
            data = {
                'approvedUsers': [],
                'requests': []
            }
            if os.path.exists(perm_file):
                try:
                    with open(perm_file, 'r', encoding='utf-8') as f:
                        content = json.load(f)
                        if isinstance(content, dict):
                            data['approvedUsers'] = content.get('approvedUsers', [])
                            data['requests'] = content.get('requests', [])
                except Exception:
                    pass

            if action == 'request':
                req = payload.get('request') or payload
                raw_uname = str(req.get('username', '')).strip().lower()
                full_name = str(req.get('fullName', '')).strip()
                emp_id = str(req.get('employeeId', '')).strip()
                pos = str(req.get('position', '')).strip()
                team = str(req.get('team', '')).strip()
                reason = str(req.get('reason', '')).strip()

                if not raw_uname and not full_name:
                    raise ValueError("Thiếu thông tin người yêu cầu (Họ tên hoặc Tên đăng nhập)!")

                for au in data['approvedUsers']:
                    if isinstance(au, dict):
                        if (raw_uname and au.get('username', '').lower() == raw_uname) or (full_name and au.get('fullName', '').lower() == full_name.lower()):
                            raise ValueError(f"Người dùng '{full_name or raw_uname}' đã được Admin cấp quyền lập Overtime trước đó rồi!")
                    elif isinstance(au, str) and raw_uname and au.lower() == raw_uname:
                        raise ValueError(f"Tài khoản '{raw_uname}' đã được cấp quyền trước đó!")

                for r in data['requests']:
                    if r.get('status') == 'PENDING':
                        if (raw_uname and r.get('username', '').lower() == raw_uname) or (full_name and r.get('fullName', '').lower() == full_name.lower()):
                            raise ValueError(f"Yêu cầu xin quyền lập OT của '{full_name or raw_uname}' đang chờ Admin phê duyệt, vui lòng không gửi lại!")

                new_req = {
                    'id': f"OT_REQ_{int(time.time() * 1000)}",
                    'username': raw_uname,
                    'fullName': full_name,
                    'employeeId': emp_id,
                    'position': pos,
                    'team': team,
                    'reason': reason,
                    'status': 'PENDING',
                    'requestedAt': time.strftime('%Y-%m-%d %H:%M:%S'),
                    'reviewedAt': '',
                    'reviewedBy': ''
                }
                data['requests'].insert(0, new_req)

            elif action == 'approve':
                req_id = payload.get('requestId')
                target_req = None
                for r in data['requests']:
                    if r.get('id') == req_id:
                        target_req = r
                        break
                if not target_req:
                    raise ValueError(f"Không tìm thấy yêu cầu '{req_id}'!")

                target_req['status'] = 'APPROVED'
                target_req['reviewedAt'] = time.strftime('%Y-%m-%d %H:%M:%S')
                target_req['reviewedBy'] = payload.get('reviewedBy', 'Bùi Anh Tuấn (Admin)')

                u_entry = {
                    'username': target_req.get('username', ''),
                    'fullName': target_req.get('fullName', ''),
                    'employeeId': target_req.get('employeeId', ''),
                    'position': target_req.get('position', ''),
                    'team': target_req.get('team', ''),
                    'approvedAt': time.strftime('%Y-%m-%d %H:%M:%S'),
                    'approvedBy': target_req['reviewedBy']
                }
                data['approvedUsers'] = [u for u in data['approvedUsers'] if not (
                    (isinstance(u, dict) and ((u_entry['username'] and u.get('username', '').lower() == u_entry['username'].lower()) or (u_entry['fullName'] and u.get('fullName', '').lower() == u_entry['fullName'].lower())))
                )]
                data['approvedUsers'].append(u_entry)

            elif action == 'reject':
                req_id = payload.get('requestId')
                found = False
                for r in data['requests']:
                    if r.get('id') == req_id:
                        r['status'] = 'REJECTED'
                        r['reviewedAt'] = time.strftime('%Y-%m-%d %H:%M:%S')
                        r['reviewedBy'] = payload.get('reviewedBy', 'Bùi Anh Tuấn (Admin)')
                        r['rejectReason'] = payload.get('reason', 'Admin từ chối yêu cầu')
                        found = True
                        break
                if not found:
                    raise ValueError(f"Không tìm thấy yêu cầu '{req_id}'!")

            elif action == 'revoke':
                username_to_revoke = str(payload.get('username', '')).strip().lower()
                fullname_to_revoke = str(payload.get('fullName', '')).strip().lower()
                req_id = payload.get('requestId')

                data['approvedUsers'] = [u for u in data['approvedUsers'] if not (
                    (isinstance(u, dict) and (
                        (username_to_revoke and u.get('username', '').lower() == username_to_revoke) or
                        (fullname_to_revoke and u.get('fullName', '').lower() == fullname_to_revoke)
                    )) or
                    (isinstance(u, str) and username_to_revoke and u.lower() == username_to_revoke)
                )]

                for r in data['requests']:
                    if (req_id and r.get('id') == req_id) or (username_to_revoke and r.get('username', '').lower() == username_to_revoke) or (fullname_to_revoke and r.get('fullName', '').lower() == fullname_to_revoke):
                        if r.get('status') == 'APPROVED':
                            r['status'] = 'REVOKED'
                            r['revokedAt'] = time.strftime('%Y-%m-%d %H:%M:%S')
                            r['revokedBy'] = payload.get('revokedBy', 'Bùi Anh Tuấn (Admin)')

            elif action == 'add_approved':
                user_obj = payload.get('user', {})
                u_uname = str(user_obj.get('username', '')).strip().lower()
                u_fname = str(user_obj.get('fullName', '')).strip()
                if not u_uname and not u_fname:
                    raise ValueError("Thiếu tên đăng nhập hoặc họ tên!")
                
                data['approvedUsers'] = [u for u in data['approvedUsers'] if not (
                    (isinstance(u, dict) and ((u_uname and u.get('username', '').lower() == u_uname) or (u_fname and u.get('fullName', '').lower() == u_fname.lower())))
                )]
                data['approvedUsers'].append({
                    'username': u_uname,
                    'fullName': u_fname,
                    'employeeId': str(user_obj.get('employeeId', '')).strip(),
                    'position': str(user_obj.get('position', '')).strip(),
                    'team': str(user_obj.get('team', '')).strip(),
                    'approvedAt': time.strftime('%Y-%m-%d %H:%M:%S'),
                    'approvedBy': 'Bùi Anh Tuấn (Admin)'
                })

            tmp_perm = perm_file + '.tmp'
            with open(tmp_perm, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            os.replace(tmp_perm, perm_file)

            pending_count = sum(1 for r in data['requests'] if r.get('status') == 'PENDING')
            res = {
                'success': True,
                'message': 'Thao tác phê duyệt quyền lập Overtime thành công!',
                'approvedUsers': data['approvedUsers'],
                'requests': data['requests'],
                'pendingCount': pending_count
            }
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.send_header('Access-Control-Allow-Origin', '*')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))

    @staticmethod
    def _normalize_user_roles(raw_roles, fallback_role='viewer'):
        valid_order = ('admin', 'support', 'gld', 'ld', 'planner', 'ktv', 'io_receiver', 'editor', 'viewer')
        items = []
        if isinstance(raw_roles, list):
            items = raw_roles
        elif isinstance(raw_roles, str) and raw_roles.strip():
            items = [p.strip() for p in raw_roles.replace(';', ',').split(',') if p.strip()]
        elif fallback_role:
            items = [str(fallback_role).strip()]

        cleaned = []
        seen = set()
        for item in items:
            r = str(item or '').strip().lower()
            if r and r in valid_order and r not in seen:
                seen.add(r)
                cleaned.append(r)

        if not cleaned:
            fb = str(fallback_role or 'viewer').strip().lower()
            cleaned = [fb if fb in valid_order else 'viewer']
        return cleaned

    @staticmethod
    def _get_primary_user_role(roles_list):
        roles = AutoSyncHandler._normalize_user_roles(roles_list, 'viewer')
        for candidate in ('admin', 'support', 'gld', 'ld', 'planner', 'ktv', 'io_receiver', 'editor', 'viewer'):
            if candidate in roles:
                return candidate
        return roles[0] if roles else 'viewer'

    def handle_api_get_users(self):
        users_file = os.path.join(WORKSPACE_DIR, 'users_config.json')
        users = []
        if os.path.exists(users_file):
            try:
                with open(users_file, 'r', encoding='utf-8') as f:
                    users = json.load(f)
                if not isinstance(users, list):
                    users = []
                for u in users:
                    if isinstance(u, dict):
                        norm = self._normalize_user_roles(u.get('roles'), u.get('role', 'viewer'))
                        u['roles'] = norm
                        if not u.get('role'):
                            u['role'] = self._get_primary_user_role(norm)
            except Exception as e:
                print(f"[Error reading users]: {e}")

        # Nếu file rỗng thì nạp default (Chỉ Admin mặc định, các user khác phải xin cấp quyền)
        if not users:
            users = [
                {
                    "username": "admin",
                    "fullName": "Bùi Anh Tuấn (Admin)",
                    "role": "admin",
                    "password": "admin123",
                    "createdAt": time.strftime('%Y-%m-%dT%H:%M:%S.000Z'),
                    "description": "Quản trị viên tối cao, toàn quyền hệ thống"
                }
            ]
            try:
                with open(users_file, 'w', encoding='utf-8') as f:
                    json.dump(users, f, ensure_ascii=False, indent=2)
            except Exception as e:
                print(f"[Error writing default users]: {e}")

        data = {
            'success': True,
            'users': users,
            'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')
        }
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(data, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_users(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body)
            action = payload.get('action', 'save')  # create, update, delete, save_all

            users_file = os.path.join(WORKSPACE_DIR, 'users_config.json')
            current_users = []
            if os.path.exists(users_file):
                try:
                    with open(users_file, 'r', encoding='utf-8') as f:
                        current_users = json.load(f)
                    if not isinstance(current_users, list):
                        current_users = []
                except:
                    current_users = []

            if action == 'create':
                new_user = payload.get('user')
                if not new_user or not new_user.get('username'):
                    raise ValueError("Thiếu thông tin tên đăng nhập (username)!")
                raw_uname = str(new_user['username']).strip()
                uname_check = raw_uname.lower()
                raw_roles = new_user.get('roles') if new_user.get('roles') is not None else new_user.get('role', 'planner')
                norm_roles = self._normalize_user_roles(raw_roles, 'planner')
                prim_role = self._get_primary_user_role(norm_roles)
                # Nếu đã tồn tại username thì cập nhật thông tin (Upsert an toàn)
                found = False
                for u in current_users:
                    if u.get('username', '').strip().lower() == uname_check:
                        if new_user.get('fullName'): u['fullName'] = new_user['fullName'].strip()
                        if new_user.get('roles') is not None or new_user.get('role'):
                            u['roles'] = norm_roles
                            u['role'] = prim_role
                        if new_user.get('password'): u['password'] = new_user['password'].strip()
                        if 'employeeId' in new_user: u['employeeId'] = str(new_user['employeeId']).strip()
                        if 'position' in new_user: u['position'] = str(new_user['position']).strip()
                        if 'team' in new_user: u['team'] = str(new_user['team']).strip()
                        if 'description' in new_user: u['description'] = new_user['description'].strip()
                        u['updatedAt'] = time.strftime('%Y-%m-%dT%H:%M:%S.000Z')
                        found = True
                        break
                if not found:
                    user_obj = {
                        "username": raw_uname,
                        "fullName": (new_user.get('fullName') or raw_uname).strip(),
                        "employeeId": (new_user.get('employeeId') or '').strip(),
                        "position": (new_user.get('position') or '').strip(),
                        "team": (new_user.get('team') or '').strip(),
                        "role": prim_role,
                        "roles": norm_roles,
                        "password": (new_user.get('password') or '123456').strip(),
                        "createdAt": time.strftime('%Y-%m-%dT%H:%M:%S.000Z'),
                        "description": (new_user.get('description') or '').strip()
                    }
                    current_users.append(user_obj)

            elif action == 'update':
                updated_user = payload.get('user')
                if not updated_user or not updated_user.get('username'):
                    raise ValueError("Thiếu thông tin tên đăng nhập (username) để cập nhật!")
                uname_target = str(updated_user['username']).strip().lower()
                found = False
                for u in current_users:
                    if u.get('username', '').strip().lower() == uname_target:
                        if updated_user.get('fullName'): u['fullName'] = updated_user['fullName'].strip()
                        if updated_user.get('roles') is not None or updated_user.get('role'):
                            norm_roles = self._normalize_user_roles(
                                updated_user.get('roles') if updated_user.get('roles') is not None else updated_user.get('role'),
                                u.get('role', 'viewer')
                            )
                            u['roles'] = norm_roles
                            u['role'] = self._get_primary_user_role(norm_roles)
                        if updated_user.get('password'): u['password'] = updated_user['password'].strip()
                        if 'employeeId' in updated_user: u['employeeId'] = str(updated_user['employeeId']).strip()
                        if 'position' in updated_user: u['position'] = str(updated_user['position']).strip()
                        if 'team' in updated_user: u['team'] = str(updated_user['team']).strip()
                        if 'note' in updated_user: u['note'] = str(updated_user['note']).strip()
                        if 'description' in updated_user: u['description'] = updated_user['description'].strip()
                        if 'profileUpdatedV2' in updated_user: u['profileUpdatedV2'] = bool(updated_user['profileUpdatedV2'])
                        if 'profileUpdatedAt' in updated_user: u['profileUpdatedAt'] = str(updated_user['profileUpdatedAt']).strip()
                        u['updatedAt'] = time.strftime('%Y-%m-%dT%H:%M:%S.000Z')
                        found = True
                        break
                if not found:
                    raise ValueError(f"Không tìm thấy người dùng '{updated_user['username']}'!")

            elif action == 'update_profile':
                prof = payload.get('profile') or payload.get('user') or {}
                uname_target = str(prof.get('username', '')).strip().lower()
                if not uname_target:
                    raise ValueError("Thiếu tên đăng nhập (username) để cập nhật hồ sơ!")
                now_iso = time.strftime('%Y-%m-%dT%H:%M:%S.000Z')
                found = False
                for u in current_users:
                    if u.get('username', '').strip().lower() == uname_target:
                        if prof.get('fullName'): u['fullName'] = str(prof['fullName']).strip()
                        if 'employeeId' in prof: u['employeeId'] = str(prof['employeeId']).strip()
                        if 'position' in prof: u['position'] = str(prof['position']).strip()
                        if 'team' in prof: u['team'] = str(prof['team']).strip()
                        if 'note' in prof: u['note'] = str(prof['note']).strip()
                        desc_str = f"{u.get('position', '')} - {u.get('team', '')}".strip(' -')
                        if desc_str:
                            u['description'] = desc_str
                        u['profileUpdatedV2'] = True
                        u['profileUpdatedAt'] = now_iso
                        u['updatedAt'] = now_iso
                        found = True
                        break
                if not found:
                    raise ValueError(f"Không tìm thấy tài khoản '{uname_target}' trong danh sách đã duyệt!")

            elif action == 'delete':
                uname_del = str(payload.get('username', '')).strip().lower()
                if not uname_del:
                    raise ValueError("Thiếu tên đăng nhập cần xóa!")
                if uname_del == 'admin':
                    raise ValueError("Không thể xóa tài khoản Quản trị viên tối cao (admin)!")
                current_users = [u for u in current_users if u.get('username', '').strip().lower() != uname_del]

            elif action == 'save_all':
                all_users = payload.get('users')
                if isinstance(all_users, list):
                    current_users = all_users

            with open(users_file, 'w', encoding='utf-8') as f:
                json.dump(current_users, f, ensure_ascii=False, indent=2)

            try:
                from github_sync_helper import auto_push_data_to_github
                threading.Thread(target=auto_push_data_to_github, kwargs={'commit_msg': f"Cập nhật danh sách người dùng [{action}]"}, daemon=True).start()
            except Exception as e:
                print(f"[auto_push_data_to_github error]: {e}")

            res = {
                'success': True,
                'message': 'Đã cập nhật danh sách người dùng thành công!',
                'users': current_users
            }
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_material_photo_catalog(self):
        catalog_file = os.path.join(WORKSPACE_DIR, 'material_photo_catalog.json')
        catalog = {'version': 1, 'updatedAt': '', 'items': {}}
        if os.path.exists(catalog_file):
            try:
                with open(catalog_file, 'r', encoding='utf-8') as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    catalog['version'] = loaded.get('version', 1)
                    catalog['updatedAt'] = loaded.get('updatedAt', '')
                    catalog['items'] = loaded.get('items', {}) if isinstance(loaded.get('items'), dict) else {}
            except Exception as e:
                print(f"[Error reading material_photo_catalog.json]: {e}")

        res = {
            'success': True,
            'catalog': catalog,
            'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')
        }
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_material_photo_catalog(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body) if body else {}
            action = str(payload.get('action', 'upsert_item')).strip()

            catalog_file = os.path.join(WORKSPACE_DIR, 'material_photo_catalog.json')
            catalog = {'version': 1, 'updatedAt': '', 'items': {}}
            if os.path.exists(catalog_file):
                try:
                    with open(catalog_file, 'r', encoding='utf-8') as f:
                        loaded = json.load(f)
                    if isinstance(loaded, dict) and isinstance(loaded.get('items'), dict):
                        catalog = loaded
                except Exception:
                    catalog = {'version': 1, 'updatedAt': '', 'items': {}}

            items = catalog.setdefault('items', {})
            now_str = time.strftime('%Y-%m-%d %H:%M:%S')

            if action == 'upsert_item':
                item = payload.get('item')
                if not isinstance(item, dict) or not str(item.get('normCode', '')).strip():
                    raise ValueError('Thiếu mã 1C (normCode) để lưu ảnh thực tế.')
                norm_code = str(item.get('normCode')).strip()
                existing = items.get(norm_code) if isinstance(items.get(norm_code), dict) else None
                if existing and payload.get('mergePhotos', True):
                    existing_photos = existing.get('photos') if isinstance(existing.get('photos'), list) else []
                    new_photos = item.get('photos') if isinstance(item.get('photos'), list) else []
                    seen_ids = set(p.get('id') for p in existing_photos if isinstance(p, dict) and p.get('id'))
                    merged_photos = list(existing_photos)
                    for np_item in new_photos:
                        if isinstance(np_item, dict):
                            pid = np_item.get('id')
                            if not pid or pid not in seen_ids:
                                merged_photos.append(np_item)
                                if pid:
                                    seen_ids.add(pid)
                    merged = dict(existing)
                    merged.update({
                        'normCode': norm_code,
                        'code9': item.get('code9') or existing.get('code9') or norm_code,
                        'nomenclature': item.get('nomenclature') or existing.get('nomenclature') or '',
                        'isSfg': bool(item.get('isSfg', existing.get('isSfg', False))),
                        'note': item.get('note') if item.get('note') is not None else existing.get('note', ''),
                        'updatedBy': item.get('updatedBy') or existing.get('updatedBy') or 'User',
                        'updatedAt': now_str,
                        'photos': merged_photos[:20]
                    })
                    items[norm_code] = merged
                else:
                    clean_item = dict(item)
                    clean_item['normCode'] = norm_code
                    clean_item['updatedAt'] = now_str
                    if not isinstance(clean_item.get('photos'), list):
                        clean_item['photos'] = []
                    clean_item['photos'] = clean_item['photos'][:20]
                    items[norm_code] = clean_item

            elif action == 'delete_photo':
                norm_code = str(payload.get('normCode', '')).strip()
                photo_id = str(payload.get('photoId', '')).strip()
                if norm_code in items and isinstance(items[norm_code], dict):
                    photos = items[norm_code].get('photos') or []
                    items[norm_code]['photos'] = [p for p in photos if isinstance(p, dict) and p.get('id') != photo_id]
                    items[norm_code]['updatedAt'] = now_str
                    if len(items[norm_code]['photos']) == 0 and payload.get('removeIfEmpty', False):
                        items.pop(norm_code, None)

            elif action == 'delete_item':
                norm_code = str(payload.get('normCode', '')).strip()
                if norm_code in items:
                    items.pop(norm_code, None)

            elif action == 'update_note':
                norm_code = str(payload.get('normCode', '')).strip()
                if norm_code in items and isinstance(items[norm_code], dict):
                    items[norm_code]['note'] = str(payload.get('note', '')).strip()
                    items[norm_code]['updatedAt'] = now_str
                    if payload.get('updatedBy'):
                        items[norm_code]['updatedBy'] = str(payload.get('updatedBy')).strip()

            catalog['updatedAt'] = now_str
            tmp_file = catalog_file + '.tmp'
            with open(tmp_file, 'w', encoding='utf-8') as f:
                json.dump(catalog, f, ensure_ascii=False, indent=2)
            os.replace(tmp_file, catalog_file)

            try:
                from github_sync_helper import push_files_via_github_api
                threading.Thread(
                    target=push_files_via_github_api,
                    args=(['material_photo_catalog.json'],),
                    kwargs={'commit_msg': f"Cập nhật tệp lịch sử ảnh SFG/Material [{action}]"},
                    daemon=True
                ).start()
            except Exception as e:
                print(f"[material_photo_catalog github sync error]: {e}")

            res = {
                'success': True,
                'message': 'Đã lưu tệp lịch sử ảnh SFG/Material thành công!',
                'catalog': catalog
            }
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_material_photo_requests(self):
        req_file = os.path.join(WORKSPACE_DIR, 'material_photo_requests.json')
        requests_list = []
        if os.path.exists(req_file):
            try:
                with open(req_file, 'r', encoding='utf-8') as f:
                    loaded = json.load(f)
                if isinstance(loaded, list):
                    requests_list = loaded
            except Exception as e:
                print(f"[Error reading material_photo_requests.json]: {e}")

        res = {
            'success': True,
            'requests': requests_list,
            'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')
        }
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_material_photo_requests(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body) if body else {}
            action = str(payload.get('action', 'submit')).strip()

            req_file = os.path.join(WORKSPACE_DIR, 'material_photo_requests.json')
            catalog_file = os.path.join(WORKSPACE_DIR, 'material_photo_catalog.json')
            requests_list = []
            if os.path.exists(req_file):
                try:
                    with open(req_file, 'r', encoding='utf-8') as f:
                        loaded = json.load(f)
                    if isinstance(loaded, list):
                        requests_list = loaded
                except Exception:
                    requests_list = []

            now_str = time.strftime('%Y-%m-%d %H:%M:%S')
            updated_catalog = None
            files_to_push = ['material_photo_requests.json']

            if action == 'submit':
                req_item = payload.get('request')
                if not isinstance(req_item, dict) or not str(req_item.get('normCode', '')).strip():
                    raise ValueError('Thiếu thông tin mã 1C cho yêu cầu phê duyệt ảnh.')
                clean_req = dict(req_item)
                clean_req['id'] = clean_req.get('id') or f"mpr_{int(time.time()*1000)}"
                clean_req['status'] = 'PENDING'
                clean_req['submittedAt'] = clean_req.get('submittedAt') or now_str
                if not isinstance(clean_req.get('photos'), list):
                    clean_req['photos'] = []
                clean_req['photos'] = clean_req['photos'][:10]
                requests_list.insert(0, clean_req)
                requests_list = requests_list[:200]

            elif action == 'approve':
                req_id = str(payload.get('requestId', '')).strip()
                reviewer = str(payload.get('reviewedBy', 'Admin')).strip()
                target = None
                for r in requests_list:
                    if isinstance(r, dict) and r.get('id') == req_id:
                        target = r
                        break
                if not target:
                    raise ValueError('Không tìm thấy yêu cầu phê duyệt cần duyệt.')
                target['status'] = 'APPROVED'
                target['reviewedBy'] = reviewer
                target['reviewedAt'] = now_str

                # Hợp nhất ảnh đã duyệt vào material_photo_catalog.json
                catalog = {'version': 1, 'updatedAt': now_str, 'items': {}}
                if os.path.exists(catalog_file):
                    try:
                        with open(catalog_file, 'r', encoding='utf-8') as f:
                            loaded_cat = json.load(f)
                        if isinstance(loaded_cat, dict) and isinstance(loaded_cat.get('items'), dict):
                            catalog = loaded_cat
                    except Exception:
                        pass
                items = catalog.setdefault('items', {})
                norm_code = str(target.get('normCode', '')).strip()
                existing = items.get(norm_code) if isinstance(items.get(norm_code), dict) else None
                existing_photos = (existing.get('photos') if existing and isinstance(existing.get('photos'), list) else [])
                seen_ids = set(p.get('id') for p in existing_photos if isinstance(p, dict) and p.get('id'))
                merged_photos = list(existing_photos)
                for p in (target.get('photos') or []):
                    if isinstance(p, dict):
                        pid = p.get('id')
                        if not pid or pid not in seen_ids:
                            merged_photos.append(p)
                            if pid:
                                seen_ids.add(pid)
                items[norm_code] = {
                    'normCode': norm_code,
                    'code9': target.get('code9') or (existing.get('code9') if existing else norm_code),
                    'nomenclature': target.get('nomenclature') or (existing.get('nomenclature') if existing else ''),
                    'isSfg': bool(target.get('isSfg', existing.get('isSfg', False) if existing else False)),
                    'note': target.get('note') or (existing.get('note', '') if existing else ''),
                    'updatedBy': f"{target.get('submittedBy', 'User')} (Duyệt: {reviewer})",
                    'updatedAt': now_str,
                    'photos': merged_photos[:20]
                }
                catalog['updatedAt'] = now_str
                tmp_cat = catalog_file + '.tmp'
                with open(tmp_cat, 'w', encoding='utf-8') as f:
                    json.dump(catalog, f, ensure_ascii=False, indent=2)
                os.replace(tmp_cat, catalog_file)
                updated_catalog = catalog
                files_to_push.append('material_photo_catalog.json')

            elif action == 'reject':
                req_id = str(payload.get('requestId', '')).strip()
                reviewer = str(payload.get('reviewedBy', 'Admin')).strip()
                reason = str(payload.get('rejectReason', '')).strip()
                for r in requests_list:
                    if isinstance(r, dict) and r.get('id') == req_id:
                        r['status'] = 'REJECTED'
                        r['reviewedBy'] = reviewer
                        r['reviewedAt'] = now_str
                        r['rejectReason'] = reason
                        break

            elif action == 'delete':
                req_id = str(payload.get('requestId', '')).strip()
                requests_list = [r for r in requests_list if not (isinstance(r, dict) and r.get('id') == req_id)]

            tmp_req = req_file + '.tmp'
            with open(tmp_req, 'w', encoding='utf-8') as f:
                json.dump(requests_list, f, ensure_ascii=False, indent=2)
            os.replace(tmp_req, req_file)

            try:
                from github_sync_helper import push_files_via_github_api
                threading.Thread(
                    target=push_files_via_github_api,
                    args=(files_to_push,),
                    kwargs={'commit_msg': f"Phê duyệt ảnh thực tế SFG/Material [{action}]"},
                    daemon=True
                ).start()
            except Exception as e:
                print(f"[material_photo_requests github sync error]: {e}")

            res = {
                'success': True,
                'requests': requests_list,
                'catalog': updated_catalog
            }
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            err_data = {'success': False, 'error': str(e)}
            self.wfile.write(json.dumps(err_data, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_internal_orders(self):
        file_path = os.path.join(WORKSPACE_DIR, 'internal_orders.json')
        orders = []
        if os.path.exists(file_path):
            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    loaded = json.load(f)
                if isinstance(loaded, list):
                    orders = loaded
            except Exception as e:
                print(f"[Error reading internal_orders.json]: {e}")
        res = {'success': True, 'orders': orders, 'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')}
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_internal_orders(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body) if body else {}
            action = str(payload.get('action', 'upsert_order')).strip()

            file_path = os.path.join(WORKSPACE_DIR, 'internal_orders.json')
            orders = []
            if os.path.exists(file_path):
                try:
                    with open(file_path, 'r', encoding='utf-8') as f:
                        loaded = json.load(f)
                    if isinstance(loaded, list):
                        orders = loaded
                except Exception:
                    orders = []

            now_str = time.strftime('%Y-%m-%d %H:%M:%S')

            if action == 'upsert_order':
                order = payload.get('order')
                if not isinstance(order, dict) or not str(order.get('id', '')).strip():
                    raise ValueError('Thiếu thông tin Internal Order.')
                oid = str(order.get('id')).strip()
                clean = dict(order)
                clean['updatedAt'] = now_str
                if not clean.get('receivedAt'):
                    clean['receivedAt'] = now_str
                if not isinstance(clean.get('items'), list):
                    clean['items'] = []
                idx = next((i for i, o in enumerate(orders) if isinstance(o, dict) and o.get('id') == oid), -1)
                if idx >= 0:
                    orders[idx] = clean
                else:
                    orders.insert(0, clean)

            elif action == 'delete_order':
                oid = str(payload.get('orderId', '')).strip()
                orders = [o for o in orders if not (isinstance(o, dict) and o.get('id') == oid)]

            tmp_file = file_path + '.tmp'
            with open(tmp_file, 'w', encoding='utf-8') as f:
                json.dump(orders, f, ensure_ascii=False, indent=2)
            os.replace(tmp_file, file_path)

            try:
                from github_sync_helper import push_files_via_github_api
                threading.Thread(
                    target=push_files_via_github_api,
                    args=(['internal_orders.json'],),
                    kwargs={'commit_msg': f"Auto-sync: Cập nhật Internal Order [{action}] [{now_str}]"},
                    daemon=True
                ).start()
            except Exception as _gh_err:
                print(f"[internal_orders github sync error]: {_gh_err}")

            res = {'success': True, 'orders': orders, 'serverTime': now_str}
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps({'success': False, 'error': str(e)}, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_internal_order_roles(self):
        file_path = os.path.join(WORKSPACE_DIR, 'internal_order_roles.json')
        data = {'grants': {}, 'requests': []}
        if os.path.exists(file_path):
            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    loaded = json.load(f)
                if isinstance(loaded, dict):
                    data['grants'] = loaded.get('grants') if isinstance(loaded.get('grants'), dict) else {}
                    data['requests'] = loaded.get('requests') if isinstance(loaded.get('requests'), list) else []
            except Exception as e:
                print(f"[Error reading internal_order_roles.json]: {e}")
        res = {'success': True, 'rolesData': data, 'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')}
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_internal_order_roles(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body) if body else {}
            action = str(payload.get('action', 'request_role')).strip()

            file_path = os.path.join(WORKSPACE_DIR, 'internal_order_roles.json')
            data = {'grants': {}, 'requests': []}
            if os.path.exists(file_path):
                try:
                    with open(file_path, 'r', encoding='utf-8') as f:
                        loaded = json.load(f)
                    if isinstance(loaded, dict):
                        data['grants'] = loaded.get('grants') if isinstance(loaded.get('grants'), dict) else {}
                        data['requests'] = loaded.get('requests') if isinstance(loaded.get('requests'), list) else []
                except Exception:
                    pass

            grants = data['grants']
            requests_list = data['requests']
            now_str = time.strftime('%Y-%m-%d %H:%M:%S')

            if action == 'request_role':
                req_obj = payload.get('request') or {}
                uname = str(req_obj.get('username') or '').strip().lower()
                if not uname:
                    raise ValueError('Thiếu username người yêu cầu.')
                clean_req = {
                    'id': req_obj.get('id') or f"ior_{int(time.time()*1000)}",
                    'username': uname,
                    'fullName': str(req_obj.get('fullName') or uname).strip(),
                    'requestedRoles': [str(r) for r in (req_obj.get('requestedRoles') or []) if r in ('receiver', 'confirmer', 'approver')],
                    'note': str(req_obj.get('note') or '').strip(),
                    'status': 'PENDING',
                    'submittedAt': now_str
                }
                if not clean_req['requestedRoles']:
                    raise ValueError('Vui lòng chọn ít nhất 1 quyền cần đăng ký.')
                requests_list.insert(0, clean_req)
                data['requests'] = requests_list[:200]

            elif action == 'approve_request':
                req_id = str(payload.get('requestId') or '').strip()
                reviewer = str(payload.get('reviewedBy') or 'Admin').strip()
                for r in requests_list:
                    if isinstance(r, dict) and r.get('id') == req_id:
                        r['status'] = 'APPROVED'
                        r['reviewedBy'] = reviewer
                        r['reviewedAt'] = now_str
                        uname = str(r.get('username') or '').strip().lower()
                        cur = grants.get(uname) if isinstance(grants.get(uname), dict) else {'fullName': r.get('fullName', uname), 'roles': []}
                        merged_roles = list(dict.fromkeys((cur.get('roles') or []) + (r.get('requestedRoles') or [])))
                        grants[uname] = {'fullName': r.get('fullName', uname), 'roles': merged_roles, 'updatedBy': reviewer, 'updatedAt': now_str}
                        break

            elif action == 'reject_request':
                req_id = str(payload.get('requestId') or '').strip()
                reviewer = str(payload.get('reviewedBy') or 'Admin').strip()
                reason = str(payload.get('rejectReason') or '').strip()
                for r in requests_list:
                    if isinstance(r, dict) and r.get('id') == req_id:
                        r['status'] = 'REJECTED'
                        r['reviewedBy'] = reviewer
                        r['reviewedAt'] = now_str
                        r['rejectReason'] = reason
                        break

            elif action == 'set_grant':
                uname = str(payload.get('username') or '').strip().lower()
                full_name = str(payload.get('fullName') or uname).strip()
                roles = [str(x) for x in (payload.get('roles') or []) if x in ('receiver', 'confirmer', 'approver')]
                reviewer = str(payload.get('reviewedBy') or 'Admin').strip()
                if uname:
                    if roles:
                        grants[uname] = {'fullName': full_name, 'roles': roles, 'updatedBy': reviewer, 'updatedAt': now_str}
                    else:
                        grants.pop(uname, None)

            tmp_file = file_path + '.tmp'
            with open(tmp_file, 'w', encoding='utf-8') as f:
                json.dump(data, f, ensure_ascii=False, indent=2)
            os.replace(tmp_file, file_path)

            try:
                from github_sync_helper import push_files_via_github_api
                threading.Thread(
                    target=push_files_via_github_api,
                    args=(['internal_order_roles.json'],),
                    kwargs={'commit_msg': f"Auto-sync: Cập nhật quyền Internal Order [{action}] [{now_str}]"},
                    daemon=True
                ).start()
            except Exception as _gh_err:
                print(f"[internal_order_roles github sync error]: {_gh_err}")

            res = {'success': True, 'rolesData': data, 'serverTime': now_str}
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps({'success': False, 'error': str(e)}, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_partial_materials(self):
        file_path = os.path.join(WORKSPACE_DIR, 'partial_materials.json')
        items = []
        if os.path.exists(file_path):
            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    loaded = json.load(f)
                if isinstance(loaded, list):
                    items = loaded
            except Exception as e:
                print(f"[Error reading partial_materials.json]: {e}")
        res = {'success': True, 'items': items, 'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')}
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.end_headers()
        self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_partial_materials(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body) if body else {}
            action = str(payload.get('action', 'upsert')).strip()

            file_path = os.path.join(WORKSPACE_DIR, 'partial_materials.json')
            items = []
            if os.path.exists(file_path):
                try:
                    with open(file_path, 'r', encoding='utf-8') as f:
                        loaded = json.load(f)
                    if isinstance(loaded, list):
                        items = loaded
                except Exception:
                    items = []

            now_str = time.strftime('%Y-%m-%d %H:%M:%S')
            today_str = time.strftime('%Y-%m-%d')

            if action == 'upsert':
                item = payload.get('item')
                if not isinstance(item, dict) or not item.get('id'):
                    raise ValueError('Thiếu dữ liệu thùng/túi NVL lẻ.')
                item['updatedAt'] = now_str
                idx = next((i for i, x in enumerate(items) if isinstance(x, dict) and x.get('id') == item['id']), -1)
                if idx >= 0:
                    items[idx] = item
                else:
                    items.insert(0, item)

            elif action == 'mark_used':
                item_id = str(payload.get('id') or '').strip()
                used_by = str(payload.get('usedBy') or 'User').strip()
                for x in items:
                    if isinstance(x, dict) and x.get('id') == item_id:
                        x['status'] = 'USED'
                        x['usedBy'] = used_by
                        x['usedAt'] = now_str
                        x['updatedAt'] = now_str
                        break

            elif action == 'reopen':
                item_id = str(payload.get('id') or '').strip()
                for x in items:
                    if isinstance(x, dict) and x.get('id') == item_id:
                        x['status'] = 'OPEN'
                        x['usedBy'] = ''
                        x['usedAt'] = ''
                        x['updatedAt'] = now_str
                        break

            elif action == 'gld_check':
                item_id = str(payload.get('id') or '').strip()
                checker = str(payload.get('checkedBy') or 'GLD').strip()
                check_date = str(payload.get('checkDate') or today_str).strip()
                for x in items:
                    if isinstance(x, dict) and x.get('id') == item_id:
                        x['gldCheckedDate'] = check_date
                        x['gldCheckedBy'] = checker
                        x['gldCheckedAt'] = now_str
                        x['updatedAt'] = now_str
                        break

            elif action == 'gld_check_bulk':
                ids = set(str(i) for i in (payload.get('ids') or []))
                checker = str(payload.get('checkedBy') or 'GLD').strip()
                check_date = str(payload.get('checkDate') or today_str).strip()
                for x in items:
                    if isinstance(x, dict) and x.get('id') in ids:
                        x['gldCheckedDate'] = check_date
                        x['gldCheckedBy'] = checker
                        x['gldCheckedAt'] = now_str
                        x['updatedAt'] = now_str

            elif action == 'actual_confirm':
                item_id = str(payload.get('id') or '').strip()
                confirmer = str(payload.get('confirmedBy') or 'Admin').strip()
                role_lbl = str(payload.get('confirmedRole') or 'Admin').strip()
                for x in items:
                    if isinstance(x, dict) and x.get('id') == item_id:
                        x['actualConfirmed'] = True
                        x['actualConfirmedBy'] = confirmer
                        x['actualConfirmedRole'] = role_lbl
                        x['actualConfirmedAt'] = now_str
                        x['updatedAt'] = now_str
                        break

            elif action == 'delete':
                item_id = str(payload.get('id') or '').strip()
                items = [x for x in items if not (isinstance(x, dict) and x.get('id') == item_id)]

            tmp_file = file_path + '.tmp'
            with open(tmp_file, 'w', encoding='utf-8') as f:
                json.dump(items, f, ensure_ascii=False, indent=2)
            os.replace(tmp_file, file_path)

            try:
                from github_sync_helper import push_files_via_github_api
                threading.Thread(
                    target=push_files_via_github_api,
                    args=(['partial_materials.json'],),
                    kwargs={'commit_msg': f"Auto-sync: Cập nhật NVL lẻ / Cụm unit [{action}] [{now_str}]"},
                    daemon=True
                ).start()
            except Exception as _gh_err:
                print(f"[partial_materials github sync error]: {_gh_err}")

            res = {'success': True, 'items': items, 'serverTime': now_str}
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps({'success': False, 'error': str(e)}, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_ocr_partial_slip(self):
        """Nhận diện FORM BIỂU THỊ LINH KIỆN, SẢN PHẨM SFPD (NVL lẻ thùng / lẻ túi)
        theo tọa độ (x, y) của macOS Vision OCR và cảnh báo các mục còn thiếu (bỏ qua Tên linh kiện)."""
        import base64 as _b64
        import re as _re
        import subprocess as _subproc
        import tempfile as _tmp
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body) if body else {}
            data_url = str(payload.get('dataUrl') or '').strip()
            if not data_url:
                raise ValueError('Thiếu ảnh phiếu để nhận diện.')
            if ',' in data_url:
                data_url = data_url.split(',', 1)[1]
            img_bytes = _b64.b64decode(data_url)

            ocr_bin = os.path.join(WORKSPACE_DIR, 'label_ocr_tool')
            if not os.path.exists(ocr_bin):
                raise RuntimeError('Chưa có công cụ OCR label_ocr_tool trên máy chủ local.')

            with _tmp.NamedTemporaryFile(suffix='.jpg', delete=False) as tf:
                tf.write(img_bytes)
                tmp_path = tf.name
            try:
                proc = _subproc.run([ocr_bin, tmp_path], capture_output=True, text=True, timeout=20)
                raw_out = (proc.stdout or '').strip()
                ocr_json = json.loads(raw_out) if raw_out else {}
            finally:
                try:
                    os.remove(tmp_path)
                except Exception:
                    pass

            lines = ocr_json.get('lines') if isinstance(ocr_json.get('lines'), list) else []
            barcodes = ocr_json.get('barcodes') if isinstance(ocr_json.get('barcodes'), list) else []

            # Helper nhận diện nhãn cột trái (hỗ trợ cả ảnh đứng thẳng lẫn ảnh xoay ngang 90°/270° khi chụp bằng ĐT)
            label_defs = [
                ('code', [r'm[ãa]\s*1c', r'1c\s*code']),
                ('class', [r'ph[âa]n\s*lo[ạa]i', r'wl\s*/', r's[ốoô]\s*l[ượu][ợơo]ng', r"q'?ty"]),
                ('status', [r't[ìi]nh\s*tr[ạa]ng', r'tinh\s*tr[ạa]ng', r'status']),
                ('feeder', [r'feeder', r'l[ậa]p\s*phi[ếe]u']),
                ('leader', [r'leader', r'x[áa]c\s*nh[ậa]n']),
            ]
            ignore_header_pats = [
                r'form\s*bi[ểeề]u\s*th[ịi]',
                r'đ[ốo]i\s*v[ớo]i\s*nvl',
                r'đ[ốo]i\s*v[ớo]i\s*c[ụu]m',
                r'l[ậa]p\s*:',
                r'ph[êe]\s*duy[ệe]t',
                r't[êe]n\s*linh\s*ki',
                r'model\s*s[ửu]\s*d[ụu]ng',
                r'm[ãa]\s*1c',
                r'1c\s*code',
                r'ph[âa]n\s*lo[ạa]i',
                r's[ốoô]\s*l[ượu][ợơo]ng',
                r"q'?ty",
                r't[ìi]nh\s*tr[ạa]ng',
                r'tinh\s*tr[ạa]ng',
                r'status',
                r'feeder',
                r'leader',
            ]

            def is_label_or_header(txt):
                low = str(txt or '').strip().lower()
                return any(_re.search(p, low) for p in ignore_header_pats)

            full_text_all = '\n'.join(str(ln.get('text') or '') for ln in lines)
            is_cum_unit_form = bool(_re.search(r'c[ụu]m\s*unit|linh\s*ki[ệe]n\s*[1-9]', full_text_all, _re.IGNORECASE))

            anchors = {}
            for key, pats in label_defs:
                cands = []
                for ln in lines:
                    low = str(ln.get('text') or '').strip().lower()
                    if any(_re.search(p, low) for p in pats):
                        cands.append(ln)
                if cands:
                    # Ưu tiên nhãn có đầy đủ "1c code" hoặc nằm ngoài cùng bên trái (tránh nhầm header cột "Mã 1C" trên form Cụm Unit)
                    if key == 'code':
                        cands.sort(key=lambda l: (0 if 'code' in str(l.get('text') or '').lower() else 1, float(l.get('x') or 0)))
                    else:
                        cands.sort(key=lambda l: float(l.get('x') or 0))
                    anchors[key] = cands[0]

            anchor_code = anchors.get('code')
            anchor_class = anchors.get('class')
            anchor_status = anchors.get('status')
            anchor_feeder = anchors.get('feeder')
            anchor_leader = anchors.get('leader')

            found_anchors = [a for a in anchors.values() if a is not None]
            xs = [float(a.get('x') or 0) for a in found_anchors]
            ys = [float(a.get('y') or 0) for a in found_anchors]
            is_rotated_90 = len(found_anchors) >= 2 and ((max(xs) - min(xs)) > (max(ys) - min(ys)))
            avg_anchor_y = (sum(ys) / len(ys)) if ys else 0.5

            def extract_field_tokens(anchor_ln):
                if not anchor_ln:
                    return []
                ax = float(anchor_ln.get('x') or 0)
                ay = float(anchor_ln.get('y') or 0)
                vals = []
                for ln in lines:
                    if ln is anchor_ln:
                        continue
                    txt = str(ln.get('text') or '').strip()
                    if not txt or is_label_or_header(txt):
                        continue
                    lx = float(ln.get('x') or 0)
                    ly = float(ln.get('y') or 0)
                    if is_rotated_90:
                        if abs(lx - ax) <= 0.082:
                            if (avg_anchor_y >= 0.5 and ly <= ay - 0.08) or (avg_anchor_y < 0.5 and ly >= ay + 0.08):
                                vals.append((ly, txt))
                    else:
                        if lx >= max(0.22, ax + 0.14) and abs(ly - ay) <= 0.068:
                            vals.append((lx, txt))
                vals.sort(key=lambda t: t[0])
                return vals

            def extract_field_value(anchor_ln):
                return ' '.join(t[1] for t in extract_field_tokens(anchor_ln)).strip()

            code_tokens = extract_field_tokens(anchor_code)
            class_tokens = extract_field_tokens(anchor_class)
            val_code_raw = ' '.join(t[1] for t in code_tokens).strip()
            val_class = ' '.join(t[1] for t in class_tokens).strip()
            val_status = extract_field_value(anchor_status)
            val_feeder = extract_field_value(anchor_feeder)
            val_leader = extract_field_value(anchor_leader)

            def norm_code9(raw_digits):
                stripped = str(raw_digits or '').lstrip('0') or '0'
                return stripped.zfill(9)

            # Ghép cặp nhiều Mã 1C + SL cho FORM BIỂU THỊ CỤM UNIT SFPD (VD: 81550/45, 64536/2...)
            unit_items = []
            code_entries = []
            for pos, txt in code_tokens:
                compact_txt = _re.sub(r'(?<=\d)\s+(?=\d)', '', txt)
                for m_c in _re.finditer(r'(\d{5,12})', compact_txt):
                    code_entries.append((pos, norm_code9(m_c.group(1))))
            if len(code_entries) > 1 or is_cum_unit_form:
                is_cum_unit_form = True
                qty_entries = []
                for pos, txt in class_tokens:
                    for m_q in _re.finditer(r'(\d+(?:[.,]\d+)?)', txt):
                        qty_entries.append((pos, m_q.group(1).replace(',', '.')))
                used_qty_idx = set()
                for c_pos, c_code in code_entries:
                    best_q = ''
                    best_dist = 999.0
                    best_qi = -1
                    for qi, (q_pos, q_val) in enumerate(qty_entries):
                        if qi in used_qty_idx:
                            continue
                        dist = abs(q_pos - c_pos)
                        if dist < best_dist and dist <= 0.14:
                            best_dist = dist
                            best_q = q_val
                            best_qi = qi
                    if best_qi >= 0:
                        used_qty_idx.add(best_qi)
                    unit_items.append({'artCode': c_code, 'quantity': best_q})
                # Mặc định số lượng các loại NVL tạo thành Cụm unit là như nhau -> tự bù nếu OCR sót 1 cột
                detected_qtys = [u['quantity'] for u in unit_items if u.get('quantity')]
                if detected_qtys:
                    from collections import Counter as _Counter
                    common_qty = _Counter(detected_qtys).most_common(1)[0][0]
                    for u in unit_items:
                        if not u.get('quantity'):
                            u['quantity'] = common_qty

            # Trích xuất Mã 1C (ưu tiên unit_items[0] nếu là Cụm unit, sau đó ô Mã 1C, QR barcode)
            art_code = ''
            qr_raw = ''
            if unit_items:
                art_code = unit_items[0]['artCode']
            else:
                val_code_compact = _re.sub(r'(?<=\d)\s+(?=\d)', '', val_code_raw)
                m_code = _re.search(r'(\d{5,12})', val_code_compact)
                if m_code:
                    art_code = norm_code9(m_code.group(1))

            if not art_code:
                for b in barcodes:
                    btxt = str(b.get('text') or '').strip()
                    if '$' in btxt:
                        qr_raw = btxt
                        parts = [p.strip() for p in btxt.split('$')]
                        if parts and _re.match(r'^\d{4,12}$', parts[0]):
                            art_code = parts[0].zfill(9)
                            break
                    else:
                        mb = _re.search(r'(\d{5,9})', btxt)
                        if mb:
                            art_code = mb.group(1).zfill(9)
                            break

            # Nếu không tìm thấy anchor dạng form SFPD (VD: chụp tem 1C thường), fallback tìm Art: / số 5-9 chữ số
            is_sfpd_form = bool(anchor_code or anchor_class or anchor_status or anchor_feeder or anchor_leader)
            if not art_code and not is_sfpd_form:
                full_text = '\n'.join(str(ln.get('text') or '') for ln in lines)
                m_art = _re.search(r'(?:Art|Mã\s*1C|1C\s*Code)\s*[:\]]?\s*(\d{5,9})', full_text, _re.IGNORECASE)
                if m_art:
                    art_code = m_art.group(1).zfill(9)

            # Fallback cuối: nếu vẫn chưa tìm thấy Mã 1C (do ảnh nghiêng/chữ viết tay lệch dòng), quét mọi chuỗi 5-9 chữ số ngoài tiêu đề
            if not art_code:
                for ln in lines:
                    txt = str(ln.get('text') or '').strip()
                    if not txt or is_label_or_header(txt):
                        continue
                    m_any = _re.search(r'(?<!\d)(\d{5,9})(?!\d)', txt)
                    if m_any:
                        art_code = m_any.group(1).zfill(9)
                        if not val_code_raw:
                            val_code_raw = m_any.group(1)
                        break

            # Kiểm tra các mục còn thiếu trên mẫu phiếu SFPD (BỎ QUA phần Tên linh kiện / sản phẩm!)
            missing_fields = []
            if not art_code:
                missing_fields.append('Mã 1C [ 1C Code ]')
            if not val_class:
                missing_fields.append('Phân loại [ WL / # ..... ]')
            if not val_status:
                missing_fields.append('Tình trạng / Status')
            if not val_feeder:
                missing_fields.append('Feeder Lập Phiếu')
            if not val_leader:
                missing_fields.append('Leader Xác Nhận')

            parsed = {
                'isSfpdForm': is_sfpd_form,
                'isCumUnit': is_cum_unit_form,
                'unitItems': unit_items,
                'artCode': art_code,
                'rawCodeText': val_code_raw,
                'classification': val_class,
                'slipStatus': val_status,
                'feederSigned': val_feeder,
                'leaderSigned': val_leader,
                'missingFields': missing_fields,
                'qrRaw': qr_raw
            }
            res = {'success': True, 'parsed': parsed, 'serverTime': time.strftime('%Y-%m-%d %H:%M:%S')}
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps({'success': False, 'error': str(e)}, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_ocr_internal_label(self):
        import base64 as _b64
        import re as _re
        import subprocess as _subproc
        import tempfile as _tmp
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body) if body else {}
            data_url = str(payload.get('dataUrl', '')).strip()
            if not data_url:
                raise ValueError('Thiếu dữ liệu ảnh tem nhãn.')

            b64_part = data_url.split(',', 1)[1] if ',' in data_url else data_url
            img_bytes = _b64.b64decode(b64_part)

            ocr_bin = os.path.join(WORKSPACE_DIR, 'label_ocr_tool')
            if not os.path.isfile(ocr_bin):
                raise RuntimeError('Chưa biên dịch công cụ OCR macOS Vision (label_ocr_tool).')

            with _tmp.NamedTemporaryFile(suffix='.jpg', delete=False) as tf:
                tf.write(img_bytes)
                tmp_path = tf.name

            try:
                proc = _subproc.run([ocr_bin, tmp_path], capture_output=True, text=True, timeout=20)
                if proc.returncode != 0:
                    raise RuntimeError(proc.stderr or proc.stdout or 'OCR failed')
                raw_ocr = json.loads(proc.stdout)
            finally:
                try:
                    os.remove(tmp_path)
                except Exception:
                    pass

            lines = raw_ocr.get('lines') or []
            barcodes = raw_ocr.get('barcodes') or []

            art_code = ''
            recid = ''
            quantity = ''
            label_date = ''
            nomenclature = ''
            qr_raw = ''

            # 1. Ưu tiên đọc chính xác 100% từ QR Ajax 1C dạng: 000026893$4004000557086$4
            for bc in barcodes:
                pl = str(bc.get('payload') or '').strip()
                sym = str(bc.get('symbology') or '')
                if '$' in pl:
                    qr_raw = pl
                    parts = [p.strip() for p in pl.split('$')]
                    if len(parts) >= 1 and _re.match(r'^\d{4,12}$', parts[0]):
                        art_code = parts[0].zfill(9)
                    if len(parts) >= 2 and parts[1]:
                        recid = parts[1]
                    if len(parts) >= 3 and _re.match(r'^\d+(\.\d+)?$', parts[2]):
                        quantity = parts[2]
                elif 'Code128' in sym and _re.match(r'^\d{10,16}$', pl) and not recid:
                    recid = pl

            # 2. Bóc tách thêm từ dòng chữ OCR (Date, Art, Nomenclature, Quantity, RECID)
            line_texts = [str(l.get('text') or '').strip() for l in lines if str(l.get('text') or '').strip()]
            full_text = '\n'.join(line_texts)

            if not art_code:
                m_art = _re.search(r'(?:Art[:\s]*|639-)(\d{5,9})', full_text, _re.IGNORECASE)
                if m_art:
                    art_code = m_art.group(1).zfill(9)

            m_date = _re.search(r'(\d{1,2}[./-]\d{1,2}[./-]\d{2,4})', full_text)
            if m_date:
                label_date = m_date.group(1)

            if not quantity:
                m_qty = _re.search(r'Quantity[:\s]*(\d+(?:[.,]\d+)?)', full_text, _re.IGNORECASE)
                if m_qty:
                    quantity = m_qty.group(1).replace(',', '.')

            if not recid:
                m_rec = _re.search(r'RECID[:\s]*(\d{8,18})', full_text, _re.IGNORECASE)
                if m_rec:
                    recid = m_rec.group(1)

            # Dòng Nomenclature nằm ngay dưới dòng Art (y thấp hơn Art một chút, không phải Date/Quantity/RECID)
            art_y = None
            for l in lines:
                t = str(l.get('text') or '')
                if 'art' in t.lower() or (art_code and art_code.lstrip('0') in t):
                    art_y = float(l.get('y') or 0)
                    break
            for l in lines:
                t = str(l.get('text') or '').strip()
                if not t:
                    continue
                low = t.lower()
                if any(k in low for k in ('art:', 'date:', 'quantity:', 'data code:', 'recid:')):
                    continue
                if _re.match(r'^[\d\s\-./:]+$', t):
                    continue
                if art_code and art_code.lstrip('0') in t and len(t) <= 18:
                    continue
                if art_y is None or float(l.get('y') or 0) < art_y:
                    nomenclature = t
                    break

            res = {
                'success': True,
                'parsed': {
                    'artCode': art_code,
                    'nomenclature': nomenclature,
                    'labelDate': label_date,
                    'quantity': quantity,
                    'recid': recid,
                    'qrRaw': qr_raw,
                    'rawLines': line_texts
                }
            }
            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps(res, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps({'success': False, 'error': str(e)}, ensure_ascii=False).encode('utf-8'))

    def handle_api_get_visual_styles(self):
        file_path = os.path.join(WORKSPACE_DIR, 'visual_styles_config.json')
        cfg = {'styles': {}, 'texts': {}, 'updatedAt': '', 'updatedBy': 'Admin'}
        if os.path.exists(file_path):
            try:
                with open(file_path, 'r', encoding='utf-8') as f:
                    data = json.load(f)
                if isinstance(data, dict):
                    cfg['styles'] = data.get('styles') if isinstance(data.get('styles'), dict) else {}
                    cfg['texts'] = data.get('texts') if isinstance(data.get('texts'), dict) else {}
                    cfg['updatedAt'] = str(data.get('updatedAt') or '')
                    cfg['updatedBy'] = str(data.get('updatedBy') or 'Admin')
            except Exception as e:
                print(f"[Error reading visual_styles_config.json]: {e}")
        self.send_response(200)
        self.send_header('Content-Type', 'application/json; charset=utf-8')
        self.send_header('Cache-Control', 'no-cache, no-store, must-revalidate')
        self.end_headers()
        self.wfile.write(json.dumps({'success': True, 'config': cfg}, ensure_ascii=False).encode('utf-8'))

    def handle_api_post_visual_styles(self):
        try:
            content_length = int(self.headers.get('Content-Length', 0))
            body = self.rfile.read(content_length).decode('utf-8')
            payload = json.loads(body) if body else {}
            now_str = time.strftime('%Y-%m-%d %H:%M:%S')
            cfg = {
                'styles': payload.get('styles') if isinstance(payload.get('styles'), dict) else {},
                'texts': payload.get('texts') if isinstance(payload.get('texts'), dict) else {},
                'updatedAt': now_str,
                'updatedAtMs': int(payload.get('updatedAtMs') or int(time.time() * 1000)),
                'updatedBy': str(payload.get('updatedBy') or 'Admin').strip()
            }
            file_path = os.path.join(WORKSPACE_DIR, 'visual_styles_config.json')
            tmp_file = file_path + '.tmp'
            with open(tmp_file, 'w', encoding='utf-8') as f:
                json.dump(cfg, f, ensure_ascii=False, indent=2)
            os.replace(tmp_file, file_path)

            try:
                from github_sync_helper import push_files_via_github_api
                threading.Thread(
                    target=push_files_via_github_api,
                    args=(['visual_styles_config.json'],),
                    kwargs={'commit_msg': f"Auto-sync: Admin cập nhật tùy biến giao diện [{now_str}]"},
                    daemon=True
                ).start()
            except Exception as _gh_err:
                print(f"[visual_styles github sync error]: {_gh_err}")

            self.send_response(200)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps({'success': True, 'config': cfg, 'serverTime': now_str}, ensure_ascii=False).encode('utf-8'))
        except Exception as e:
            self.send_response(500)
            self.send_header('Content-Type', 'application/json; charset=utf-8')
            self.end_headers()
            self.wfile.write(json.dumps({'success': False, 'error': str(e)}, ensure_ascii=False).encode('utf-8'))

def main():
    sync_thread = threading.Thread(target=background_sync_worker, daemon=True)
    sync_thread.start()

    server_address = ('0.0.0.0', PORT)
    http.server.ThreadingHTTPServer.allow_reuse_address = True
    httpd = http.server.ThreadingHTTPServer(server_address, AppRequestHandler)
    lan_ip = get_local_lan_ip()
    print("=" * 65)
    print("🚀 AJAX PROPLAN MES - MÁY CHỦ WEB TỰ ĐỘNG ĐỒNG BỘ GOOGLE SHEETS")
    print(f"📡 Địa chỉ truy cập nội bộ (Mac):   http://localhost:{PORT}")
    print(f"📱 Địa chỉ truy cập qua Wi-Fi (LAN): http://{lan_ip}:{PORT}")
    print(f"🔄 Chu kỳ tự động đồng bộ ngầm:     Mỗi {SYNC_INTERVAL_SECONDS // 60} phút / lần")
    print(f"⚡ Endpoint đồng bộ tức thì:        http://localhost:{PORT}/api/sync")
    print("=" * 65)
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nĐang dừng máy chủ...")
        httpd.server_close()

if __name__ == '__main__':
    main()
