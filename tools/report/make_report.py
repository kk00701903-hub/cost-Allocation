# -*- coding: utf-8 -*-
"""
월 공동물류 원가배분 결과 보고서 만들기 (2026-12-10)

전 달 보고서(예: 261110_10월_공동물류원가배분결과.xlsx)를 틀로 삼아, 이번 달 종합정보 결과 표로 데이터 시트를 바꾸고
피벗 요약 칸을 다시 계산해 새 파일을 만든다. 요약 시트(운송비·노무비)의 수식은 그대로 둔다.

데이터: 원가배분 앱 「월별 결과 비교」에 넣은 결과 = 저장 폴더의 R.result%40YYYYMM.json
  (종합정보 표 붙여넣기 또는 결과 엑셀 올리기로 채움)

사용
  python make_report.py --template "261110_10월_공동물류원가배분결과.xlsx" --data "storage\\R.result%40202611.json" --month 2026-11 --out "C:\\dev\\cost\\보고서"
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
