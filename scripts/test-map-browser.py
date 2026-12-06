"""Production preview checks using Python Playwright and a local Chromium."""
import argparse
import json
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
    expect(page.get_by_text("V0.1.0 DEV", exact=True)).to_be_visible()


def screenshot(page, name):
    if args.screenshots:
        page.screenshot(path=args.screenshots / (name + ".png"))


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
    for width, height in [(320, 568), (390, 844), (430, 932), (844, 390), (1280, 800)]:
        page.set_viewport_size({"width": width, "height": height})
        layout(page)
        requests.clear()
        page.reload()
        layout(page)
        assert not any("/flags/" in url for url in requests)
        assert sum(".geojson" in url for url in requests) == 1
        button(page, "확대").click()
        expect(page.locator("output")).to_have_text("1.5×")
        button(page, "전체 보기").click()
        tap(page, -102, 41)
        expect(page.locator(".territory-details h3")).to_contain_text("United States")
        map_box = page.locator(".world-map").bounding_box()
        panel_box = page.locator(".details").bounding_box()
        axis, size = ("y", "height") if width < height else ("x", "width")
        assert panel_box[axis] >= map_box[axis] + map_box[size] - 2
        button(page, "선택 해제").click()
        layout(page)
    screenshot(page, "desktop")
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
            expect(page.locator('[data-highlight="country"]').first).to_have_attribute("stroke", "white")
            expect(page.locator(".flag")).to_have_attribute("src", "/world-rewrite/flags/fp-fr.svg")
        if name == "Russia":
            expect(page.locator(".territory-details")).to_contain_text("단일 국가 미확정")
            screenshot(page, "portrait")
        if name == "Antarctica":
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
    vat = next(c for c in json.loads((Path(__file__).resolve().parents[1] / "src/data/world/countries.json").read_text())
               if c["sourceRef"] == "VAT")
    anchor = page.locator('[data-marker="' + vat["id"] + '"]')
    box=anchor.bounding_box()
    page.touchscreen.tap(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
    expect(page.locator(".details-bar h2")).to_have_text(vat["currentName"])
    start_transform = svg.get_attribute("transform")
    search(page, "사하라 아랍 민주 공화국")
    expect(page.locator(".territory-details")).to_have_count(0)
    expect(page.locator(".details-bar h2")).to_contain_text("사하라")
    expect(svg).to_have_attribute("transform", start_transform)
    expect(page.locator(".flag")).to_have_attribute("src", "/world-rewrite/flags/fp-eh.svg")
    page.wait_for_function("document.querySelector('.flag').naturalWidth > 0")
    page.get_by_role("searchbox").fill("없는국호321")
    expect(page.get_by_text("검색 결과가 없습니다.")).to_be_visible()
    page.get_by_role("searchbox").press("Escape")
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
    print(json.dumps({"chromium":browser.version,"viewports":5,"selection_commit_ms":delays,
                      "healthy_errors":0,"image_failure_fallback":True},ensure_ascii=False))
    browser.close()
