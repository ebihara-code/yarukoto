# 利用記録のブラウザでの点検（python3 kiroku/check/browser-check.py）
# yarukoto と sansu8 のリポジトリ（同じフォルダにならべておく）をローカルで出して、Playwright と Chrome で確かめる。
#   A. kiroku.js：時計を進めながら、さわる・止まる・考える・閉じる・読みこみなおす・送れない を再現し、送った中身と端末の状態を見る
#   B. 設定のページ：URLをはりつける → QRコード（読みとって中身を確かめる）→ iPadでリンクを開いて始める、まちがいの知らせ
#   A2. 組みこんだ送り先（BUILTIN）：iPad（ホーム画面のアプリも）だけ送る。設定した送り先が先、とめた端末は送らない
#   C. 4つのアプリ：kiroku.js を版つきで読みこみ、送る端末だけそのアプリの名前で送る。チェックリストのタイマー・だれ・設定画面
# kiroku.js はリポジトリのものを、BUILTIN の行だけ点検用の値にかえて出す（リポジトリに入れた値に左右されないように）。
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
GAS_B = 'https://script.google.com/macros/s/AKfycbBUILTIN_id-456/exec'
KJS_PATH = os.path.join(YARUKOTO, 'kiroku', 'kiroku.js')
BUILTIN_RE = re.compile(r"^  var BUILTIN = '([^']*)';", re.M)
KJS_RE = re.compile(r'^https?://[^/]+/yarukoto/kiroku/kiroku\.js(\?.*)?$')
JST = timezone(timedelta(hours=9))
T0 = datetime(2026, 12, 21, 18, 0, tzinfo=JST)
IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Safari/605.1.15'
IPAD_HOME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
IPAD_OLD_UA = 'Mozilla/5.0 (iPad; CPU OS 12_5_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1.2 Mobile/15E148 Safari/604.1'
IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1'
fails = checks = 0


def ok(cond, msg):
    global fails, checks
    checks += 1
    if not cond:
        fails += 1
        print('  NG:', msg)


def is_bk(body):
    return isinstance(body, dict) and body.get('t') == 'bk'


def use_kjs(ctx, builtin=''):
    src = open(KJS_PATH, encoding='utf-8').read()
    body, n = BUILTIN_RE.subn(f"  var BUILTIN = '{builtin}';", src)
    assert n == 1, 'kiroku.js に BUILTIN の行がない'
    ctx.route(KJS_RE, lambda r, q: r.fulfill(status=200, content_type='application/javascript; charset=utf-8', body=body))


def mtp_js(n):
    return f"Object.defineProperty(navigator, 'maxTouchPoints', {{ configurable: true, get: () => {n} }});"


def app_ver(path):
    m = re.search(r"^const APP_VER = '([^']+)';$", open(path, encoding='utf-8').read(), re.M)
    return m.group(1) if m else None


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
def tracker_ctx(p, conf=True, url=GAS, ua=None, mtp=None, builtin='', off=False, dev='iPad'):
    b = launch(p)
    kw = dict(viewport={'width': 820, 'height': 1180}, has_touch=True, locale='ja-JP', timezone_id='Asia/Tokyo')
    if ua:
        kw['user_agent'] = ua
    ctx = b.new_context(**kw)
    use_kjs(ctx, builtin)
    init = VIS
    if mtp is not None:
        init = mtp_js(mtp) + init
    if conf:
        init = f"localStorage.setItem('kiroku:url', {json.dumps(url)}); localStorage.setItem('kiroku:dev', {json.dumps(dev)});" + init
    if off:
        init = "localStorage.setItem('kiroku:off', '1');" + init
    ctx.add_init_script(init)
    posts, state = [], {'offline': False}

    def handle(route, request):
        if state['offline']:
            route.abort()
            return
        body = json.loads(request.post_data or 'null')
        if is_bk(body):   # バックアップ（hozon.js）の知らせは、hozon-check.py で見る
            route.fulfill(status=200, content_type='application/json', body='{"ok":true}')
            return
        posts.append({'method': request.method, 'url': request.url, 'body': body})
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

    print('A2. 組みこんだ送り先')
    m = BUILTIN_RE.search(open(KJS_PATH, encoding='utf-8').read())
    ok(m is not None and (m.group(1) == '' or re.fullmatch(r'https://script\.google\.com/(?:a/macros/[A-Za-z0-9.\-]+|macros)/s/[A-Za-z0-9_\-]+/exec', m.group(1))),
       f'リポジトリの BUILTIN は空か受け口のURL：{m and m.group(1)!r}')
    cases = [
        ('iPad（ホーム画面のアプリ）', dict(conf=False, ua=IPAD_HOME_UA, mtp=5), GAS_B, GAS_B, 'iPad'),
        ('iPad（Safari）', dict(conf=False, ua=IPAD_UA, mtp=5), GAS_B, GAS_B, 'iPad'),
        ('iPad（UAに iPad）', dict(conf=False, ua=IPAD_OLD_UA, mtp=5), GAS_B, GAS_B, 'iPad'),
        ('iPad で、このページの設定あり', dict(conf=True, ua=IPAD_UA, mtp=5, dev='リビングのiPad'), GAS_B, GAS, 'リビングのiPad'),
        ('パソコンで、このページの設定あり', dict(conf=True, dev='パソコン'), GAS_B, GAS, 'パソコン'),
        ('iPad（組みこみなし）', dict(conf=False, ua=IPAD_UA, mtp=5), '', None, None),
        ('iPad でとめた', dict(conf=False, ua=IPAD_HOME_UA, mtp=5, off=True), GAS_B, None, None),
        ('iPad で設定あり・とめた', dict(conf=True, ua=IPAD_UA, mtp=5, off=True), GAS_B, None, None),
        ('Mac（タッチなし）', dict(conf=False, ua=IPAD_UA, mtp=0), GAS_B, None, None),
        ('iPhone', dict(conf=False, ua=IPHONE_UA, mtp=5), GAS_B, None, None),
        ('パソコン（設定なし）', dict(conf=False), GAS_B, None, None),
    ]
    for label, kw, builtin, want_url, want_dev in cases:
        b, page, posts, state, errors = tracker_ctx(p, builtin=builtin, **kw)
        page.clock.install(time=T0)
        page.goto(BASE + '/harness/')
        touch(page)
        for _ in range(3):
            run(page, 10)
            touch(page)
        run(page, 30)
        st = page.evaluate("() => window.KIROKU_STATUS")
        if want_url:
            ok(len(posts) >= 1 and all(x['url'] == want_url for x in posts) and posts[-1]['body']['dev'] == want_dev
               and posts[-1]['body']['app'] == 'eigo' and st['sending'] is True, f'{label}：送る {posts[-1:]} {st}')
        else:
            ok(posts == [] and page.evaluate("() => window.__kiroku === undefined") and st['sending'] is False, f'{label}：送らない {posts[-1:]} {st}')
        ok(errors == [], f'{label}：ページのエラーなし {errors}')
        b.close()


# ======================= B. 設定のページ =======================
def setup_ctx(p, mode, ua=None, touch_dev=False, w=1280, h=900, builtin='', init=''):
    b = launch(p)
    kw = dict(viewport={'width': w, 'height': h}, locale='ja-JP', timezone_id='Asia/Tokyo', has_touch=touch_dev)
    if ua:
        kw['user_agent'] = ua
    ctx = b.new_context(**kw)
    ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
    use_kjs(ctx, builtin)
    if touch_dev:
        ctx.add_init_script(mtp_js(5))
    if init:
        ctx.add_init_script(init)
    calls = []

    def handle(route, request):
        q = urllib.parse.parse_qs(urllib.parse.urlparse(request.url).query)
        q['_url'] = request.url.split('?')[0]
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


def here_ready(page):
    page.wait_for_function("() => !/確かめています/.test(document.getElementById('hereText').textContent)", timeout=5000)
    return page.inner_text('#hereText')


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
    t = here_ready(page)
    ok('組みこまれていません' in t and 'まだ記録を送っていません' in t and page.is_hidden('#join') and page.is_hidden('#hereUrlBox'), 'この端末：まだ ' + t)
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
    ok('設定した送り先に記録を送っています' in here_ready(page) and calls[-1]['dev'] == ['iPad'], 'この端末：送っている')
    ok(page.is_visible('#hereUrlBox') and page.input_value('#hereUrl') == G, '保存した送り先のURLが出る')
    page.click('#hereCopy')
    page.wait_for_function("() => /コピー/.test(document.getElementById('hereMsg').textContent)", timeout=5000)
    clip = page.evaluate("() => navigator.clipboard.readText()")
    ok('コピーしました' in page.inner_text('#hereMsg') and clip == G, f'送り先のURLをコピー {clip!r}')
    page.click('#hereTest')
    page.wait_for_function("() => /つながりました/.test(document.getElementById('hereMsg').textContent)", timeout=5000)
    ok(calls[-1]['_url'] == G, '設定した送り先で確かめる')
    page.once('dialog', lambda d: d.accept())
    page.click('#hereStop')
    ok(page.evaluate("() => localStorage.getItem('kiroku:off')") == '1' and '送らない設定' in page.inner_text('#hereText')
       and page.is_hidden('#hereBtns') and page.is_visible('#hereResume'), '記録をとめる')
    ok('ホーム画面' in page.inner_text('#hereMsg'), 'ホーム画面のアプリはとまらないと知らせる')
    page.reload()
    ok('送らない設定' in here_ready(page), 'とめたのは読みこみなおしても続く')
    page.click('#hereResume')
    ok(page.evaluate("() => localStorage.getItem('kiroku:off')") is None and '設定した送り先に記録を送っています' in page.inner_text('#hereText'), '再開する')
    ok(errs == [], 'エラーなし ' + str(errs))
    b.close()
    # 組みこんだ送り先があるとき
    b, page, calls, errs = setup_ctx(p, {'m': 'ok'}, ua=IPAD_HOME_UA, touch_dev=True, w=820, h=1180, builtin=GAS_B)
    page.goto(PAGE)
    ok('iPadなので' in here_ready(page) and page.is_visible('#hereTest') and page.is_hidden('#hereUrlBox'), 'iPad：組みこんだ送り先に送っている')
    page.click('#hereTest')
    page.wait_for_function("() => /つながりました/.test(document.getElementById('hereMsg').textContent)", timeout=5000)
    ok(calls[-1]['_url'] == GAS_B and calls[-1]['dev'] == ['iPad'], f'組みこんだ送り先で確かめる {calls[-1:]}')
    page.once('dialog', lambda d: d.accept())
    page.click('#hereStop')
    ok('送らない設定' in page.inner_text('#hereText') and page.evaluate("() => localStorage.getItem('kiroku:off')") == '1', 'iPad：とめる')
    ok(errs == [], 'エラーなし ' + str(errs))
    b.close()
    b, page, calls, errs = setup_ctx(p, {'m': 'ok'}, builtin=GAS_B)
    page.goto(PAGE)
    ok('送るのはiPadだけ' in here_ready(page) and page.is_hidden('#hereBtns'), 'パソコン：送らない')
    b.close()
    b, page, calls, errs = setup_ctx(p, {'m': 'ok'}, ua=IPAD_UA, touch_dev=True, w=820, h=1180, builtin=GAS_B,
                                     init="localStorage.setItem('kiroku:off', '1');")
    page.goto(want)
    page.click('#joinGo')
    page.wait_for_function("() => /設定できました/.test(document.getElementById('joinMsg').textContent)", timeout=5000)
    ok(page.evaluate("() => localStorage.getItem('kiroku:off')") is None and '設定した送り先' in page.inner_text('#hereText'), 'とめた端末も、QRコードから始めなおせる')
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

    vers = {'yarukoto': app_ver(os.path.join(YARUKOTO, 'index.html')), 'asobi': app_ver(os.path.join(YARUKOTO, 'asobi', 'index.html')),
            'eigo': app_ver(os.path.join(YARUKOTO, 'eigo', 'index.html')), 'sansu8': app_ver(os.path.join(SANSU8, 'index.html')) if HAS_SANSU else None}

    def open_app(path, conf, builtin='', ua=None, mtp=None):
        b = launch(p)
        kw = dict(viewport={'width': 1180, 'height': 820}, has_touch=True, locale='ja-JP', timezone_id='Asia/Tokyo')
        if ua:
            kw['user_agent'] = ua
        ctx = b.new_context(**kw)
        use_kjs(ctx, builtin)
        if mtp is not None:
            ctx.add_init_script(mtp_js(mtp))
        if conf:
            ctx.add_init_script(f"localStorage.setItem('kiroku:url', {json.dumps(GAS)}); localStorage.setItem('kiroku:dev', 'iPad');")
        posts, loaded = [], []
        ctx.route('https://script.google.com/**', lambda r, q: (None if is_bk(json.loads(q.post_data)) else posts.append(dict(json.loads(q.post_data), _url=q.url)), r.fulfill(status=200, body='{"ok":true}')))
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
        kurl = '/yarukoto/kiroku/kiroku.js?v=' + str(vers[app])
        b, page, posts, loaded, errs = open_app(path, False)
        touch(page)
        run(page, 40)
        ok(len(loaded) == 1 and loaded[0].endswith(kurl) and posts == [] and page.evaluate("() => window.__kiroku === undefined"),
           f'{app} パソコン・設定なし：読みこむが送らない {loaded}')
        ok(errs == [], f'{app} 設定なしでもエラーなし {errs}')
        b.close()
        b, page, posts, loaded, errs = open_app(path, False, builtin=GAS_B, ua=IPAD_HOME_UA, mtp=5)
        for _ in range(4):
            touch(page)
            run(page, 10)
        ok(len(posts) >= 1 and all(x['_url'] == GAS_B for x in posts) and posts[-1]['app'] == app and posts[-1]['name'] == name
           and posts[-1]['dev'] == 'iPad', f'{app} iPadのホーム画面のアプリ：設定なしで送る {posts[-1:]}')
        ok(errs == [], f'{app} iPad エラーなし {errs}')
        b.close()
        b, page, posts, loaded, errs = open_app(path, False, builtin=GAS_B)
        for _ in range(4):
            touch(page)
            run(page, 10)
        ok(posts == [], f'{app} パソコン：組みこみがあっても送らない')
        b.close()
        b, page, posts, loaded, errs = open_app(path, True)
        ok(len(loaded) == 1 and loaded[0].endswith(kurl), f'{app} 設定あり：版つきで読みこむ {loaded}')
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
