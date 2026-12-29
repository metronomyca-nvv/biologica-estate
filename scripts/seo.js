// SEO при выкладке: у каждого адреса свой head (title, description, canonical, Open Graph, JSON-LD),
// в статической копии остаётся только раздел этого адреса (один h1, страница легче), для страниц,
// которые рисует только скрипт (ЖК, статьи), — статический раздел из тех же данных index.html.
// Тексты description — seo/pages.json (только факты, которые уже есть на сайте).
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const SITE = 'https://biologica.estate';
const ROOT = path.join(__dirname, '..');
// Старые адреса: страница отдаётся и переадресует (см. скрипт в head). В поиск не отдаём.
const REDIRECTS = {
  '/obekty/tikhiy-sklon': '/obekty', '/obekty/posyolok-beshtau': '/obekty', '/obekty/kvartal-mashuk': '/obekty',
  '/zhurnal/vid-iz-okna': '/zhurnal', '/zhurnal/rashody': '/zhurnal', '/zhurnal/zastroyshik': '/zhurnal', '/zhurnal/r/Владение': '/zhurnal'
};
// Разделы одной страницы «Мы»: тот же текст, канонический адрес — /my.
const CANON = { '/my/kak-my-rabotaem': '/my', '/my/stoimost': '/my' };

let cache = null;
function siteData(src) {
  if (cache && cache.src === src) return cache.data;
  const a = src.indexOf('const IMG=');
  const b = src.indexOf('const SHARP=');
  if (a < 0 || b < 0) throw new Error('seo: в index.html нет блоков данных');
  const ctx = { document: { documentElement: { className: '' } }, window: {}, location: {} };
  vm.createContext(ctx);
  vm.runInContext(src.slice(a, b) + ';this.__d={PLACES,OBJECTS,MATS,MORDER,PORDER,RUBRICS,IMG}', ctx);
  cache = { src, data: ctx.__d };
  return ctx.__d;
}

function verification() {
  try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'seo', 'verification.json'), 'utf8')); } catch (e) { return {}; }
}

function pagesMeta() {
  return JSON.parse(fs.readFileSync(path.join(ROOT, 'seo', 'pages.json'), 'utf8'));
}

const esc = v => String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const strip = v => String(v == null ? '' : v).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const abs = p => /^https?:/.test(p) ? p : SITE + encodeURI(p.split('?')[0]);
const url = p => SITE + (p === '/' ? '/' : encodeURI(p));

function noindex(route) {
  return !!REDIRECTS[route] || route === '/forma' || route === '/otzyvy';
}

function withPageTitles(html) {
  const pages = pagesMeta();
  const titles = Object.fromEntries(Object.entries(pages).map(([route, page]) => [route, page.title]));
  for (const [route, target] of Object.entries({ ...CANON, ...REDIRECTS })) titles[route] = titles[target];
  const json = JSON.stringify(titles).replace(/</g, '\\u003c');
  return html.replace(/(<script type="application\/json" id="page-titles">)[^<]*/, (_, open) => open + json);
}

function isIndexable(route) { return !noindex(route) && !CANON[route]; }

function crumbs(route, d) {
  const seg = route.split('/').filter(Boolean);
  const list = [['Главная', '/']];
  if (!seg.length) return list;
  const sec = { mesta: 'Библиотека мест', obekty: 'Объекты', zhurnal: 'Журнал', my: 'Мы', otzyvy: 'Отзывы', forma: 'Связаться' }[seg[0]];
  if (sec) list.push([sec, '/' + seg[0]]);
  if (seg[0] === 'mesta' && seg[1]) list.push([seg[1] === 'kmv' ? 'Кавказские Минеральные Воды' : (d.PLACES[seg[1]] || {}).name || seg[1], route]);
  if (seg[0] === 'obekty' && seg[1] && d.OBJECTS[seg[1]]) list.push([d.OBJECTS[seg[1]].name, route]);
  if (seg[0] === 'zhurnal' && seg[1] === 'r' && seg[2]) list.push([seg[2], route]);
  else if (seg[0] === 'zhurnal' && seg[1] && d.MATS[seg[1]]) list.push([d.MATS[seg[1]].title, route]);
  return list;
}

const ORG = {
  '@type': 'Organization', '@id': SITE + '/#org', name: 'Биологика', url: SITE + '/',
  logo: SITE + '/brand/biologika-logo-g2-footer.svg', email: 'hello@biologica.estate'
};

function isoDate(s) {
  const m = String(s || '').match(/^(\d{1,2})[ .](\d{2}|[а-яё]+)[ .](\d{4})$/i);
  if (!m) return null;
  const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const mm = /^\d+$/.test(m[2]) ? Number(m[2]) : months.indexOf(m[2].toLowerCase()) + 1;
  if (!mm) return null;
  return m[3] + '-' + String(mm).padStart(2, '0') + '-' + String(m[1]).padStart(2, '0');
}

function jsonLd(route, meta, d) {
  const graph = [ORG, { '@type': 'WebSite', '@id': SITE + '/#site', name: 'Биологика', url: SITE + '/', inLanguage: 'ru', publisher: { '@id': SITE + '/#org' } }];
  const cr = crumbs(route, d);
  if (cr.length > 1) graph.push({ '@type': 'BreadcrumbList', itemListElement: cr.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, item: url(p) })) });
  const seg = route.split('/').filter(Boolean);
  if (seg[0] === 'obekty' && d.OBJECTS[seg[1]]) {
    const o = d.OBJECTS[seg[1]];
    const pl = d.PLACES[o.place];
    const about = { '@type': o.type === 'Гостиничный комплекс' ? 'Hotel' : 'ApartmentComplex', name: strip(o.name), description: strip(o.meaning) };
    if (pl) about.containedInPlace = { '@type': 'City', name: pl.name };
    const ld = { '@type': 'RealEstateListing', name: strip(o.name), url: url(route), description: meta.description, image: meta.image, about, provider: { '@id': SITE + '/#org' } };
    const dp = isoDate(o.date); if (dp) ld.datePosted = dp;
    graph.push(ld);
  }
  if (seg[0] === 'zhurnal' && seg[1] !== 'r' && d.MATS[seg[1]]) {
    const m = d.MATS[seg[1]];
    const ld = { '@type': 'Article', headline: strip(m.title), description: meta.description, image: meta.image, url: url(route), mainEntityOfPage: url(route), inLanguage: 'ru', author: { '@type': 'Person', name: m.by || 'Биологика' }, publisher: { '@id': SITE + '/#org' } };
    const dp = isoDate(m.date); if (dp) ld.datePublished = dp;
    graph.push(ld);
  }
  if (seg[0] === 'mesta' && d.PLACES[seg[1]]) {
    const p = d.PLACES[seg[1]];
    const ld = { '@type': 'City', name: p.name, url: url(route), description: meta.description };
    if (p.ll) ld.geo = { '@type': 'GeoCoordinates', latitude: p.ll[0], longitude: p.ll[1] };
    graph.push(ld);
  }
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c');
}

function ogPages(src) {
  const m = src.match(/<script type="application\/json" id="og-pages">([\s\S]*?)<\/script>/);
  return m ? JSON.parse(m[1]) : {};
}

function metaFor(src, route) {
  const d = siteData(src);
  const pm = pagesMeta();
  const target = REDIRECTS[route] || CANON[route] || route;
  const base = pm[target] || pm[route];
  if (!base) throw new Error('seo/pages.json: нет записи для ' + target);
  const og = ogPages(src)[target] || {};
  const seg = target.split('/').filter(Boolean);
  let image = og.image || '';
  let alt = og.alt || '';
  if (!image && seg[0] === 'mesta' && d.PLACES[seg[1]] && d.IMG[d.PLACES[seg[1]].img]) { image = d.IMG[d.PLACES[seg[1]].img]; alt = d.PLACES[seg[1]].cap || ''; }
  if (!image && seg[0] === 'zhurnal' && d.MATS[seg[1]] && d.IMG[d.MATS[seg[1]].img]) { image = d.IMG[d.MATS[seg[1]].img]; alt = strip(d.MATS[seg[1]].title); }
  if (image && image[0] === '/' && image.indexOf('/media/') === 0 && /^data:/.test(image) === false) image = SITE + image;
  if (/^data:/.test(image)) image = '';
  return { title: base.title, description: base.description, canonical: url(target), image, alt, noindex: noindex(route), target };
}

function headTags(src, route) {
  const m = metaFor(src, route);
  const d = siteData(src);
  let t = '<link rel="canonical" href="' + esc(m.canonical) + '">';
  if (m.noindex) t += '<meta name="robots" content="noindex, follow">';
  // Коды подтверждения и счётчик (seo/verification.json; коды даст Витя). Пустое поле — тега нет.
  const v = verification();
  if (v.yandex) t += '<meta name="yandex-verification" content="' + esc(v.yandex) + '">';
  if (v.google) t += '<meta name="google-site-verification" content="' + esc(v.google) + '">';
  if (/^\d+$/.test(String(v.metrika || ''))) t += '<script src="https://mc.yandex.ru/metrika/tag.js" async><\/script><script>window.ym=window.ym||function(){(ym.a=ym.a||[]).push(arguments)};ym.l=+new Date;ym(' + v.metrika + ',"init",{clickmap:true,trackLinks:true,accurateTrackBounce:true})<\/script>';
  t += '<script type="application/ld+json" id="ld-json">' + jsonLd(m.target, m, d) + '<\/script>';
  return { m, tags: t };
}

function setMeta(h, attr, key, val) {
  const re = new RegExp('<meta ' + attr + '="' + key.replace(/[.:]/g, '\\$&') + '" content="[^"]*">');
  const tag = '<meta ' + attr + '="' + key + '" content="' + esc(val) + '">';
  return re.test(h) ? h.replace(re, tag) : h.replace('</head>', tag + '\n</head>');
}

// Раздел статической копии для адреса, которого в копии нет (ЖК, статьи ЖК): из данных index.html.
function generatedSection(src, route) {
  const d = siteData(src);
  const seg = route.split('/').filter(Boolean);
  const cr = crumbs(route, d).map(([n, p], i, a) => i === a.length - 1 ? '<b style="font-weight:300">' + esc(strip(n)) + '</b>' : '<a href="' + esc(p) + '">' + esc(strip(n)) + '</a>').join('<span>/</span>');
  const paras = v => String(v || '').split(/<\/p>\s*<p>|\n\n/).map(x => strip(x)).filter(Boolean).map(x => '<p>' + esc(x) + '</p>').join('');
  let inner = '';
  if (seg[0] === 'obekty' && d.OBJECTS[seg[1]]) {
    const o = d.OBJECTS[seg[1]];
    const pl = d.PLACES[o.place];
    const img = d.IMG[o.img];
    inner = '<h1>' + esc(strip(o.name)) + '</h1>' + paras((o.canon && o.canon.lead) || o.meaning) +
      (o.stage ? '<p>Стадия: ' + esc(o.stage) + '.</p>' : '') +
      (img ? '<figure><img src="' + esc(img) + '" alt="' + esc(strip(o.name) + ' · ' + (o.vis || 'Визуализация застройщика')) + '"><figcaption>' + esc(o.vis || '') + '</figcaption></figure>' : '') +
      (pl ? '<p><a href="/mesta/' + esc(o.place) + '">Книга места: ' + esc(pl.name) + '</a></p>' : '') +
      (d.MATS[seg[1]] ? '<p><a href="/zhurnal/' + esc(seg[1]) + '">Статья в журнале: ' + esc(strip(d.MATS[seg[1]].title)) + '</a></p>' : '');
  } else if (seg[0] === 'zhurnal' && d.MATS[seg[1]]) {
    const m = d.MATS[seg[1]];
    inner = '<h1>' + esc(strip(m.title)) + '</h1>' + paras(m.lead) + (m.ans ? '<p><b>Коротко.</b> ' + esc(strip(m.ans)) + '</p>' : '') +
      (Array.isArray(m.body) ? m.body.map(s => Array.isArray(s) ? '<h2>' + esc(strip(s[0])) + '</h2>' + s.slice(1).filter(x => typeof x === 'string').map(paras).join('') : '').join('') : '') +
      (m.by ? '<p>Автор: ' + esc(m.by) + (m.date ? ' · ' + esc(m.date) : '') + '</p>' : '') +
      (d.OBJECTS[seg[1]] ? '<p><a href="/obekty/' + esc(seg[1]) + '">Страница объекта: ' + esc(strip(d.OBJECTS[seg[1]].name)) + '</a></p>' : '');
  } else {
    return '';
  }
  return '<section class="spage" id="' + esc(route) + '"><section class="phead field"><div class="wrap"><div class="crumbs">' + cr + '</div>' + inner + '</div></section></section>';
}

// Оставляет в <div id="static"> только раздел адреса.
function keepOnlySection(html, route, src) {
  const open = '<div id="static">';
  const s = html.indexOf(open);
  const mainEnd = html.indexOf('</main>');
  if (s < 0 || mainEnd < 0) return html;
  const e = html.lastIndexOf('</div>', mainEnd);
  const body = html.slice(s + open.length, e);
  const re = /<section class="spage[^"]*" id="([^"]*)">/g;
  const pos = [];
  let m;
  while ((m = re.exec(body))) pos.push([m[1], m.index]);
  let keep = '';
  pos.forEach(([id, i], k) => { if (id === route) keep = body.slice(i, k + 1 < pos.length ? pos[k + 1][1] : body.length); });
  if (!keep) keep = generatedSection(src, route);
  keep = lazyImages(keep);
  return html.slice(0, s + open.length) + keep + html.slice(e);
}

// Ленивая загрузка всех картинок раздела, кроме первой (первый экран).
function lazyImages(sec) {
  let n = 0;
  return sec.replace(/<img\b(?![^>]*\bloading=)/g, all => (n++ === 0 ? all : '<img loading="lazy"'));
}

// Формы можно включить только при заполненных операторе и адресе политики.
function formsState(src) {
  const block = src.match(/const BIO_LEGAL=\{([\s\S]*?)\n\};/);
  const body = block ? block[1] : '';
  const get = key => {
    const line = body.split('\n').find(l => l.trim().startsWith(key + ':'));
    if (!line) return '';
    const m = line.trim().slice(key.length + 1).trim().match(/^'((?:\\.|[^'\\])*)'/);
    return m ? m[1].trim() : '';
  };
  const operator = get('operator');
  const policyUrl = get('policyUrl');
  const filled = v => !!v && !/[\[\]]|уточняется/i.test(v);
  const legalReady = filled(operator) && filled(policyUrl) && /^(?:\/(?!\/)|https:\/\/)/.test(policyUrl);
  const requested = /^const FORMS_PAUSED=false;$/m.test(src);
  return { requested, legalReady, paused: !requested || !legalReady };
}
function assertFormsConfig(src) {
  if (!/^const FORMS_PAUSED=(?:true|false);$/m.test(src)) {
    throw new Error('Формы: в index.html не найдено значение FORMS_PAUSED (true или false).');
  }
  const st = formsState(src);
  if (st.requested && !st.legalReady) {
    throw new Error('Формы нельзя включить: FORMS_PAUSED=false, но в index.html, в объекте BIO_LEGAL, не заполнены оператор (operator) и адрес политики (policyUrl) или там остались заглушки.');
  }
  return st;
}

// Статические копии без JavaScript: те же сообщения, что и на странице со скриптом.
function pauseStaticForms(h, src) {
  if (!formsState(src).paused) return h;
  const start = h.indexOf('<div id="static">');
  const end = h.indexOf('</main>');
  if (start < 0 || end < 0) return h;
  const mail = '<a href="mailto:hello@biologica.estate" style="text-decoration:underline;overflow-wrap:anywhere">hello@biologica.estate</a>';
  let body = h.slice(start, end);
  body = body.replace(/<form class="revform"[\s\S]*?<\/form>/g,
    '<div class="revform"><p class="lead" style="margin:0">Приём отзывов через форму на сайте временно отключён. Пришлите отзыв на почту: ' + mail + '</p></div>');
  const open = '<div id="rfbody">';
  const a = body.indexOf(open);
  if (a >= 0) {
    const tail = /<button class="ql" data-skip=""[^>]*>Пропустить<\/button><\/div><\/div>/g;
    tail.lastIndex = a;
    const m = tail.exec(body);
    if (!m) throw new Error('seo: не найден конец статической анкеты');
    const close = tail.lastIndex - '</div>'.length;
    body = body.slice(0, a + open.length) +
      '<span class="ov">Связь</span><h1 style="font-size:clamp(28px,3.4vw,44px)">Связаться с нами</h1><p class="lead" style="margin-top:20px">Приём обращений через формы на сайте временно отключён. Напишите нам на почту: ' + mail + '</p><p class="mt" style="margin-top:12px">Бесплатно для покупателя.</p><div class="actions"><a class="ql" href="/">На главную</a></div>' +
      body.slice(close);
  }
  return h.slice(0, start) + body + h.slice(end);
}

function applySeo(html, route, src) {
  const { m, tags } = headTags(src, route);
  let h = html.replace(/<title>[^<]*<\/title>/, '<title>' + esc(m.title) + '</title>');
  h = setMeta(h, 'name', 'description', m.description);
  h = setMeta(h, 'property', 'og:title', m.title);
  h = setMeta(h, 'property', 'og:description', m.description);
  h = setMeta(h, 'property', 'og:url', m.canonical);
  h = setMeta(h, 'name', 'twitter:title', m.title);
  h = setMeta(h, 'name', 'twitter:description', m.description);
  if (m.image) {
    h = setMeta(h, 'property', 'og:image', m.image);
    h = setMeta(h, 'name', 'twitter:image', m.image);
    if (m.alt) h = setMeta(h, 'property', 'og:image:alt', m.alt);
    if (!/home-terrace-wide/.test(m.image)) h = h.replace(/<meta property="og:image:width" content="[^"]*">\n?/, '').replace(/<meta property="og:image:height" content="[^"]*">\n?/, '');
  }
  if (route.split('/').filter(Boolean)[0] === 'obekty' || route.split('/').filter(Boolean)[1] && route.indexOf('/zhurnal/') === 0 && route.indexOf('/zhurnal/r/') !== 0) h = setMeta(h, 'property', 'og:type', route.indexOf('/zhurnal/') === 0 ? 'article' : 'website');
  h = h.replace('</head>', tags + '\n</head>');
  return pauseStaticForms(keepOnlySection(h, route, src), src);
}

function sitemap(routes) {
  const list = ['/'].concat(routes.filter(isIndexable));
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    list.map(p => '  <url><loc>' + esc(url(p)) + '</loc></url>').join('\n') + '\n</urlset>\n';
}

module.exports = { formsState, assertFormsConfig, withPageTitles, applySeo, sitemap, metaFor, isIndexable, siteData, REDIRECTS, CANON, SITE, generatedSection };
