"""Production preview checks using Python Playwright and a local Chromium."""
import argparse
import json
import re
import time
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

parser = argparse.ArgumentParser()
parser.add_argument("--url", default="http://127.0.0.1:3000/world-rewrite/")
parser.add_argument("--chromium", default="chromium")
parser.add_argument("--screenshots", type=Path)
args = parser.parse_args()
if args.screenshots:
    args.screenshots.mkdir(parents=True, exist_ok=True)


def button(page, name):
    return page.get_by_role("button", name=name, exact=True)


def search(page, query):
    page.get_by_role("searchbox").fill(query)
    page.locator(".search-results button").first.click()


def location(page, lon, lat):
    return page.locator(".camera-layer").evaluate("""(g, p) => {
      const point = new DOMPoint(500 + p[0]*984/360, 250-p[1]*492/180).matrixTransform(g.getScreenCTM());
      return [point.x, point.y];
    }""", [lon, lat])


def touch(client, kind, *points):
    client.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [
        {"x": x, "y": y, "id": i} for i, (x, y) in points]})


def tap(page, lon, lat):
    page.touchscreen.tap(*location(page, lon, lat))


def layout(page):
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
    expect(page.locator("[data-unit]")).to_have_count(265)
    expect(page.get_by_role("heading", name="WORLD : REWRITE")).to_be_visible()
    expect(page.get_by_text("V0.2.0 DEV", exact=True)).to_be_visible()
    assert page.locator(".time-controls button").evaluate_all("""buttons => buttons.every(b => {
      const r = b.getBoundingClientRect();
      return r.width >= 44 && r.height >= 44 && r.left >= 0 && r.right <= innerWidth &&
             r.top >= 0 && r.bottom <= innerHeight;
    })""")


def screenshot(page, name):
    if args.screenshots:
        page.screenshot(path=args.screenshots / (name + ".png"))


countries = json.loads((Path(__file__).resolve().parents[1] / "src/data/world/countries.json").read_text())
country_ids = {c["sourceRef"]: c["id"] for c in countries}


def check_stats(page, ref):
    panel = page.locator(".country-stats")
    expect(panel).to_have_attribute("data-country", country_ids[ref])
    expect(panel).to_contain_text("국가 전체 능력치")
    expect(panel).to_contain_text("게임용 추정")
    expect(panel.locator("dd")).to_have_count(5)
    expect(panel.locator("dd").nth(3)).to_have_text("70 / 100")
    expect(panel.locator("dd").nth(4)).to_have_text("0 / 100")
    assert panel.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    return panel.locator("dd").all_text_contents()[:3]


def check_ai(page, ref):
    panel = page.locator(".country-ai")
    expect(panel).to_have_attribute("data-country", country_ids[ref])
    expect(panel.locator(".note")).to_contain_text("능력치나 영토를 바꾸거나 전쟁을 일으키지 않습니다")
    assert panel.evaluate("e => e.scrollWidth <= e.clientWidth + 1")
    return panel


def check_initial_ai(page, width):
    ai = check_ai(page, "USA")
    expect(ai.locator(":scope > dl dd")).to_have_text([
        "평가 가능 · 아직 평가하지 않음", "목표 없음", "활성 의도 없음", "7일 후"])
    expect(ai.locator("details dl")).to_be_hidden()
    ai.evaluate("e => e.scrollIntoView({block:'start'})")
    if width in (390, 844):
        screenshot(page, f"ai-before-{width}")
    ai.locator("summary").click()
    expect(ai.locator("details dd")).to_have_text(["60 / 100", "68 / 100", "25 / 100"])
    ai.locator("details dl").evaluate("e => e.scrollIntoView({block:'center'})")
    expect(ai.locator("details dd").last).to_be_in_viewport()
    if width in (390, 844):
        screenshot(page, f"ai-profile-{width}")


def check_first_week(page, ai, camera, transform):
    # At 1×, check the rendered day before and after the very first decision.
    page.wait_for_function("document.querySelector('.clock time').textContent === '2026-12-12'", timeout=14000)
    expect(ai.locator(":scope > dl dd")).to_have_text([
        "평가 가능 · 아직 평가하지 않음", "목표 없음", "활성 의도 없음", "1일 후"])
    page.wait_for_function("document.querySelector('.clock time').textContent === '2026-12-13'")
    button(page, "일시정지").click()
    expect(ai.locator(":scope > dl dd")).to_have_text(["평가 가능", "확장", "확장 가능성 탐색", "7일 후"])
    expect(ai.locator("details dl")).to_be_visible()
    expect(ai.locator("details dd")).to_have_text(["60 / 100", "68 / 100", "25 / 100"])
    expect(camera).to_have_attribute("transform", transform)
    expect(page.locator(".territory-details h3")).to_contain_text("United States")
    ai.evaluate("e => e.scrollIntoView({block:'start'})")
    screenshot(page, "ai-week-portrait")
    page.set_viewport_size({"width": 844, "height": 390})
    layout(page)
    ai.evaluate("e => e.scrollIntoView({block:'start'})")
    expect(ai.locator("details dd")).to_have_text(["60 / 100", "68 / 100", "25 / 100"])
    screenshot(page, "ai-week-landscape")
    page.set_viewport_size({"width": 390, "height": 844})
    layout(page)
    expect(page.locator(".clock time")).to_have_text("2026-12-13")
    expect(ai.locator(":scope > dl dd")).to_have_text(["평가 가능", "확장", "확장 가능성 탐색", "7일 후"])
    print("Day 6 → 7 AI, paused rotation, profile and camera OK", flush=True)


def check_month(page, speed):
    # Retain the same selected country, territory, camera and scroller across a real monthly tick.
    tap(page, -102, 41)
    before = check_stats(page, "USA")
    ai = check_ai(page, "USA")
    ai.locator("summary").click()
    button(page, "확대").click()
    expect(page.locator("output")).to_have_text("1.5×")
    camera = page.locator(".camera-layer")
    transform = camera.get_attribute("transform")
    scroller = page.locator(".details-scroll").element_handle()
    offset = scroller.evaluate("e => e.scrollTop = 35")
    button(page, f"{speed}×").click()
    button(page, "재생").click()
    if speed == 1:
        check_first_week(page, ai, camera, transform)
        scroller.evaluate("e => e.scrollTop = 35")
        button(page, "재생").click()
    expect(page.locator(".clock time")).to_have_text(re.compile("2027-01-"), timeout=26000 / speed + 8000)
    button(page, "일시정지").click()
    after = check_stats(page, "USA")
    expect(ai.locator(":scope > dl dd").first).to_have_text("평가 가능")
    expect(ai.locator("details dd")).to_have_text(["60 / 100", "68 / 100", "25 / 100"])
    if speed == 30:
        expect(ai).to_contain_text("최근 선택")
        expect(ai).to_contain_text(re.compile(r"[0-9]+점 · [0-9]+틱"))
    else:
        expect(ai).not_to_contain_text("최근 선택")
    assert "미확정" not in before and all(a != b for a, b in zip(after, before)), (before, after)
    expect(page.locator(".country-stats")).to_contain_text("2024년 추정")
    expect(page.locator(".country-stats")).to_contain_text("World Bank WDI")
    assert scroller.evaluate("e => e === document.querySelector('.details-scroll') && e.scrollTop") == offset
    expect(camera).to_have_attribute("transform", transform)
    expect(page.locator(".territory-details h3")).to_contain_text("United States")
    expect(page.locator('[data-highlight="territory"]')).to_have_count(1)
    paused_ai = ai.inner_text()
    page.wait_for_timeout(220)
    assert ai.inner_text() == paused_ai
    assert check_stats(page, "USA") == after
    if speed == 10:
        scroller.evaluate("e => e.scrollTop = 82")
        screenshot(page, "stats-month")
    print(f"{speed}× monthly update, pause, selection, scroll and camera OK", flush=True)
    button(page, "전체 보기").click()
    button(page, "선택 해제").click()


def check_retry(browser):
    world = json.loads((Path(__file__).resolve().parents[1] / "src/data/map/world.geojson").read_text())
    features = world["features"]
    replacement = features[1:] + [dict(features[0], id="ne-777",
                                         properties=dict(features[0]["properties"], NE_ID=777))]
    issues = [
        ("network", lambda route: route.abort()),
        ("404", lambda route: route.fulfill(status=404)),
        ("JSON", lambda route: route.fulfill(body="{")),
        ("missing", lambda route: route.fulfill(json=dict(world, features=features[1:]))),
        ("substituted", lambda route: route.fulfill(json=dict(world, features=replacement))),
    ]
    for issue, reject in issues:
        page = browser.new_page()
        requests, diagnostics = [], []
        page.on("console", lambda msg: diagnostics.append(msg.text) if msg.type == "error" else None)
        def route_map(route):
            requests.append(route.request.url)
            if len(requests) <= 2:
                reject(route)
            else:
                route.continue_()
        page.route("**/*.geojson", route_map)
        page.goto(args.url + "?diagnostics=1")
        retry = button(page, "다시 시도")
        for _ in range(2):
            expect(page.get_by_text("지도 로딩에 실패했습니다.")).to_be_visible()
            expect(page.locator(".world-map")).to_have_count(0)
            retry.evaluate("button => { button.click(); button.click(); }")
        layout(page)
        assert len(requests) == 3, (issue, requests)
        if issue in ("missing", "substituted"):
            assert any(features[0]["id"] in msg for msg in diagnostics)
        if issue == "substituted":
            assert any("Unexpected: ne-777" in msg for msg in diagnostics)
        page.locator(".diagnostics summary").click()
        result = page.get_by_role("textbox", name="진단 결과")
        expect(result).to_have_value(re.compile("최근 재시도 #2 fetch"))
        page.close()
    return len(issues)


def check_ai_report(report):
    latest = re.search(r"주간 AI · (\d+)틱 평가 202개국 / 제외 0개국", report)
    assert latest and int(latest[1]) >= 238 and int(latest[1]) % 7 == 0, report
    counts = {}
    for label in ("목표", "활성 의도", "신규 선택", "기존 의도 유지"):
        line = next(row for row in report.splitlines() if row.startswith(label))
        counts[label] = [int(n) for n in re.findall(r"\d+", line)]
    retained, waiting = counts["기존 의도 유지"]
    choices = counts["신규 선택"]
    assert sum(counts["목표"]) == sum(choices) + retained + waiting == 202, counts
    assert sum(counts["활성 의도"]) == sum(choices[1:]) + retained, counts
    draws = re.search(r"복수 후보 추첨 (\d+)회 / 전역 난수 소비 (\d+)회", report)
    assert draws and int(draws[1]) > 0 and draws[1] == draws[2], report
    for label in ("AI 처리", "주간 전체 틱", "월별 성장 동시 틱"):
        assert re.search(label + r" 중앙값 [0-9.]+ ms / P95 [0-9.]+ ms / 최대 [0-9.]+ ms / [1-9]\d*회", report)


def screenshot_report(page, result, prefix, name):
    if not args.screenshots:
        return
    # Measure the wrapped lines above the requested section without changing the live report.
    result.evaluate("""(field, prefix) => {
        const copy = field.cloneNode();
        copy.style.cssText = 'position:absolute;visibility:hidden;height:0;width:' + field.offsetWidth + 'px';
        field.after(copy);
        copy.value = field.value.slice(0, field.value.indexOf(prefix));
        field.scrollTop = copy.scrollHeight - parseFloat(getComputedStyle(copy).lineHeight) - 12;
        copy.remove();
        field.scrollIntoView({block:'nearest'});
    }""", prefix)
    screenshot(page, name)


def check_diagnostics(browser):
    context = browser.new_context(viewport={"width": 390, "height": 844}, has_touch=True,
                                  permissions=["clipboard-read", "clipboard-write"])
    page = context.new_page()
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("requestfailed", lambda request: errors.append(request.url))
    page.on("response", lambda response: errors.append(response.url) if response.status >= 400 else None)
    page.goto(args.url + "?diagnostics=1")
    layout(page)
    summary = page.locator(".diagnostics summary")
    summary.click()
    result = page.get_by_role("textbox", name="진단 결과")
    expect(result).to_have_value(re.compile(r"첫 프레임 [0-9.]+ ms"))
    expect(result).to_have_value(re.compile("최초 로딩 fetch"))
    expect(result).to_have_value(re.compile("지도 조작 미측정"))
    button(page, "30×").click()
    expect(button(page, "30×")).to_have_attribute("aria-pressed", "true")
    button(page, "재생").click()
    measured_areas = [page.locator(selector) for selector in (".diagnostics", ".world-map")]
    initial_bounds = [area.bounding_box() for area in measured_areas]
    button(page, "측정 시작").click()
    expect(summary).to_contain_text("측정 중")
    expect(result).to_be_hidden()
    assert [area.bounding_box() for area in measured_areas] == initial_bounds
    summary.click()
    button(page, "확대").click()
    client = context.new_cdp_session(page)
    zoom = page.locator(".camera-layer")
    start_transform = zoom.get_attribute("transform")
    box = page.locator(".world-map").bounding_box()
    x = box["x"] + box["width"] / 2
    y = box["y"] + box["height"] / 2

    for _ in range(6):
        touch(client, "touchStart", (1, (x-40, y)), (2, (x+40, y)))
        for delta in range(1, 26):
            touch(client, "touchMove", (1, (x-40-delta, y)), (2, (x+40+delta, y)))
        for delta in range(25, 0, -1):
            touch(client, "touchMove", (1, (x-40-delta, y)), (2, (x+40+delta, y)))
        touch(client, "touchEnd", (1, (x-41, y)))
        for offset in range(4, 26, 3):
            touch(client, "touchMove", (2, (x+41+offset, y+offset)))
        touch(client, "touchEnd")
        # An idle gap between segments must not become a long frame.
        time.sleep(.16)
    expect(zoom).not_to_have_attribute("transform", start_transform)
    button(page, "전체 보기").click()
    for _ in range(10):
        tap(page, -102, 41)
        expect(page.locator(".territory-details h3")).to_contain_text("United States")
        button(page, "선택 해제").click()
        search(page, "대한민국")
        expect(page.locator(".details-bar h2")).to_have_text("대한민국")
        button(page, "선택 해제").click()
    # 2027-08-01 is tick 238, the first simultaneous monthly growth and weekly AI tick.
    page.wait_for_function("document.querySelector('.clock time').textContent >= '2027-08-01'", timeout=15000)
    summary.click()
    button(page, "측정 종료").click()
    expect(summary).to_contain_text("측정 종료")
    assert [area.bounding_box() for area in measured_areas] == initial_bounds
    expect(result).to_have_value(re.compile(r"지도 조작 [0-9.]+ FPS"))
    expect(result).to_have_value(re.compile(r"선택 반응 중앙값 .* / 20개"))
    expect(result).to_have_value(re.compile(r"시간 진행 30× / 실제 [0-9.]+초 / [1-9][0-9]*틱 / [0-9.]+일/초 · 달성률"))
    expect(button(page, "일시정지")).to_be_visible()
    button(page, "일시정지").click()
    report = result.input_value()
    check_ai_report(report)
    button(page, "결과 복사").click()
    expect(page.get_by_text("복사했습니다.", exact=True)).to_be_visible()
    copied = page.evaluate("navigator.clipboard.readText()")
    assert copied == result.input_value()
    check_ai_report(copied)
    screenshot(page, "diagnostics")
    screenshot_report(page, result, "주간 AI", "diagnostics-ai")
    screenshot_report(page, result, "AI 처리", "diagnostics-ai-timing")
    page.set_viewport_size({"width": 844, "height": 390})
    layout(page)
    screenshot(page, "diagnostics-landscape")
    page.evaluate("""Object.defineProperty(navigator, 'clipboard', { configurable: true,
      value: { writeText: () => Promise.reject(new Error('Clipboard unavailable')) } })""")
    button(page, "결과 복사").click()
    expect(page.get_by_text("자동 복사에 실패했습니다.", exact=False)).to_be_visible()
    expect(result).to_be_focused()
    assert result.evaluate("e => e.selectionEnd > e.selectionStart")
    button(page, "초기화").click()
    expect(result).to_have_value(re.compile("선택 반응 미측정"))
    expect(result).to_have_value(re.compile("최초 로딩 fetch"))
    expect(result).not_to_have_value(re.compile("주간 AI"))
    page.reload()
    layout(page)
    expect(summary).to_contain_text("측정 대기")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(100)
    check_month(page, 30)
    assert not errors, errors
    context.close()
    return report


with sync_playwright() as pw:
    import shutil
    browser = pw.chromium.launch(executable_path=shutil.which(args.chromium), args=["--no-sandbox", "--disable-dev-shm-usage"])
    page = browser.new_page(viewport={"width": 390, "height": 844}, has_touch=True)
    errors, failures, requests = [], [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("console", lambda msg: errors.append(msg.text) if msg.type == "error" else None)
    page.on("requestfailed", lambda req: failures.append(req.url))
    page.on("response", lambda response: failures.append(response.url) if response.status >= 400 else None)
    page.on("request", lambda req: requests.append(req.url))
    page.goto(args.url)
    page.locator(".world-map").wait_for()
    expect(page.locator(".diagnostics")).to_have_count(0)
    expect(button(page, "30×")).to_have_count(0)
    expect(page.locator(".clock time")).to_have_text("2026-12-06")
    expect(button(page, "1×")).to_have_attribute("aria-pressed", "true")
    button(page, "5×").click()
    expect(button(page, "재생")).to_be_visible()
    button(page, "재생").click()
    expect(page.locator(".clock time")).not_to_have_text("2026-12-06")
    button(page, "일시정지").click()
    paused = page.locator(".clock time").inner_text()
    page.wait_for_timeout(300)
    expect(page.locator(".clock time")).to_have_text(paused)
    expect(page.get_by_role("link", name="국기 출처 및 라이선스")).to_have_attribute(
        "href", "https://github.com/sdy-HARUNIM/world-rewrite/blob/main/src/data/flags/SOURCE.md")
    for width, height in [(320, 568), (390, 844), (430, 932), (844, 390), (1280, 800)]:
        page.set_viewport_size({"width": width, "height": height})
        layout(page)
        requests.clear()
        page.reload()
        layout(page)
        expect(page.locator(".clock time")).to_have_text("2026-12-06")
        expect(button(page, "재생")).to_be_visible()
        expect(button(page, "1×")).to_have_attribute("aria-pressed", "true")
        assert not any("/flags/" in url for url in requests)
        assert sum(".geojson" in url for url in requests) == 1
        button(page, "확대").click()
        expect(page.locator("output")).to_have_text("1.5×")
        button(page, "전체 보기").click()
        tap(page, -102, 41)
        expect(page.locator(".territory-details h3")).to_contain_text("United States")
        check_stats(page, "USA")
        if width in (390, 844):
            screenshot(page, "stats-" + str(width))
        check_initial_ai(page, width)
        map_box = page.locator(".world-map").bounding_box()
        panel_box = page.locator(".details").bounding_box()
        axis, size = ("y", "height") if width < height else ("x", "width")
        assert panel_box[axis] >= map_box[axis] + map_box[size] - 2
        button(page, "선택 해제").click()
        layout(page)
    screenshot(page, "desktop")
    page.set_viewport_size({"width": 390, "height": 844})
    page.wait_for_timeout(100)
    for speed in (1, 5, 10):
        requests.clear()
        page.reload()
        layout(page)
        check_month(page, speed)
    button(page, "10×").click()
    button(page, "재생").click()
    land = page.locator(".map-land path").first.element_handle()
    page.set_viewport_size({"width": 390, "height": 844})
    client = page.context.new_cdp_session(page)
    page.evaluate("""() => {
      window.delays=[];let start=null;
      document.querySelector('.world-map').addEventListener('pointerup',()=>start=performance.now(),true);
      new MutationObserver(()=>{if(start!==null) {window.delays.push(performance.now()-start);start=null}})
        .observe(document.querySelector('.highlights'),{subtree:true,childList:true,attributes:true});
    }""")
    for lon, lat, name in [(-102, 41, "United States"), (-53.2, 4, "French Guiana"),
                           (86, 58, "Russia"), (0, -85, "Antarctica")]:
        tap(page, lon, lat)
        expect(page.locator(".territory-details h3")).to_contain_text(name)
        expect(page.locator('[data-highlight="territory"]')).to_have_attribute("stroke", "#ffd66e")
        if name == "French Guiana":
            check_stats(page, "FRA")
            check_ai(page, "FRA")
            expect(page.locator('[data-highlight="country"]').first).to_have_attribute("stroke", "white")
            expect(page.locator(".flag")).to_have_attribute("src", "/world-rewrite/flags/fp-fr.svg")
        if name == "Russia":
            check_stats(page, "RUS")
            expect(page.locator(".territory-details")).to_contain_text("단일 국가 미확정")
            screenshot(page, "portrait")
        if name == "Antarctica":
            expect(page.locator(".country-stats")).to_have_count(0)
            expect(page.locator(".country-ai")).to_have_count(0)
            expect(page.locator(".country-overview")).to_have_count(0)
        button(page, "닫기").click()
    delays = page.evaluate("window.delays.slice()")
    expect(page.locator('[data-highlight="territory"]')).to_have_count(1)
    button(page, "선택 정보 열기").click()
    button(page, "접기").click()
    expect(page.locator(".details-scroll")).to_have_count(0)
    button(page, "펼치기").click()
    page.set_viewport_size({"width": 844, "height": 390})
    expect(page.locator(".details-bar h2")).to_have_text("Antarctica")
    expect(button(page, "일시정지")).to_be_visible()
    rect = page.locator(".world-map").bounding_box()
    assert page.locator(".details").bounding_box()["x"] >= rect["x"] + rect["width"] - 2
    page.locator(".details-scroll").evaluate("e=>e.scrollTop=e.scrollHeight")
    assert page.locator(".details-scroll").evaluate("e=>e.scrollTop") > 0
    screenshot(page, "landscape")
    button(page, "닫기").click()
    button(page, "확대").click()
    page.wait_for_function("document.querySelector('output').textContent==='1.5×'")
    svg = page.locator(".camera-layer")
    x, y = location(page, -30, 5)
    original = svg.get_attribute("transform")
    page.mouse.move(x,y); page.mouse.down(); page.mouse.move(x+45,y+10,steps=5); page.mouse.up()
    expect(svg).not_to_have_attribute("transform", original)
    expect(button(page, "선택 정보 열기")).to_be_visible()
    page.mouse.move(x,y); page.mouse.wheel(0,-220)
    expect(page.locator("output")).not_to_have_text("1.5×")
    button(page, "축소").click()
    button(page, "전체 보기").click()
    expect(page.locator("output")).to_have_text("1×")
    expect(button(page, "선택 정보 열기")).to_be_visible()
    page.set_viewport_size({"width":390,"height":844})
    page.wait_for_timeout(100)
    x,y = location(page,-30,5)
    touch(client, "touchStart", (1,(x-32,y)))
    touch(client, "touchMove", (1,(x+12,y)))
    touch(client, "touchMove", (1,(x-32,y)))
    touch(client, "touchEnd")
    expect(button(page, "선택 정보 열기")).to_be_visible()
    touch(client, "touchStart", (1,(x-28,y)), (2,(x+28,y)))
    touch(client, "touchMove", (1,(x-54,y)), (2,(x+54,y)))
    expect(page.locator("output")).not_to_have_text("1×")
    touch(client, "touchEnd", (1,(x-54,y)))
    before = svg.get_attribute("transform")
    touch(client, "touchMove", (2,(x+34,y)))
    expect(svg).not_to_have_attribute("transform", before)
    touch(client, "touchEnd")
    expect(button(page, "선택 정보 열기")).to_be_visible()
    touch(client, "touchStart", (1,(x,y))); touch(client, "touchCancel")
    expect(button(page, "선택 정보 열기")).to_be_visible()
    # Release capture mid-stream while over water. Neither the release nor
    # the following real pointerup may clear the previous land selection.
    page.evaluate("""() => document.querySelector('.world-map').addEventListener(
      'gotpointercapture',event => event.currentTarget.releasePointerCapture(event.pointerId),{once:true})""")
    touch(client, "touchStart", (1,(x,y)))
    touch(client, "touchMove", (1,(x+2,y)))
    touch(client, "touchMove", (1,(x+4,y)))
    touch(client, "touchEnd")
    expect(button(page, "선택 정보 열기")).to_be_visible()
    button(page, "전체 보기").click()
    tap(page,-30,5)
    expect(page.locator(".highlights path")).to_have_count(0)
    vat = next(c for c in countries if c["sourceRef"] == "VAT")
    anchor = page.locator('[data-marker="' + vat["id"] + '"]')
    box=anchor.bounding_box()
    page.touchscreen.tap(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
    expect(page.locator(".details-bar h2")).to_have_text(vat["currentName"])
    assert check_stats(page, "VAT")[1:] == ["미확정", "미확정"]
    expect(check_ai(page, "VAT").locator(":scope > dl dd").nth(1)).to_have_text("생존")
    expect(page.locator(".country-stats")).to_contain_text("2024년 중위 전망")
    start_transform = svg.get_attribute("transform")
    search(page, "사하라 아랍 민주 공화국")
    assert check_stats(page, "SADR")[0] == "미확정"
    missing_ai = check_ai(page, "SADR")
    expect(missing_ai.locator(":scope > dl dd").nth(1)).to_have_text("생존")
    expect(missing_ai.locator(":scope > dl dd").nth(2)).to_have_text(re.compile("^(안정화|활성 의도 없음 · 현상 유지)$"))
    missing_ai.evaluate("e => e.scrollIntoView({block:'start'})")
    screenshot(page, "ai-missing-stats")
    expect(page.locator(".territory-details")).to_have_count(0)
    expect(page.locator(".details-bar h2")).to_contain_text("사하라")
    expect(svg).to_have_attribute("transform", start_transform)
    expect(page.locator(".flag")).to_have_attribute("src", "/world-rewrite/flags/fp-eh.svg")
    page.wait_for_function("document.querySelector('.flag').naturalWidth > 0")
    page.get_by_role("searchbox").fill("없는국호321")
    expect(page.get_by_text("검색 결과가 없습니다.")).to_be_visible()
    date = page.locator(".clock time").inner_text()
    expect(page.locator(".clock time")).not_to_have_text(date)
    expect(page.get_by_role("searchbox")).to_have_value("없는국호321")
    expect(page.get_by_text("검색 결과가 없습니다.")).to_be_visible()
    expect(page.locator(".details-bar h2")).to_contain_text("사하라")
    expect(svg).to_have_attribute("transform", start_transform)
    assert land.evaluate("path => path === document.querySelector('.map-land path')")
    assert sum(".geojson" in url for url in requests) == 1
    page.get_by_role("searchbox").press("Escape")
    page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide', {persisted:true}))")
    expect(button(page, "재생")).to_be_visible()
    paused = page.locator(".clock time").inner_text()
    page.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow', {persisted:true}))")
    page.wait_for_timeout(200)
    expect(page.locator(".clock time")).to_have_text(paused)
    button(page,"선택 해제").click()
    expect(page.locator(".details")).to_have_count(0)
    # In a separate QA step, decode every asset through the production subpath.
    catalog = json.loads((Path(__file__).resolve().parents[1] / "src/data/flags/defaults.json").read_text())
    page.evaluate("""async ids => {
      for(let i=0;i<ids.length;i+=12) await Promise.all(ids.slice(i,i+12).map(async id => {
        const image=new Image();image.src=new URL('flags/'+id+'.svg',document.baseURI);
        await image.decode();if(!image.naturalWidth || !image.naturalHeight) throw Error(id);
      }));
    }""", list(catalog.values()) + ["unavailable"])
    assert not failures and not errors, (failures, errors)
    # Deliberately fail image requests, separately from healthy-network checks.
    page.route("**/flags/fp-kr.svg", lambda route: route.abort())
    search(page,"대한민국")
    expect(page.locator(".flag")).to_have_attribute("src", "/world-rewrite/flags/unavailable.svg")
    page.wait_for_function("document.querySelector('.flag').naturalWidth > 0")
    # Use a fresh context so the successful fallback above cannot be served from image memory.
    page = browser.new_page()
    page.goto(args.url)
    page.locator(".world-map").wait_for()
    page.route("**/flags/unavailable.svg", lambda route: route.abort())
    page.route("**/flags/fp-jp.svg", lambda route: route.abort())
    search(page,"일본")
    expect(page.get_by_text("국기 없음",exact=True)).to_be_visible()
    search(page, "대한민국")
    expect(page.locator(".flag")).to_have_attribute("src", "/world-rewrite/flags/fp-kr.svg")
    page.wait_for_function("document.querySelector('.flag').naturalWidth > 0")
    page.close()
    retry_cases = check_retry(browser)
    report = check_diagnostics(browser)
    if args.screenshots:
        (args.screenshots / "diagnostics.txt").write_text(report, encoding="utf-8")
    print(report)
    print(json.dumps({"retry_cases":retry_cases,"chromium":browser.version,"viewports":5,"selection_commit_ms":delays,
                      "healthy_errors":0,"image_failure_fallback":True},ensure_ascii=False))
    browser.close()
