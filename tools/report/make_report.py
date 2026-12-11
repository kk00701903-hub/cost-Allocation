# -*- coding: utf-8 -*-
"""
월 공동물류 원가배분 결과 보고서 만들기 (2026-12-10)

전 달 보고서(예: 261110_10월_공동물류원가배분결과.xlsx)를 틀로 삼아, 이번 달 종합정보 결과 표로 데이터 시트를 바꾸고
피벗 요약 칸을 다시 계산해 새 파일을 만든다. 요약 시트(운송비·노무비)의 수식은 그대로 둔다.

데이터: 원가배분 앱 「월별 결과 비교」에 넣은 결과 = 저장 폴더의 R.result%40YYYYMM.json
  (종합정보 표 붙여넣기 또는 결과 엑셀 올리기로 채움)

사용
  python make_report.py --template "261110_10월_공동물류원가배분결과.xlsx" --data "storage\\R.result%40202611.json" --month 2026-11 --out "C:\\dev\\cost\\보고서"
기준정보 채우기(2026-12-11): 요약표에 팀 열이 빠지면 총합계가 0 이 안 되므로 만들 때 채운다.
  - 「노무비」: 배분 전·후 금액이 다른데 표에 없는 팀 열(예: 화성운영팀), 「M」 시트에 없는 부서
  - 「운송비」: 배송비·간선비·부서간 조정에 금액이 있는데 표에 없는 팀 열(예: 이천운영팀)
바꾸지 않는 것: 「1. 화성데포노무비(x)」(별도 노무비 배분 파일에서 복사하는 시트) — 전 달 값 그대로이니 직접 바꿀 것.
"""
import argparse
import datetime as dt
import json
import os
import re
import sys

import openpyxl

SHEETS = {  # 결과 표 → 보고서 시트 이름(앞부분이 같으면 됨)
    "dlv": "1. 배송비 배분",
    "trk": "2. 간선비 배분",
    "adj": "3. 간선비 - 부서간 조정",
    "lab0": "1. 노무비 배분전",
    "lab1": "2. 노무비 배분후",
}
ITEM_ORDER = ["월임운송료", "도로비", "유류대", "구간운송료", "급여", "퇴직충당금", "용역비", "도급료", "연월차"]
NUM_COLS = {"금액", "총계"}
DATE_COLS = {"기준월", "년월"}


def num(v):
    if v is None or v == "":
        return 0
    if isinstance(v, (int, float)):
        return v
    t = str(v).replace(",", "").strip()
    try:
        return float(t) if "." in t else int(t)
    except ValueError:
        return 0


def as_date(v):
    m = re.match(r"^(\d{4})-(\d{2})-(\d{2})", str(v or ""))
    return dt.datetime(int(m[1]), int(m[2]), int(m[3])) if m else v


def sheet_of(wb, title):
    for ws in wb.worksheets:
        if ws.title.strip().startswith(title):
            return ws
    raise SystemExit(f"틀 파일에 「{title}」 시트가 없음")


def header_row(ws):
    for r in range(1, 10):
        vals = [str(c.value or "").strip() for c in ws[r]]
        if "세부항목" in vals and ("금액" in vals or "총계" in vals):
            return r, {v: i + 1 for i, v in enumerate(vals) if v}
    raise SystemExit(f"「{ws.title}」 머리글 줄을 못 찾음")


def fill_data(ws, kind, raw):
    hr, cols = header_row(ws)
    # 이전 데이터 지우기 (머리글 아래 전부, 노무비 배분전의 A·B 수식 칸 포함)
    last = ws.max_row
    clear_cols = set(cols.values()) | ({1, 2, 3} if kind == "lab0" else set())
    for r in range(hr + 1, last + 1):
        for c in clear_cols:
            ws.cell(r, c).value = None
    head = raw["head"]
    miss = [h for h in head if h.strip() and h.strip() not in cols]
    r = hr
    for row in raw["rows"]:
        r += 1
        for name, v in zip(head, row):
            name = name.strip()
            if not name or name not in cols:
                continue
            if name in NUM_COLS:
                v = num(v)
            elif name in DATE_COLS:
                v = as_date(v)
            ws.cell(r, cols[name]).value = v
        if kind == "lab0":
            g = cols.get("관리부서")
            j = cols.get("총계")
            if g and j:
                gl, jl = openpyxl.utils.get_column_letter(g), openpyxl.utils.get_column_letter(j)
                ws.cell(r, 1).value = f"=+VLOOKUP({gl}{r},M!A:B,2,FALSE)"
                ws.cell(r, 2).value = f"=+{jl}{r}"
                ws.cell(r, 3).value = 0
    return r - hr, miss


def agg(raw, keys):
    head = [h.strip() for h in raw["head"]]
    ia = head.index("금액") if "금액" in head else head.index("총계")
    ik = [head.index(k) for k in keys]
    out, order = {}, []
    for row in raw["rows"]:
        k = tuple(str(row[i] or "").strip() for i in ik)
        if k not in out:
            out[k] = 0
            order.append(k)
        out[k] += num(row[ia])
    depts = []
    for k in order:
        if k[0] not in depts:
            depts.append(k[0])
    if len(keys) == 2:
        rank = {it: i for i, it in enumerate(ITEM_ORDER)}
        order = sorted(order, key=lambda k: (depts.index(k[0]), rank.get(k[1], 99), k[1]))
    return [(k, out[k]) for k in order]


def dept_totals(raw, dept_col):
    head = [h.strip() for h in raw["head"]]
    ia = head.index("금액") if "금액" in head else head.index("총계")
    idd = head.index(dept_col)
    out = {}
    for row in raw["rows"]:
        d = str(row[idd] or "").strip()
        if d and d != "[합계]":
            out[d] = out.get(d, 0) + num(row[ia])
    return out


def ensure_m(wb, depts):
    """「M」 시트(부서 → 표시 이름) A:B, E:F 에 없는 부서를 넣는다. 없으면 노무비 배분전·PV 의 VLOOKUP 이 #N/A."""
    ws = sheet_of(wb, "M")
    have = {str(ws.cell(r, 1).value or "").strip() for r in range(1, ws.max_row + 1)}
    last = max([r for r in range(1, ws.max_row + 1) if ws.cell(r, 1).value not in (None, "")] or [1])
    added = []
    for d in depts:
        if d in have:
            continue
        last += 1
        for c in (1, 2, 5, 6):
            ws.cell(last, c).value = d
            src = ws.cell(last - 1, c)
            if src.has_style:
                ws.cell(last, c)._style = src._style
        added.append(d)
    return added


def insert_cols_keep(ws, at, k, rows=70):
    """at 열 앞에 k 열을 넣는다. 오른쪽 칸·서식·열 너비가 함께 밀리고, 새 열은 왼쪽 열 서식을 받는다(수식은 호출한 쪽에서 다시 씀)."""
    L = openpyxl.utils.get_column_letter
    widths = {L(i): ws.column_dimensions[L(i)].width for i in range(at, ws.max_column + 1) if L(i) in ws.column_dimensions}
    ws.insert_cols(at, k)
    for col in widths:
        del ws.column_dimensions[col]
    for col, w in widths.items():
        ws.column_dimensions[L(openpyxl.utils.column_index_from_string(col) + k)].width = w
    for i in range(at, at + k):
        if L(at - 1) in ws.column_dimensions:
            ws.column_dimensions[L(i)].width = ws.column_dimensions[L(at - 1)].width
        for r in range(1, rows):
            src = ws.cell(r, at - 1)
            if src.has_style:
                ws.cell(r, i)._style = src._style


def missing_depts(teams, *tables):
    """표(팀 열)에 없는데 금액이 있는 부서 — 금액 큰 순."""
    amt = {}
    for t in tables:
        for d, v in t.items():
            amt[d] = amt.get(d, 0) + abs(v)
    return [d for d in sorted(amt, key=lambda d: -amt[d]) if d not in teams and round(amt[d]) != 0 and d not in ("(비어 있음)",)]


def ensure_transport_cols(wb, dlv, trk, adj):
    r"""「운송비」 표(가. 배송비 6~13행, 나. 간선비 15~21행, 다. 합계 26~32행, 라. 부서간 조정 36~42행)에
    금액이 있는데 빠진 부서 열을 넣고 수식을 다시 쓴다. 오른쪽 R~ 열은 VLOOKUP 키(부서+항목) 칸.
    빠진 부서가 있으면 「가.」 총합계가 배송비 합계보다 작고 「라.」 총합계가 0 이 아니게 됨."""
    ws = sheet_of(wb, "운송비")
    if str(ws["B6"].value or "").strip() != "항목":
        return [], "운송비 시트 모양이 달라 열을 넣지 않음(확인 필요)"
    L = openpyxl.utils.get_column_letter
    teams, c = [], 3
    while str(ws.cell(6, c).value or "").strip() not in ("총합계", ""):
        teams.append(str(ws.cell(6, c).value).strip())
        c += 1
    need = missing_depts(teams, dlv, trk, adj)
    if not need:
        return [], ""
    n0, k = len(teams), len(need)
    had_ratio = {teams[i] for i in range(n0) if isinstance(ws.cell(13, 3 + i).value, str)}
    gap = 3  # 총합계 열과 키 칸 첫 열 사이(전 달: O → R)
    insert_cols_keep(ws, 3 + n0, k)                     # 총합계 앞
    insert_cols_keep(ws, 3 + n0 + k + gap + n0, k)      # 키 칸 끝
    teams += need
    n = len(teams)
    T = 3 + n
    TL = L(T)
    for i, t in enumerate(teams):
        c, h = L(3 + i), L(T + gap + i)  # 팀 열, 키 칸
        ws[f"{c}6"] = t
        for r0, hr, src in ((7, 6, "'PV _배송비,간선비'!$E:$F"), (16, 15, "'PV _배송비,간선비'!$K:$L")):
            for r in range(r0, r0 + 5):
                ws[f"{h}{r}"] = f"=+CONCATENATE({c}${hr},$B{r})"
                ws[f"{c}{r}"] = f'=+IF(ISERROR(VLOOKUP({h}{r},{src},2,FALSE)),"0",(VLOOKUP({h}{r},{src},2,FALSE)))'
        ws[f"{c}12"] = f"=SUM({c}7:{c}11)"
        ws[f"{c}13"] = f"=+{c}12/${TL}$12" if (t in had_ratio or t in need) else None
        ws[f"{c}15"] = f"=+{c}6"
        ws[f"{c}21"] = f"=SUM({c}16:{c}20)"
        ws[f"{c}26"] = f"=+{c}6"
        for r in range(27, 32):
            ws[f"{c}{r}"] = f"=+{c}{r - 20}+{c}{r - 11}"
        ws[f"{c}32"] = f"=+{c}12+{c}21"
        ws[f"{c}36"] = f"=+{c}6"
        ws[f"{h}36"] = f"=+{c}36"
        for r in range(37, 42):
            ws[f"{h}{r}"] = f"=+CONCATENATE({h}$36,$B{r})"
            ws[f"{c}{r}"] = f'=+IF(ISERROR(VLOOKUP({h}{r},\'PV_부서간 조정\'!$D:$E,2,FALSE)),"0",(VLOOKUP({h}{r},\'PV_부서간 조정\'!$D:$E,2,FALSE)))'
        ws[f"{c}42"] = f"=SUM({c}37:{c}41)"
    last = L(T - 1)
    for r in (6, 15, 26, 36):
        ws[f"{TL}{r}"] = "총합계"
    for r in list(range(7, 12)) + list(range(16, 21)) + list(range(37, 42)):
        ws[f"{TL}{r}"] = f"=SUM(C{r}:{last}{r})"
    ws[f"{TL}12"] = f"=SUM({TL}7:{TL}11)"
    ws[f"{TL}13"] = f"=SUM(C13:{last}13)"
    ws[f"{TL}21"] = f"=SUM(C21:{last}21)"
    for r in range(27, 32):
        ws[f"{TL}{r}"] = f"=+{TL}{r - 20}+{TL}{r - 11}"
    ws[f"{TL}32"] = f"=+{TL}12+{TL}21"
    ws[f"{TL}42"] = f"=SUM(C42:{last}42)"
    return need, ""


def ensure_labor_cols(wb, before, after):
    r"""「노무비」 요약표(배분전 C~, 배분후 K~, 조정 C~)에 배분 전·후가 다른데 빠진 팀 열을 넣고 수식을 다시 쓴다.
    틀 모양(2026-10·11월): 7행 팀 이름, 8~12행 항목(10행 용역비), 13행 총합계, 17행 조정 머리글, 18~21행 조정, 22행 총합계."""
    ws = sheet_of(wb, "노무비")
    if str(ws["B7"].value or "").strip() != "항목":
        return [], "노무비 시트 모양이 달라 열을 넣지 않음(확인 필요)"
    L = openpyxl.utils.get_column_letter
    teams, c = [], 3
    while str(ws.cell(7, c).value or "").strip() not in ("총합계", ""):
        teams.append(str(ws.cell(7, c).value).strip())
        c += 1
    missing = [d for d in sorted(set(before) | set(after), key=lambda d: -abs(after.get(d, 0) - before.get(d, 0)))
               if d not in teams and round(after.get(d, 0) - before.get(d, 0)) != 0]
    if not missing:
        return [], ""
    n0 = len(teams)
    # 열 넣기: 배분전 총합계 앞, 배분후 총합계 앞 (오른쪽 칸·서식·열 너비가 함께 밀림)
    k = len(missing)
    insert_cols_keep(ws, 3 + n0, k)   # 배분전 총합계 앞
    teams = teams + missing
    n = len(teams)
    b0, bt = 3, 3 + n                 # 배분전 팀 첫 열, 총합계 열
    a_lab = bt + 2                    # 배분후 「항목」 열
    insert_cols_keep(ws, a_lab + 1 + n0, k)  # 배분후 총합계 앞
    a0, at_ = a_lab + 1, a_lab + 1 + n
    rng = lambda c0, c1: f"{L(c0)}{{r}}:{L(c1)}{{r}}"
    for i, t in enumerate(teams):
        cb, ca = L(b0 + i), L(a0 + i)
        ws[f"{cb}7"] = t
        ws[f"{ca}7"] = f"=+{cb}7"
        ws[f"{cb}10"] = f"=+VLOOKUP({cb}$7,'1. 노무비 배분전'!$A:$B,2,FALSE)"
        ws[f"{ca}10"] = f"=+VLOOKUP({ca}$7,'3. PV'!$D:$E,2,FALSE)"
        ws[f"{cb}13"] = f"=SUM({cb}8:{cb}12)"
        ws[f"{ca}13"] = f"=SUM({ca}8:{ca}12)"
        ws[f"{cb}17"] = f"=+{cb}7"
        for r in range(18, 22):
            ws[f"{cb}{r}"] = f"=+{ca}{r - 10}-{cb}{r - 10}"
        ws[f"{cb}22"] = f"=SUM({cb}18:{cb}21)"
    for r in range(8, 14):
        ws.cell(r, bt).value = f"=SUM({rng(b0, bt - 1).format(r=r)})"
        ws.cell(r, at_).value = f"=SUM({rng(a0, at_ - 1).format(r=r)})"
    for r in range(18, 22):
        ws.cell(r, bt).value = f"=+{L(at_)}{r - 10}-{L(bt)}{r - 10}"
    ws.cell(7, bt).value = ws.cell(7, at_).value = ws.cell(17, bt).value = "총합계"
    ws.cell(22, bt).value = f"=SUM({rng(b0, bt - 1).format(r=22)})"
    # 4·6행 제목(<배분후>, (1. 화성데포외 (배분후))은 insert_cols 로 함께 밀려 제자리에 있음
    return missing, ""


def write_pivot(ws, top, c_dept, c_item, c_val, rows, concat_col=None, val_col=None, min_end=0, total_first=True):
    """피벗 요약 칸 다시 쓰기: total_first 이면 맨 위 ' ' 합계 줄과 (비어 있음) 줄을 둔다(전 달 모양 그대로)."""
    # 지우기
    end = max(top + len(rows) + 4, min_end, ws.max_row)
    for r in range(top, end + 1):
        for c in (c_dept, c_item, c_val):
            if c:
                ws.cell(r, c).value = None
    total = sum(v for _, v in rows)
    r = top
    if total_first:
        ws.cell(r, c_dept).value = " "
        if c_item:
            ws.cell(r, c_item).value = " "
        ws.cell(r, c_val).value = total
        r += 1
        ws.cell(r, c_dept).value = "(비어 있음)"
        if c_item:
            ws.cell(r, c_item).value = "(비어 있음)"
        r += 1
    for k, v in rows:
        ws.cell(r, c_dept).value = k[0]
        if c_item:
            ws.cell(r, c_item).value = k[1]
        ws.cell(r, c_val).value = v
        r += 1
    ws.cell(r, c_dept).value = "총합계"
    ws.cell(r, c_val).value = total
    # 피벗 위치(범위) 끝 줄을 새 줄 수에 맞춤
    for p in getattr(ws, "_pivots", []):
        m = re.match(r"^([A-Z]+)(\d+):([A-Z]+)(\d+)$", p.location.ref)
        if m and openpyxl.utils.column_index_from_string(m[1]) == c_dept:
            p.location.ref = f"{m[1]}{m[2]}:{m[3]}{r}"
    # 수식 칸(CONCATENATE·=+값) 늘리기
    L = openpyxl.utils.get_column_letter
    for rr in range(top, max(r, min_end) + 1):
        if concat_col and c_item:
            ws.cell(rr, concat_col).value = f"=+CONCATENATE({L(c_dept)}{rr},{L(c_item)}{rr})"
        if val_col:
            ws.cell(rr, val_col).value = f"=+{L(c_val)}{rr}"
    return total


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--template", required=True)
    ap.add_argument("--data", required=True, help="R.result@YYYYMM.json (원가배분 앱 저장 폴더)")
    ap.add_argument("--month", required=True, help="2026-11")
    ap.add_argument("--out", default=".")
    ap.add_argument("--date", default=dt.date.today().strftime("%Y-%m-%d"), help="보고 기준일")
    a = ap.parse_args()
    data = json.load(open(a.data, encoding="utf-8"))
    raw = data.get("raw") or {}
    if not raw:
        raise SystemExit("결과 데이터에 원본 표(raw)가 없음 — 앱 「월별 결과 비교」에서 종합정보 표를 붙여넣거나 결과 엑셀을 올릴 것")
    wb = openpyxl.load_workbook(a.template)
    notes = []
    for kind, title in SHEETS.items():
        if kind not in raw:
            notes.append(f"{title}: 데이터 없음 — 전 달 값 그대로 남음(확인 필요)")
            continue
        n, miss = fill_data(sheet_of(wb, title), kind, raw[kind])
        notes.append(f"{title}: {n}행" + (f" (틀에 없는 열 무시: {miss})" if miss else ""))
    pv = sheet_of(wb, "PV _배송비,간선비")
    if "dlv" in raw:
        t = write_pivot(pv, 5, 2, 3, 4, agg(raw["dlv"], ["부서명", "세부항목"]), concat_col=5, val_col=6, min_end=41)
        notes.append(f"PV 배송비 합계 {t:,.0f}")
    if "trk" in raw:
        t = write_pivot(pv, 5, 8, 9, 10, agg(raw["trk"], ["부서명", "세부항목"]), concat_col=11, val_col=12, min_end=41)
        notes.append(f"PV 간선비 합계 {t:,.0f}")
    if "adj" in raw:
        t = write_pivot(sheet_of(wb, "PV_부서간 조정"), 5, 1, 2, 3, agg(raw["adj"], ["부서명", "세부항목"]), concat_col=4, val_col=5, min_end=48, total_first=False)
        notes.append(f"PV 부서간조정 합계 {t:,.0f}")
    if "lab1" in raw:
        ws = sheet_of(wb, "3. PV")
        t = write_pivot(ws, 4, 1, None, 2, agg(raw["lab1"], ["부서명"]), val_col=5, min_end=21)
        for rr in range(4, 22):
            ws.cell(rr, 4).value = f"=+VLOOKUP(A{rr},M!E:F,2,FALSE)"
        notes.append(f"PV 노무비 합계 {t:,.0f}")
    if any(x in raw for x in ("dlv", "trk", "adj")):
        tot = {x: (dept_totals(raw[x], "부서명") if x in raw else {}) for x in ("dlv", "trk", "adj")}
        cols, warn = ensure_transport_cols(wb, tot["dlv"], tot["trk"], tot["adj"])
        if cols:
            notes.append(f"운송비 표에 팀 열 넣음: {', '.join(cols)}")
        if warn:
            notes.append(warn)
        z = round(sum(tot["adj"].values()))
        notes.append(f"운송비 확인: 배송비 {sum(tot['dlv'].values()):,.0f} / 간선비 {sum(tot['trk'].values()):,.0f} / 부서간 조정 총합계 {z:,}"
                     + ("" if z == 0 else " — 표 열은 다 있음. 종합정보 부서간조정 데이터 합계 자체가 0 이 아님(끝수 등) 확인 필요"))
    if "lab0" in raw and "lab1" in raw:
        before, after = dept_totals(raw["lab0"], "관리부서"), dept_totals(raw["lab1"], "부서명")
        added = ensure_m(wb, sorted(set(before) | set(after)))
        if added:
            notes.append(f"M 시트(기준정보)에 부서 넣음: {', '.join(added)}")
        cols, warn = ensure_labor_cols(wb, before, after)
        if cols:
            notes.append(f"노무비 요약표에 팀 열 넣음: {', '.join(cols)}")
        if warn:
            notes.append(warn)
        z = round(sum(after.values()) - sum(before.values()))
        notes.append(f"노무비 조정 총합계 {z:,} (배분전 {sum(before.values()):,.0f} / 배분후 {sum(after.values()):,.0f})"
                     + ("" if z == 0 else " — 표 열은 다 있음. 종합정보 배분 전·후 합계 자체가 다름 확인 필요"))
    # 피벗 칸은 위에서 직접 계산해 넣음(부서명을 줄마다 반복하는 전 달 모양 그대로 — 요약 시트 VLOOKUP 이 이 모양에 맞춰져 있음).
    # 엑셀에서 피벗 [새로 고침]을 누르면 같은 값으로 다시 만들어짐. 열 때 자동 새로 고침은 끔(모양이 바뀌면 VLOOKUP 이 깨질 수 있음).
    for ws in wb.worksheets:
        for p in getattr(ws, "_pivots", []):
            p.cache.refreshOnLoad = False
    d = dt.date.fromisoformat(a.date)
    sheet_of(wb, "운송비")["B3"] = f" - 손익관리시스템 반영 금액 ({d.year}. {d.month}. {d.day} 기준)"
    notes.append("1. 화성데포노무비(x): 별도 노무비 배분 파일에서 복사하는 시트라 바꾸지 않음 — 직접 바꿀 것")
    y, m = map(int, a.month.split("-"))
    os.makedirs(a.out, exist_ok=True)
    out = os.path.join(a.out, f"{d:%y%m%d}_{m}월_공동물류원가배분결과.xlsx")
    wb.save(out)
    print(out)
    for x in notes:
        print(" -", x)


if __name__ == "__main__":
    sys.exit(main())
