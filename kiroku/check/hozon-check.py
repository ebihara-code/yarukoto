# アプリの記録のバックアップ（hozon.js）の点検（python3 kiroku/check/hozon-check.py）
# yarukoto と sansu8 のリポジトリ（同じフォルダにならべておく）をローカルで出して、Playwright と Chrome で確かめる。
#   A. 送る：いつ送るか（空のあいだは送らない・変わったら30分あけて・閉じたとき・送れなかったとき・受けとりを確かめられないとき）、
#      送る中身（そのアプリの記録だけ）、送らない端末（パソコン・とめた端末・設定のページ）、利用記録はこれまでどおり
#   B. 通し：4つのアプリで、送る → 受け口（gas.js を模擬のスプレッドシートで動かす）→「バックアップ」シートのセルをコピー
#      → 空の保存場所（アイコンを作りなおしたあと）で はりつけて もどす → 保存場所の中身が、送ったときと同じになる
#   C. もどす画面：まちがった はりつけ（ちがうアプリ・足りない・こわれている）、やめる、いまの記録があるときの入れかえ
#   D. チェックリストの設定：ようすの表示、「いますぐバックアップ」、「スプレッドシートのバックアップから もどす」
# kiroku.js はリポジトリのものを、BUILTIN の行だけ点検用の値にかえて出す。GAS（script.google.com）への通信はここで受けて、外には出さない。
# HOZON_SEED に やることチェックリストの「バックアップを保存」のファイルを指定すると、そのデータでも B を試す（リポジトリには入れない）。
import base64, functools, gzip, http.server, json, os, random, re, subprocess, sys, tempfile, threading, time
from datetime import datetime, timezone, timedelta
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
YARUKOTO = os.path.abspath(os.path.join(HERE, '..', '..'))
SANSU8 = os.path.abspath(os.path.join(YARUKOTO, '..', 'sansu8'))
CHROME = '/usr/bin/google-chrome' if os.path.exists('/usr/bin/google-chrome') else None
SHOTS = os.environ.get('HOZON_SHOTS')   # フォルダを指定すると、画面の写しを残す

site = tempfile.mkdtemp(prefix='hozon-site-')
os.symlink(YARUKOTO, os.path.join(site, 'yarukoto'))
HAS_SANSU = os.path.isdir(SANSU8)
if HAS_SANSU:
    os.symlink(SANSU8, os.path.join(site, 'sansu8'))
os.makedirs(os.path.join(site, 'harness'))
with open(os.path.join(site, 'harness', 'index.html'), 'w', encoding='utf-8') as f:
    f.write('''<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>harness</title></head><body>
<button id="b" style="position:fixed;left:40px;bottom:40px;width:200px;height:100px">tap</button>
<script>window.__clicks = 0; document.addEventListener('click', () => { window.__clicks++; });</script>
<script src="/yarukoto/kiroku/kiroku.js?v=TESTVER-1" data-app="eigo"></script></body></html>''')
os.makedirs(os.path.join(site, 'none'))
with open(os.path.join(site, 'none', 'index.html'), 'w', encoding='utf-8') as f:
    f.write('''<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>none</title></head><body>
<script src="/yarukoto/kiroku/kiroku.js?v=TESTVER-1" data-app="none"></script></body></html>''')


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def handle(self):
        try:
            super().handle()
        except (BrokenPipeError, ConnectionResetError):
            pass


httpd = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=site))
threading.Thread(target=httpd.serve_forever, daemon=True).start()
BASE = f'http://127.0.0.1:{httpd.server_address[1]}'

GAS_B = 'https://script.google.com/macros/s/AKfycbBUILTIN_id-456/exec'
GAS_L = 'https://script.google.com/macros/s/AKfycbLOCAL_id-789/exec'
KJS_PATH = os.path.join(YARUKOTO, 'kiroku', 'kiroku.js')
BUILTIN_RE = re.compile(r"^  var BUILTIN = '([^']*)';", re.M)
KJS_RE = re.compile(r'^https?://[^/]+/yarukoto/kiroku/kiroku\.js(\?.*)?$')
JST = timezone(timedelta(hours=9))
T0 = datetime(2026, 12, 30, 18, 0, tzinfo=JST)
T0_MS = int(T0.timestamp() * 1000)
MIN = 60
IPAD_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Safari/605.1.15'
IPAD_HOME_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)'
MTP = "Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, get: () => 5 });"
HOME = "Object.defineProperty(navigator, 'standalone', { configurable: true, get: () => true });"
VIS = """
window.__vis = 'visible';
Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => window.__vis });
Object.defineProperty(document, 'hidden', { configurable: true, get: () => window.__vis !== 'visible' });
"""
APP_KEYS = {'yarukoto': r'^ycl:', 'asobi': r'^kazukatachi-v1$', 'eigo': r'^eigo-v1$', 'sansu8': r'^sansu8\.(?!db\._t$)'}
# 読みこんだ瞬間（アプリが動く前）の保存場所の中身を覚えておく
FLOG = """
(() => { const f = window.fetch; window.__flog = [];
  window.fetch = function (u, o) {
    try { if (String(u).indexOf('script.google.com') >= 0) window.__flog.push({ bk: /"t":"bk"/.test(String(o && o.body)), mode: (o && o.mode) || '', keepalive: !!(o && o.keepalive), cred: (o && o.credentials) || '' }); } catch (e) {}
    return f.apply(this, arguments);
  }; })();
"""
AT_LOAD = "try { window.__atLoad = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); window.__atLoad[k] = localStorage.getItem(k); } } catch (e) {}"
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


def kjs_body(builtin):
    src = open(KJS_PATH, encoding='utf-8').read()
    body, n = BUILTIN_RE.subn(f"  var BUILTIN = '{builtin}';", src)
    assert n == 1, 'kiroku.js に BUILTIN の行がない'
    return body


def unpack(data):
    """hozon.js が作ったデータ（g＝gzip、p＝そのまま）をほどく"""
    raw = base64.urlsafe_b64decode(data[1:] + '=' * (-len(data[1:]) % 4))
    return json.loads(gzip.decompress(raw).decode('utf-8') if data[0] == 'g' else raw.decode('utf-8'))


class Ctx:
    """iPad などを まねた ブラウザ。GAS への通信を受けて、バックアップ（bk）と利用記録（use）に分けて覚える"""

    def __init__(self, p, ua=IPAD_HOME_UA, ipad=True, home=True, builtin=GAS_B, seed=None, init='', w=1180, h=820, reply=None):
        self.b = launch(p)
        kw = dict(viewport={'width': w, 'height': h}, has_touch=True, locale='ja-JP', timezone_id='Asia/Tokyo')
        if ua:
            kw['user_agent'] = ua
        self.ctx = self.b.new_context(**kw)
        body = kjs_body(builtin)
        self.ctx.route(KJS_RE, lambda r, q: r.fulfill(status=200, content_type='application/javascript; charset=utf-8', body=body))
        self.ctx.route('**/fonts.g*/**', lambda r, q: r.abort())
        js = VIS + AT_LOAD + FLOG
        if ipad:
            js = MTP + js
        if home:
            js = HOME + js
        if seed:
            js = "(() => { if (sessionStorage.getItem('__seeded')) return; sessionStorage.setItem('__seeded', '1'); const d = %s; for (const k in d) localStorage.setItem(k, d[k]); })();" % json.dumps(seed) + js
        self.ctx.add_init_script(js + init)
        self.bk, self.use, self.reqs = [], [], []
        # reply：'ok'（返事を読める）／'nocors'（返事を読めない＝読まない送り方でも送るので、同じ本文が2回届く）／'offline'／'bad'（受け口が受けとらない）／関数（本文 → 返事）
        self.reply = reply or 'ok'
        self.ctx.route('https://script.google.com/**', self.handle)
        self.page = self.ctx.new_page()
        self.errors = []
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.on('console', lambda m: self.errors.append('console: ' + m.text) if m.type == 'error' and 'Failed to load resource' not in m.text and 'CORS' not in m.text and 'net::ERR' not in m.text else None)

    def handle(self, route, request):
        body = json.loads(request.post_data or 'null')
        is_bk = isinstance(body, dict) and body.get('t') == 'bk'
        if not is_bk:
            self.use.append({'url': request.url, 'body': body})
            route.fulfill(status=200, content_type='application/json', body='{"ok":true}')
            return
        self.reqs.append({'url': request.url, 'method': request.method, 'cookie': request.headers.get('cookie')})
        rep = self.reply
        if rep == 'offline':
            route.abort()
            return
        self.bk.append(body)
        if rep == 'nocors':
            # 読む送り方では読めない返事（Access-Control-Allow-Origin が合わない）。Playwright は、何も付けないと自分で付けてしまう
            route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': 'https://example.invalid'}, body='{"ok":true}')
            return
        if callable(rep):
            out = rep(body)
        elif rep == 'bad':
            out = {'ok': False, 'err': 'bad'}
        else:
            out = {'ok': True}
        route.fulfill(status=200, content_type='application/json', headers={'Access-Control-Allow-Origin': '*'}, body=json.dumps(out))

    def open(self, path, clock=True, t=T0):
        if clock:
            self.page.clock.install(time=t)
        self.page.goto(BASE + path)
        return self.page

    def run(self, sec):
        # 長い時間は、ねむっていた端末を開いたときのように とばす（そのあいだのタイマーは1回だけ動く）。1秒ごとに進めると、とても時間がかかる
        if sec >= 600:
            self.page.clock.fast_forward(int(sec * 1000))
        else:
            self.page.clock.run_for(int(sec * 1000))
        self.page.wait_for_timeout(120)

    def wait_bk(self, n, sec=5):
        end = time.time() + sec
        while len(self.bk) < n and time.time() < end:
            self.page.wait_for_timeout(50)
        return len(self.bk) >= n

    def modes(self, bk=True):
        return [x['mode'] for x in self.page.evaluate("() => window.__flog") if x['bk'] == bk]

    def flog(self, bk=True):
        return [x for x in self.page.evaluate("() => window.__flog") if x['bk'] == bk]

    def status(self):
        return self.page.evaluate("() => window.KIROKU_HOZON ? window.KIROKU_HOZON.status() : null")

    def keys(self, app):
        return self.page.evaluate("re => { const o = {}; const r = new RegExp(re); for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (r.test(k)) o[k] = localStorage.getItem(k); } return o; }", APP_KEYS[app])

    def shadow(self, sel):
        return self.page.locator('#kiroku-hozon').locator(sel)

    def shot(self, name):
        if SHOTS:
            os.makedirs(SHOTS, exist_ok=True)
            self.page.screenshot(path=os.path.join(SHOTS, name + '.png'))

    def close(self):
        self.b.close()


def vis(page, v):
    page.evaluate("v => { window.__vis = v; document.dispatchEvent(new Event('visibilitychange')); }", v)


EIGO1 = {'eigo-v1': json.dumps({'level': 2, 'sound': True, 'cards': ['a01', 'a01', 'a02'], 'evo': {}, 'tab': 'listen', 'clear': {'listen': [True, False, False]}}, ensure_ascii=False)}
OTHERS = {'ycl:settings': '{"v":1,"updatedAt":5}', 'ycl:runs': '[]', 'kazukatachi-v1': '{"zk":{"🐶":2}}', 'sansu8.level': 'normal', 'kiroku:dev': 'iPad', 'kiroku:q': '[]', 'zzz': '1'}


def set_cards(page, n):
    page.evaluate("n => { const s = JSON.parse(localStorage.getItem('eigo-v1')); s.cards = Array.from({ length: n }, (_, i) => 'a0' + (1 + i % 3)); localStorage.setItem('eigo-v1', JSON.stringify(s)); }", n)


# ======================= A. 送る =======================
def check_send(p):
    print('A. 送る')
    # --- 空のあいだは送らない。入り口が出る ---
    c = Ctx(p)
    page = c.open('/harness/')
    c.run(1)
    ok(page.evaluate("() => !!window.KIROKU_HOZON && KIROKU_HOZON.app === 'eigo' && KIROKU_HOZON.mode === 'home'"), 'iPadのホーム画面のアプリ：hozon が動く')
    ok(c.shadow('.bar').count() == 0, '入り口は、すぐには出ない')
    c.run(2)
    ok(c.shadow('.bar').count() == 1 and 'バックアップから もどせます' in c.shadow('.bar').inner_text(), '記録が空：入り口が出る（ホーム画面のアプリ）')
    c.shot('a1-bar-home')
    # 入り口は画面の上：下のボタンにはかぶらない
    page.click('#b')
    ok(page.evaluate("() => window.__clicks") == 1, '入り口が出ていても、アプリのボタンは押せる')
    c.run(45 * MIN)
    ok(c.bk == [] and c.reqs == [], '空のあいだは送らない')
    ok(c.shadow('.bar').count() == 0, '入り口は40秒で消える')
    ok(c.status()['empty'] is True and c.status()['lastTry'] == 0, 'ようす：空')
    ok(c.errors == [], f'エラーなし {c.errors}')
    c.close()

    c = Ctx(p, ua=IPAD_UA, home=False)
    page = c.open('/harness/')
    c.run(3)
    ok(page.evaluate("() => KIROKU_HOZON.mode") == 'browser', 'iPadの Safari：開き方は browser')
    ok('いまはブラウザで開いています' in c.shadow('.bar').inner_text() and 'ホーム画面のアイコンとは' in c.shadow('.bar').inner_text(), 'Safari で空：記録が別べつなことを知らせる')
    c.shot('a2-bar-safari')
    c.shadow('.bar button.x').click()
    ok(c.shadow('.bar').count() == 0, '×で消える')
    c.close()

    # --- 記録があるとき：20秒後に送る。中身 ---
    seed = dict(EIGO1, **OTHERS)
    c = Ctx(p, seed=seed)
    page = c.open('/harness/')
    c.run(10)
    ok(c.shadow('.bar').count() == 0, '記録があるときは、入り口を出さない')
    ok(c.bk == [], '開いてすぐは送らない')
    c.run(11)
    ok(c.wait_bk(1), '開いて20秒で送る')
    b = c.bk[0]
    ok(set(b.keys()) == {'t', 'v', 'app', 'name', 'id', 'at', 'mode', 'dev', 'sum', 'data'}, f'本文のキー {sorted(b.keys())}')
    ok(b['t'] == 'bk' and b['v'] == 1 and b['app'] == 'eigo' and b['name'] == 'えいご あそび' and b['mode'] == 'home' and b['dev'] == 'iPad', f'アプリ・開き方・端末 {dict(b, data="…")}')
    ok(re.fullmatch(r'b[a-z0-9]{12}', b['id']) is not None, 'IDの形 ' + b['id'])
    ok(abs(b['at'] - (T0_MS + 20000)) < 3000, '時刻')
    ok(b['sum'] == 'カード 3まい・★ 1こ', 'めやす ' + b['sum'])
    ok(re.fullmatch(r'g[A-Za-z0-9_-]+', b['data']) is not None, 'データは gzip して、英数字と - _ だけ')
    inner = unpack(b['data'])
    ok(inner['keys'] == EIGO1, f'中身は、このアプリの記録だけ（ほかのアプリ・kiroku: のキーは入れない） {list(inner["keys"].keys())}')
    ok(inner['v'] == 1 and inner['app'] == 'eigo' and inner['id'] == b['id'] and inner['at'] == b['at'] and inner['ver'] == 'TESTVER-1' and inner['sum'] == b['sum'], '中の見出し')
    r = c.reqs[0]
    fl = c.flog()
    ok(r['url'] == GAS_B and r['method'] == 'POST' and not r['cookie'] and fl == [{'bk': True, 'mode': 'cors', 'keepalive': False, 'cred': 'omit'}], f'送り方（POST・返事を読む・Cookieなし） {r} {fl}')
    st = c.status()
    ok(st['ok'] == 1 and st['okAt'] == b['at'] and st['err'] == '' and st['empty'] is False, f'ようす：保存できた {st}')
    # 変わらなければ送らない
    c.run(3 * 3600)
    ok(len(c.bk) == 1, '変わらなければ送らない')
    # 変わった：前に送ってから30分は送らない → 5分ごとの確かめで送る
    c2 = Ctx(p, seed=seed)
    page2 = c2.open('/harness/')
    c2.run(21)
    c2.wait_bk(1)
    set_cards(page2, 5)
    c2.run(29 * MIN)
    ok(len(c2.bk) == 1, '変わっても、30分たつまでは送らない')
    c2.run(6 * MIN)
    ok(c2.wait_bk(2) and c2.bk[1]['sum'] == 'カード 5まい・★ 1こ' and c2.bk[1]['id'] == c2.bk[0]['id'], '30分たったら送る（同じ保存場所のしるし）')
    ok(unpack(c2.bk[1]['data'])['keys'] == c2.keys('eigo'), '送った中身は、そのときの記録')
    # 画面を閉じたとき：2分たっていれば送る
    set_cards(page2, 6)
    vis(page2, 'hidden')
    c2.page.wait_for_timeout(200)
    ok(len(c2.bk) == 2, '閉じたとき：前に送ってから2分たっていなければ送らない')
    vis(page2, 'visible')
    c2.run(2 * MIN)
    vis(page2, 'hidden')
    ok(c2.wait_bk(3) and c2.bk[2]['sum'] == 'カード 6まい・★ 1こ', '閉じたとき：2分たっていれば送る')
    # 読みこみなおしても、しるしと ようす は続く
    vis(page2, 'visible')
    page2.reload()
    c2.run(30)
    ok(len(c2.bk) == 3 and c2.status()['ok'] == 1, '読みこみなおしても、変わっていなければ送らない')
    ok(c2.page.evaluate("() => localStorage.getItem('kiroku:bid')") == c2.bk[0]['id'], 'しるしは保存場所に残る')
    ok(c2.bk[0]['id'] != b['id'], '保存場所がちがえば、しるしもちがう')
    # 利用記録はこれまでどおり
    for _ in range(3):
        page2.evaluate("() => document.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))")
        c2.run(10)
    ul = c2.flog(bk=False)
    ok(len(c2.use) >= 1 and c2.use[-1]['body']['app'] == 'eigo' and 't' not in c2.use[-1]['body'] and 'sid' in c2.use[-1]['body']
       and len(ul) >= 1 and all(x == {'bk': False, 'mode': 'no-cors', 'keepalive': True, 'cred': 'omit'} for x in ul), f'利用記録は、これまでどおり送る {c2.use[-1:]} {ul[-1:]}')
    ok(c.errors == [] and c2.errors == [], f'エラーなし {c.errors} {c2.errors}')
    c.close()
    c2.close()

    # --- 受け口が受けとらない（Apps Script が前のまま）：6時間ごと。記録が変わったら30分で ---
    c = Ctx(p, seed=EIGO1, reply='bad')
    page = c.open('/harness/')
    c.run(21)
    ok(c.wait_bk(1), '（受けとらない受け口）送る')
    st = c.status()
    ok(st['ok'] == 0 and st['err'] == 'bad' and st['okAt'] == 0, f'ようす：まだ保存できていない {st}')
    c.run(5 * 3600)
    ok(len(c.bk) == 1, '受けとってもらえないとき：変わらなければ6時間は送りなおさない')
    c.run(1 * 3600 + 6 * MIN)
    ok(c.wait_bk(2), '6時間たったら送りなおす')
    set_cards(page, 9)
    c.run(31 * MIN)
    ok(c.wait_bk(3), '変わったら30分で送る')
    # 受け口が新しくなったあと：アプリにもどってきたとき（10分たっていれば）に送りなおして、保存できる
    c.reply = 'ok'
    vis(page, 'hidden')
    c.run(5 * MIN)
    vis(page, 'visible')
    c.page.wait_for_timeout(200)
    ok(len(c.bk) == 3, 'もどってきても、前に送ってから10分たっていなければ送らない')
    vis(page, 'hidden')
    c.run(6 * MIN)
    vis(page, 'visible')
    ok(c.wait_bk(4) and c.status()['ok'] == 1, '受け口が新しくなったら、もどってきたときに保存できる')
    c.run(7 * 3600)
    ok(len(c.bk) == 4, '保存できたあとは、変わるまで送らない')
    c.close()
    # 開きなおしたとき（読みこみ）も同じ
    c = Ctx(p, seed=EIGO1, reply='bad')
    page = c.open('/harness/')
    c.run(21)
    c.wait_bk(1)
    c.reply = 'ok'
    c.run(11 * MIN)
    ok(len(c.bk) == 1, '（開いたまま）受けとってもらえないときは、すぐには送りなおさない')
    page.reload()
    c.run(21)
    ok(c.wait_bk(2) and c.status()['ok'] == 1, '開きなおしたとき：10分たっていれば送りなおして、保存できる')
    c.close()

    # --- つながらない：30分で送りなおす ---
    c = Ctx(p, seed=EIGO1, reply='offline')
    page = c.open('/harness/')
    c.run(21)
    c.page.wait_for_timeout(300)
    st = c.status()
    ok(c.bk == [] and st['ok'] == 0 and st['err'] == 'net' and st['lastTry'] > 0, f'つながらない：ようす {st}')
    n0 = len(c.reqs)
    ok(n0 == 2 and c.modes() == ['cors', 'no-cors'], f'返事が読めないときは、読まない送り方でもう一度だけ送る {c.modes()}')
    c.run(20 * MIN)
    ok(len(c.reqs) == n0, 'すぐには送りなおさない')
    c.reply = 'ok'
    c.run(15 * MIN)
    ok(c.wait_bk(1) and c.status()['ok'] == 1, '30分で送りなおして、保存できる')
    c.close()

    # --- 返事を読めない（受け口の返事が読める形でない）：読まない送り方で送り、1日1回は送りなおす ---
    c = Ctx(p, seed=EIGO1, reply='nocors')
    page = c.open('/harness/')
    c.run(21)
    ok(c.wait_bk(2), '（返事を読めない）読まない送り方でも送る')
    ok(c.modes() == ['cors', 'no-cors'] and c.bk[0] == c.bk[1], f'はじめは読む送り方をためし、読めなければ同じ本文を読まない送り方で送る {c.modes()}')
    st = c.status()
    ok(st['ok'] == 2 and st['okAt'] > 0, f'ようす：送った（受けとりは確かめられない） {st}')
    c.run(23 * 3600)
    ok(len(c.bk) == 2, '変わらなければ、1日は送らない')
    c.run(1 * 3600 + 6 * MIN)
    ok(c.wait_bk(3) and c.modes() == ['cors', 'no-cors', 'no-cors'], f'1日たったら、変わっていなくても送りなおす（読まない送り方だけ） {c.modes()}')
    set_cards(page, 4)
    c.run(31 * MIN)
    ok(c.wait_bk(4) and c.modes()[-1] == 'no-cors' and c.bk[3]['sum'] == 'カード 4まい・★ 1こ', '変わったら30分で送る')
    c.close()

    # --- 大きすぎる記録は送らない ---
    rnd = random.Random(7)
    big = {'eigo-v1': json.dumps({'level': 1, 'cards': ['a01'], 'x': ''.join(rnd.choice('ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789') for _ in range(700000))})}
    c = Ctx(p, seed=big)
    page = c.open('/harness/')
    c.run(21)
    c.page.wait_for_timeout(500)
    st = c.status()
    ok(c.reqs == [] and st['ok'] == 0 and st['err'] == 'big', f'大きすぎる記録は送らない {st}')
    c.close()

    # --- 送らない端末 ---
    c = Ctx(p, ua=None, ipad=False, home=False, seed=EIGO1)
    page = c.open('/harness/')
    c.run(60)
    ok(page.evaluate("() => window.KIROKU_HOZON === undefined && window.__kiroku === undefined") and c.reqs == [], 'パソコン（送り先の設定なし）：hozon を読みこまない')
    ok(c.shadow('.bar').count() == 0, 'パソコン：入り口も出ない')
    c.close()
    c = Ctx(p, seed=dict(EIGO1, **{'kiroku:off': '1'}))
    page = c.open('/harness/')
    c.run(60)
    ok(page.evaluate("() => window.KIROKU_HOZON === undefined") and c.reqs == [], 'とめた端末：送らない')
    c.close()
    c = Ctx(p, ua=None, ipad=False, home=False, seed=dict(EIGO1, **{'kiroku:url': GAS_L, 'kiroku:dev': 'いえのPC'}))
    page = c.open('/harness/')
    c.run(21)
    ok(c.wait_bk(1) and c.reqs[0]['url'] == GAS_L and c.bk[0]['dev'] == 'いえのPC' and c.bk[0]['mode'] == 'browser', '送り先を設定した端末：そちらへ送る')
    c.close()
    c = Ctx(p, seed=EIGO1)
    page = c.open('/none/')
    c.run(60)
    ok(page.evaluate("() => window.KIROKU_HOZON === undefined && !!window.KIROKU_STATUS") and c.reqs == [], '設定のページ（data-app="none"）：hozon を読みこまない')
    c.close()


# ======================= B. 通し（送る → 受け口 → シート → もどす） =======================
class Gas:
    def __init__(self):
        self.p = subprocess.Popen(['node', os.path.join(HERE, 'gas-pipe.js'), os.path.join(YARUKOTO, 'kiroku', 'gas.js')], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding='utf-8')

    def ask(self, **cmd):
        self.p.stdin.write(json.dumps(cmd, ensure_ascii=False) + '\n')
        self.p.stdin.flush()
        return json.loads(self.p.stdout.readline())

    def post(self, body):
        return self.ask(cmd='post', body=json.dumps(body, ensure_ascii=False), now=body.get('at', T0_MS) + 1500)

    def rows(self):
        g = self.ask(cmd='grid', sheet='バックアップ', cols=20)
        return [r for r in g[3:] if r[6] != '']

    def close(self):
        self.p.stdin.close()
        self.p.wait(timeout=5)


def seeds():
    rnd = random.Random(3)
    lists = [{'id': 'asa', 'kid': 'k1', 'name': 'あさの したく', 'icon': '🌅', 'mode': 'min', 'minutes': 30, 'until': '07:40', 'reward': 'おやつを 1こ',
              'tasks': [{'id': 'asa-1', 'icon': '👕', 'text': 'きがえる'}, {'id': 'asa-2', 'icon': '🪥', 'text': 'はを みがく'}, {'id': 'asa-3', 'icon': '🎒', 'text': 'もちものを たしかめる'}, {'id': 'asa-4', 'icon': '🍚', 'text': 'ごはんを たべる'}]},
             {'id': 'yoru', 'kid': 'k2', 'name': 'ねるまえ', 'icon': '🌙', 'mode': 'min', 'minutes': 20, 'until': '20:30', 'reward': '', 'tasks': [{'id': 'yoru-1', 'icon': '🛁', 'text': 'おふろ'}, {'id': 'yoru-2', 'icon': '🪥', 'text': 'はみがき'}]}]
    settings = {'v': 1, 'updatedAt': T0_MS - 86400000, 'cardSize': 10, 'cardReward': '', 'resetAt': 0, 'alertMin': 10, 'alertSound': 'siren', 'stepSound': 'chime', 'kidCount': 2,
                'kids': [{'id': 'k1', 'name': 'たろう', 'icon': '🚀'}, {'id': 'k2', 'name': 'はな', 'icon': '🐧'}], 'lists': lists}
    runs = []
    for i in range(14):
        t = T0_MS - (14 - i) * 86400000
        kid = 'k1' if i % 2 == 0 else 'k2'
        okrun = i % 5 != 4
        cards = ['c%02d' % (1 + (i * 3) % 34)] + (['c%02d' % (1 + (i * 7) % 34)] if i % 4 == 0 else [])
        r = {'id': 's-test%04d' % i, 'kid': kid, 'listId': 'asa' if kid == 'k1' else 'yoru', 'list': 'あさの したく' if kid == 'k1' else 'ねるまえ', 'icon': '🌅', 'startedAt': t, 'deadline': t + 1800000,
             'finishedAt': t + 900000, 'result': 'success' if okrun else 'late', 'done': 4, 'total': 4, 'sticker': '', 'ext': 0}
        if okrun:
            r.update({'card': cards[0], 'cards': cards, 'stars': len(cards)})
        runs.append(r)
    ncards = sum(len(r.get('cards', [])) for r in runs)
    yk = {'ycl:settings': json.dumps(settings, ensure_ascii=False), 'ycl:runs': json.dumps(runs, ensure_ascii=False), 'ycl:gone': '[]', 'ycl:evo': json.dumps({'k1': [], 'k2': []}), 'ycl:muted': 'true'}
    asobi = {'kazukatachi-v1': json.dumps({'level': 2, 'sound': True, 'tab': 'math', 'zk': {'🐶': 3, '🐱': 1, '🐰': 2}, 'evo': ['🐶'], 'last': ['🐱', '🐰']}, ensure_ascii=False)}
    eigo = {'eigo-v1': json.dumps({'level': 2, 'sound': True, 'cards': ['a01', 'a01', 'a02', 'a03'], 'evo': {}, 'tab': 'listen', 'clear': {}}, ensure_ascii=False)}
    # さんすう：大きい記録（データが2つ以上のセルに分かれる）
    recs = {}
    for d in range(60):
        day = (datetime(2026, 11, 1, tzinfo=JST) + timedelta(days=d)).strftime('%Y-%m-%d')
        recs[day] = {'date': day, 'items': [{'gid': 'g%d' % rnd.randrange(40), 'ok': rnd.random() < 0.8, 'ms': rnd.randrange(2000, 60000), 'a': '%x' % rnd.getrandbits(160)} for _ in range(25)]}
    sansu = {'sansu8.db.records': json.dumps(recs), 'sansu8.db.exams': json.dumps({'e1': {'id': 'e1', 'score': 24}}), 'sansu8.db.timeattack': json.dumps({'t1': {'id': 't1', 'sec': 95}, 't2': {'id': 't2', 'sec': 88}}),
             'sansu8.level': 'normal', 'sansu8.mix7': '0'}
    out = [('/yarukoto/', 'yarukoto', 'やることチェックリスト', yk, f'カード {ncards}まい・記録 14回（たろう・はな）', 1),
           ('/yarukoto/asobi/', 'asobi', 'かず・ことば・えいご あそび', asobi, 'シール 6まい・しんか 1こ', 1),
           ('/yarukoto/eigo/', 'eigo', 'えいご あそび', eigo, 'カード 4まい・★ 0こ', 1)]
    if HAS_SANSU:
        out.append(('/sansu8/', 'sansu8', 'さんすうけんてい 8きゅう', sansu, '練習 60日ぶん・本番もぎ 1回・タイムアタック 2回', 2))
    real = os.environ.get('HOZON_SEED')
    if real and os.path.exists(real):
        d = json.load(open(real, encoding='utf-8'))
        rk = {'ycl:settings': json.dumps(d['settings'], ensure_ascii=False), 'ycl:runs': json.dumps(d['runs'], ensure_ascii=False), 'ycl:gone': json.dumps(d.get('gone', [])), 'ycl:evo': json.dumps(d.get('evo'))}
        out.append(('/yarukoto/', 'yarukoto', 'やることチェックリスト', rk, None, 1))
    return out


def paste_and_next(c, text):
    ta = c.shadow('textarea')
    ta.fill(text)
    c.shadow('button.main').click()
    c.page.wait_for_timeout(250)


def check_e2e(p):
    print('B. 通し（送る → 受け口 → シート → もどす）')
    gas = Gas()
    cells = {}
    for path, app, name, seed, want_sum, min_cells in seeds():
        label = app + ('（実データ）' if want_sum is None else '')
        # 1) いつものiPad（ホーム画面のアプリ）から送る → 受け口がシートに書く
        c = Ctx(p, seed=seed, reply=gas.post)
        page = c.open(path)
        c.run(21)
        ok(c.wait_bk(1, 8), f'{label}：送る')
        if not c.bk:
            c.close()
            continue
        b = c.bk[0]
        src = c.keys(app)
        ok(unpack(b['data'])['keys'] == src and len(src) >= len(seed), f'{label}：送った中身は、そのときの記録の全部 {sorted(src.keys())}')
        ok(c.status()['ok'] == 1, f'{label}：受け口が受けとった {c.status()}')
        ok(want_sum is None or b['sum'] == want_sum, f"{label}：めやす {b['sum']}")
        row = [r for r in gas.rows() if r[6] == app + '|' + b['id']]
        ok(len(row) == 1 and row[0][1] == name and row[0][2] == 'ホーム画面のアプリ' and row[0][3] == 'iPad' and row[0][4] == b['sum'] and row[0][0] == b['at'], f'{label}：シートの行 {[x[:8] for x in row]}')
        data_cells = [x for x in row[0][8:] if x != '']
        ok(len(data_cells) >= min_cells and all(len(x) <= 50000 for x in data_cells), f'{label}：データのセル {len(data_cells)}こ（{[len(x) for x in data_cells]}文字）')
        ok(c.errors == [], f'{label}：エラーなし {c.errors}')
        c.close()
        cells[label] = data_cells
        copied = '\t'.join(data_cells)   # シートでセルを選んでコピーしたときの形（となりのセルとはタブで区切られる）

        # 2) 空の保存場所（アイコンを作りなおしたあと・新しいiPad）で、はりつけて もどす
        c = Ctx(p)
        page = c.open(path, clock=False)
        page.wait_for_timeout(3200)
        ok(c.shadow('.bar').count() == 1, f'{label}：空の保存場所では、入り口が出る')
        if want_sum is not None:
            c.shot('b-' + app + '-1-bar')
        c.shadow('.bar button').first.click()
        ok(c.shadow('.veil .box h2').inner_text() == 'バックアップから もどす' and name in c.shadow('.veil .box').inner_text(), f'{label}：もどす画面が開く')
        ok(c.shadow('.bar').count() == 0, f'{label}：入り口は消える')
        if want_sum is not None:
            c.shot('b-' + app + '-2-paste')
        if len(data_cells) > 1:
            paste_and_next(c, data_cells[0])
            ok('データが足りません' in c.shadow('.msg').inner_text() and 'つづき' in c.shadow('.msg').inner_text(), f"{label}：つづきのセルがないと知らせる「{c.shadow('.msg').inner_text()}」")
        paste_and_next(c, copied)
        box = c.shadow('.veil .box').inner_text()
        ok('このバックアップに もどしますか' in box and b['sum'] in box and 'ホーム画面のアプリ・iPad' in box and name in box, f'{label}：たしかめる画面に、日時・場所・内容が出る {box[:160]!r}')
        if want_sum is not None:
            c.shot('b-' + app + '-3-confirm')
        before = c.keys(app)
        with page.expect_navigation():
            c.shadow('button.warn').click()
        page.wait_for_timeout(1500)
        at_load = page.evaluate("re => { const r = new RegExp(re), o = {}; for (const k in window.__atLoad) if (r.test(k)) o[k] = window.__atLoad[k]; return o; }", APP_KEYS[app])
        ok(at_load == src, f'{label}：読みこみなおした瞬間の記録は、送ったときと同じ（前 {sorted(before.keys())} → 後 {sorted(at_load.keys())}）')
        page.wait_for_timeout(1500)
        now_keys = c.keys(app)
        ok(all(k in now_keys for k in src), f'{label}：アプリが動いたあとも、記録は残っている')
        ok(c.shadow('.bar').count() == 0 and c.shadow('.veil').count() == 0, f'{label}：もどしたあとは、入り口を出さない')
        if app == 'yarukoto' and want_sum is not None:
            txt = page.inner_text('body')
            ok('たろう' in txt and 'はな' in txt, 'チェックリスト：もどした名前で表示される')
        if app == 'asobi':
            s = page.evaluate("() => JSON.parse(localStorage.getItem('kazukatachi-v1'))")
            ok(s['zk'] == {'🐶': 3, '🐱': 1, '🐰': 2} and s['evo'] == ['🐶'], f'asobi：シールが戻っている {s}')
        if app == 'eigo':
            s = page.evaluate("() => JSON.parse(localStorage.getItem('eigo-v1'))")
            ok(s['cards'] == ['a01', 'a01', 'a02', 'a03'], f'eigo：カードが戻っている {s}')
        if want_sum is not None:
            c.shot('b-' + app + '-4-after')
        ok(c.errors == [], f'{label}：もどしてもエラーなし {c.errors}')
        c.close()
    ok(gas.ask(cmd='warnings') == [], 'シート：数・時刻・式に変わるおそれのある文字はない')
    gas.close()
    return cells


# ======================= C. もどす画面 =======================
def check_panel(p, cells):
    print('C. もどす画面')
    eigo_cell, asobi_cell = '\t'.join(cells['eigo']), '\t'.join(cells['asobi'])
    mine = {'eigo-v1': json.dumps({'level': 3, 'sound': False, 'cards': ['a02'] * 9, 'evo': {}, 'tab': 'listen', 'clear': {}})}
    c = Ctx(p, seed=mine)
    page = c.open('/yarukoto/eigo/', clock=False)
    page.wait_for_function("() => !!window.KIROKU_HOZON")
    page.wait_for_timeout(3000)
    ok(c.shadow('.bar').count() == 0, '記録があるときは、入り口を出さない')
    page.evaluate("() => KIROKU_HOZON.open()")
    msg = lambda: c.shadow('.msg').inner_text()
    c.shadow('button.main').click()
    page.wait_for_timeout(150)
    ok(msg() == 'データを はりつけてください。', f'空のまま「つぎへ」：{msg()}')
    paste_and_next(c, 'これは ちがう 文字です 12345')
    ok('バックアップのデータが見つかりません' in msg(), f'関係ない文字：{msg()}')
    paste_and_next(c, asobi_cell)
    ok('「かず・ことば・えいご あそび」のバックアップです' in msg(), f'ちがうアプリ：{msg()}')
    paste_and_next(c, eigo_cell[:60] + 'AAAA' + eigo_cell[64:])
    ok('データを読めませんでした' in msg(), f'こわれたデータ：{msg()}')
    paste_and_next(c, 'bk1of1.gAAAA')
    ok('データを読めませんでした' in msg(), f'短すぎるデータ：{msg()}')
    paste_and_next(c, 'bk1of1.p' + base64.urlsafe_b64encode(json.dumps({'v': 1, 'app': 'eigo', 'keys': {'ycl:settings': '{}'}}).encode()).decode().rstrip('='))
    ok('データを読めませんでした' in msg(), f'ほかのアプリのキーが入ったデータは受けつけない：{msg()}')
    ok(c.keys('eigo') == mine, 'まちがった はりつけでは、記録は変わらない')
    # シートの行をまるごとコピーしたとき（日時・アプリ名なども一緒）でも読める
    paste_and_next(c, '12/30(水) 18:00\tえいご あそび\tホーム画面のアプリ\tiPad\tカード 4まい・★ 0こ\t1 KB\t' + eigo_cell + '\n')
    box = c.shadow('.veil .box').inner_text()
    ok('このバックアップに もどしますか' in box and 'カード 4まい・★ 0こ' in box and 'カード 9まい・★ 0こ' in box, f'行をまるごとコピーしても読める／いまの内容も出る {box[:200]!r}')
    c.shot('c-confirm-with-current')
    c.shadow('.row button').first.click()   # やめる
    ok(c.shadow('.veil').count() == 0 and c.keys('eigo') == mine, 'やめる：記録は変わらない')
    # うしろのアプリに操作が伝わらない
    page.evaluate("() => { window.__n = 0; document.addEventListener('click', () => { window.__n++; }); document.addEventListener('keydown', () => { window.__n++; }); KIROKU_HOZON.open(); }")
    c.shadow('textarea').click()
    c.shadow('textarea').type('abc')
    ok(page.evaluate("() => window.__n") == 0, 'もどす画面の中の操作は、うしろのアプリに伝わらない')
    # いまの記録があるときに もどす：入れかわる
    paste_and_next(c, eigo_cell)
    with page.expect_navigation():
        c.shadow('button.warn').click()
    page.wait_for_timeout(1200)
    s = json.loads(page.evaluate("() => window.__atLoad['eigo-v1']"))
    ok(s['cards'] == ['a01', 'a01', 'a02', 'a03'] and s['level'] == 2, f'いまの記録があっても、バックアップの内容に入れかわる {s}')
    ok(c.errors == [], f'エラーなし {c.errors}')
    c.close()

    # 縦向きの小さい画面でも、ボタンが画面の中にある
    c = Ctx(p, w=744, h=1133)
    page = c.open('/yarukoto/eigo/', clock=False)
    page.wait_for_function("() => !!window.KIROKU_HOZON")
    page.evaluate("() => KIROKU_HOZON.open()")
    paste_and_next(c, eigo_cell)
    bb = c.shadow('button.warn').bounding_box()
    ok(bb and bb['x'] >= 0 and bb['y'] >= 0 and bb['x'] + bb['width'] <= 744 and bb['y'] + bb['height'] <= 1133 and bb['height'] >= 44, f'縦向き：もどすボタンが画面の中 {bb}')
    c.shot('c-portrait-confirm')
    c.close()


# ======================= D. チェックリストの設定 =======================
def open_settings(c):
    page = c.page
    box = page.locator('.hold').first.bounding_box()
    page.mouse.move(box['x'] + box['width'] / 2, box['y'] + box['height'] / 2)
    page.mouse.down()
    page.wait_for_timeout(1400)
    page.mouse.up()
    page.wait_for_selector('.set')


def check_settings(p, cells):
    print('D. チェックリストの設定')
    yk_cell = '\t'.join(cells['yarukoto'])
    gas_rows = []

    def reply(body):
        gas_rows.append(body)
        return {'ok': True}
    seed = [s for s in seeds() if s[1] == 'yarukoto'][0][3]
    c = Ctx(p, seed=seed, reply=reply)
    page = c.open('/yarukoto/', clock=False)
    page.wait_for_function("() => !!window.KIROKU_HOZON")
    open_settings(c)
    panel = page.locator('.panel', has=page.locator('#hozonState'))
    txt = panel.inner_text()
    ok('いま開いているのは：ホーム画面のアプリ' in txt, f'開き方が出る {txt[:120]!r}')
    ok('ホーム画面のアイコンから開いたときと、Safariで開いたときとでは、別べつに保存されます' in txt and 'Safariの中に保存' not in page.inner_text('.set'), '保存場所の説明（Safari の中、という書き方はやめた）')
    ok(page.inner_text('#hozonState') == 'まだ保存していません。記録が変わると、自動で保存します。', f"ようす（まだ）：{page.inner_text('#hozonState')}")
    c.shot('d-settings-before')
    page.click('[data-act="hozonNow"]')
    ok(c.wait_bk(1), '「いますぐバックアップ」で送る')
    page.wait_for_timeout(300)
    ok(re.fullmatch(r'\d+/\d+\(.\) \d+:\d\d に、スプレッドシートへ保存しました。', page.inner_text('#hozonState')) is not None, f"ようす（保存できた）：{page.inner_text('#hozonState')}")
    ok(page.inner_text('#toast') == 'スプレッドシートへ保存しました', f"知らせ：{page.inner_text('#toast')}")
    ok(unpack(c.bk[0]['data'])['keys'] == c.keys('yarukoto'), '送った中身は、いまの記録')
    c.shot('d-settings-after')
    # 設定から もどす（いまの記録がある）：記録を1つ消してから、前の控えにもどす
    page.evaluate("() => { const r = JSON.parse(localStorage.getItem('ycl:runs')); localStorage.setItem('ycl:probe', '1'); window.__len = r.length; }")
    page.click('[data-act="hozonOpen"]')
    ok(c.shadow('.veil .box h2').inner_text() == 'バックアップから もどす', '設定から、もどす画面が開く')
    paste_and_next(c, yk_cell)
    with page.expect_navigation():
        c.shadow('button.warn').click()
    page.wait_for_timeout(1500)
    at_load = page.evaluate("() => { const o = {}; for (const k in window.__atLoad) if (/^ycl:/.test(k)) o[k] = window.__atLoad[k]; return o; }")
    ok(at_load == seed, f'設定から もどす：控えの内容に入れかわる（控えにないキーは消える） {sorted(at_load.keys())}')
    ok(c.errors == [], f'エラーなし {c.errors}')
    c.close()

    # ブラウザ（Safari）で開いたとき
    c = Ctx(p, ua=IPAD_UA, home=False, seed=seed)
    page = c.open('/yarukoto/', clock=False)
    page.wait_for_function("() => !!window.KIROKU_HOZON")
    open_settings(c)
    ok('いま開いているのは：ブラウザ（Safariなど）' in page.locator('.panel', has=page.locator('#hozonState')).inner_text(), 'Safari で開いたときの開き方')
    c.close()
    # パソコン（送らない端末）：ようすだけ出て、ボタンは出ない
    c = Ctx(p, ua=None, ipad=False, home=False, seed=seed)
    page = c.open('/yarukoto/', clock=False)
    page.wait_for_timeout(800)
    open_settings(c)
    ok(page.inner_text('#hozonState').startswith('この端末からは、自動バックアップを送っていません') and page.locator('[data-act="hozonNow"]').count() == 0 and page.locator('[data-act="backupSave"]').count() == 1,
       f"パソコン：自動バックアップは送らないと出る／ファイルの保存は使える：{page.inner_text('#hozonState')}")
    ok(c.errors == [], f'エラーなし {c.errors}')
    c.close()


try:
    with sync_playwright() as p:
        check_send(p)
        cells = check_e2e(p)
        check_panel(p, cells)
        check_settings(p, cells)
finally:
    httpd.shutdown()
print(f'\n{checks} checks, {fails} NG' if fails else f'ALL OK  ({checks} checks)')
sys.exit(1 if fails else 0)
