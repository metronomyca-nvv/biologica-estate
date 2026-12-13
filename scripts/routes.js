const fs = require('fs');
const path = require('path');

function topLevelKeys(src, constName) {
  const token = 'const ' + constName + '={';
  const start = src.indexOf(token);
  if (start < 0) throw new Error('В index.html нет ' + constName);
  let i = start + token.length;
  let depth = 1;
  const keys = [];
  while (i < src.length && depth > 0) {
    const c = src[i];
    if (c === "'" || c === '"' || c === '`') {
      const q = c;
      i++;
      let s = '';
      while (i < src.length && src[i] !== q) {
        if (src[i] === '\\') { i++; s += src[i] || ''; }
        else s += src[i];
        i++;
      }
      i++;
      if (depth === 1 && q !== '`') {
        let j = i;
        while (j < src.length && /\s/.test(src[j])) j++;
        if (src[j] === ':') keys.push(s);
      }
      continue;
    }
    if (c === '{') { depth++; i++; continue; }
    if (c === '}') { depth--; i++; continue; }
    if (depth === 1 && /[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      const ident = src.slice(i, j);
      let k = j;
      while (k < src.length && /\s/.test(src[k])) k++;
      if (src[k] === ':') keys.push(ident);
      i = j;
      continue;
    }
    i++;
  }
  if (depth !== 0) throw new Error('Не закрыт объект ' + constName);
  return keys;
}

function rubrics(src) {
  const m = src.match(/const RUBRICS=\[(.*?)\]/);
  if (!m) throw new Error('В index.html нет RUBRICS');
  return [...m[1].matchAll(/'([^']*)'|"([^"]*)"/g)].map(x => x[1] || x[2]);
}

function spageIds(src) {
  return [...src.matchAll(/<section class="spage[^"]*" id="([^"]*)"/g)].map(m => m[1]);
}

function isPagePath(p) {
  if (!p || p[0] !== '/') return false;
  if (p.includes('${') || p.includes('+') || p.includes("'") || p.includes('`')) return false;
  if (p === '/') return true;
  const parts = p.split('/').filter(Boolean);
  if (!parts.length) return false;
  if (parts.some(part => part === '.' || part === '..')) return false;
  if (parts[parts.length - 1].includes('.')) return false;
  return true;
}

// Снятые демо-статьи журнала и опустевшая рубрика «Владение»: старые адреса отдаются и переадресуют на /zhurnal.
const LEGACY_ZHURNAL = ['/zhurnal/vid-iz-okna', '/zhurnal/rashody', '/zhurnal/zastroyshik', '/zhurnal/r/Владение'];

function routesFromHtml(src) {
  const places = topLevelKeys(src, 'PLACES');
  const objects = topLevelKeys(src, 'OBJECTS');
  const mats = topLevelKeys(src, 'MATS');
  const rubs = rubrics(src);
  const ids = spageIds(src);
  const routes = new Set();
  const add = (p) => {
    let decoded = p;
    try { decoded = decodeURI(p); }
    catch (e) { return; }
    if (!isPagePath(decoded) || decoded === '/') return;
    routes.add(decoded.length > 1 ? decoded.replace(/\/+$/, '') : decoded);
  };
  add('/mesta');
  add('/mesta/kmv');
  places.forEach(id => add('/mesta/' + id));
  add('/obekty');
  // Старые адреса удалённых демо-объектов: страница отдаётся и переадресует на каталог /obekty.
  ['tikhiy-sklon', 'posyolok-beshtau', 'kvartal-mashuk'].forEach(id => add('/obekty/' + id));
  objects.forEach(id => add('/obekty/' + id));
  add('/zhurnal');
  mats.forEach(id => add('/zhurnal/' + id));
  rubs.forEach(r => add('/zhurnal/r/' + r));
  LEGACY_ZHURNAL.forEach(p => add(p));
  add('/my');
  add('/my/kak-my-rabotaem');
  add('/my/stoimost');
  add('/otzyvy');
  add('/forma');
  ids.forEach(id => add(id.startsWith('/') ? id : '/' + id));
  for (const m of src.matchAll(/href="(\/[^"#]*)"/g)) {
    add(m[1].split('?')[0]);
  }
  return {
    places,
    objects,
    mats,
    rubs,
    spageIds: ids,
    routes: [...routes].sort((a, b) => a.localeCompare(b, 'ru'))
  };
}

function fallbackStyle(routePath) {
  const id = String(routePath || '/');
  const cssId = id.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  return '<style id="bio-path">#static .spage{display:none!important}#static [id="' + cssId + '"]{display:block!important}</style>';
}

// Превью ссылки для отдельной страницы: данные из <script id="og-pages"> в index.html.
// Если для адреса записи нет, остаются общие og-теги сайта.
function ogPages(indexHtml) {
  const m = indexHtml.match(/<script type="application\/json" id="og-pages">([\s\S]*?)<\/script>/);
  if (!m) return {};
  try { return JSON.parse(m[1]); } catch (e) { throw new Error('og-pages: неверный JSON'); }
}

function escAttr(v) {
  return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

function applyOg(html, bare) {
  const d = ogPages(html)[bare];
  if (!d) return html;
  const setProp = (h, prop, val) => {
    if (!val) return h;
    const re = new RegExp('(<meta (?:property|name)="' + prop.replace(/[.:]/g, '\\$&') + '" content=")[^"]*(")');
    return h.replace(re, (all, x, y) => x + escAttr(val) + y);
  };
  let h = html;
  h = setProp(h, 'og:image', d.image);
  h = setProp(h, 'og:image:alt', d.alt);
  h = setProp(h, 'og:title', d.title);
  h = setProp(h, 'og:url', 'https://biologica.estate' + bare);
  h = setProp(h, 'twitter:image', d.image);
  if (d.image && !d.width) {
    h = h.replace(/<meta property="og:image:width" content="[^"]*">\n?/, '').replace(/<meta property="og:image:height" content="[^"]*">\n?/, '');
  }
  return h;
}

function htmlForRoute(indexHtml, routePath) {
  const bare = !routePath || routePath === '/' ? '/' : String(routePath).replace(/\/+$/, '');
  // SEO: свой head и только свой раздел статической копии (scripts/seo.js).
  if (bare === '/') return require('./seo').applySeo(indexHtml, '/', indexHtml);
  const html = require('./seo').applySeo(applyOg(indexHtml, bare), bare, indexHtml);
  const at = html.indexOf('</head>');
  if (at < 0) throw new Error('В index.html нет </head>');
  return html.slice(0, at) + fallbackStyle(bare) + html.slice(at);
}

function readIndex(root) {
  const file = path.join(root || path.join(__dirname, '..'), 'index.html');
  return fs.readFileSync(file, 'utf8');
}

function assertCatalog(info) {
  const need = (list, id, label) => {
    if (!list.includes(id)) throw new Error('В каталоге нет ' + label + ': ' + id);
  };
  ['kislovodsk', 'pyatigorsk', 'essentuki', 'zheleznovodsk', 'minvody'].forEach(id => need(info.places, id, 'места'));
  ['moya-legenda'].forEach(id => need(info.objects, id, 'объекта'));
  ['azimut', 'titul', 'volna', 'zhivopisnyj', 'lermontov-park', 'novyj-pyatigorsk', 'moya-legenda', 'kmv-sravnit', 'kislovodsk-noyabr', 'zheleznovodsk'].forEach(id => need(info.mats, id, 'материала'));
  LEGACY_ZHURNAL.slice(0, 3).forEach(id => { if (info.mats.includes(id.split('/').pop())) throw new Error('В каталоге остался снятый материал: ' + id); });
  if (info.rubs.includes('Владение')) throw new Error('В каталоге осталась пустая рубрика: Владение');
  ['Места', 'Дома', 'Выбор и проверка', 'Жизнь и состояние'].forEach(id => need(info.rubs, id, 'рубрики'));
  ['/mesta', '/mesta/kmv', '/mesta/kislovodsk', '/obekty', '/obekty/tikhiy-sklon', '/obekty/posyolok-beshtau', '/obekty/kvartal-mashuk', '/obekty/moya-legenda', '/zhurnal', '/zhurnal/kmv-sravnit', '/zhurnal/r/Места', '/zhurnal/r/Выбор и проверка', ...LEGACY_ZHURNAL, '/my', '/my/kak-my-rabotaem', '/my/stoimost', '/otzyvy', '/forma'].forEach(id => need(info.routes, id, 'адреса'));
  if (!info.spageIds.includes('/')) throw new Error('В статической копии нет главной');
}

module.exports = {
  LEGACY_ZHURNAL,
  routesFromHtml,
  htmlForRoute,
  fallbackStyle,
  applyOg,
  ogPages,
  readIndex,
  assertCatalog,
  isPagePath
};
