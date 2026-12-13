const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./serve');
const { fallbackStyle, LEGACY_ZHURNAL } = require('./routes');

// Удалённые демо-объекты: старые адреса отдаются и переадресуют на каталог /obekty.
const LEGACY_DEMO = ['/obekty/tikhiy-sklon', '/obekty/posyolok-beshtau', '/obekty/kvartal-mashuk'];
// Снятые демо-статьи журнала и рубрика «Владение»: старые адреса отдаются и переадресуют на /zhurnal.
const LEGACY_ZHURNAL_ROUTES = LEGACY_ZHURNAL;
// Остаются: 7 статей ЖК и три материала журнала.
const KEPT_ARTICLES = ['azimut', 'titul', 'volna', 'zhivopisnyj', 'lermontov-park', 'novyj-pyatigorsk', 'moya-legenda', 'kmv-sravnit', 'kislovodsk-noyabr', 'zheleznovodsk'];
const EXPECT = {
  '/': 'Недвижимость состояния',
  '/mesta': 'Библиотека мест',
  '/mesta/kmv': 'Кавказские Минеральные Воды',
  '/mesta/kislovodsk': 'Кисловодск',
  '/mesta/pyatigorsk': 'Пятигорск',
  '/mesta/essentuki': 'Ессентуки',
  '/mesta/zheleznovodsk': 'Железноводск',
  '/mesta/minvody': 'Минеральные Воды',
  '/obekty': 'Объекты',
  '/obekty/moya-legenda': 'Моя Легенда',
  '/obekty/azimut': 'AZIMUT',
  '/obekty/novyj-pyatigorsk': 'Новый Пятигорск',
  '/obekty/lermontov-park': 'Лермонтов Парк',
  '/obekty/zhivopisnyj': 'Живописный',
  '/obekty/volna': 'Волна',
  '/obekty/titul': 'Титул',
  '/zhurnal': 'Журнал',
  '/zhurnal/kmv-sravnit': 'Кавминводы для жизни',
  '/zhurnal/kislovodsk-noyabr': 'вне сезона',
  '/zhurnal/zheleznovodsk': 'тишина, лес',
  '/zhurnal/moya-legenda': 'квартал на опушке гор',
  '/zhurnal/titul': 'Кисловодск начинается пешком',
  '/zhurnal/volna': 'свой берег',
  '/zhurnal/zhivopisnyj': 'стоит Бештау',
  '/zhurnal/lermontov-park': 'открытым небом',
  '/zhurnal/novyj-pyatigorsk': 'гора над крышами',
  '/zhurnal/azimut': 'сойти с поезда',
  '/zhurnal/r/Места': 'Места',
  '/zhurnal/r/Дома': 'Дома',
  '/zhurnal/r/Выбор и проверка': 'Выбор и проверка',
  '/zhurnal/r/Жизнь и состояние': 'Жизнь и состояние',
  '/my': 'Мы — Биологика',
  '/my/kak-my-rabotaem': 'Мы — Биологика',
  '/my/stoimost': 'Мы — Биологика',
  '/otzyvy': 'Отзывы',
  '/forma': 'ритм общения'
};

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

async function httpChecks(port, routes) {
  const base = 'http://127.0.0.1:' + port;
  const failures = [];
  async function got(urlPath, status, note) {
    const res = await fetch(base + urlPath);
    const body = Buffer.from(await res.arrayBuffer());
    const type = res.headers.get('content-type') || '';
    if (res.status !== status) failures.push(urlPath + ' статус ' + res.status + ', ждали ' + status);
    return { res, body, type, text: body.toString('utf8') };
  }
  const home = await got('/', 200);
  if (!home.text.startsWith('<!doctype html>')) failures.push('главная не html');
  if (home.text.includes('id="bio-path"')) failures.push('на главной лишний стиль раздела');
  for (const route of routes) {
    const enc = encodeURI(route);
    const page = await got(enc, 200);
    if (!page.type.includes('text/html')) failures.push(route + ' не html: ' + page.type);
    if (!page.text.includes(fallbackStyle(route))) failures.push(route + ' без стиля прямого захода');
    const slash = await got(enc + '/', 200);
    if (!slash.text.includes('id="bio-path"')) failures.push(route + '/ без страницы');
  }
  const css = await got('/site.css?v=20261121i', 200);
  if (css.text.startsWith('<!doctype') || !css.type.includes('text/css')) failures.push('site.css отдан не как стили');
  const chat = await got('/chat.html', 200);
  if (!chat.text.includes('Переписка')) failures.push('chat.html повреждён');
  const png = await got('/media/bionik.png', 200);
  if (!png.type.includes('image/png')) failures.push('png: ' + png.type);
  const svg = await got('/brand/biologika-logo-g2-footer.svg', 200);
  if (!svg.type.includes('svg')) failures.push('svg: ' + svg.type);
  const robots = await got('/robots.txt', 200);
  if (!robots.text.includes('User-agent')) failures.push('robots.txt');
  const missing = await got('/net-takogo-razdela', 404);
  if (missing.res.headers.get('x-bio-missing') !== '1') failures.push('неизвестный адрес без 404');
  if (!missing.text.includes('<title>')) failures.push('неизвестный адрес без оболочки сайта');
  if (failures.length) {
    console.error(failures.join('\n'));
    throw new Error('HTTP-проверки: ' + failures.length);
  }
  console.log('HTTP: главная, ' + routes.length + ' адресов, со слэшем и без, стили, картинки, chat.html, неизвестный адрес — статусы верные');
}

function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let seq = 0;
  const wait = new Map();
  const events = [];
  const ready = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('websocket chrome')));
  });
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && wait.has(msg.id)) {
      const p = wait.get(msg.id);
      wait.delete(msg.id);
      if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
      else p.resolve(msg.result || {});
    } else if (msg.method) events.push(msg);
  });
  async function send(method, params, sessionId) {
    await ready;
    const id = ++seq;
    const payload = { id, method, params: params || {} };
    if (sessionId) payload.sessionId = sessionId;
    const result = new Promise((resolve, reject) => wait.set(id, { resolve, reject }));
    ws.send(JSON.stringify(payload));
    return result;
  }
  return { ws, send, close: () => ws.close(), events };
}

async function launchChrome() {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'bio-chrome-'));
  const bin = process.env.CHROME || '/usr/bin/google-chrome';
  const proc = spawn(bin, [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--disable-dev-shm-usage',
    '--remote-debugging-port=9333',
    '--user-data-dir=' + userData,
    'about:blank'
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  let log = '';
  proc.stderr.on('data', d => { log += d; });
  proc.stdout.on('data', d => { log += d; });
  for (let i = 0; i < 80; i++) {
    try {
      const pages = await (await fetch('http://127.0.0.1:9333/json/list')).json();
      if (pages[0] && pages[0].webSocketDebuggerUrl) {
        return { proc, userData, log: () => log, wsUrl: pages[0].webSocketDebuggerUrl };
      }
    } catch (e) {}
    if (proc.exitCode != null) break;
    await sleep(100);
  }
  proc.kill('SIGKILL');
  throw new Error('Chrome не запустился\n' + log.slice(-2000));
}

const SNAP = `(() => {
  const hs = [...document.querySelectorAll('h1')];
  const v = hs.find(h => h.getClientRects().length);
  const act = document.querySelector('header.top .nav a.act');
  const anchor = (id) => {
    const el = document.getElementById(id);
    if (!el) return null;
    return Math.round(el.getBoundingClientRect().top);
  };
  return {
    path: location.pathname,
    hash: location.hash,
    search: location.search,
    title: document.title,
    h1: v ? v.innerText.replace(/\\s+/g, ' ').trim() : '',
    nav: act ? act.getAttribute('data-n') : '',
    hashLinks: [...document.querySelectorAll('a[href^="#/"]')].length,
    sheets: document.styleSheets.length,
    mark: window.__mark || 0,
    kak: anchor('kak-my-rabotaem'),
    cost: anchor('stoimost'),
    text: (document.querySelector('#app') || document.body).innerText.slice(0, 500)
  };
})()`;

async function snap(send) {
  const r = await send('Runtime.evaluate', { expression: SNAP, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 500));
  return r.result.value;
}

async function openAt(send, url, pathExpect) {
  await send('Page.navigate', { url });
  let last = null;
  for (let i = 0; i < 50; i++) {
    await sleep(200);
    try { last = await snap(send); }
    catch (e) { continue; }
    if (!last) continue;
    if (decodeURI(last.path) === pathExpect && last.title.endsWith('— Биологика') && !last.hash) return last;
  }
  throw new Error('Страница не открылась: ' + url + ' ' + JSON.stringify(last));
}

async function browserChecks(port, routes) {
  const base = 'http://127.0.0.1:' + port;
  const chrome = await launchChrome();
  const client = cdp(chrome.wsUrl);
  const failures = [];
  const checked = [];
  try {
    await client.send('Page.enable');
    await client.send('Runtime.enable');
    const home = await openAt(client.send, base + '/', '/');
    if (!home.title.includes(EXPECT['/']) || home.hashLinks) failures.push('главная: ' + JSON.stringify(home));
    else checked.push('/');
    await client.send('Runtime.evaluate', { expression: 'window.__mark=1', returnByValue: true });
    const clicked = await client.send('Runtime.evaluate', {
      expression: `(() => { const a = document.querySelector('header.top .nav a[href="/obekty"]'); a.click(); return a.getAttribute('href'); })()`,
      returnByValue: true
    });
    await sleep(100);
    const catalog = await snap(client.send);
    if (catalog.path !== '/obekty' || catalog.hash || catalog.mark !== 1 || !catalog.h1.includes('Дома и квартиры')) {
      failures.push('клик в шапке не открыл /obekty без перезагрузки: ' + JSON.stringify(catalog) + ' href ' + clicked.result.value);
    } else checked.push('клик /obekty без перезагрузки');
    const card = await client.send('Runtime.evaluate', {
      expression: `(() => { const a = document.querySelector('#app a[href="/obekty/moya-legenda"]'); if(!a) return ''; a.click(); return a.getAttribute('href'); })()`,
      returnByValue: true
    });
    await sleep(120);
    const objectPage = await snap(client.send);
    if (objectPage.path !== '/obekty/moya-legenda' || objectPage.hash || objectPage.mark !== 1 || !objectPage.h1.includes('Моя Легенда')) {
      failures.push('клик по карточке: ' + JSON.stringify(objectPage) + ' ' + card.result.value);
    } else checked.push('клик /obekty/moya-legenda');
    if (!objectPage.text.includes('Яндекс') && !(await client.send('Runtime.evaluate', {
      expression: `!!document.querySelector('a[href*="yandex.ru/maps"][target="_blank"]')`,
      returnByValue: true
    })).result.value) failures.push('внешняя ссылка на карты пропала');
    await client.send('Runtime.evaluate', { expression: 'history.back()', returnByValue: true });
    let back = null;
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      back = await snap(client.send);
      if (back.path === '/obekty' && back.mark === 1 && back.h1.includes('Дома и квартиры')) break;
    }
    if (!back || back.path !== '/obekty' || back.mark !== 1) failures.push('назад не вернуло каталог: ' + JSON.stringify(back));
    else checked.push('назад на /obekty');
    await client.send('Page.reload', { ignoreCache: true });
    let reloaded = null;
    for (let i = 0; i < 50; i++) {
      await sleep(200);
      try { reloaded = await snap(client.send); } catch (e) { continue; }
      if (reloaded && reloaded.path === '/obekty' && reloaded.title.endsWith('— Биологика') && reloaded.h1.includes('Дома и квартиры') && reloaded.mark === 0) break;
    }
    if (!reloaded || reloaded.path !== '/obekty' || !reloaded.h1.includes('Дома и квартиры')) {
      failures.push('обновление /obekty: ' + JSON.stringify(reloaded));
    } else checked.push('обновление /obekty');

    for (const route of routes) {
      if (LEGACY_DEMO.includes(route) || LEGACY_ZHURNAL_ROUTES.includes(route)) continue;
      const page = await openAt(client.send, base + encodeURI(route), route);
      const needle = EXPECT[route];
      const shown = page.title + ' ' + page.h1;
      if (page.hashLinks || !page.sheets) {
        failures.push(route + ' hashLinks=' + page.hashLinks + ' sheets=' + page.sheets);
        continue;
      }
      if (!shown.includes(needle)) {
        failures.push(route + ' не содержит «' + needle + '»: ' + page.title + ' / ' + page.h1);
        continue;
      }
      if (route === '/my/kak-my-rabotaem' && page.nav !== 'kak') {
        failures.push(route + ' пункт меню ' + page.nav);
        continue;
      }
      checked.push(route);
    }

    const slash = await openAt(client.send, base + '/obekty/', '/obekty');
    if (slash.path !== '/obekty' || slash.hash || !slash.h1.includes('Дома и квартиры')) {
      failures.push('слэш на конце: ' + JSON.stringify(slash));
    } else checked.push('/obekty/ → /obekty');

    const filtered = await openAt(client.send, base + '/obekty?place=kislovodsk', '/obekty');
    if (filtered.search !== '?place=kislovodsk' || !filtered.text.includes('Кисловодск')) {
      failures.push('фильтр каталога: ' + JSON.stringify(filtered));
    } else checked.push('/obekty?place=kislovodsk');

    const legacy = await openAt(client.send, base + '/#/mesta/kislovodsk', '/mesta/kislovodsk');
    if (legacy.path !== '/mesta/kislovodsk' || legacy.hash || !legacy.h1.includes('Кисловодск')) {
      failures.push('старый адрес с #: ' + JSON.stringify(legacy));
    } else checked.push('/#/mesta/kislovodsk → /mesta/kislovodsk');

    const legacyForm = await openAt(client.send, base + '/#/forma?way=max', '/forma');
    if (legacyForm.path !== '/forma' || legacyForm.search !== '?way=max' || legacyForm.hash) {
      failures.push('старая форма: ' + JSON.stringify(legacyForm));
    } else checked.push('/#/forma?way=max → /forma?way=max');

    const how = await openAt(client.send, base + '/my/kak-my-rabotaem', '/my/kak-my-rabotaem');
    if (how.nav !== 'kak' || how.kak == null || Math.abs(how.kak) > 120) {
      failures.push('якорь как мы работаем: ' + JSON.stringify(how));
    } else checked.push('/my/kak-my-rabotaem якорь');

    const cost = await openAt(client.send, base + '/my/stoimost/', '/my/stoimost');
    if (decodeURI(cost.path) !== '/my/stoimost' || cost.cost == null || Math.abs(cost.cost) > 120) {
      failures.push('якорь стоимость: ' + JSON.stringify(cost));
    } else checked.push('/my/stoimost/ якорь');

    // ---- Моя Легенда: страница по шаблону 02 (канон 12.12.2026) ----
    const artDir = process.env.ARTIFACTS_DIR || '/opt/cursor/artifacts';
    fs.mkdirSync(artDir, { recursive: true });
    const ev = (expression) => client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }).then(r => { if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result.value; });
    await client.send('Runtime.enable'); await client.send('Log.enable');
    await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    client.events.length = 0;
    await openAt(client.send, base + '/obekty/moya-legenda', '/obekty/moya-legenda');
    await sleep(600);
    const legend = await ev(`(() => {
      const app = document.querySelector('#app');
      const own = app.innerText;
      const img = document.querySelector('#mainph img');
      return {own, html: app.innerHTML, src: img ? img.getAttribute('src') : '', tag: (document.querySelector('#mainph .tag')||{}).textContent||'', h2: [...app.querySelectorAll('h2')].map(h => h.textContent.trim())};
    })()`);
    const wantH2 = ['Наш взгляд на объект','Профиль среды объекта','Место вокруг объекта','Основные характеристики','Планировки','Карта и как добраться','Возможные сценарии','Фотографии и связанные материалы','Обсудить ваш запрос','Прозрачность сведений'];
    if (JSON.stringify(legend.h2) !== JSON.stringify(wantH2)) failures.push('Моя Легенда: порядок разделов ' + JSON.stringify(legend.h2));
    const need = ['Жилой комплекс «Моя Легенда»','Кисловодск','Рельеф','Вода','Ветер','Солнце','Ландшафт','Шум','ГК «ЮгСтройИнвест»','Многоквартирный жилой дом','эскроу в Сбербанке','I квартал 2030','30.04.2030','№ 26-001059, 26-001060, 26-001061, 26-001064, 26-001065','Студия · 27,3 м²','1-комнатная · 34,7 м²','1-комнатная · 45,3 м²','2-комнатная · 55,5 м²','2-комнатная · 71,3 м²','3-комнатная · 86,1 м²','3-комнатная · 96,8 м²','Цены по запросу','Цены — по запросу','Уточнить объект','Обсудить ваш запрос','Постоянная жизнь','Вторая резиденция','Удалённая работа','Аренда','12.12.2026','Спецавтохозяйство','Виктор','Бионик'];
    const ownLc = legend.own.toLowerCase();
    const miss = need.filter(s => !ownLc.includes(s.toLowerCase()));
    const ban = ['млн','₽','руб','ИНН','кадастров','Нашу работу оплачивает застройщик','OpenStreetMap','OSM','ODbL','Кому подойдёт','Кому может подойти','Литер','Вера,','Из командного разбора','Из диалога команды','Похожие объекты','предсказуем','7,4','22,4','Паспорт объекта'].filter(s => (legend.own + legend.html.replace(/<[^>]+>/g, ' ')).toLowerCase().includes(s.toLowerCase()));
    const rangeRows = (legend.own.match(/от\s*\d+[,.]?\d*\s*до\s*\d+[,.]?\d*\s*м/g) || []).length + (legend.own.match(/\d+[,.]\d\s*[–-]\s*\d+[,.]\d\s*м²/g) || []).length;
    if (miss.length || ban.length || rangeRows || !String(legend.src).includes('/media/ml/ml-site-hero-1920x860_bez-podpisi.jpg') || legend.tag !== 'Визуализация застройщика') {
      failures.push('Моя Легенда: нет [' + miss.join(', ') + '] лишнее [' + ban.join(', ') + '] диапазонов=' + rangeRows + ' src=' + legend.src + ' tag=' + legend.tag);
    } else checked.push('текст и 10 разделов /obekty/moya-legenda, без цен, ИНН, кадастра, OSM и запрещённой фразы');
    const voices = await ev("[...document.querySelectorAll('#s2 .voice b')].map(b => b.childNodes[0].textContent.trim())");
    const voiceImgs = await ev("[...document.querySelectorAll('#s2 .voice .rp img')].map(i => ({c: i.className, ok: i.complete && i.naturalWidth > 0, bg: getComputedStyle(i).backgroundImage.slice(0, 30)}))");
    if (JSON.stringify(voices) !== JSON.stringify(['Виктор','Мария','Диана','Бионик']) || voiceImgs.length !== 4 || voiceImgs.some(v => !v.ok || !v.bg.startsWith('url('))) failures.push('Моя Легенда, раздел 2: подписи ' + JSON.stringify(voices) + ' портреты ' + JSON.stringify(voiceImgs));
    else checked.push('раздел 2: подписи Виктор, Мария, Диана, Бионик, 4 портрета загружены');
    const cityLink = await ev("!!document.querySelector('#app a[href=\"/mesta/kislovodsk\"]') && !!document.querySelector('#app a[href=\"/zhurnal/moya-legenda\"]') && !!document.querySelector('#app a[href=\"/my\"]')");
    if (!cityLink) failures.push('Моя Легенда: нет ссылок /mesta/kislovodsk, /zhurnal/moya-legenda, /my'); else checked.push('ссылки /mesta/kislovodsk, /zhurnal/moya-legenda, /my');
    // картинки: все <img> на странице, 7 пар 3D/2D, карты
    const imgs = await ev(`(async () => {
      const plans = JSON.parse(document.querySelector('#plandata').textContent);
      const srcs = new Set([...document.querySelectorAll('#app img')].map(i => i.getAttribute('src')).filter(s => s && !s.startsWith('data:')));
      plans.forEach(p => { srcs.add(p.a); srcs.add(p.b); });
      document.querySelectorAll('#app source').forEach(s => srcs.add(s.getAttribute('srcset')));
      const out = [];
      for (const s of srcs) { const r = await fetch(s); const b = await r.arrayBuffer(); out.push({s, st: r.status, n: b.byteLength, ct: r.headers.get('content-type')}); }
      return {out, plans: plans.length};
    })()`);
    const badImg = imgs.out.filter(x => x.st !== 200 || x.n < 5000 || !/^image\//.test(x.ct || ''));
    const nPlanFiles = imgs.out.filter(x => /\/ml-plan-/.test(x.s)).length;
    const mapFiles = ['ml-site-karta-01-gde-eto-16x9-1600x900.jpg','ml-site-karta-01-gde-eto-4x3-1200x900.jpg','ml-site-karta-02-vnutri-mesta-16x9-1600x900.jpg','ml-site-karta-02-vnutri-mesta-4x3-1200x900.jpg'];
    const mapsOk = mapFiles.every(f => imgs.out.some(x => x.s.endsWith(f) && x.st === 200));
    const osmImg = imgs.out.filter(x => /osm|openstreet|odbl/i.test(x.s));
    if (badImg.length || imgs.plans !== 7 || nPlanFiles !== 14 || !mapsOk || osmImg.length) failures.push('Моя Легенда, картинки: bad=' + JSON.stringify(badImg) + ' планов=' + imgs.plans + ' файлов планов=' + nPlanFiles + ' карты=' + mapsOk + ' osm=' + JSON.stringify(osmImg));
    else checked.push('картинки: ' + imgs.out.length + ' файлов HTTP 200, 7 пар 3D/2D (14 файлов), 4 карты Златы, OSM-файлов нет');
    // плитка 3D, -v2
    const tiles = await ev("[...document.querySelectorAll('#app .ptile')].map(t => ({cap: t.querySelector('b').textContent, src: t.querySelector('img').getAttribute('src')}))");
    const v2 = ['45-3','55-5','86-1'];
    const tilesOk = tiles.length === 7 && tiles.every(t => t.src.includes('-3d-')) && v2.every(k => tiles.some(t => t.src.includes('-' + k + '-3d-') && t.src.endsWith('-v2.webp'))) && tiles.filter(t => t.src.endsWith('-v2.webp')).length === 3;
    if (!tilesOk) failures.push('Моя Легенда, плитка: ' + JSON.stringify(tiles)); else checked.push('плитка планировок: 7 плиток, первой стоит 3D, -v2 у 45,3 / 55,5 / 86,1');
    // карта: две вкладки
    const mapState = await ev(`(() => {
      const box = document.querySelector('#app .mapbox');
      const tabs = [...box.querySelectorAll('[data-mt]')].map(b => b.textContent.trim());
      const w = box.querySelector('.mv.where'), i = box.querySelector('.mv.inside');
      const pic = x => ({img: x.querySelector('img').getAttribute('src'), src4x3: x.querySelector('source').getAttribute('srcset')});
      return {tabs, where: pic(w), inside: pic(i), svg: box.querySelectorAll('svg').length};
    })()`);
    if (JSON.stringify(mapState.tabs) !== JSON.stringify(['Где это','Внутри места']) || !mapState.where.img.endsWith('ml-site-karta-01-gde-eto-16x9-1600x900.jpg') || !mapState.where.src4x3.endsWith('ml-site-karta-01-gde-eto-4x3-1200x900.jpg') || !mapState.inside.img.endsWith('ml-site-karta-02-vnutri-mesta-16x9-1600x900.jpg') || !mapState.inside.src4x3.endsWith('ml-site-karta-02-vnutri-mesta-4x3-1200x900.jpg') || mapState.svg) failures.push('Моя Легенда, карта: ' + JSON.stringify(mapState));
    else checked.push('.mapbox: вкладки «Где это» / «Внутри места», 16:9 десктоп и 4:3 мобильная модалка — карты Златы');
    // консоль
    const consoleErrs = client.events.filter(e => (e.method === 'Runtime.exceptionThrown') || (e.method === 'Runtime.consoleAPICalled' && e.params.type === 'error') || (e.method === 'Log.entryAdded' && e.params.entry.level === 'error')).map(e => JSON.stringify(e.params).slice(0, 200));
    if (consoleErrs.length) failures.push('Моя Легенда, консоль: ' + consoleErrs.join(' | ')); else checked.push('консоль без ошибок на /obekty/moya-legenda');
    // скриншоты
    await ev("(()=>{const s=document.createElement('style');s.textContent='.cookies,#bion{display:none!important}';document.head.appendChild(s)})()");
    const fullH = await ev('Math.ceil(document.documentElement.scrollHeight)');
    await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: fullH, deviceScaleFactor: 1, mobile: false });
    await ev("document.querySelectorAll('img[loading=lazy]').forEach(i => i.loading='eager')");
    await sleep(1200);
    await ev('scrollTo(0,0)');
    const shotFull = await client.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artDir, '01-obekty-moya-legenda-full-desktop.png'), Buffer.from(shotFull.data, 'base64'));
    async function clipShot(sel, file, pad) {
      const r = await ev("(() => { const e = document.querySelector(" + JSON.stringify(sel) + "); const b = e.getBoundingClientRect(); return {x: 0, y: b.top + scrollY, w: innerWidth, h: b.height}; })()");
      const s = await client.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: 0, y: Math.max(0, r.y - (pad || 0)), width: r.w, height: r.h + (pad || 0), scale: 1 } });
      fs.writeFileSync(path.join(artDir, file), Buffer.from(s.data, 'base64'));
    }
    await clipShot('#planirovki', '02-planirovki-plitka-3d.png');
    await clipShot('#s2', '08-nash-vzglyad-4-podpisi.png');
    await clipShot('#s6', '04-karta-i-kak-dobratsya-where.png');
    await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    // попап: 3D -> 2D
    await ev("document.querySelector('#planirovki').scrollIntoView()");
    const pop = await ev(`(async () => {
      const w = ms => new Promise(r => setTimeout(r, ms));
      const res = [];
      const tilesEl = [...document.querySelectorAll('.ptile')];
      for (let i = 0; i < tilesEl.length; i++) {
        tilesEl[i].click();
        const m = document.querySelector('#planmodal');
        const img = m.querySelector('#planimg');
        const s3 = img.getAttribute('src');
        await w(150);
        const l3 = img.complete && img.naturalWidth > 0;
        const cap = m.querySelector('figcaption').textContent;
        const src3 = !!document.querySelector('.ptile .src');
        m.querySelector('[data-pm="2d"]').click();
        const s2 = img.getAttribute('src');
        await w(250);
        const l2 = img.complete && img.naturalWidth > 0;
        const cap2 = m.querySelector('figcaption').textContent;
        res.push({open: m.classList.contains('open'), s3, s2, l3, l2, cap, cap2, src3, first3d: s3.includes('-3d-'), is2d: s2.includes('-2d-')});
        m.querySelector('.x').click();
      }
      return res;
    })()`);
    const popBad = pop.filter(p => !p.open || !p.first3d || !p.is2d || !p.l3 || !p.l2 || /Планировка застройщика|Иллюстрация|По схеме застройщика|перерисовка/.test(p.cap + ' ' + p.cap2) || p.cap !== p.cap2 || p.src3);
    if (pop.length !== 7 || popBad.length) failures.push('Моя Легенда, попап: ' + JSON.stringify(popBad)); else checked.push('попап: клик по каждой из 7 плиток открывает 3D, переключатель на 2D, подписи источника нет ни под планом, ни на плитках');
    // скриншоты попапа (плитка 2 — студия 27,3 узкая и плитка 45,3 -v2)
    for (const [idx, nm] of [[0, '27-3'], [2, '45-3']]) {
      await ev("document.querySelectorAll('.ptile')[" + idx + "].click()");
      await sleep(700);
      const a = await client.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(artDir, '03-popup-' + nm + '-3d.png'), Buffer.from(a.data, 'base64'));
      await ev("document.querySelector('#planmodal [data-pm=\"2d\"]').click()");
      await sleep(700);
      const b = await client.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(artDir, '03-popup-' + nm + '-2d.png'), Buffer.from(b.data, 'base64'));
      await ev("document.querySelector('#planmodal .x').click()");
    }
    // вкладка «Внутри места»
    await ev("document.querySelector('#s6 [data-mt=\"inside\"]').click()");
    await sleep(500);
    await clipShot('#s6', '05-karta-i-kak-dobratsya-inside.png');
    await ev("document.querySelector('#s6 .mapbox').scrollIntoView({block:'center'})");
    await sleep(300);
    const mbR = await ev("(() => { const b = document.querySelector('#s6 .mapbox').getBoundingClientRect(); return {x: b.left, y: b.top + scrollY, w: b.width, h: b.height}; })()");
    for (const [tab, nm] of [['where', 'where'], ['inside', 'inside']]) {
      await ev("document.querySelector('#s6 [data-mt=\"" + tab + "\"]').click()");
      await sleep(400);
      const s = await client.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: true, clip: { x: mbR.x, y: mbR.y, width: mbR.w, height: mbR.h, scale: 1 } });
      fs.writeFileSync(path.join(artDir, '06-mapbox-' + nm + '.png'), Buffer.from(s.data, 'base64'));
    }
    checked.push('скриншоты: ' + artDir);
    // мобильная версия (390×844): блок карты без перекрытий + клик по самой карте открывает полноразмерный #mapmodal с зумом и скрытым Биоником
    await client.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await openAt(client.send, base + '/obekty/moya-legenda', '/obekty/moya-legenda');
    await sleep(500);
    await ev("(()=>{const s=document.createElement('style');s.textContent='.cookies{display:none!important}';document.head.appendChild(s)})()");
    await ev(`(async () => {
      const box = document.querySelector('#s6 .mapbox');
      const im = box.querySelector('img');
      if (im) { im.loading = 'eager'; await im.decode().catch(()=>{}); }
      const y = box.getBoundingClientRect().top + window.scrollY - 96;
      window.scrollTo({top: Math.max(0, y), behavior: 'instant'});
    })()`);
    await sleep(400);
    const mobPre = await ev(`(() => {
      const box = document.querySelector('#s6 .mapbox');
      const tabs = box.querySelector('.maptabs').getBoundingClientRect();
      const img = box.querySelector('.mv.where img').getBoundingClientRect();
      const openBtn = box.querySelector('.mapopen').getBoundingClientRect();
      return {
        tabsAboveImg: tabs.bottom <= img.top + 1,
        btnBelowImg: openBtn.top >= img.bottom - 1,
        imgRatio: +(img.width / img.height).toFixed(2),
        ow: document.documentElement.scrollWidth
      };
    })()`);
    const msBlock = await client.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artDir, '07a-mobile-mapblock-390.png'), Buffer.from(msBlock.data, 'base64'));
    const mob = await ev(`(async () => {
      document.querySelector('#s6 .mv.where').click();
      await new Promise(r => setTimeout(r, 600));
      const m = document.querySelector('#mapmodal');
      const img = m.querySelector('img');
      const bion = document.querySelector('#bion');
      const bionDisp = bion ? getComputedStyle(bion).display : 'none';
      const cur = img.currentSrc || img.src;
      const rw = Math.round(img.getBoundingClientRect().width);
      return {open: m.classList.contains('open'), cur, ok: img.complete && img.naturalWidth > 0, nw: img.naturalWidth, nh: img.naturalHeight, rw, bionDisp, ow: document.documentElement.scrollWidth};
    })()`);
    if (!mobPre.tabsAboveImg || !mobPre.btnBelowImg || mobPre.ow > 391 || !mob.open || !mob.cur.includes('4x3-1200x900') || !mob.ok || mob.rw < 1000 || mob.bionDisp !== 'none' || mob.ow > 391) {
      failures.push('Моя Легенда, мобильная карта: ' + JSON.stringify({mobPre, mob}));
    } else {
      checked.push('мобильная карта (390×844): вкладки над картой, кнопка под картой, клик по карте открывает #mapmodal в ' + mob.rw + 'px (' + mob.nw + '×' + mob.nh + '), Бионик скрыт');
      const ms = await client.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(artDir, '07-mobile-mapmodal-4x3.png'), Buffer.from(ms.data, 'base64'));
    }
    await ev("document.querySelector('#mapmodal .x').click()");
    await client.send('Emulation.clearDeviceMetricsOverride');
    await client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });

    await openAt(client.send, base + '/zhurnal/moya-legenda', '/zhurnal/moya-legenda');
    const article = (await client.send('Runtime.evaluate', {
      expression: `(() => {
        const t = document.querySelector('#app').innerText;
        const imgs = [...document.querySelectorAll('#app img')].map(i => ({src: i.getAttribute('src')||'', ok: i.complete && i.naturalWidth > 0}));
        return {t, imgs, link: !!document.querySelector('#app a[href="/obekty/moya-legenda"]')};
      })()`,
      returnByValue: true
    })).result.value;
    const artMiss = ['7,4 до 22,4', 'квартал на опушке гор', 'Виктор'].filter(x => !article.t.includes(x));
    const artBan = ['[цена', '[подпись', '[после'].filter(x => article.t.includes(x));
    const mlImgs = article.imgs.filter(i => i.src.includes('/media/ml/'));
    if (artMiss.length || artBan.length || !article.link || mlImgs.length < 4 || mlImgs.some(i => !i.ok)) {
      failures.push('Статья МЛ: нет [' + artMiss.join(', ') + '] лишнее [' + artBan.join(', ') + '] link=' + article.link + ' mlImgs=' + JSON.stringify(mlImgs));
    } else checked.push('статья /zhurnal/moya-legenda (текст, цена, 4 кадра)');
    await client.send('Runtime.evaluate', { expression: 'scrollTo(0,0)', returnByValue: true });
    await sleep(300);
    const ashot = await client.send('Page.captureScreenshot', { format: 'png' });
    fs.writeFileSync(path.join(artDir, 'moya-legenda-article.png'), Buffer.from(ashot.data, 'base64'));
    checked.push('скриншот ' + path.join(artDir, 'moya-legenda-article.png'));

    await openAt(client.send, base + '/zhurnal/titul', '/zhurnal/titul');
    { const a = (await client.send('Runtime.evaluate', { expression: `(() => {
        const t = document.querySelector('#app').innerText;
        const imgs = [...document.querySelectorAll('#app img')].map(i => ({src: i.getAttribute('src')||'', ok: i.complete && i.naturalWidth > 0}));
        return {t, imgs, link: !!document.querySelector('#app a[href="/obekty/titul"]')};
      })()`, returnByValue: true })).result.value;
      const miss = ["от которого Кисловодск начинается пешком"].filter(x => !a.t.includes(x));
      const ban = ['₽', 'млн', '[цена', '[подпись', '[после', '/obekty/titul.'].filter(x => a.t.includes(x));
      const own = a.imgs.filter(i => i.src.includes('/media/titul/'));
      if (miss.length || ban.length || !a.link || own.length < 4 || own.some(i => !i.ok)) failures.push('Статья titul: нет [' + miss.join(', ') + '] лишнее [' + ban.join(', ') + '] link=' + a.link + ' imgs=' + JSON.stringify(own));
      else checked.push('статья /zhurnal/titul (текст, без цен, ' + own.length + ' кадра, ссылка /obekty/titul)'); }

    await openAt(client.send, base + '/zhurnal/volna', '/zhurnal/volna');
    { const a = (await client.send('Runtime.evaluate', { expression: `(() => {
        const t = document.querySelector('#app').innerText;
        const imgs = [...document.querySelectorAll('#app img')].map(i => ({src: i.getAttribute('src')||'', ok: i.complete && i.naturalWidth > 0}));
        return {t, imgs, link: !!document.querySelector('#app a[href="/obekty/volna"]')};
      })()`, returnByValue: true })).result.value;
      const miss = ["дом, у которого есть свой берег"].filter(x => !a.t.includes(x));
      const ban = ['₽', 'млн', '[цена', '[подпись', '[после', '/obekty/volna.'].filter(x => a.t.includes(x));
      const own = a.imgs.filter(i => i.src.includes('/media/volna/'));
      if (miss.length || ban.length || !a.link || own.length < 4 || own.some(i => !i.ok)) failures.push('Статья volna: нет [' + miss.join(', ') + '] лишнее [' + ban.join(', ') + '] link=' + a.link + ' imgs=' + JSON.stringify(own));
      else checked.push('статья /zhurnal/volna (текст, без цен, ' + own.length + ' кадра, ссылка /obekty/volna)'); }

    await openAt(client.send, base + '/zhurnal/zhivopisnyj', '/zhurnal/zhivopisnyj');
    { const a = (await client.send('Runtime.evaluate', { expression: `(() => {
        const t = document.querySelector('#app').innerText;
        const imgs = [...document.querySelectorAll('#app img')].map(i => ({src: i.getAttribute('src')||'', ok: i.complete && i.naturalWidth > 0}));
        return {t, imgs, link: !!document.querySelector('#app a[href="/obekty/zhivopisnyj"]')};
      })()`, returnByValue: true })).result.value;
      const miss = ["квартал, над которым стоит Бештау"].filter(x => !a.t.includes(x));
      const ban = ['₽', 'млн', '[цена', '[подпись', '[после', '/obekty/zhivopisnyj.'].filter(x => a.t.includes(x));
      const own = a.imgs.filter(i => i.src.includes('/media/zhivopisnyj/'));
      if (miss.length || ban.length || !a.link || own.length < 4 || own.some(i => !i.ok)) failures.push('Статья zhivopisnyj: нет [' + miss.join(', ') + '] лишнее [' + ban.join(', ') + '] link=' + a.link + ' imgs=' + JSON.stringify(own));
      else checked.push('статья /zhurnal/zhivopisnyj (текст, без цен, ' + own.length + ' кадра, ссылка /obekty/zhivopisnyj)'); }

    await openAt(client.send, base + '/zhurnal/lermontov-park', '/zhurnal/lermontov-park');
    { const a = (await client.send('Runtime.evaluate', { expression: `(() => {
        const t = document.querySelector('#app').innerText;
        const imgs = [...document.querySelectorAll('#app img')].map(i => ({src: i.getAttribute('src')||'', ok: i.complete && i.naturalWidth > 0}));
        return {t, imgs, link: !!document.querySelector('#app a[href="/obekty/lermontov-park"]')};
      })()`, returnByValue: true })).result.value;
      const miss = ["квартал под открытым небом Предгорья"].filter(x => !a.t.includes(x));
      const ban = ['₽', 'млн', '[цена', '[подпись', '[после', '/obekty/lermontov-park.'].filter(x => a.t.includes(x));
      const own = a.imgs.filter(i => i.src.includes('/media/lermontov-park/'));
      if (miss.length || ban.length || !a.link || own.length < 4 || own.some(i => !i.ok)) failures.push('Статья lermontov-park: нет [' + miss.join(', ') + '] лишнее [' + ban.join(', ') + '] link=' + a.link + ' imgs=' + JSON.stringify(own));
      else checked.push('статья /zhurnal/lermontov-park (текст, без цен, ' + own.length + ' кадра, ссылка /obekty/lermontov-park)'); }

    await openAt(client.send, base + '/zhurnal/novyj-pyatigorsk', '/zhurnal/novyj-pyatigorsk');
    { const a = (await client.send('Runtime.evaluate', { expression: `(() => {
        const t = document.querySelector('#app').innerText;
        const imgs = [...document.querySelectorAll('#app img')].map(i => ({src: i.getAttribute('src')||'', ok: i.complete && i.naturalWidth > 0}));
        return {t, imgs, link: !!document.querySelector('#app a[href="/obekty/novyj-pyatigorsk"]')};
      })()`, returnByValue: true })).result.value;
      const miss = ["город для своих и гора над крышами"].filter(x => !a.t.includes(x));
      const ban = ['₽', 'млн', '[цена', '[подпись', '[после', '/obekty/novyj-pyatigorsk.'].filter(x => a.t.includes(x));
      const own = a.imgs.filter(i => i.src.includes('/media/novy-pyatigorsk/'));
      if (miss.length || ban.length || !a.link || own.length < 4 || own.some(i => !i.ok)) failures.push('Статья novyj-pyatigorsk: нет [' + miss.join(', ') + '] лишнее [' + ban.join(', ') + '] link=' + a.link + ' imgs=' + JSON.stringify(own));
      else checked.push('статья /zhurnal/novyj-pyatigorsk (текст, без цен, ' + own.length + ' кадра, ссылка /obekty/novyj-pyatigorsk)'); }

    // Удалённые демо-объекты: старый адрес открывается и ведёт на каталог /obekty.
    // Снятые демо-статьи журнала и рубрика «Владение»: старый адрес открывается и ведёт на /zhurnal.
    for (const old of LEGACY_ZHURNAL_ROUTES) {
      const moved = await openAt(client.send, base + encodeURI(old), '/zhurnal');
      if (moved.hash || !moved.h1.includes('О местах, домах и жизни')) failures.push('старый адрес ' + old + ' не ведёт на /zhurnal: ' + JSON.stringify(moved));
      else checked.push(old + ' → /zhurnal');
    }
    // В разметке главной и журнала нет живых ссылок на снятые адреса; остальные 10 статей открываются.
    for (const pg of ['/', '/zhurnal']) {
      await openAt(client.send, base + pg, pg);
      const hrefs = (await client.send('Runtime.evaluate', { expression: "[...document.querySelectorAll('#app a[href]')].map(a => a.getAttribute('href'))", returnByValue: true })).result.value;
      const bad = hrefs.filter(h => LEGACY_ZHURNAL_ROUTES.includes(decodeURI(h.split('?')[0])));
      if (bad.length) failures.push('на ' + pg + ' остались ссылки на снятые статьи: ' + bad.join(', '));
      else checked.push(pg + ' без ссылок на снятые статьи');
    }
    for (const id of KEPT_ARTICLES) {
      const pg = await openAt(client.send, base + '/zhurnal/' + id, '/zhurnal/' + id);
      if (!pg.h1) failures.push('статья /zhurnal/' + id + ' без заголовка'); else checked.push('статья /zhurnal/' + id + ' открывается');
    }
    for (const old of LEGACY_DEMO) {
      const moved = await openAt(client.send, base + old, '/obekty');
      if (moved.hash || !moved.h1.includes('Дома и квартиры')) failures.push('старый адрес ' + old + ' не ведёт на /obekty: ' + JSON.stringify(moved));
      else checked.push(old + ' → /obekty');
    }

    // ---- Остальные ЖК: планировки без подписи источника, ЛП без 34,0, Титул без неподтверждённой террасы ----
    await client.send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1000, deviceScaleFactor: 1, mobile: false });
    const SRC_RE = /Планировка застройщика|Иллюстрация \(ИИ\)|По схеме застройщика|перерисовка/;
    const PLAN_PAGES = [['/obekty/novyj-pyatigorsk', 3], ['/obekty/lermontov-park', 11], ['/obekty/zhivopisnyj', null], ['/obekty/volna', 5], ['/obekty/titul', null], ['/obekty/azimut', 4]];
    for (const [route, expectN] of PLAN_PAGES) {
      await openAt(client.send, base + route, route);
      await sleep(500);
      const pp = await ev(`(async () => {
        const w = ms => new Promise(r => setTimeout(r, ms));
        const sec = document.querySelector('#planirovki');
        const tiles = [...document.querySelectorAll('.ptile')];
        const data = JSON.parse(document.querySelector('#plandata').textContent);
        const res = {n: tiles.length, nd: data.length, secText: sec ? sec.textContent : '', labels: tiles.map(t => t.querySelector('b').textContent), aria: tiles.map(t => t.getAttribute('aria-label')), tileSrc: !!document.querySelector('.ptile .src'), pop: []};
        for (let i = 0; i < tiles.length; i++) {
          tiles[i].click();
          const m = document.querySelector('#planmodal');
          const c3 = m.querySelector('figcaption').textContent;
          m.querySelector('[data-pm="2d"]').click();
          await w(40);
          const c2 = m.querySelector('figcaption').textContent;
          res.pop.push({open: m.classList.contains('open'), c3, c2, label: tiles[i].querySelector('b').textContent, sw: m.querySelectorAll('[data-pm]').length});
          m.querySelector('.x').click();
        }
        res.pageText = document.body.innerText;
        return res;
      })()`);
      const bad = [];
      if (!pp.n || pp.n !== pp.nd || (expectN && pp.n !== expectN)) bad.push('плиток ' + pp.n + '/' + pp.nd);
      if (pp.tileSrc || SRC_RE.test(pp.secText)) bad.push('подпись источника на плитках/в разделе');
      const popBad = pp.pop.filter(p => !p.open || p.sw !== 2 || SRC_RE.test(p.c3 + ' ' + p.c2) || p.c3 !== p.label || p.c2 !== p.label);
      if (popBad.length) bad.push('попап: ' + JSON.stringify(popBad.slice(0, 2)));
      if (route === '/obekty/lermontov-park') {
        if (/34,0/.test(pp.pageText) || pp.labels.some(l => /34,0/.test(l)) || pp.aria.some(l => /34,0/.test(l))) bad.push('на странице ЛП осталось 34,0');
        if (!pp.labels.includes('Евро-2 · площадь уточняется')) bad.push('нет подписи «Евро-2 · площадь уточняется»');
        if (!pp.labels.includes('Евро-1 · 22,3 м²') || !pp.labels.includes('Евро-1 · 29,0 м²')) bad.push('нет «Евро-1» у 22,3 / 29,0');
      }
      if (route === '/obekty/titul') {
        if (!pp.labels.includes('Евро-3 · 135,13 м²') || !pp.labels.includes('Евро-1 · 46,49 м²')) bad.push('Титул: нет 135,13 / «Евро-1 · 46,49»');
        if (/174,84/.test(pp.pageText)) bad.push('Титул: цифра террасы 174,84 не сверена с ПД, на странице быть не должна');
      }
      if (bad.length) failures.push(route + ', планировки: ' + bad.join('; '));
      else checked.push(route + ': ' + pp.n + ' плиток, попап 3D/2D без подписи источника' + (route === '/obekty/lermontov-park' ? ', без 34,0' : '') + (route === '/obekty/titul' ? ', без неподтверждённой террасы 174,84' : ''));
    }

    const catalogPage = await openAt(client.send, base + '/obekty', '/obekty');
    const inCatalog = (await client.send('Runtime.evaluate', {
      expression: `!!document.querySelector('#catlist a[href="/obekty/moya-legenda"]')`,
      returnByValue: true
    })).result.value;
    if (!inCatalog || !catalogPage.h1.includes('Дома и квартиры')) failures.push('в каталоге нет карточки Моя Легенда');
    else checked.push('карточка в каталоге /obekty');

    await client.send('Emulation.setScriptExecutionDisabled', { value: true });
    await client.send('Page.navigate', { url: base + '/obekty/tikhiy-sklon' });
    let plain = null;
    for (let i = 0; i < 40; i++) {
      await sleep(150);
      try { plain = await snap(client.send); } catch (e) { continue; }
      if (plain && plain.title) break;
    }
    // Без скрипта переадресации нет: адрес остаётся, страница отдаётся без ошибки.
    if (!plain || plain.path !== '/obekty/tikhiy-sklon' || !plain.title) failures.push('без скрипта: ' + JSON.stringify(plain));
    else checked.push('без скрипта старый адрес /obekty/tikhiy-sklon отдаётся без ошибки');
  } finally {
    client.close();
    chrome.proc.kill('SIGKILL');
    try { fs.rmSync(chrome.userData, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch (e) {}
  }
  if (failures.length) {
    console.error(failures.join('\n'));
    throw new Error('Браузер: ' + failures.length);
  }
  console.log('Браузер, проверено:');
  checked.forEach(item => console.log('  ' + item));
}

async function main() {
  const { server, port, routes } = await start(0);
  try {
    await httpChecks(port, routes);
    await browserChecks(port, routes);
  } finally {
    server.close();
  }
  console.log('Все локальные проверки прошли');
}

main().catch(err => {
  console.error(err && err.stack || err);
  process.exit(1);
});
