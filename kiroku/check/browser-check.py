# 利用記録のブラウザでの点検（python3 kiroku/check/browser-check.py）
# yarukoto と sansu8 のリポジトリ（同じフォルダにならべておく）をローカルで出して、Playwright と Chrome で確かめる。
#   A. kiroku.js：時計を進めながら、さわる・止まる・考える・閉じる・読みこみなおす・送れない を再現し、送った中身と端末の状態を見る
#   B. 設定のページ：URLをはりつける → QRコード（読みとって中身を確かめる）→ iPadでリンクを開いて始める、まちがいの知らせ
#   C. 4つのアプリ：設定した端末だけ kiroku.js を読みこんで、そのアプリの名前で送る。チェックリストのタイマー・だれ・設定画面
# GAS（script.google.com）への通信はすべてここで受けて、外には出さない。
import functools, http.server, json, os, re, shutil, sys, tempfile, threading, urllib.parse
from datetime import datetime, timezone, timedelta
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
YARUKOTO = os.path.abspath(os.path.join(HERE, '..', '..'))
SANSU8 = os.path.abspath(os.path.join(YARUKOTO, '..', 'sansu8'))
CHROME = '/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None

site = tempfile.mkdtemp(prefix='kiroku-site-')
os.symlink(YARUKOTO, os.path.join(site, 'yarukoto'))
HAS_SANSU = os.path.isdir(SANSU8)
if HAS_SANSU:
    os.symlink(SANSU8, os.path.join(site, 'sansu8'))
os.makedirs(os.path.join(site, 'harness'))
with open(os.path.join(site, 'harness', 'index.html'), 'w', encoding='utf-8') as f:
    f.write('''<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>harness</title></head><body>
<button id="b" style="width:200px;height:100px">tap</button>
<script>window.KIROKU_HOOK = { busy: () => !!window.__busy, who: () => window.__who || [], skip: () => !!window.__skip };</script>
<script src="/yarukoto/kiroku/kiroku.js" data-app="eigo"></script></body></html>''')


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=site))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{httpd.server_address[1]}'

GAS = 'https://script.google.com/macros/s/AKfycbTEST_id-123/exec'
JST = timezone(timedelta(hours=9))
T0 = datetime(2026, 12, 21, 18, 0, tzinfo=JST)
IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Safari/605.1.15'
fails = checks = 0


def ok(cond, msg):
    global fails, checks
    checks += 1
    if not cond:
        fails += 1
        print('  NG:', msg)


def launch(p):
    kw = {'args': ['--no-sandbox']}
    if CHROME:
        kw['executable_path'] = CHROME
    return p.chromium.launch(**kw)


VIS = """
window.__vis = 'visible';
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__vis });
Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__vis !== 'visible' });
"""


def run(page, sec):
    page.clock.run_for(int(sec * 1000))
    page.wait_for_timeout(70)


def touch(page):
    page.evaluate("() => document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))")


# ======================= A. kiroku.js =======================
def tracker_ctx(p, conf=True, url=GAS):
    b = launch(p)
    ctx = b.new_context(viewport={'width': 820, 'height': 1180}, has_touch=True, locale='ja-JP', timezone_id='Asia/Tokyo')
    init = VIS
    if conf:
        init = f"localStorage.setItem('kiroku:url', {json.dumps(url)}); localStorage.setItem('kiroku:dev', 'iPad');" + VIS
    ctx.add_init_script(init)
    posts, state = [], {'offline': False}

    def handle(route, request):
        if state['offline']:
            route.abort()
            return
        posts.append({'method': request.method, 'url': request.url, 'body': json.loads(request.post_data or 'null')})
        route.fulfill(status=200, content_type='application/json', body='{"ok":true}')
    ctx.route('https://script.google.com/**', handle)
    page = ctx.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    return b, page, posts, state, errors


def vis(page, v):
    page.evaluate("v => { window.__vis = v; document.dispatchEvent(new Event('visibilitychange')); }", v)


def S(page):
    return page.evaluate("() => window.__kiroku ? JSON.parse(JSON.stringify(window.__kiroku.s)) : 'none'")


def last(posts, sid=None):
    xs = [x for x in posts if sid is None or x['body']['sid'] == sid]
    return xs[-1]['body'] if xs else None


def check_tracker(p):
    print('A. kiroku.js')
    b, page, posts, state, errors = tracker_ctx(p)
    page.clock.install(time=T0)
    page.goto(BASE + '/harness/')
    run(page, 1)
    ok(page.evaluate("() => !!window.__kiroku && window.__kiroku.app === 'eigo'"), 'kiroku が動く')
    run(page, 120)
    ok(posts == [] and S(page) is None, 'さわらなければ数えない（開いただけ）')
    touch(page)
    for _ in range(15):
        run(page, 20)
        touch(page)
    run(page, 40)
    s = S(page)
    ok(abs(s['act'] - 330000) <= 2000, f"5分さわって最後に30秒：act={s['act']}")
    sid1 = s['sid']
    ok(re.fullmatch(r's[a-z0-9]{18}', sid1) is not None, 'IDの形 ' + sid1)
    ok(len(posts) >= 5 and all(x['body']['sid'] == sid1 for x in posts), f'1分ごとに送る：{len(posts)}回')
    first = posts[0]['body']
    ok(10 <= first['act'] <= 12 and first['st'] == 'run', f'はじめは10秒で送る：{first}')
    ok(all(x['method'] == 'POST' and x['url'] == GAS for x in posts), '送り先とPOST')
    ns = [x['body']['n'] for x in posts]
    ok(ns == sorted(ns) and len(set(ns)) == len(ns), f'通番がふえる {ns}')
    ok(first['app'] == 'eigo' and first['name'] == 'えいご あそび' and first['dev'] == 'iPad' and first['v'] == 1, 'アプリと端末')
    ok(all(b2['body']['act'] >= b1['body']['act'] for b1, b2 in zip(posts, posts[1:])), '利用時間は減らない')
    run(page, 85)
    lb = last(posts)
    ok(lb['st'] == 'pause' and abs(lb['act'] - 330) <= 2, f'2分で使用中をやめる：{lb}')
    run(page, 180)
    ok(abs(S(page)['act'] - 330000) <= 2000, '5分こえた止まりは数えない')
    touch(page)
    run(page, 30)
    a0 = S(page)['act']
    ok(S(page)['sid'] == sid1 and S(page)['st'] == 'run', '10分以内は同じ回')
    ok(last(posts)['st'] == 'run', 'もどったら使用中を送る')
    run(page, 150)
    ok(last(posts)['st'] == 'pause', '考えている途中（2分すぎ）は使用中をやめる')
    touch(page)
    run(page, 1)
    ok(abs((S(page)['act'] - a0) - 150000) <= 3000, f"考えていた150秒も数える：{S(page)['act'] - a0}")
    run(page, 40)
    n_before = len(posts)
    vis(page, 'hidden')
    run(page, 1)
    ok(len(posts) == n_before + 1 and last(posts)['st'] == 'pause', '閉じたらすぐ送る')
    act_at_hide = S(page)['act']
    run(page, 240)
    ok(S(page)['act'] == act_at_hide and len(posts) == n_before + 1, '閉じているあいだは数えない・送らない')
    vis(page, 'visible')
    run(page, 2)
    ok(S(page)['act'] == act_at_hide, 'もどっただけでは数えない')
    touch(page)
    run(page, 20)
    ok(S(page)['sid'] == sid1 and S(page)['act'] > act_at_hide, '4分後にもどったら同じ回')
    act_before = S(page)['act']
    page.reload()
    run(page, 2)
    ok(S(page)['sid'] == sid1 and S(page)['st'] == 'pause', '読みこみなおしても同じ回（止まった状態）')
    touch(page)
    run(page, 15)
    ok(S(page)['sid'] == sid1 and S(page)['act'] >= act_before + 14000, '読みこみなおしたあとも続けて数える')
    vis(page, 'hidden')
    run(page, 1)
    final1 = S(page)
    run(page, 12 * 60)
    vis(page, 'visible')
    touch(page)
    run(page, 15)
    sid2 = S(page)['sid']
    ok(sid2 != sid1, '10分より長くあくと新しい回')
    lb1 = last(posts, sid1)
    ok(lb1['st'] == 'pause' and lb1['act'] == round(final1['act'] / 1000) and lb1['end'] == final1['end'], f'前の回の最後が届いている {lb1}')
    ok(last(posts, sid2)['act'] >= 10, '新しい回も送る')
    page.evaluate("() => { window.__skip = true; }")
    a = S(page)['act']
    for _ in range(4):
        touch(page)
        run(page, 15)
    ok(S(page)['act'] == a and S(page)['st'] == 'pause', 'skip のあいだは数えない')
    page.evaluate("() => { window.__skip = false; window.__busy = true; window.__who = ['さく', 'あおい']; }")
    a = S(page)['act']
    run(page, 180)
    ok(abs(S(page)['act'] - a - 180000) <= 3000, f"busy のあいだは数える：{S(page)['act'] - a}")
    ok(last(posts)['who'] == 'さく・あおい' and last(posts)['st'] == 'run', f"だれ：{last(posts)['who']}")
    ok(errors == [], 'ページのエラーなし ' + str(errors))
    b.close()

    b, page, posts, state, errors = tracker_ctx(p)
    page.clock.install(time=T0)
    page.goto(BASE + '/harness/')
    state['offline'] = True
    touch(page)
    for _ in range(4):
        run(page, 15)
        touch(page)
    run(page, 30)
    sidA = S(page)['sid']
    ok(posts == [] and S(page)['ok'] is None, 'つながらないあいだは届かない')
    vis(page, 'hidden')
    run(page, 11 * 60)
    vis(page, 'visible')
    touch(page)
    run(page, 20)
    q = page.evaluate("() => JSON.parse(localStorage.getItem('kiroku:q') || '[]')")
    ok(len(q) == 1 and q[0]['sid'] == sidA, f'前の回はならべておく {q}')
    state['offline'] = False
    run(page, 5 * 60 + 5)
    got = [x['body'] for x in posts if x['body']['sid'] == sidA]
    ok(len(got) >= 1 and got[-1]['st'] == 'pause' and got[-1]['act'] >= 85, f'つながったら前の回を送る {got[-1:]}')
    ok(page.evaluate("() => JSON.parse(localStorage.getItem('kiroku:q') || '[]')") == [], '送れたら、ならびから消す')
    ok(any(x['body']['sid'] != sidA for x in posts), 'いまの回も送れる')
    ok(errors == [], 'ページのエラーなし ' + str(errors))
    b.close()

    for conf, url, label in [(False, GAS, '設定なし'), (True, 'https://evil.example.com/macros/s/x/exec', 'ちがう送り先'), (True, GAS.replace('/exec', '/dev'), '/dev')]:
        b, page, posts, state, errors = tracker_ctx(p, conf=conf, url=url)
        page.clock.install(time=T0)
        page.goto(BASE + '/harness/')
        touch(page)
        run(page, 90)
        ok(page.evaluate("() => window.__kiroku === undefined") and posts == [], label + '：動かない・送らない')
        b.close()


# ======================= B. 設定のページ =======================
def setup_ctx(p, mode, ua=None, touch_dev=False, w=1280, h=900):
    b = launch(p)
    kw = dict(viewport={'width': w, 'height': h}, locale='ja-JP', timezone_id='Asia/Tokyo', has_touch=touch_dev)
    if ua:
        kw['user_agent'] = ua
    ctx = b.new_context(**kw)
    if touch_dev:
        ctx.add_init_script("Object.defineProperty(navigator, 'maxTouchPoints', { get: () => 5 });")
    calls = []

    def handle(route, request):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(request.url).query)
        calls.append(q)
        cb = (q.get('cb') or [''])[0]
        m = mode['m']
        if m == 'ok':
            route.fulfill(status=200, content_type='application/javascript', body=f'{cb}({{"ok":true,"sheet":"アプリの利用記録","at":"19:45"}});')
        elif m == 'setup':
            route.fulfill(status=200, content_type='application/javascript', body=f'{cb}({{"ok":false,"err":"setup"}});')
        elif m == 'html':
            route.fulfill(status=200, content_type='application/javascript', body='<!DOCTYPE html><html><body>Sign in</body></html>')
        else:
            route.abort()
    ctx.route('https://script.google.com/**', handle)
    page = ctx.new_page()
    errs = []
    page.on('pageerror', lambda e: errs.append(str(e)))
    return b, page, calls, errs


def decode_qr(png):
    import cv2
    import numpy as np
    img = cv2.imdecode(np.frombuffer(png, np.uint8), cv2.IMREAD_COLOR)
    img = cv2.copyMakeBorder(img, 40, 40, 40, 40, cv2.BORDER_CONSTANT, value=(255, 255, 255))
    data, _, _ = cv2.QRCodeDetector().detectAndDecode(img)
    return data


def check_setup_page(p):
    print('B. 設定のページ')
    PAGE = BASE + '/yarukoto/kiroku/'
    G = 'https://script.google.com/macros/s/AKfycbz0TEST_abcdefghijklmnopqrstuvwxyz-0123456789/exec'
    want = PAGE + '#u=' + urllib.parse.quote(G, safe='')
    b, page, calls, errs = setup_ctx(p, {'m': 'ok'})
    page.goto(PAGE)
    page.wait_for_function("() => document.getElementById('gas').value.startsWith('/**')")
    gas = page.eval_on_selector('#gas', 'e => e.value')
    ok('function setup()' in gas and 'function doPost(e)' in gas, 'Apps Script のコードが出る')
    ok('まだ記録を送っていません' in page.inner_text('#hereText') and page.is_hidden('#join'), 'この端末：まだ')
    page.fill('#pcUrl', 'https://example.com/foo')
    ok('はりつけてください' in page.inner_text('#pcMsg') and page.is_hidden('#qrBox'), 'ちがうURL')
    page.fill('#pcUrl', G.replace('/exec', '/dev'))
    ok('テスト用' in page.inner_text('#pcMsg'), '/dev のURL')
    page.fill('#pcUrl', '  ' + G + '  ')
    page.wait_for_selector('#qrBox:not([hidden])')
    page.wait_for_function("() => /つながりました/.test(document.getElementById('pcMsg').textContent)", timeout=5000)
    ok('パソコン' in page.inner_text('#pcMsg'), 'つながったこと')
    ok(len(calls) == 1 and calls[0]['a'] == ['test'] and calls[0]['dev'] == ['パソコン'], f'接続テストの中身 {calls}')
    ok(page.get_attribute('#qrLink', 'href') == want, 'リンク')
    try:
        got = decode_qr(page.locator('#qr').screenshot())
        ok(got == want, f'QRコードを読みとると、そのリンク：{got!r}')
    except ImportError:
        print('  （OpenCV がないので QR の読みとりは とばした）')
    ok(errs == [], 'エラーなし ' + str(errs))
    b.close()
    for m, word in [('html', '「全員」'), ('net', 'つながりませんでした'), ('setup', 'setup')]:
        b, page, calls, errs = setup_ctx(p, {'m': m})
        page.goto(PAGE)
        page.fill('#pcUrl', G)
        page.wait_for_function("() => document.getElementById('pcMsg').classList.contains('ng')", timeout=30000)
        ok(word in page.inner_text('#pcMsg') and page.is_visible('#qrBox'), f'{m}: {page.inner_text("#pcMsg")}')
        b.close()
    b, page, calls, errs = setup_ctx(p, {'m': 'ok'}, ua=IPAD_UA, touch_dev=True, w=820, h=1180)
    page.goto(want)
    ok(page.is_visible('#join') and page.input_value('#joinDev') == 'iPad', 'iPad：「この端末から記録を送る」と端末の名前')
    page.click('#joinGo')
    page.wait_for_function("() => /設定できました/.test(document.getElementById('joinMsg').textContent)", timeout=5000)
    st = page.evaluate("() => [localStorage.getItem('kiroku:url'), localStorage.getItem('kiroku:dev'), location.hash]")
    ok(st == [G, 'iPad', ''], f'保存してURLの#をけす {st}')
    ok('送っています' in page.inner_text('#hereText') and calls[-1]['dev'] == ['iPad'], 'この端末：送っている')
    page.click('#hereTest')
    page.wait_for_function("() => /つながりました/.test(document.getElementById('hereMsg').textContent)", timeout=5000)
    page.once('dialog', lambda d: d.accept())
    page.click('#hereStop')
    left = page.evaluate("() => Object.keys(localStorage).filter(k => k.startsWith('kiroku:'))")
    ok(left == [] and 'まだ記録を送っていません' in page.inner_text('#hereText'), f'記録をとめる {left}')
    ok(errs == [], 'エラーなし ' + str(errs))
    b.close()
    b, page, calls, errs = setup_ctx(p, {'m': 'setup'}, ua=IPAD_UA, touch_dev=True, w=820, h=1180)
    page.goto(want)
    page.click('#joinGo')
    page.wait_for_selector('#joinForce:not([hidden])')
    ok('setup' in page.inner_text('#joinMsg') and page.evaluate("() => localStorage.getItem('kiroku:url')") is None, 'つながらないときは保存しない')
    page.click('#joinForce')
    ok(page.evaluate("() => localStorage.getItem('kiroku:url')") == G, '確かめずに保存')
    page.goto(PAGE + '#u=' + urllib.parse.quote(G + '?usp=sharing', safe=''))
    page.reload()
    ok(page.is_visible('#join') and page.inner_text('#joinUrl').endswith('/exec'), 'うしろの ?… はとる')
    page.goto(PAGE + '#u=' + urllib.parse.quote('https://evil.example.com/macros/s/x/exec', safe=''))
    page.reload()
    ok(page.is_hidden('#join'), 'ちがう送り先は出さない')
    b.close()


# ======================= C. 4つのアプリ =======================
def check_apps(p):
    print('C. 4つのアプリ')
    apps = [('/yarukoto/', 'yarukoto', 'やることチェックリスト'), ('/yarukoto/asobi/', 'asobi', 'かず・ことば・えいご あそび'),
            ('/yarukoto/eigo/', 'eigo', 'えいご あそび')]
    if HAS_SANSU:
        apps.append(('/sansu8/', 'sansu8', 'さんすうけんてい 8きゅう'))
    else:
        print('  （sansu8 がとなりにないので とばした）')

    def open_app(path, conf):
        b = launch(p)
        ctx = b.new_context(viewport={'width': 1180, 'height': 820}, has_touch=True, locale='ja-JP', timezone_id='Asia/Tokyo')
        if conf:
            ctx.add_init_script(f"localStorage.setItem('kiroku:url', {json.dumps(GAS)}); localStorage.setItem('kiroku:dev', 'iPad');")
        posts, loaded = [], []
        ctx.route('https://script.google.com/**', lambda r, q: (posts.append(json.loads(q.post_data)), r.fulfill(status=200, body='{"ok":true}')))
        ctx.route('**/fonts.g*/**', lambda r, q: r.abort())
        page = ctx.new_page()
        page.on('request', lambda q: loaded.append(q.url) if 'kiroku.js' in q.url else None)
        errs = []
        page.on('pageerror', lambda e: errs.append(str(e)))
        page.clock.install(time=T0)
        page.goto(BASE + path)
        page.clock.run_for(1500)
        page.wait_for_timeout(300)
        return b, page, posts, loaded, errs

    for path, app, name in apps:
        b, page, posts, loaded, errs = open_app(path, False)
        touch(page)
        run(page, 40)
        ok(loaded == [] and posts == [] and page.evaluate("() => window.__kiroku === undefined"), f'{app} 設定なし：読みこまない')
        ok(errs == [], f'{app} 設定なしでもエラーなし {errs}')
        b.close()
        b, page, posts, loaded, errs = open_app(path, True)
        ok(len(loaded) == 1 and loaded[0].endswith('/yarukoto/kiroku/kiroku.js'), f'{app} 設定あり：読みこむ {loaded}')
        for _ in range(4):
            touch(page)
            run(page, 10)
        ok(len(posts) >= 1 and posts[-1]['app'] == app and posts[-1]['name'] == name, f'{app} 記録が送られる {posts[-1:]}')
        if app == 'yarukoto':
            who = page.evaluate("() => KIROKU_HOOK.who()")
            ok(isinstance(who, list) and len(who) == 1 and who[0], f'チェックリスト（1人）：だれ {who}')
            ok(page.evaluate("() => KIROKU_HOOK.busy()") is False and page.evaluate("() => KIROKU_HOOK.skip()") is False, 'ホームでは busy でも skip でもない')
            page.click('[data-act="openList"]')
            run(page, 1)
            page.click('[data-act="start"]')
            run(page, 5)
            ok(page.evaluate("() => KIROKU_HOOK.busy()") is True, 'リストを進めているあいだは busy')
            a0 = page.evaluate("() => window.__kiroku.s.act")
            run(page, 180)
            a1 = page.evaluate("() => window.__kiroku.s.act")
            ok(abs(a1 - a0 - 180000) <= 3000, f'さわらなくても タイマーのあいだは数える {a1 - a0}')
            ok(posts[-1]['who'] == who[0] and posts[-1]['st'] == 'run', f'だれ：{posts[-1]}')
        if app == 'sansu8':
            ok(page.evaluate("() => KIROKU_HOOK.skip()") is False, 'さんすう：はじめの画面は数える')
            page.evaluate("() => { document.getElementById('home').hidden = true; document.getElementById('records').hidden = false; }")
            ok(page.evaluate("() => KIROKU_HOOK.skip()") is True, 'さんすう：きろくの画面は数えない')
        ok(errs == [], f'{app} エラーなし {errs}')
        b.close()

    b, page, posts, loaded, errs = open_app('/yarukoto/', True)
    box = page.locator('.hold').first.bounding_box()
    page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    page.mouse.down()
    page.clock.run_for(1300)
    page.mouse.up()
    run(page, 1)
    ok(page.evaluate("() => KIROKU_HOOK.skip()") is True, 'チェックリストの設定画面では skip')
    for _ in range(4):
        touch(page)
        run(page, 15)
    s = page.evaluate("() => window.__kiroku.s")
    ok(s is None or s['act'] < 3000, f'設定画面のあいだは数えない {s}')
    b.close()


try:
    with sync_playwright() as p:
        check_tracker(p)
        check_setup_page(p)
        check_apps(p)
finally:
    httpd.shutdown()
    shutil.rmtree(site, ignore_errors=True)

print(f'\n{checks} checks, {fails} NG' if fails else f'ALL OK  ({checks} checks)')
sys.exit(1 if fails else 0)
