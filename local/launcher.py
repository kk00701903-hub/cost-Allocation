r"""
설치형 exe(「공동물류 원가배분.exe」)의 시작점. PyInstaller 로 이 파일을 묶는다(installer/build_exe.py).

  공동물류 원가배분.exe                 → 로컬 서버(server.py)를 켜고 브라우저로 화면을 연다.
                                        이미 켜져 있으면(포트 사용 중) 화면만 연다.
  공동물류 원가배분.exe --tool cs_auto …  → tools\cs_auto\cs_auto.py 실행 (서버가 새 명령 창에서 부름)
  공동물류 원가배분.exe --tool report …   → tools\report\make_report.py 실행 (보고서 만들기)
  공동물류 원가배분.exe --tool selftest   → 묶인 패키지 점검(빌드 확인용)

exe 에는 파이썬과 pywinauto·openpyxl·pillow 가 들어 있어서 PC에 파이썬을 따로 깔 필요가 없다.
도구 스크립트(.py)는 설치 폴더에 그대로 두고 runpy 로 돌리므로, 스크립트만 고쳐도 exe 를 다시 만들 필요가 없다.
"""
import os
import runpy
import socket
import sys
import threading
import time
import webbrowser

FROZEN = getattr(sys, "frozen", False)
HERE = os.path.dirname(sys.executable if FROZEN else os.path.abspath(__file__))
TOOLS = {
    "cs_auto": os.path.join(HERE, "tools", "cs_auto", "cs_auto.py"),
    "report": os.path.join(HERE, "tools", "report", "make_report.py"),
}

if FROZEN:  # PyInstaller 가 도구 스크립트의 라이브러리도 묶도록 여기서 한 번 가져온다
    try:
        import openpyxl  # noqa: F401
        import PIL.Image  # noqa: F401
        if os.name == "nt":
            import pywinauto  # noqa: F401
    except Exception:
        pass


def utf8_pipes():
    """파이프로 읽힐 때(보고서 만들기) 한글이 깨지지 않게 UTF-8 로 낸다."""
    for s in (sys.stdout, sys.stderr):
        try:
            if s and not s.isatty():
                s.reconfigure(encoding="utf-8")
        except Exception:
            pass


def selftest():
    import openpyxl
    import PIL
    print("openpyxl", openpyxl.__version__, "/ pillow", PIL.__version__)
    if os.name == "nt":
        import pywinauto
        from pywinauto import Desktop
        n = len(Desktop(backend="uia").windows())
        print("pywinauto", pywinauto.__version__, "/ UIA 창", n, "개")
    need = dict(TOOLS, app=os.path.join(HERE, "app", "index.html"))
    missing = [k for k, f in need.items() if not os.path.isfile(f)]
    for k, f in need.items():
        print(k, "없음!" if k in missing else "있음", f)
    if missing:
        sys.exit("selftest 실패: " + ", ".join(missing))
    print("selftest ok")


def run_tool(name, args):
    utf8_pipes()
    if name == "selftest":
        return selftest()
    script = TOOLS.get(name)
    if not script or not os.path.isfile(script):
        sys.exit(f"도구가 없습니다: {name} ({script})")
    sys.argv = [script] + args
    sys.path.insert(0, os.path.dirname(script))
    runpy.run_path(script, run_name="__main__")


def port_of(argv):
    for i, a in enumerate(argv):
        if a == "--port" and i + 1 < len(argv):
            return int(argv[i + 1])
        if a.startswith("--port="):
            return int(a.split("=", 1)[1])
    return int(os.environ.get("PORT", "3100"))


def in_use(port):
    with socket.socket() as s:
        s.settimeout(0.5)
        return s.connect_ex(("127.0.0.1", port)) == 0


def main():
    argv = sys.argv[1:]
    if argv[:1] == ["--tool"]:
        if len(argv) < 2:
            sys.exit("사용법: --tool cs_auto|report|selftest [인자…]")
        return run_tool(argv[1], argv[2:])

    no_browser = "--no-browser" in argv
    argv = [a for a in argv if a != "--no-browser"]
    port = port_of(argv)
    url = f"http://localhost:{port}"
    if in_use(port):  # 이미 켜져 있으면 화면만 연다
        print(f"서버가 이미 켜져 있습니다. 화면을 엽니다: {url}")
        if not no_browser:
            webbrowser.open(url)
        time.sleep(2)
        return

    try:
        os.system("title 공동물류 원가배분 (로컬 서버)")
    except Exception:
        pass
    print()
    print(f"  화면: {url}   (팀원은 http://이PC의IP:{port})")
    print("  이 창을 닫으면 서버가 꺼집니다. (작업 표시줄로 내려 두면 됨)")
    print()
    if not no_browser:
        threading.Timer(1.2, lambda: webbrowser.open(url)).start()
    sys.path.insert(0, HERE)
    import server
    sys.argv = [sys.argv[0]] + argv
    server.main()


if __name__ == "__main__":
    main()
