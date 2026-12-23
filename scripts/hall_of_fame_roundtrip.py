"""Hall of Fame and High scores round trip against a mock Supabase (enforces the real table's constraints)."""
import json, sys, re
from playwright.sync_api import sync_playwright

URL = "http://localhost:5043/?tier=very-low"
DB = [
    {"username": "ACE", "score": 9000, "level_reached": "Circuit 2 · FROST CIRCUIT · 1st", "played_at": "2026-01-01T10:00:00Z"},
    {"username": "<b>bold</b>x", "score": 4000, "level_reached": "Daily · <i>X</i> · 2nd", "played_at": "2026-01-02T10:00:00Z"},
    {"username": "<img src=x onerr", "score": 100, "level_reached": None, "played_at": "2026-01-03T10:00:00Z"},
]
calls, posts = [], []
mode = {"post_fail": False, "get_fail": False}
problems = []
def check(ok, what):
    print(("ok   " if ok else "FAIL ") + what, flush=True)
    if not ok: problems.append(what)

CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS"}
def handler(route):
    req = route.request
    if req.method == "OPTIONS":
        return route.fulfill(status=204, headers=CORS)
    h = req.headers
    calls.append((req.method, req.url, h))
    if h.get("apikey") != "sb_publishable_mocktest" or h.get("authorization"):
        return route.fulfill(status=401, headers=CORS, body="bad key")
    if (h.get("accept-profile") or h.get("content-profile")) != "drift_racer":
        return route.fulfill(status=406, headers=CORS, body="schema must be one of")
    if req.method == "GET":
        if mode["get_fail"]: return route.fulfill(status=500, headers=CORS, body="boom")
        rows = sorted(DB, key=lambda r: (-r["score"], r["played_at"]))[:10]
        return route.fulfill(status=200, headers={**CORS, "content-type": "application/json"}, body=json.dumps(rows))
    body = json.loads(req.post_data)
    posts.append(body)
    if mode["post_fail"]: return route.fulfill(status=406, headers=CORS, body="nope")
    u = body.get("username", "")
    if not (1 <= len(u) <= 16 and u == u.strip(" ") and isinstance(body.get("score"), int) and body["score"] >= 0 and (body.get("level_reached") is None or len(body["level_reached"]) <= 64) and set(body) <= {"username", "score", "level_reached"}):
        return route.fulfill(status=400, headers=CORS, body="check constraint")
    DB.append({**body, "played_at": f"2026-02-{10 + len(DB):02d}T10:00:00Z"})
    return route.fulfill(status=201, headers=CORS)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/opt/pw-browsers/chromium-1243/chrome-linux64/chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"])
    ctx = b.new_context(viewport={"width": 480, "height": 360}, reduced_motion="reduce")
    ctx.route("https://mock.supabase.co/**", handler)
    page = ctx.new_page(); page.set_default_timeout(240000)
    page.on("pageerror", lambda e: (problems.append("page error " + str(e)[:150]), print("page error", str(e)[:150], flush=True)))
    def boot():
        page.goto(URL); page.wait_for_selector("#boot.ready")
        page.add_style_tag(content="body::after,.ls-scan{display:none!important}")
    def menu(label): page.locator(f'.menu-btn:has-text("{label}")').first.click()
    def sheet_text(): return page.inner_text("#sheet")
    def close_sheet(): page.keyboard.press("Escape"); page.wait_for_selector("#sheet:not(.open)", state="attached")
    def finish_race():
        page.evaluate("window.__startRun(0)"); page.wait_for_function("window.__race && window.__race.status==='grid'")
        page.evaluate("const r=window.__race; r.countdown=0; r.player.progress=299.5; r.player.speed=110; r.throttle=1; for(const x of r.rivals) x.progress=200;")
        page.wait_for_selector("#pause.open"); page.wait_for_selector("#sheet.open #hs-name")
    def to_menu():
        if page.locator("#sheet.open").count(): close_sheet()
        page.locator("#pause nav button:has-text('Main menu')").click(); page.wait_for_selector("#boot.ready")

    boot()
    # 1. The Hall of Fame shows the online usernames, escaped.
    menu("Hall of fame"); page.wait_for_selector("#sheet .scores li")
    t = sheet_text()
    check(all(n in t for n in ["ACE", "<b>bold</b>x", "<img src=x onerr"]) and "9,000" in t, "the Hall of Fame lists online usernames and scores")
    check(page.locator("#sheet b, #sheet img, #sheet i").count() == page.locator("#sheet .scores li b").count(), "hostile usernames are shown as text, never as markup")
    check(page.evaluate("window.__xss") is None, "no script ran from a username")
    g = [c for c in calls if c[0] == "GET"][0]
    check("order=score.desc,played_at.asc" in g[1] and g[2].get("accept-profile") == "drift_racer", "the board is requested best-first from the drift_racer schema")
    close_sheet()

    # 2. Finish a race: name prompt, local + online save, display.
    finish_race()
    check(page.input_value("#hs-name") == "", "the name prompt starts empty for a new player")
    check("Hall of Fame" in page.inner_text("#sheet") and "High scores" in page.inner_text("#sheet"), "the prompt says it makes the High scores and the Hall of Fame")
    prompt = page.inner_text("#sheet")
    check(re.search(r"race \d\d:\d\d\.\d{3}", prompt, re.I) is not None and re.search(r"best lap \d\d:\d\d\.\d{3}", prompt, re.I) is not None, "the dialog shows the race time and best lap being saved")
    check("personal best" in prompt.lower(), "the dialog says when it is a personal best")
    page.fill("#hs-name", "Sir Lancelot du Lac")
    typed = page.input_value("#hs-name")
    check(len(typed) <= 16, f"the field limits the name to 16 characters ({typed!r})")
    page.keyboard.press("Enter")
    page.wait_for_function("document.querySelector('#sheet h2')?.textContent.toLowerCase().includes('hall of fame')")
    page.wait_for_selector("#sheet .scores li.mine")
    check(len(posts) == 1 and posts[0]["username"] == "Sir Lancelot du", "the online row has the trimmed 16-character name")
    check(isinstance(posts[0]["score"], int) and re.fullmatch(r"1st · \d\d:\d\d\.\d{3} · Circuit 1 · NEON CAUSEWAY", posts[0]["level_reached"] or "") is not None, "the online row has a whole score, the place, the race time and the circuit: " + str(posts[0]["level_reached"]))
    check(re.search(r"\d\d:\d\d\.\d{3}", page.inner_text("#sheet .scores li.mine")) is not None, "the Hall of Fame row shows the race time")
    check("Sir Lancelot du" in page.inner_text("#sheet .scores li.mine"), "the Hall of Fame shows and highlights the player's own name")
    saved = page.evaluate("JSON.parse(localStorage.getItem('dr-save'))")
    check(saved["name"] == "Sir Lancelot du" and saved["scores"][0]["username"] == "Sir Lancelot du", "the name and the High score row are in local storage")
    close_sheet()
    to_menu()
    menu("High scores"); page.wait_for_selector("#sheet .scores li")
    check("Sir Lancelot du" in sheet_text() and "Personal bests" in sheet_text(), "the High scores sheet shows the local name and the personal bests")
    check(re.search(r"1st · \d\d:\d\d\.\d{3} · Circuit 1", sheet_text()) is not None, "the local High scores row shows place, race time and circuit")
    best = page.evaluate("JSON.parse(localStorage.getItem('dr-save')).bests")
    check(len(best) == 1 and list(best.values())[0]["time"] > 0 and list(best.values())[0]["lap"] > 0, "the personal best race time and lap are in local storage")
    close_sheet()

    # 3. A reload keeps everything; the name is pre-filled next time.
    boot()
    menu("High scores"); page.wait_for_selector("#sheet .scores li")
    check("Sir Lancelot du" in sheet_text(), "the local High scores survive a reload")
    close_sheet()
    finish_race()
    check(page.input_value("#hs-name") == "Sir Lancelot du", "the last name used is pre-filled")
    page.fill("#hs-name", "Ace"); page.keyboard.press("Enter")
    page.wait_for_selector("#sheet .scores li.mine")
    check(posts[-1]["username"] == "Ace" and page.evaluate("JSON.parse(localStorage.getItem('dr-save')).name") == "Ace", "a new name is posted and remembered")
    close_sheet(); to_menu()

    # 4. The online board refuses the post: the score is still kept locally, and the player is told.
    mode["post_fail"] = True
    finish_race()
    page.fill("#hs-name", "Offline Ollie"); page.keyboard.press("Enter")
    page.wait_for_function("document.querySelector('#sheet')?.textContent.includes('not posted')")
    check("Offline Ollie" in sheet_text() and "couldn't be reached" in sheet_text(), "a refused post says so and shows the score on this device")
    check(any(r["username"] == "Offline Ollie" for r in page.evaluate("JSON.parse(localStorage.getItem('dr-save')).scores")), "the refused score is kept in local storage")
    close_sheet(); to_menu()
    mode["post_fail"] = False

    # 5. Skip keeps the row locally under the last name used.
    finish_race()
    before = len(page.evaluate("JSON.parse(localStorage.getItem('dr-save')).scores"))
    page.keyboard.press("Escape"); page.wait_for_selector("#sheet:not(.open)", state="attached")
    after = page.evaluate("JSON.parse(localStorage.getItem('dr-save')).scores")
    check(len(after) == before + 1 and after[-1]["username"] and any(r["username"] == "Offline Ollie" for r in after), "Skip still keeps the score on this device under the last name used")
    to_menu()

    # 5b. A time trial can be signed too: its time goes in the same tables.
    page.evaluate("window.__startRun(0, { trial: true })"); page.wait_for_function("window.__race && window.__race.status==='grid'")
    page.evaluate("const r=window.__race; r.countdown=0; r.player.progress=299.5; r.player.speed=110; r.throttle=1;")
    page.wait_for_selector("#pause.open"); page.wait_for_selector("#sheet.open #hs-name")
    page.fill("#hs-name", "Timo"); page.keyboard.press("Enter"); page.wait_for_selector("#sheet .scores li.mine")
    check(re.fullmatch(r"1st · \d\d:\d\d\.\d{3} · Time trial · NEON CAUSEWAY", posts[-1]["level_reached"] or "") is not None and posts[-1]["username"] == "Timo", "a time trial posts its time under the player's name: " + str(posts[-1]["level_reached"]))
    close_sheet(); to_menu()

    # 6. The online board unreachable: the sheet says so and the game carries on.
    mode["get_fail"] = True
    menu("Hall of fame"); page.wait_for_function("document.querySelector('#sheet')?.textContent.includes(\"can't be reached\")")
    check(True, "an unreachable Hall of Fame says so")
    close_sheet()
    b.close()

print(f"\n{len(problems)} problem(s)" if problems else "\nHall of Fame and High scores round trip passed")
sys.exit(1 if problems else 0)
