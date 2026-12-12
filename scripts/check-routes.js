const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { start } = require('./serve');
const { fallbackStyle } = require('./routes');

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
  '/obekty/tikhiy-sklon': 'Тихий склон',
  '/obekty/moya-legenda': 'Моя Легенда',
  '/obekty/posyolok-beshtau': 'Посёлок у Бештау',
  '/obekty/kvartal-mashuk': 'Квартал у Машука',
  '/zhurnal': 'Журнал',
  '/zhurnal/kmv-sravnit': 'Кавминводы для жизни',
  '/zhurnal/rashody': 'какие расходы',
  '/zhurnal/zastroyshik': 'спросить у застройщика',
  '/zhurnal/kislovodsk-noyabr': 'вне сезона',
  '/zhurnal/vid-iz-okna': 'Вид из окна',
  '/zhurnal/zheleznovodsk': 'тишина, лес',
  '/zhurnal/moya-legenda': 'квартал на опушке гор',
  '/zhurnal/r/Места': 'Места',
  '/zhurnal/r/Дома': 'Дома',
  '/zhurnal/r/Выбор и проверка': 'Выбор и проверка',
  '/zhurnal/r/Владение': 'Владение',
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
  return { ws, send, close: () => ws.close() };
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
      expression: `(() => { const a = document.querySelector('#app a[href="/obekty/tikhiy-sklon"]'); if(!a) return ''; a.click(); return a.getAttribute('href'); })()`,
      returnByValue: true
    });
    await sleep(120);
    const objectPage = await snap(client.send);
    if (objectPage.path !== '/obekty/tikhiy-sklon' || objectPage.hash || objectPage.mark !== 1 || !objectPage.h1.includes('Тихий склон')) {
      failures.push('клик по карточке: ' + JSON.stringify(objectPage) + ' ' + card.result.value);
    } else checked.push('клик /obekty/tikhiy-sklon');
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

    await openAt(client.send, base + '/obekty/moya-legenda', '/obekty/moya-legenda');
    const legend = (await client.send('Runtime.evaluate', {
      expression: `(() => {
        const app = document.querySelector('#app');
        const own = app.innerText.split('Похожие объекты')[0];
        const img = document.querySelector('#mainph img');
        return {own, src: img ? img.getAttribute('src') : '', tag: (document.querySelector('#mainph .tag')||{}).textContent||''};
      })()`,
      returnByValue: true
    })).result.value;
    const missing = ['Дом и двор','Генплан','Квартиры и планировки','скала Кольцо','Кому может подойти','монолит','эскроу','27,3'].filter(s => !legend.own.includes(s));
    const banned = ['7,4 до 22,4','млн ₽','по запросу','ЮгСтрой','глазами трёх','Из чего складываются','заявлено застройщиком','нужно уточнить','сдача'].filter(s => legend.own.toLowerCase().includes(s.toLowerCase()));
    if (missing.length || banned.length || !String(legend.src).includes('/media/ml/ml-site-hero-1920x860_bez-podpisi.jpg') || legend.tag !== 'Визуализация застройщика') {
      failures.push('Моя Легенда: нет [' + missing.join(', ') + '] лишнее [' + banned.join(', ') + '] src=' + legend.src + ' tag=' + legend.tag);
    } else checked.push('текст и визуал /obekty/moya-legenda');
    await client.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1900, deviceScaleFactor: 1, mobile: false });
    await client.send('Runtime.evaluate', { expression: 'scrollTo(0,0)', returnByValue: true });
    await sleep(300);
    const shot = await client.send('Page.captureScreenshot', { format: 'png' });
    const artDir = process.env.ARTIFACTS_DIR || '/opt/cursor/artifacts';
    fs.mkdirSync(artDir, { recursive: true });
    fs.writeFileSync(path.join(artDir, 'moya-legenda.png'), Buffer.from(shot.data, 'base64'));
    checked.push('скриншот ' + path.join(artDir, 'moya-legenda.png'));
    const planOk = (await client.send('Runtime.evaluate', {
      expression: `(()=>{const b=document.querySelector('[data-plan]');if(!b)return 'нет кнопок планировок';b.click();const m=document.querySelector('#planmodal');const img=m&&m.querySelector('#planimg');const b3=m&&m.querySelector('[data-pm="3d"]');if(!m||!m.classList.contains('open')||!img||!b3)return 'окно или 3D-кнопка не открылись';const s2=img.getAttribute('src');b3.click();const s3=img.getAttribute('src');return s2&&s3&&s2!==s3&&s3.includes('-3d-')?'ok':'не переключилось 2D/3D'})()`,
      returnByValue: true
    })).result.value;
    if (planOk !== 'ok') failures.push('Моя Легенда, планировки: ' + planOk);
    else {
      await sleep(300);
      const pshot = await client.send('Page.captureScreenshot', { format: 'png' });
      fs.writeFileSync(path.join(artDir, 'moya-legenda-plan-popup.png'), Buffer.from(pshot.data, 'base64'));
      checked.push('планировка во всплывающем окне');
      await client.send('Runtime.evaluate', { expression: `document.querySelector('#planmodal .x').click()`, returnByValue: true });
    }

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

    const demo = await openAt(client.send, base + '/obekty/tikhiy-sklon', '/obekty/tikhiy-sklon');
    const demoText = (await client.send('Runtime.evaluate', {
      expression: `document.querySelector('#app').innerText.split('Похожие объекты')[0]`,
      returnByValue: true
    })).result.value;
    if (!demo.h1.includes('Тихий склон') || !demoText.includes('Объект глазами трёх') || !demoText.includes('по запросу') || !demoText.includes('заявлено застройщиком') || !demoText.includes('Из чего складываются')) {
      failures.push('демо-объект потерял блоки: ' + demo.h1);
    } else checked.push('демо «Тихий склон» на месте');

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
      if (plain && plain.h1) break;
    }
    if (!plain || !plain.h1.includes('Тихий склон')) failures.push('без скрипта: ' + JSON.stringify(plain));
    else if (plain.title.includes('Тихий склон')) failures.push('скрипт не отключился: ' + plain.title);
    else checked.push('без скрипта /obekty/tikhiy-sklon');
  } finally {
    client.close();
    chrome.proc.kill('SIGKILL');
    fs.rmSync(chrome.userData, { recursive: true, force: true });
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
