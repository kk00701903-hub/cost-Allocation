r"""
설치형 exe 만들기 (Windows 에서 실행).

  npm run build:local          → dist-local\원가배분_로컬  (화면·도구)
  python installer\build_exe.py → dist-exe\공동물류원가배분_설치_<버전>.exe

하는 일
  1) local\launcher.py + server.py 를 PyInstaller 로 묶음(파이썬·pywinauto·openpyxl·pillow 포함) → CostAlloc.exe
  2) 화면(app)·도구(tools)·knowledge.txt 와 합쳐 dist-exe\stage 에 모음, --tool selftest 로 점검
  3) Inno Setup(ISCC) 으로 설치 파일을 만듦 (관리자 권한 필요 없음, 사용자 폴더에 설치)

필요: pip install pyinstaller -r tools\cs_auto\requirements.txt, Inno Setup 6 (ISCC.exe)
"""
import datetime as dt
import glob
import json
import os
import shutil
import subprocess
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
PKG = os.path.join(ROOT, "dist-local", "원가배분_로컬")
OUT = os.path.join(ROOT, "dist-exe")
STAGE = os.path.join(OUT, "stage")
WORK = os.path.join(OUT, "build")
SKIP = {"server.py", "launcher.py", "README.md", "__pycache__", "storage"}  # exe 에 들어가거나 따로 만드는 것


def run(cmd, **kw):
    print(">", " ".join(cmd), flush=True)
    subprocess.run(cmd, check=True, **kw)


def find_iscc():
    for c in [shutil.which("iscc"), shutil.which("ISCC"),
              os.path.expandvars(r"%ProgramFiles(x86)%\Inno Setup 6\ISCC.exe"),
              os.path.expandvars(r"%ProgramFiles%\Inno Setup 6\ISCC.exe"),
              os.path.expandvars(r"%LOCALAPPDATA%\Programs\Inno Setup 6\ISCC.exe")]:
        if c and os.path.isfile(c):
            return c
    sys.exit("Inno Setup 6(ISCC.exe)을 찾지 못했습니다. https://jrsoftware.org 에서 설치하세요.")


def main():
    if not os.path.isfile(os.path.join(PKG, "app", "index.html")):
        sys.exit(f"먼저 npm run build:local 을 하세요. ({PKG} 없음)")
    ver = json.load(open(os.path.join(ROOT, "package.json"), encoding="utf-8"))["version"]
    build = os.environ.get("GITHUB_RUN_NUMBER") or dt.datetime.now().strftime("%m%d%H%M")
    shutil.rmtree(OUT, ignore_errors=True)
    os.makedirs(WORK)

    # 아이콘
    from PIL import Image
    ico = os.path.join(WORK, "app.ico")
    Image.open(os.path.join(ROOT, "public", "icons", "icon-512.png")).save(ico, sizes=[(16, 16), (24, 24), (32, 32), (48, 48), (64, 64), (128, 128), (256, 256)])

    # 1) PyInstaller
    run([sys.executable, "-m", "PyInstaller", "--noconfirm", "--clean", "--onedir", "--console",
         "--name", "CostAlloc", "--icon", ico,
         "--distpath", os.path.join(WORK, "dist"), "--workpath", os.path.join(WORK, "pyi"), "--specpath", WORK,
         "--paths", os.path.join(ROOT, "local"), "--hidden-import", "server",
         "--collect-submodules", "pywinauto", "--collect-submodules", "comtypes", "--collect-submodules", "openpyxl",
         "--hidden-import", "win32api", "--hidden-import", "win32gui", "--hidden-import", "win32con",
         os.path.join(ROOT, "local", "launcher.py")])

    # 2) 모으기
    shutil.copytree(os.path.join(WORK, "dist", "CostAlloc"), STAGE)
    for f in os.listdir(PKG):
        if f in SKIP or f.lower().endswith(".bat"):
            continue
        s, d = os.path.join(PKG, f), os.path.join(STAGE, f)
        (shutil.copytree if os.path.isdir(s) else shutil.copy2)(s, d)
    for b in glob.glob(os.path.join(STAGE, "tools", "**", "*.bat"), recursive=True):  # 파이썬을 찾는 bat 은 설치판에서 안 씀
        os.remove(b)
    shutil.copy2(os.path.join(ROOT, "installer", "사용법.txt"), os.path.join(STAGE, "사용법.txt"))
    shutil.copy2(ico, os.path.join(STAGE, "app.ico"))
    with open(os.path.join(STAGE, "VERSION.txt"), "a", encoding="utf-8") as fh:
        fh.write(f"exe {ver}.{build}\r\n")

    r = subprocess.run([os.path.join(STAGE, "CostAlloc.exe"), "--tool", "selftest"], capture_output=True, text=True, encoding="utf-8", errors="replace")
    print(r.stdout, r.stderr)
    if r.returncode != 0 or "selftest ok" not in r.stdout:
        sys.exit("selftest 실패")

    # 3) 설치 파일
    run([find_iscc(), f"/DSrc={STAGE}", f"/DVer={ver}.{build}", f"/DOutDir={OUT}", os.path.join(ROOT, "installer", "cost-alloc.iss")])
    print("만듦:", *glob.glob(os.path.join(OUT, "*.exe")))


if __name__ == "__main__":
    main()
