# -*- coding: utf-8 -*-
"""
공동물류 원가배분 — 로컬 패키지 서버 (Node.js 없이 파이썬만으로 실행, 2026-12-10)

  app/        Next.js 정적 빌드(서버 저장 모드) — 화면
  storage/    표마다 JSON 한 개 (Next 서버의 COST_ALLOC_STORAGE 와 같은 모양이라 그대로 옮겨 써도 됨)
  tools/      cs_auto (종합정보 자동 실행)
  업로드/     간선비 업로드 파일 두는 곳

API (Next 서버와 같은 모양)
  GET  /api/kv                → {root, keys}
  GET/PUT/DELETE /api/kv/<key>
  GET/PUT/DELETE/POST /api/ai-settings   (PUT·DELETE 는 이 PC에서만)
  POST /api/chat              → 글자 스트림 (ChatGPT / Claude)
  GET/POST /api/tools/cs-auto → 종합정보 자동 실행 창 열기 (이 PC에서만)

실행: python server.py [--port 3100] [--storage 폴더]
"""
import argparse
import datetime as dt
import json
import mimetypes
import os
import re
import subprocess
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

FROZEN = getattr(sys, "frozen", False)  # 설치형 exe(PyInstaller)로 돌 때
HERE = os.path.dirname(sys.executable if FROZEN else os.path.abspath(__file__))
APP = os.path.join(HERE, "app")
TOOLS = os.path.join(HERE, "tools", "cs_auto")
UPLOAD_DIR = os.path.join(HERE, "업로드")
REPORT_DIR = os.path.join(HERE, "보고서")
TEMPLATE_DIR = os.path.join(REPORT_DIR, "틀")
REPORT_PY = os.path.join(HERE, "tools", "report", "make_report.py")
ROOT = os.path.join(HERE, "storage")
LOCK = threading.Lock()

mimetypes.add_type("application/manifest+json", ".webmanifest")
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")
mimetypes.add_type("image/svg+xml", ".svg")


def tool_cmd(script, name):
    """도구 스크립트 실행 명령. exe 설치판은 파이썬이 없으므로 exe 자신에게 「--tool 이름」으로 맡긴다."""
    return [sys.executable, "--tool", name] if FROZEN else [sys.executable, script]


def enc(key):  # JS encodeURIComponent 과 같게
    return urllib.parse.quote(key, safe="-_.!~*'()")


def kv_file(key):
    return os.path.join(ROOT, enc(key) + ".json")


def kv_keys():
    try:
        return [urllib.parse.unquote(f[:-5]) for f in os.listdir(ROOT) if f.endswith(".json")]
    except FileNotFoundError:
        return []


def kv_write(key, body):
    os.makedirs(ROOT, exist_ok=True)
    f = kv_file(key)
    with LOCK:
        if os.path.exists(f):
            try:
                with open(f, "rb") as a, open(f + ".bak", "wb") as b:
                    b.write(a.read())
            except OSError:
                pass
        tmp = f"{f}.{os.getpid()}.{threading.get_ident()}.tmp"
        with open(tmp, "wb") as t:
            t.write(body)
        os.replace(tmp, f)


# ---------------------------------------------------------------- AI 도우미
AI_FILE = lambda: os.path.join(ROOT, "secret", "ai.json")  # noqa: E731
DEFAULT_MODEL = {"claude": "claude-sonnet-5-5", "openai": "gpt-5-mini"}
NAME = {"claude": "Claude (Anthropic)", "openai": "ChatGPT (OpenAI)"}


def mask(k):
    return "" if not k else ("••••" if len(k) <= 12 else f"{k[:5]}…{k[-4:]}")


def ai_read():
    try:
        with open(AI_FILE(), encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return None


def ai_effective():
    s = ai_read()
    if s and s.get("apiKey"):
        return s, "settings"
    real = lambda k: k if k and "여기에" not in k else ""  # noqa: E731
    oa, an = real(os.environ.get("OPENAI_API_KEY")), real(os.environ.get("ANTHROPIC_API_KEY"))
    want = os.environ.get("AI_PROVIDER") if os.environ.get("AI_PROVIDER") in ("openai", "claude") else ("openai" if oa and not an else "claude")
    key = oa if want == "openai" else an
    if key:
        model = os.environ.get("OPENAI_MODEL" if want == "openai" else "ANTHROPIC_MODEL") or DEFAULT_MODEL[want]
        return {"provider": want, "model": model, "apiKey": key}, "env"
    return None, "none"


def ai_headers(cfg):
    if cfg["provider"] == "openai":
        return {"content-type": "application/json", "authorization": f"Bearer {cfg['apiKey']}"}
    return {"content-type": "application/json", "x-api-key": cfg["apiKey"], "anthropic-version": "2023-06-01"}


OPENAI = lambda: os.environ.get("OPENAI_BASE_URL", "https://api.openai.com/v1")  # noqa: E731
ANTHROPIC = lambda: os.environ.get("ANTHROPIC_BASE_URL", "https://api.anthropic.com/v1/messages")  # noqa: E731


def ai_test(cfg):
    if not cfg.get("apiKey"):
        return {"ok": False, "message": "API 키가 없습니다."}
    url = f"{OPENAI()}/models" if cfg["provider"] == "openai" else re.sub(r"/messages$", "/models?limit=100", ANTHROPIC())
    try:
        with urllib.request.urlopen(urllib.request.Request(url, headers=ai_headers(cfg)), timeout=20) as r:
            ids = [x.get("id") for x in json.load(r).get("data", [])]
    except urllib.error.HTTPError as e:
        if e.code in (401, 403):
            return {"ok": False, "message": f"키가 맞지 않거나 권한이 없습니다 ({e.code})."}
        return {"ok": False, "message": f"연결 실패 {e.code}: {e.read()[:300].decode('utf-8', 'replace')}"}
    except Exception as e:
        return {"ok": False, "message": f"연결 실패: {e}"}
    if ids and cfg["model"] not in ids:
        return {"ok": True, "message": f"키는 맞습니다. 다만 모델 「{cfg['model']}」이 목록에 없습니다. 예: {', '.join(ids[:6])}"}
    return {"ok": True, "message": f"연결 성공 · {NAME[cfg['provider']]} · 모델 {cfg['model']}"}


def knowledge():
    try:
        with open(os.path.join(HERE, "knowledge.txt"), encoding="utf-8") as f:
            return f.read()
    except OSError:
        return ""


# ---------------------------------------------------------------- 종합정보 자동 실행
def upload_default(month):
    ym = month.replace("-", "")
    return os.path.join(UPLOAD_DIR, f"{ym}_간선비업로드.xlsx")


def cs_logs():
    d = os.path.join(TOOLS, "logs")
    try:
        return sorted((f for f in os.listdir(d) if f.endswith(".log")), reverse=True)[:10]
    except FileNotFoundError:
        return []


class H(BaseHTTPRequestHandler):
    server_version = "cost-alloc-local/1"

    def log_message(self, fmt, *args):
        if "/api/" in self.path:
            sys.stdout.write(f"[{dt.datetime.now():%H:%M:%S}] {self.address_string()} {fmt % args}\n")

    # 공통
    def local(self):
        return self.client_address[0] in ("127.0.0.1", "::1", "::ffff:127.0.0.1")

    def body(self):
        n = int(self.headers.get("content-length") or 0)
        return self.rfile.read(n) if n else b""

    def send(self, code, data, ctype="application/json; charset=utf-8", extra=None):
        if not isinstance(data, (bytes, bytearray)):
            data = json.dumps(data, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(data)))
        self.send_header("cache-control", "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(data)

    def route(self, method):
        p = urllib.parse.urlsplit(self.path)
        path = urllib.parse.unquote(p.path)
        q = dict(urllib.parse.parse_qsl(p.query))
        if path == "/api/kv" or path == "/api/kv/":
            return self.send(200, {"root": ROOT, "keys": kv_keys()})
        if path.startswith("/api/kv/"):
            key = urllib.parse.unquote(p.path[len("/api/kv/"):])
            if method == "GET":
                try:
                    with open(kv_file(key), "rb") as f:
                        return self.send(200, f.read())
                except FileNotFoundError:
                    return self.send(200, b"null")
            if method == "PUT":
                kv_write(key, self.body())
                return self.send(200, {"ok": True})
            if method == "DELETE":
                try:
                    os.remove(kv_file(key))
                except FileNotFoundError:
                    pass
                return self.send(200, {"ok": True})
        if path == "/api/ai-settings":
            return self.ai_settings(method)
        if path == "/api/chat" and method == "POST":
            return self.chat()
        if path == "/api/tools/cs-auto":
            return self.cs_auto(method, q)
        if path == "/api/tools/report":
            return self.report(method, q)
        if path.startswith("/api/"):
            return self.send(404, {"error": "없는 API"})
        if method != "GET":
            return self.send(405, {"error": "GET 만 됨"})
        return self.static(path)

    def static(self, path):
        rel = os.path.normpath(path.lstrip("/")).replace("\\", "/")
        if rel.startswith(".."):
            return self.send(403, b"forbidden", "text/plain")
        f = os.path.join(APP, rel)
        if os.path.isdir(f):
            f = os.path.join(f, "index.html")
        if not os.path.isfile(f):
            f = os.path.join(APP, "index.html") if "." not in os.path.basename(rel) else None
            if not f:
                return self.send(404, b"not found", "text/plain")
        ctype = mimetypes.guess_type(f)[0] or "application/octet-stream"
        if ctype.startswith("text/") or ctype.endswith(("javascript", "json")):
            ctype += "; charset=utf-8"
        with open(f, "rb") as fh:
            data = fh.read()
        self.send_response(200)
        self.send_header("content-type", ctype)
        self.send_header("content-length", str(len(data)))
        if f.endswith(("sw.js", ".webmanifest", ".html")):
            self.send_header("cache-control", "no-store")
            if f.endswith("sw.js"):
                self.send_header("service-worker-allowed", "/")
        elif "/_next/static/" in f.replace("\\", "/"):
            self.send_header("cache-control", "public, max-age=31536000, immutable")
        self.end_headers()
        self.wfile.write(data)

    def ai_settings(self, method):
        if method == "GET":
            cfg, src = ai_effective()
            return self.send(200, {"provider": (cfg or {}).get("provider", "openai"), "model": (cfg or {}).get("model", DEFAULT_MODEL["openai"]),
                                   "hasKey": bool(cfg and cfg.get("apiKey")), "keyMasked": mask((cfg or {}).get("apiKey", "")), "source": src})
        b = json.loads(self.body() or b"{}")
        if method in ("PUT", "DELETE") and not self.local():
            return self.send(403, {"error": "AI 키는 서버 PC(localhost)에서만 바꿀 수 있습니다."})
        if method == "PUT":
            if b.get("provider") not in ("claude", "openai"):
                return self.send(400, {"error": "provider 는 claude 또는 openai"})
            old = ai_read() or {}
            key = (b.get("apiKey") or "").strip() or (old.get("apiKey", "") if old.get("provider") == b["provider"] else "")
            if not key:
                return self.send(400, {"error": "API 키를 넣으세요."})
            os.makedirs(os.path.dirname(AI_FILE()), exist_ok=True)
            with open(AI_FILE(), "w", encoding="utf-8") as f:
                json.dump({"provider": b["provider"], "model": (b.get("model") or "").strip() or DEFAULT_MODEL[b["provider"]], "apiKey": key}, f)
            return self.send(200, {"ok": True, "keyMasked": mask(key)})
        if method == "DELETE":
            try:
                os.remove(AI_FILE())
            except FileNotFoundError:
                pass
            return self.send(200, {"ok": True})
        if method == "POST":
            cur, _ = ai_effective()
            prov = b.get("provider") if b.get("provider") in ("claude", "openai") else (cur or {}).get("provider", "openai")
            key = (b.get("apiKey") or "").strip() or ((cur or {}).get("apiKey", "") if (cur or {}).get("provider") == prov else "")
            r = ai_test({"provider": prov, "model": (b.get("model") or "").strip() or DEFAULT_MODEL[prov], "apiKey": key})
            return self.send(200 if r["ok"] else 400, r)
        return self.send(405, {"error": "지원 안 함"})

    def chat(self):
        cfg, _ = ai_effective()
        if not cfg:
            return self.send(500, "AI API 키가 없습니다. 메뉴 「AI 도우미 설정」에서 ChatGPT 또는 Claude 키를 넣으세요. (또는 OPENAI_API_KEY / ANTHROPIC_API_KEY 환경변수)".encode("utf-8"), "text/plain; charset=utf-8")
        b = json.loads(self.body() or b"{}")
        msgs = (b.get("messages") or [])[-20:]
        system = [knowledge(), f"[현재 상태]\n{b.get('context', '')}"]
        mt = int(os.environ.get("AI_MAX_TOKENS", "2000"))
        if cfg["provider"] == "openai":
            url, payload = f"{OPENAI()}/chat/completions", {"model": cfg["model"], "stream": True, "max_completion_tokens": mt,
                                                             "messages": [{"role": "system", "content": "\n\n".join(system)}, *msgs]}
        else:
            url, payload = ANTHROPIC(), {"model": cfg["model"], "max_tokens": mt, "stream": True, "messages": msgs,
                                         "system": [{"type": "text", "text": system[0], "cache_control": {"type": "ephemeral"}}, {"type": "text", "text": system[1]}]}
        self.send_response(200)
        self.send_header("content-type", "text/plain; charset=utf-8")
        self.send_header("cache-control", "no-store")
        self.send_header("x-ai-provider", cfg["provider"])
        self.end_headers()
        out = lambda t: (self.wfile.write(t.encode("utf-8")), self.wfile.flush())  # noqa: E731
        try:
            req = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=ai_headers(cfg), method="POST")
            with urllib.request.urlopen(req, timeout=300) as r:
                for raw in r:
                    line = raw.decode("utf-8", "replace").strip()
                    if not line.startswith("data:"):
                        continue
                    d = line[5:].strip()
                    if not d or d == "[DONE]":
                        continue
                    try:
                        ev = json.loads(d)
                    except ValueError:
                        continue
                    if cfg["provider"] == "openai":
                        t = ((ev.get("choices") or [{}])[0].get("delta") or {}).get("content")
                        if t:
                            out(t)
                    elif ev.get("type") == "content_block_delta" and (ev.get("delta") or {}).get("type") == "text_delta":
                        out(ev["delta"]["text"])
        except urllib.error.HTTPError as e:
            out(f"⚠ {NAME[cfg['provider']]} 오류 {e.code}: {e.read()[:500].decode('utf-8', 'replace')}\n(메뉴 「AI 도우미 설정」에서 키·모델을 확인하세요)")
        except Exception as e:
            out(f"⚠ {e}\n(메뉴 「AI 도우미 설정」에서 키·모델을 확인하세요)")

    def cs_auto(self, method, q):
        if method == "GET":
            month = q.get("month", "")
            return self.send(200, {"ok": True, "local": self.local(), "root": HERE, "uploadDefault": upload_default(month) if month else "", "logs": cs_logs()})
        if method != "POST":
            return self.send(405, {"ok": False, "message": "지원 안 함"})
        if not self.local():
            return self.send(403, {"ok": False, "message": "종합정보 자동 실행은 서버 PC(localhost)에서만 할 수 있습니다."})
        if os.name != "nt":
            return self.send(400, {"ok": False, "message": "Windows PC에서만 됩니다."})
        b = json.loads(self.body() or b"{}")
        month = b.get("month", "")
        if not re.match(r"^\d{4}-\d{2}$", month):
            return self.send(400, {"ok": False, "message": "기준월이 이상합니다."})
        steps = [s for s in b.get("steps", []) if s in ("upload", "delivery", "trunk")]
        if not steps:
            return self.send(400, {"ok": False, "message": "단계를 고르세요."})
        up = (b.get("upload") or upload_default(month)).strip().strip('"')
        if "upload" in steps and not os.path.isfile(up):
            return self.send(400, {"ok": False, "message": f"업로드 파일이 없습니다: {up}"})
        args = tool_cmd(os.path.join(TOOLS, "cs_auto.py"), "cs_auto") + ["--month", month, "--steps", ",".join(steps)]
        if "upload" in steps:
            args += ["--upload", up]
        if b.get("mode") == "check":
            args.append("--check")
        env = dict(os.environ, PYTHONUTF8="1")
        line = "chcp 65001 >nul && " + subprocess.list2cmdline(args)
        subprocess.Popen(f'cmd /k "{line}"', cwd=TOOLS, env=env, creationflags=subprocess.CREATE_NEW_CONSOLE)
        return self.send(200, {"ok": True, "message": f"새 명령 창에서 {'점검' if b.get('mode') == 'check' else '실행'}을 시작했습니다. 그 창을 보세요."})

    def report(self, method, q):
        r"""월 결과 보고서: 보고서\틀 의 전 달 보고서 + 저장 폴더 R.result@YYYYMM.json → 보고서\YYMMDD_M월_공동물류원가배분결과.xlsx"""
        os.makedirs(TEMPLATE_DIR, exist_ok=True)
        tpls = sorted((f for f in os.listdir(TEMPLATE_DIR) if f.lower().endswith(".xlsx") and not f.startswith("~$")),
                      key=lambda f: os.path.getmtime(os.path.join(TEMPLATE_DIR, f)), reverse=True)
        files = sorted((f for f in os.listdir(REPORT_DIR) if f.lower().endswith(".xlsx")), reverse=True)
        if method == "GET" and q.get("file"):
            name = os.path.basename(q["file"])
            f = os.path.join(REPORT_DIR, name)
            if not os.path.isfile(f):
                return self.send(404, {"error": "없음"})
            with open(f, "rb") as fh:
                return self.send(200, fh.read(), "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                                 {"content-disposition": "attachment; filename*=UTF-8''" + urllib.parse.quote(name)})
        if method == "GET":
            return self.send(200, {"ok": True, "templates": tpls, "files": files[:10], "dir": REPORT_DIR})
        if method != "POST":
            return self.send(405, {"ok": False, "message": "지원 안 함"})
        b = json.loads(self.body() or b"{}")
        month = b.get("month", "")
        if not re.match(r"^\d{4}-\d{2}$", month):
            return self.send(400, {"ok": False, "message": "기준월이 이상합니다."})
        if not tpls:
            return self.send(400, {"ok": False, "message": f"틀(전 달 보고서 xlsx)이 없습니다. {TEMPLATE_DIR} 에 넣으세요."})
        data = os.path.join(ROOT, enc(f"R.result@{month.replace('-', '')}") + ".json")
        if not os.path.isfile(data):
            return self.send(400, {"ok": False, "message": f"{month} 결과가 없습니다. 「월별 결과 비교 › 자료 넣기」에서 먼저 넣으세요."})
        r = subprocess.run(tool_cmd(REPORT_PY, "report") + ["--template", os.path.join(TEMPLATE_DIR, tpls[0]), "--data", data, "--month", month, "--out", REPORT_DIR],
                           capture_output=True, text=True, encoding="utf-8", env=dict(os.environ, PYTHONUTF8="1"))
        if r.returncode != 0:
            return self.send(500, {"ok": False, "message": (r.stderr or r.stdout)[-800:]})
        lines = r.stdout.strip().splitlines()
        return self.send(200, {"ok": True, "file": os.path.basename(lines[0]), "notes": lines[1:], "template": tpls[0]})

    def do_GET(self):
        self.route("GET")

    def do_HEAD(self):
        self.route("GET")

    def do_PUT(self):
        self.route("PUT")

    def do_DELETE(self):
        self.route("DELETE")

    def do_POST(self):
        self.route("POST")


def main():
    global ROOT
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=int(os.environ.get("PORT", "3100")))
    ap.add_argument("--host", default=os.environ.get("HOST", "0.0.0.0"))
    ap.add_argument("--storage", default=os.environ.get("COST_ALLOC_STORAGE", ROOT))
    a = ap.parse_args()
    ROOT = os.path.abspath(a.storage)
    os.makedirs(ROOT, exist_ok=True)
    os.makedirs(UPLOAD_DIR, exist_ok=True)
    os.makedirs(TEMPLATE_DIR, exist_ok=True)
    if not os.path.isfile(os.path.join(APP, "index.html")):
        sys.exit(f"화면 파일이 없습니다: {APP}")
    srv = ThreadingHTTPServer((a.host, a.port), H)
    print(f"공동물류 원가배분 로컬 서버: http://localhost:{a.port}  (저장 폴더 {ROOT})")
    print("이 창을 닫으면 서버가 꺼집니다.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
