// Кладёт копию страницы на каждый адрес. Корень CDN читает бакет как хранилище
// объектов: ключ /obekty сам по себе не находится, даже если есть obekty/index.html.
// Неизвестный ключ сейчас отдаёт index.html со статусом 404, поэтому для прямого
// захода нужен объект с тем же ключом и статусом 200.
//
// Установленный yc открывает --body как обычный путь к файлу. Префикс @ из текста
// справки он не понимает и ищет файл с именем «@/tmp/...».
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { readIndex, routesFromHtml, htmlForRoute, assertCatalog } = require('./routes');

const bucket = process.env.YC_BUCKET || 'biologika-site';
const src = readIndex(path.join(__dirname, '..'));
const info = routesFromHtml(src);
assertCatalog(info);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'bio-routes-'));
const file = path.resolve(tmp, 'page.html');

function yc(args, key) {
  const result = spawnSync('yc', args, { stdio: 'inherit' });
  if (result.status !== 0) {
    console.error('Не удалось загрузить ' + key);
    process.exit(result.status || 1);
  }
}

function putExact(key, body) {
  fs.writeFileSync(file, body);
  yc([
    'storage', 's3', 'cp', file, 's3://' + bucket + '/' + key,
    '--content-type', 'text/html; charset=utf-8',
    '--cache-control', 'public, max-age=60'
  ], key);
}

function putSlash(key, body) {
  fs.writeFileSync(file, body);
  yc([
    'storage', 's3api', 'put-object',
    '--bucket', bucket,
    '--key', key,
    '--body', file,
    '--content-type', 'text/html; charset=utf-8',
    '--cache-control', 'public, max-age=60'
  ], key);
}

const pages = info.routes.map(route => ({
  key: route.replace(/^\//, ''),
  body: htmlForRoute(src, route)
}));
// Главная: upload-site.sh кладёт index.html как есть (он же страница 404), а по адресу «/»
// отдаём версию с SEO-разметкой и только разделом главной.
putExact('index.html', htmlForRoute(src, '/'));
for (const page of pages) putExact(page.key, page.body);
for (const page of pages) putSlash(page.key + '/', page.body);
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Загружены адреса: ' + pages.length + ', плюс вариант со слэшем на конце');
