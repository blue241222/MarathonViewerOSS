"""
Layer 4: End-to-End (E2E) Test
本物のブラウザ（Headless Chrome / Playwright）で、利用者と同じ操作を最初から最後まで検証する
"""
import functools
import http.server
import os
import socketserver
import sys
import threading
from playwright.sync_api import sync_playwright

ROOT_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))


class QuietHandler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, format, *args):
        pass


def start_server():
    handler = functools.partial(QuietHandler, directory=ROOT_DIR)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    port = httpd.server_address[1]
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    return httpd, port


def main():
    httpd, port = start_server()
    base_url = f"http://127.0.0.1:{port}/"
    console_errors = []
    page_errors = []

    try:
        with sync_playwright() as p:
            browser = p.chromium.launch(
                executable_path="/usr/bin/google-chrome",
                headless=True,
                args=["--no-sandbox", "--disable-dev-shm-usage"],
            )
            context = browser.new_context(viewport={"width": 1280, "height": 800})
            page = context.new_page()
            page.on("console", lambda msg: console_errors.append(msg.text) if msg.type == "error" else None)
            page.on("pageerror", lambda err: page_errors.append(str(err)))

            # 1. 初期表示（遅延読み込みで1つ目の大会が表示されること）
            page.goto(base_url, wait_until="domcontentloaded")
            page.wait_for_function("document.querySelectorAll('#spot-list .spot-item').length > 0", timeout=10000)
            initial_title = page.locator("#map-card-title").inner_text()
            assert "コースマップ" in initial_title, f"初期タイトル不正: {initial_title}"

            # 2. 都道府県フィルタで「奈良県」を選択 -> 奈良マラソン2026へ切り替わること
            page.select_option("#filter-prefecture", "奈良県")
            page.wait_for_function(
                "document.getElementById('map-card-title').innerText.includes('奈良マラソン2026')",
                timeout=10000,
            )
            assert page.locator("#course-notice").is_hidden(), "奈良マラソン読込時にエラーバナーが出ないこと"

            # 3. フィルタを「全国」に戻し、キーワード検索「いぶすき」で切り替わること
            page.select_option("#filter-prefecture", "")
            page.fill("#filter-keyword", "いぶすき")
            page.wait_for_function(
                "document.getElementById('map-card-title').innerText.includes('いぶすき菜の花マラソン')",
                timeout=10000,
            )
            page.fill("#filter-keyword", "")

            # 3.5. レース前画面：右パネル切替（エイド ⇄ ペース試算）＋高低差シミュレーション再生確認
            page.click("#side-tab-pacer")
            page.wait_for_selector("#pace-segments-list .pace-seg-row", timeout=5000)
            page.click("#side-tab-spots")
            page.click("#btn-course-sim-toggle")
            page.wait_for_timeout(250)
            page.click("#btn-course-sim-toggle")

            # 4. レース後モードへ切替 -> チームデータ取込 -> 応援naviテキスト貼付取込
            page.click("#phase-btn-post")
            page.click("button[data-tab='runners']")
            before_count = page.locator("#runner-cards .runner-card").count()
            page.click("#btn-open-ouen-modal")
            page.fill("#ouen-runner-name", "E2Eテストランナー")
            page.fill("#ouen-raw-text", "5km 00:25:00\n10km 00:50:00\n15km 01:15:00\n20km 01:40:00\nFinish 03:35:00")
            page.click("#btn-submit-ouen")
            after_count = page.locator("#runner-cards .runner-card").count()
            assert after_count == before_count + 1, f"ランナー追加失敗: {before_count} -> {after_count}"

            # 5. レース後：高低差リプレイタブ -> 再生・停止・順位バーチャート確認
            page.click("button[data-tab='replay']")
            page.wait_for_selector("#barchart-container .bar-row", timeout=5000)
            page.click("#btn-replay-toggle")
            page.wait_for_timeout(300)
            page.click("#btn-replay-toggle")

            # 6. レース後：順位＆ラップ表タブ確認
            page.click("button[data-tab='stats']")
            page.wait_for_selector("#split-table tbody tr", timeout=5000)

            # 7. スマホ幅 (375x812) で横はみ出しゼロを確認
            page.click("#phase-btn-pre")
            page.set_viewport_size({"width": 375, "height": 812})
            page.wait_for_timeout(200)
            overflow = page.evaluate("document.documentElement.scrollWidth > document.documentElement.clientWidth")
            assert not overflow, "スマホ幅(375px)で横スクロールが発生しています"

            browser.close()
    finally:
        httpd.shutdown()

    assert len(page_errors) == 0, f"Page errors: {page_errors}"
    assert len(console_errors) == 0, f"Console errors: {console_errors}"
    print("[E2E] 全7シナリオ通過 (PC & スマホ375px / エラー0件)")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(f"[E2E] FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
