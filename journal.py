"""朝夕手记 — a local desktop journal with optional paired LAN access."""
import argparse
import ctypes
from html import escape
from datetime import date
from email import policy
from email.parser import BytesParser
from http.cookies import SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from io import BytesIO
import ipaddress
import json
import mimetypes
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
from socketserver import TCPServer
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from urllib.parse import quote, unquote, urlsplit
import urllib.request
import webbrowser

import qrcode
from day_calendar import calendar_bytes
from product import PRODUCT
from storage import MAX_NEW, Problem, Store

WEB = Path(__file__).resolve().parent / "web"
PORT = PRODUCT["port"]
CHUNK = 1024**2
PRIVATE = tuple(ipaddress.ip_network(s) for s in ("10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16"))


def lan_addresses():
    ips = []
    # VPNs can install a split default route. Prefer private-address interfaces
    # with an IPv4 default gateway over host-only virtual Ethernet adapters.
    if os.name == "nt":
        try:
            table = subprocess.run(["route.exe", "print", "-4"], capture_output=True,
                                   timeout=3, creationflags=subprocess.CREATE_NO_WINDOW).stdout
            routes = re.findall(rb"^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+\S+\s+([\d.]+)\s+(\d+)\s*$",
                                table, re.MULTILINE)
            ips.extend(ip.decode("ascii") for ip, metric in sorted(routes, key=lambda pair: int(pair[1])))
        except (OSError, subprocess.TimeoutExpired):
            pass
    # A UDP connect chooses a route locally; it transmits no packet.
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as sock:
            sock.connect(("192.0.2.1", 9))
            ips.append(sock.getsockname()[0])
    except OSError:
        pass
    try:
        ips.extend(socket.gethostbyname_ex(socket.gethostname())[2])
    except OSError:
        pass
    return [ip for ip in dict.fromkeys(ips) if any(ipaddress.ip_address(ip) in net for net in PRIVATE)]


class Listener(ThreadingHTTPServer):
    daemon_threads = True
    request_queue_size = 24
    allow_reuse_address = False

    def server_bind(self):
        # All clients use numeric addresses. Reverse DNS can stall for many
        # seconds when a home router does not answer PTR lookups.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address

    def __init__(self, address, app, host_access):
        self.app = app
        self.host_access = host_access
        super().__init__(address, Handler)
        self.authority = "%s:%s" % self.server_address


class App:
    def __init__(self, store, port):
        self.store = store
        self.lock = threading.RLock()
        self.lan = None
        self.ticket = ""
        self.expires = 0
        self.guests = set()
        self.tray = None
        self.stopping = threading.Event()
        try:
            self.local = Listener(("127.0.0.1", port), self, True)
        except OSError:
            self.local = Listener(("127.0.0.1", 0), self, True)
        self.url = "http://" + self.local.authority + "/"

    def status(self):
        with self.lock:
            remaining = max(0, int(self.expires - time.time()))
            link = "http://" + self.lan.authority + "/#invite=" + self.ticket if self.lan and self.ticket and remaining else ""
            return {"enabled": bool(self.lan), "link": link, "seconds": remaining,
                    "paired": len(self.guests), "addresses": [] if self.lan else lan_addresses(),
                    "address": self.lan.server_address[0] if self.lan else ""}

    def invite(self, address=None):
        with self.lock:
            if self.lan is None:
                candidates = lan_addresses()
                if not candidates or (address and address not in candidates):
                    raise Problem("未找到可用的局域网地址。请让电脑接入家庭 Wi-Fi 或有线网络，然后重试。", 422)
                ip = address or candidates[0]
                try:
                    self.lan = Listener((ip, self.local.server_address[1]), self, False)
                except OSError:
                    try:
                        self.lan = Listener((ip, 0), self, False)
                    except OSError:
                        raise Problem("无法在选定的网络上开启共享，请检查网络连接。", 422)
                threading.Thread(target=self.lan.serve_forever, daemon=True).start()
            self.ticket, self.expires = secrets.token_urlsafe(24), time.time() + 600
            return self.status()

    def pair(self, ticket):
        with self.lock:
            if not (self.lan and self.ticket and self.expires > time.time() and
                    isinstance(ticket, str) and ticket.isascii() and secrets.compare_digest(ticket, self.ticket)):
                raise Problem("邀请已失效或已使用，请在电脑上重新生成邀请。", 403)
            self.ticket, self.expires = "", 0
            token = secrets.token_urlsafe(32)
            self.guests.add(token)
            return token

    def stop_sharing(self):
        with self.lock:
            server, self.lan = self.lan, None
            self.guests.clear()
            self.ticket, self.expires = "", 0
        if server:
            server.shutdown()
            server.server_close()

    def stop(self):
        if self.stopping.is_set():
            return
        self.stopping.set()
        self.stop_sharing()
        self.local.shutdown()
        if self.tray:
            self.tray.stop()

    def show(self):
        webbrowser.open(self.url)


class Handler(BaseHTTPRequestHandler):
    server_version = PRODUCT["folder"] + "/" + PRODUCT["version"]
    sys_version = ""
    timeout = 120

    def log_message(self, fmt, *args):
        pass

    def reply(self, status, data=b"", mime="application/json; charset=utf-8", extra=None):
        self.send_response(status)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.safe_headers()
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def safe_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy", "default-src 'self'; img-src 'self' blob: data:; "
                         "style-src 'self' 'unsafe-inline'; script-src 'self'; font-src 'self'; "
                         "connect-src 'self'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'")

    def answer(self, obj=None, extra=None):
        self.reply(200, json.dumps(obj if obj is not None else {"ok": True}, ensure_ascii=False).encode(), extra=extra)

    def length(self, maximum=None):
        try:
            size = int(self.headers.get("Content-Length", ""))
        except ValueError:
            raise Problem("请选择一个有效的文件。", 411)
        if size < 0 or (maximum is not None and size > maximum):
            raise Problem("本次文件过大，请分批添加照片。", 413)
        return size

    def read_json(self):
        try:
            obj = json.loads(self.rfile.read(self.length(CHUNK)))
            if not isinstance(obj, dict):
                raise ValueError
            return obj
        except (ValueError, UnicodeError):
            raise Problem("请求内容无法读取。")

    def multipart(self):
        ctype = self.headers.get("Content-Type", "")
        if not ctype.startswith("multipart/form-data;"):
            raise Problem("上传表单格式不正确。")
        payload = self.rfile.read(self.length(MAX_NEW + 2*CHUNK))
        msg = BytesParser(policy=policy.default).parsebytes(
            ("Content-Type: " + ctype + "\r\nMIME-Version: 1.0\r\n\r\n").encode("ascii") + payload)
        meta, files = None, []
        for part in msg.iter_parts():
            key = part.get_param("name", header="content-disposition")
            data = part.get_payload(decode=True)
            if key == "meta":
                meta = json.loads(data)
            elif key == "photo":
                files.append((part.get_filename() or "photo", data))
        if not isinstance(meta, dict):
            raise Problem("手记内容缺失。")
        return meta, files

    def run_request(self, post):
        try:
            if self.headers.get("Host") != self.server.authority:
                raise Problem("访问地址无效。", 403)
            if post and (self.headers.get("X-Chaoxi") != "1" or
                         self.headers.get("Origin", "http://"+self.server.authority) != "http://"+self.server.authority):
                raise Problem("请从手记界面提交操作。", 403)
            path = unquote(urlsplit(self.path).path)
            if not post and not path.startswith(("/api/", "/photo/")):
                return self.static(path)
            app = self.server.app
            if path == "/api/app-id" and not post:
                return self.answer({"application": PRODUCT["id"]})
            if path == "/api/pair" and post and not self.server.host_access:
                token = app.pair(self.read_json().get("ticket"))
                return self.answer(extra={"Set-Cookie": PRODUCT["cookie"]+"="+token+"; HttpOnly; SameSite=Strict; Path=/"})
            if not self.server.host_access:
                cookie = SimpleCookie()
                cookie.load(self.headers.get("Cookie", ""))
                guest = cookie.get(PRODUCT["cookie"])
                with app.lock:
                    if not guest or guest.value not in app.guests:
                        raise Problem("请使用电脑上生成的邀请链接连接手记。", 401)
            if path.startswith(("/api/share", "/api/backup", "/api/import", "/api/quit", "/api/settings")) and not self.server.host_access:
                raise Problem("请在保存手记的电脑上操作。", 403)
            if post:
                self.write_route(path, app)
            else:
                self.read_route(path, app)
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass
        except Problem as exc:
            self.reply(exc.status, json.dumps({"error": str(exc)}, ensure_ascii=False).encode())
        except (ValueError, UnicodeError, TypeError):
            self.reply(400, json.dumps({"error": "请求格式不正确。"}).encode())
        except (OSError, sqlite3.Error) as exc:
            self.reply(500, json.dumps({"error": "读写失败，请检查磁盘剩余空间并重试。"}).encode())

    def do_POST(self):
        self.run_request(True)

    def do_GET(self):
        self.run_request(False)

    def static(self, path):
        if path == "/product.js":
            script = "const product = Object.freeze(" + json.dumps(PRODUCT, ensure_ascii=False) + ");"
            return self.reply(200, script.encode("utf-8"), "text/javascript; charset=utf-8")
        local = (WEB / (path.lstrip("/") or "index.html")).resolve()
        if not local.is_relative_to(WEB) or not local.is_file():
            raise Problem("没有找到这个页面。", 404)
        types = {".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
                 ".html": "text/html; charset=utf-8", ".woff2": "font/woff2"}
        mime = types.get(local.suffix) or mimetypes.guess_type(str(local))[0] or "application/octet-stream"
        if local == WEB / "index.html":
            page = local.read_text(encoding="utf-8")
            for key in ("id","name","invite"):
                page = page.replace("{{"+key+"}}", escape(PRODUCT[key]))
            return self.reply(200, page.encode("utf-8"), mime)
        self.reply(200, local.read_bytes(), mime)

    def read_route(self, path, app):
        if path == "/api/state":
            data = app.store.state()
            data.update(host=self.server.host_access)
            if self.server.host_access:
                data["folder"] = str(app.store.folder)
            self.answer(data)
        elif path == "/api/version":
            self.answer({"version": app.store.version()})
        elif path == "/api/calendar.ics":
            with app.store.connect() as con:
                data = calendar_bytes(app.store.days_of(con))
            self.reply(200, data, "text/calendar; charset=utf-8",
                       {"Content-Disposition": "attachment; filename*=UTF-8''"+quote(PRODUCT["name"]+"-重要日子.ics")})
        elif path.startswith("/photo/") and len(path.split("/")) == 4:
            _, _, pid, size = path.split("/")
            content, mime, name = app.store.photo(pid, size)
            hdr = {"Content-Disposition": "attachment; filename*=UTF-8''"+quote(name, safe="")} if size=="original" else {}
            self.reply(200, content, mime, hdr)
        elif path == "/api/share":
            self.answer(app.status())
        elif path == "/api/share/qr":
            link = app.status()["link"]
            if not link:
                raise Problem("请重新生成邀请。", 404)
            out = BytesIO()
            qrcode.make(link).save(out, "PNG")
            self.reply(200, out.getvalue(), "image/png")
        elif path == "/api/backup":
            with tempfile.TemporaryFile(dir=app.store.folder) as tmp:
                app.store.backup(tmp)
                size = tmp.tell()
                tmp.seek(0)
                self.send_response(200)
                self.send_header("Content-Type", "application/zip")
                self.send_header("Content-Disposition", "attachment; filename*=UTF-8''"+quote(PRODUCT["name"]+"-"+date.today().isoformat()+".zip"))
                self.send_header("Content-Length", str(size))
                self.safe_headers()
                self.end_headers()
                shutil.copyfileobj(tmp, self.wfile, CHUNK)
        else:
            raise Problem("没有找到这个页面。", 404)

    def write_route(self, path, app):
        if path == "/api/entry":
            ident = app.store.save(*self.multipart())
            return self.answer({"id": ident})
        if path == "/api/favorite":
            app.store.favorite(self.read_json())
        elif path == "/api/delete":
            app.store.delete(self.read_json())
        elif path == "/api/day":
            app.store.save_day(self.read_json())
        elif path == "/api/day/delete":
            app.store.delete_day(self.read_json())
        elif path == "/api/settings":
            app.store.settings(self.read_json())
        elif path == "/api/share/invite":
            return self.answer(app.invite(self.read_json().get("address")))
        elif path == "/api/share/stop":
            app.stop_sharing()
        elif path == "/api/import":
            remaining = self.length()
            with tempfile.TemporaryFile(dir=app.store.folder) as tmp:
                while remaining:
                    chunk = self.rfile.read(min(CHUNK, remaining))
                    if not chunk:
                        raise Problem("备份传输中断。")
                    tmp.write(chunk)
                    remaining -= len(chunk)
                tmp.seek(0)
                return self.answer(app.store.restore(tmp))
        elif path == "/api/quit":
            self.answer()
            threading.Thread(target=app.stop, daemon=True).start()
            return
        else:
            raise Problem("没有找到这个操作。", 404)
        self.answer()


def claim_instance(folder):
    import msvcrt
    folder.mkdir(parents=True, exist_ok=True)
    handle = (folder / "instance.lock").open("a+b")
    handle.seek(0, 2)
    if not handle.tell():
        handle.write(b"0")
        handle.flush()
    handle.seek(0)
    try:
        msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
    except OSError:
        handle.close()
        return None
    return handle


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--data-dir", type=Path, default=Path(os.getenv("LOCALAPPDATA", ".")) / PRODUCT["folder"])
    parser.add_argument("--port", type=int, default=PORT)
    parser.add_argument("--no-open", action="store_true", help="Run without opening a browser or tray icon")
    args = parser.parse_args()
    runtime = args.data_dir / "runtime.json"
    held = claim_instance(args.data_dir)
    if not held:
        for _ in range(20):
            try:
                port = int(json.loads(runtime.read_text())["port"])
                url = f"http://127.0.0.1:{port}/"
                with urllib.request.urlopen(url+"api/app-id", timeout=1) as r:
                    if json.load(r).get("application") == PRODUCT["id"]:
                        if not args.no_open:
                            webbrowser.open(url)
                        return
            except (OSError, ValueError, KeyError):
                pass
            time.sleep(.15)
        raise RuntimeError("已有一个手记窗口正在启动，请稍后再次打开。")
    try:
        app = App(Store(args.data_dir), args.port)
        runtime.write_text(json.dumps({"port": app.local.server_address[1], "pid": os.getpid()}))
        if args.no_open:
            app.local.serve_forever()
        else:
            import pystray
            from PIL import Image
            threading.Thread(target=app.local.serve_forever, daemon=True).start()
            app.tray = pystray.Icon(PRODUCT["id"], Image.open(WEB / "assets/app.png"), PRODUCT["name"],
                                    menu=pystray.Menu(pystray.MenuItem("打开"+PRODUCT["name"], lambda: app.show(), default=True),
                                                     pystray.MenuItem("退出应用", lambda: app.stop())))
            app.show()
            app.tray.run()
        app.local.server_close()
    finally:
        runtime.unlink(missing_ok=True)
        held.close()


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        if "--no-open" in sys.argv:
            raise
        ctypes.windll.user32.MessageBoxW(None, "无法启动"+PRODUCT["name"]+"。\n"+str(exc), PRODUCT["name"], 0x10)
