# -*- coding: utf-8 -*-
"""
종합정보(CS) 공동물류 원가배분 월 마감 자동 실행 (2026-12-10)

순서 (사용자 요청)
  1. 간선비 배분 조회 › 간선비업로드 탭 › [Excel Upload] 로 간선비 업로드 파일 올리기 (저장 버튼이 켜지면 저장)
  2. 배송비 배분 조회 › [배송비 생성] → [손익반영]
  3. 간선비 배분 조회 › [화주별 생성] → [부서별 생성] → [손익반영]

주의: 운영 데이터가 바뀌는 버튼을 누른다. 기본은 버튼마다 콘솔에서 「y」를 받아야 누른다(--yes 로 생략).
      --check 는 화면을 열고 버튼을 찾기만 하고 아무것도 누르지 않는다. 처음엔 꼭 --check 로 돌려 볼 것.

사용
  python cs_auto.py --month 2026-11 --upload "C:\\dev\\cost\\간선비_202611\\202611_간선비업로드.xlsx" --check
  python cs_auto.py --month 2026-11 --upload "...xlsx"                 (버튼마다 확인)
  python cs_auto.py --month 2026-11 --upload "...xlsx" --yes           (확인 없이 끝까지)
  python cs_auto.py --steps trunk --month 2026-11                      (3번만)
  python cs_auto.py --inspect                                          (지금 화면의 컨트롤 목록을 logs 에 저장 — 버튼을 못 찾을 때)
필요: pip install -r requirements.txt  (pywinauto, openpyxl, pillow)
"""
import argparse
import datetime as dt
import os
import re
import sys
import time

LOG_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "logs")
os.makedirs(LOG_DIR, exist_ok=True)
RUN = dt.datetime.now().strftime("%Y%m%d_%H%M%S")
LOG = open(os.path.join(LOG_DIR, f"cs_auto_{RUN}.log"), "a", encoding="utf-8")


def say(msg):
    line = f"[{dt.datetime.now():%H:%M:%S}] {msg}"
    print(line, flush=True)
    LOG.write(line + "\n")
    LOG.flush()


class Stop(Exception):
    pass


# ---------------------------------------------------------------- 업로드 파일 점검
def check_upload_file(path, month):
    """샘플 양식(실적년월·부서·비용구분·이고구분·금액 5열)인지, 실적년월이 맞는지, 부서마다 권역간+권역내 = 0 인지"""
    import openpyxl
    if not os.path.isfile(path):
        raise Stop(f"업로드 파일이 없음: {path}")
    ws = openpyxl.load_workbook(path, read_only=True, data_only=True).worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    head = [str(x or "").strip() for x in rows[0]]
    need = ["실적년월", "부서", "비용구분", "이고구분", "월임용차료", "도로비", "유류대", "추가변동수당", "구간용차료"]
    if head[: len(need)] != need:
        raise Stop(f"업로드 파일 열이 샘플 양식과 다름: {head}")
    ym = int(month.replace("-", ""))
    net, n = {}, 0
    for r in rows[1:]:
        if r[0] is None:
            continue
        n += 1
        if int(r[0]) != ym:
            raise Stop(f"실적년월 {r[0]} 이 기준월 {ym} 과 다름")
        net[r[1]] = net.get(r[1], 0) + sum(int(x or 0) for x in r[4:9])
    bad = {k: v for k, v in net.items() if v != 0}
    if bad:
        raise Stop(f"부서별 권역간+권역내 합이 0이 아님: {bad}")
    say(f"업로드 파일 확인: {n}행, 부서 {sorted(net)} (쌍 합계 0)")


# ---------------------------------------------------------------- CS 창 다루기
class CS:
    def __init__(self, ask=True, check=False):
        from pywinauto import Application, Desktop
        self.Desktop = Desktop
        self.ask, self.check = ask, check
        try:
            self.app = Application(backend="uia").connect(title_re=r"^\(신\)종합정보", timeout=10)
        except Exception as e:
            raise Stop(f"종합정보 창을 못 찾음(먼저 로그인해 두세요): {e}")
        self.win = self.app.window(title_re=r"^\(신\)종합정보")
        self.win.set_focus()
        self.pid = self.win.process_id()

    # 화면 열기: 왼쪽 「정보시스템 메뉴」 트리에서 메뉴 이름을 더블클릭
    def open(self, menu, code):
        if code in self.win.window_text():
            say(f"화면 이미 열림: {menu} [{code}]")
            return
        item = self.win.child_window(title=menu, control_type="TreeItem")
        if not item.exists(timeout=3):
            raise Stop(f"메뉴 트리에서 「{menu}」를 못 찾음 — 트리에서 손익 관리 › 공동물류 원가배분 을 펼쳐 두세요")
        item.click_input(double=True)
        for _ in range(60):
            if code in self.win.window_text():
                say(f"화면 열림: {menu} [{code}]")
                time.sleep(1.5)
                return
            time.sleep(0.5)
        raise Stop(f"「{menu}」 화면이 열리지 않음 (창 제목: {self.win.window_text()})")

    def tab(self, name):
        t = self.win.child_window(title=name, control_type="TabItem")
        if t.exists(timeout=3):
            t.click_input()
            time.sleep(0.8)
            say(f"탭: {name}")
        else:
            say(f"(탭 「{name}」을 컨트롤로 못 찾음 — 이미 선택돼 있으면 괜찮음)")

    def month_texts(self):
        out = []
        for c in self.win.descendants(control_type="ComboBox"):
            try:
                v = c.window_text() or c.legacy_properties().get("Value", "")
            except Exception:
                v = ""
            if re.match(r"^\d{4}-\d{2}", v or ""):
                out.append((c, v))
        return out

    def ensure_month(self, month, daily=False):
        """기준월 칸이 원하는 달인지 확인하고, 다르면 바꾼다(간선비: 2026-11, 배송비: 2026-11-01 ~ 2026-11-30)"""
        y, m = map(int, month.split("-"))
        last = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)).day
        want = [f"{month}-01", f"{month}-{last:02d}"] if daily else [month, month]
        cur = self.month_texts()
        if len(cur) < 2:
            say(f"(기준월 칸을 못 읽음 — 화면에서 {want[0]} ~ {want[1]} 인지 직접 확인하세요)")
            if self.ask and input("기준월이 맞으면 y: ").strip().lower() != "y":
                raise Stop("기준월 확인 안 됨")
            return
        for (c, v), w in zip(cur[:2], want):
            if v[: len(w)] != w:
                say(f"기준월 {v} → {w}")
                c.click_input()
                c.type_keys("^a" + w + "{ENTER}", with_spaces=True)
                time.sleep(0.5)
        got = [v for _, v in self.month_texts()[:2]]
        if [g[: len(w)] for g, w in zip(got, want)] != want:
            raise Stop(f"기준월을 맞추지 못함: {got} (원하는 값 {want})")
        say(f"기준월 확인: {got[0]} ~ {got[1]}")

    def status(self):
        for t in self.win.descendants(control_type="Text"):
            s = t.window_text()
            if s.startswith("[20"):
                return s
        return ""

    def button(self, label):
        rx = r"^\s*" + r"\s*".join(map(re.escape, label.replace(" ", ""))) + r"\s*$"
        b = self.win.child_window(title_re=rx, control_type="Button")
        if not b.exists(timeout=3):
            raise Stop(f"버튼 「{label}」을 못 찾음 — --inspect 로 컨트롤 목록을 저장해 보내 주세요")
        return b

    def dialogs(self):
        """같은 프로그램이 띄운 작은 창(확인 메시지·파일 선택)"""
        out = []
        for w in self.Desktop(backend="uia").windows(process=self.pid):
            if w.handle != self.win.handle and w.is_visible():
                out.append(w)
        for w in self.win.children(control_type="Window"):
            out.append(w)
        return out

    def handle_dialogs(self, upload_path=None, wait=600):
        """누른 뒤 뜨는 창을 끝날 때까지 처리. 파일 선택 창이면 경로 넣기, 질문이면 예/확인."""
        t0, quiet = time.time(), 0
        while time.time() - t0 < wait:
            ds = self.dialogs()
            if not ds:
                quiet += 1
                if quiet >= 6:      # 3초 동안 새 창이 없으면 끝
                    return
                time.sleep(0.5)
                continue
            quiet = 0
            d = ds[0]
            title = d.window_text()
            texts = " / ".join(x.window_text() for x in d.descendants(control_type="Text") if x.window_text())[:300]
            fname = d.child_window(title_re=r"^파일 이름.*", control_type="Edit") if upload_path else None
            if upload_path and fname is not None and fname.exists(timeout=0.5):
                say(f"파일 선택 창 → {upload_path}")
                fname.set_edit_text(upload_path)
                time.sleep(0.3)
                d.child_window(title_re=r"^열기.*", control_type="Button").click_input()
                upload_path = None
                time.sleep(1.5)
                continue
            btns = [b for b in d.descendants(control_type="Button") if b.window_text()]
            names = [b.window_text() for b in btns]
            say(f"메시지 창 「{title}」: {texts}  버튼: {names}")
            yes = next((b for b in btns if re.match(r"^(예|확인|OK|Yes)", b.window_text())), None)
            if yes is None:
                raise Stop("알 수 없는 창 — 화면에서 직접 처리한 뒤 다시 실행하세요")
            if any(k in texts for k in ("오류", "실패", "Error", "error", "Exception")):
                yes.click_input()
                raise Stop(f"오류 메시지: {texts}")
            if self.ask and len(btns) > 1 and input(f"  「{yes.window_text()}」를 누를까요? (y/n): ").strip().lower() != "y":
                no = next((b for b in btns if re.match(r"^(아니|취소|No|Cancel)", b.window_text())), None)
                if no:
                    no.click_input()
                raise Stop("사용자가 멈춤")
            yes.click_input()
            time.sleep(1)
        raise Stop(f"{wait}초 안에 끝나지 않음")

    def press(self, label, upload_path=None):
        b = self.button(label)
        if self.check:
            say(f"[점검] 버튼 「{label}」 있음 (enabled={b.is_enabled()}) — 누르지 않음")
            return
        if not b.is_enabled():
            raise Stop(f"버튼 「{label}」이 꺼져 있음")
        if self.ask and input(f"▶ 「{label}」을 누를까요? 운영 데이터가 바뀝니다 (y/n): ").strip().lower() != "y":
            raise Stop("사용자가 멈춤")
        before = self.status()
        say(f"누름: {label}")
        b.click_input()
        time.sleep(1)
        self.handle_dialogs(upload_path=upload_path)
        for _ in range(1200):               # 상태줄 글이 바뀔 때까지 (최대 10분)
            s = self.status()
            if s and s != before:
                break
            time.sleep(0.5)
        say(f"상태줄: {self.status()}")
        self.shot(label)

    def save_if_enabled(self):
        b = self.win.child_window(title="저장", control_type="Button")
        if b.exists(timeout=2) and b.is_enabled():
            self.press("저장")
        else:
            say("저장 버튼이 꺼져 있음 — 올리기만으로 저장된 것으로 봄")

    def shot(self, name):
        try:
            p = os.path.join(LOG_DIR, f"{RUN}_{re.sub(r'[^0-9A-Za-z가-힣]+', '_', name)}.png")
            self.win.capture_as_image().save(p)
        except Exception as e:
            say(f"(화면 저장 못 함: {e})")

    def inspect(self):
        p = os.path.join(LOG_DIR, f"controls_{RUN}.txt")
        with open(p, "w", encoding="utf-8") as f:
            sys_stdout, sys.stdout = sys.stdout, f
            try:
                self.win.print_control_identifiers(depth=None)
            finally:
                sys.stdout = sys_stdout
        say(f"컨트롤 목록 저장: {p}")


# ---------------------------------------------------------------- 단계
def step_upload(cs, month, path):
    say("=== 1. 간선비 업로드 ===")
    check_upload_file(path, month)
    cs.open("간선비 배분 조회", "JTPF040100")
    cs.ensure_month(month)
    cs.tab("간선비업로드")
    cs.press("Excel Upload", upload_path=os.path.abspath(path))
    if not cs.check:
        cs.save_if_enabled()


def step_delivery(cs, month):
    say("=== 2. 배송비 생성 · 손익반영 ===")
    cs.open("배송비 배분 조회", "JTPF040090")
    cs.ensure_month(month, daily=True)
    cs.press("배송비 생성")
    cs.press("손익반영")


def step_trunk(cs, month):
    say("=== 3. 간선비 화주별 · 부서별 생성 · 손익반영 ===")
    cs.open("간선비 배분 조회", "JTPF040100")
    cs.ensure_month(month)
    cs.press("화주별 생성")
    cs.press("부서별 생성")
    cs.press("손익반영")


def main():
    ap = argparse.ArgumentParser(description="종합정보 공동물류 원가배분 간선비·배송비 마감 자동 실행")
    ap.add_argument("--month", help="기준월 예: 2026-11")
    ap.add_argument("--upload", help="간선비 업로드 파일(샘플 양식 xlsx)")
    ap.add_argument("--steps", default="upload,delivery,trunk", help="upload,delivery,trunk 중 고르기 (쉼표)")
    ap.add_argument("--yes", action="store_true", help="버튼마다 묻지 않음")
    ap.add_argument("--check", action="store_true", help="화면 열고 버튼 찾기만, 누르지 않음")
    ap.add_argument("--inspect", action="store_true", help="지금 화면 컨트롤 목록 저장")
    a = ap.parse_args()
    try:
        cs = CS(ask=not a.yes, check=a.check)
        if a.inspect:
            cs.inspect()
            return 0
        if not a.month or not re.match(r"^\d{4}-\d{2}$", a.month):
            raise Stop("--month 2026-11 처럼 기준월을 넣으세요")
        steps = [s.strip() for s in a.steps.split(",") if s.strip()]
        say(f"시작: 기준월 {a.month}, 단계 {steps}, {'점검만' if a.check else ('확인 없이' if a.yes else '버튼마다 확인')}")
        if "upload" in steps:
            if not a.upload:
                raise Stop("--upload 파일을 넣으세요")
            step_upload(cs, a.month, a.upload)
        if "delivery" in steps:
            step_delivery(cs, a.month)
        if "trunk" in steps:
            step_trunk(cs, a.month)
        say("끝 — logs 폴더의 화면 그림으로 결과를 확인하세요")
        return 0
    except Stop as e:
        say(f"멈춤: {e}")
        return 1
    except Exception as e:  # 예상 못 한 오류도 기록
        say(f"오류: {type(e).__name__}: {e}")
        return 2


if __name__ == "__main__":
    sys.exit(main())
