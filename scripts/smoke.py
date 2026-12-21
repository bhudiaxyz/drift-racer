"""Browser smoke test: boots the production build, walks the menus, races, finishes, and checks for errors.

Run `npm run build && npm run preview` first (port 5042), then `python scripts/smoke.py [--size 800x600]
[--tier very-low] [--shots DIR] [--chromium PATH]`.

WebGL in headless Chromium needs software rendering (SwiftShader), which is slow: expect several minutes,
and use a small viewport. Reduced motion is requested so the attract race stays off. Failed font requests
(no network) are ignored; any other console error or page error fails the run.
"""

import argparse
import os
import sys

from playwright.sync_api import sync_playwright

ap = argparse.ArgumentParser()
ap.add_argument("--url", default="http://localhost:5042/")
ap.add_argument("--size", default="800x600")
ap.add_argument("--tier", default="very-low")
ap.add_argument("--shots", default="")
ap.add_argument("--chromium", default=os.environ.get("CHROMIUM", ""))
args = ap.parse_args()
w, h = (int(v) for v in args.size.split("x"))

problems: list[str] = []


def check(ok: bool, what: str) -> None:
    print(("ok   " if ok else "FAIL ") + what, flush=True)
    if not ok:
        problems.append(what)


with sync_playwright() as p:
    launch = dict(args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--no-sandbox"])
    if args.chromium:
        launch["executable_path"] = args.chromium
    browser = p.chromium.launch(**launch)
    ctx = browser.new_context(viewport={"width": w, "height": h}, reduced_motion="reduce")
    page = ctx.new_page()
    page.set_default_timeout(180000)

    def on_console(m):
        text = m.text
        if m.type == "error" and "ERR_NAME_NOT_RESOLVED" not in text and "fonts." not in text:
            problems.append("console error: " + text[:200])
            print("console error:", text[:200], flush=True)

    page.on("console", on_console)
    page.on("pageerror", lambda e: (problems.append("page error: " + str(e)[:200]), print("page error:", str(e)[:200], flush=True)))

    def shot(name: str) -> None:
        if args.shots:
            os.makedirs(args.shots, exist_ok=True)
            page.screenshot(path=os.path.join(args.shots, name + ".png"))

    def menu(label: str) -> None:
        page.locator(f'.menu-btn:has-text("{label}")').first.click()

    page.goto(f"{args.url}?tier={args.tier}", wait_until="load")
    page.wait_for_selector("#boot.ready", timeout=180000)
    check(True, "boots to the main menu")
    check(page.locator(".ls-emblem svg").count() == 1, "the splash emblem is drawn")
    check(page.locator(".ls-menu .menu-btn").count() >= 9, "the menu lists its items")
    check(page.evaluate("document.querySelector('.ls-menu').lastElementChild.textContent.includes('Options')"), "Options is the last menu item")
    shot("01-menu")

    for label, title in [("How to play", "How to play"), ("Garage", "Garage"), ("High scores", "High scores"), ("Hall of fame", "Hall of fame"), ("Options", "Options")]:
        menu(label)
        page.wait_for_selector("#sheet.open")
        check(title.lower() in page.inner_text("#sheet h2").lower(), f"{label} sheet opens")
        shot("sheet-" + label.lower().replace(" ", "-"))
        page.keyboard.press("Escape")
        page.wait_for_selector("#sheet:not(.open)", state="attached")

    menu("Time trial")
    page.wait_for_selector("#sheet.open")
    check(page.locator("#sheet .circuits button").count() >= 5, "Time trial lists the hand-built circuits")
    shot("sheet-circuits")
    page.keyboard.press("Escape")

    # A race: New game, past the first-run help, the countdown, a perfect rev start.
    menu("New game")
    if page.locator("#sheet.open").count():
        page.locator("#sheet .sheet-actions button.primary").click()
    page.wait_for_function("window.__race && window.__race.status === 'grid'")
    check(page.is_visible("#hud"), "the HUD is shown in a race")
    check(page.is_visible("#h-count"), "the countdown is shown")
    shot("02-countdown")
    page.evaluate("window.__race.countdown = 0.8")
    page.keyboard.down("KeyW")
    page.wait_for_function("window.__race.status === 'racing'", timeout=180000)
    check(page.evaluate("window.__race.startResult") == "perfect", "thrust in the last second gives a perfect start")
    page.wait_for_function("window.__race.player.speed > 50", timeout=180000)
    check(True, "the craft accelerates")
    shot("03-racing")
    page.keyboard.down("KeyD")
    page.wait_for_function("Math.abs(window.__race.player.lateral) > 0.5", timeout=180000)
    page.keyboard.up("KeyD")
    check(True, "steering moves the craft")
    check(page.inner_text("#h-speed") != "0", "the speed readout updates")

    # Finish the race: the end dialog, a score, and the way back.
    page.evaluate("const r = window.__race; r.player.progress = 299.5; r.player.speed = 110; for (const x of r.rivals) x.progress = 200;")
    page.wait_for_function("window.__race.status === 'finished'", timeout=180000)
    page.wait_for_selector("#pause.open", timeout=180000)
    page.keyboard.up("KeyW")
    check("victory" in page.inner_text("#pause-title").lower(), "winning shows Victory")
    check("1st" in page.inner_text("#pause .p-score").lower(), "the result line shows the finishing place")
    shot("04-end")
    page.wait_for_timeout(1500)
    if page.locator("#sheet.open").count():
        check(page.locator("#sheet input").count() == 1, "the score prompt asks for a name")
        page.keyboard.press("Escape")
    page.locator("#pause nav button:has-text('Main menu')").click()
    page.wait_for_selector("#boot.ready")
    check(page.evaluate("JSON.parse(localStorage.getItem('dr-save')).reached") >= 1, "the podium unlocked the next circuit")

    # A tutorial course advances on actions.
    menu("Tutorials")
    page.locator('.menu-btn:has-text("Basics")').click()
    page.wait_for_selector("#coach:not([hidden])")
    check("welcome" in page.inner_text("#coach-title").lower(), "the tutorial opens its first step")
    page.locator("#coach-next").click()
    check("thrust" in page.inner_text("#coach-title").lower(), "Next moves to the thrust step")
    shot("05-tutorial")

    browser.close()

if problems:
    print(f"\n{len(problems)} problem(s):")
    for x in problems:
        print(" -", x)
    sys.exit(1)
print("\nsmoke test passed")
