// Кладёт копию страницы на каждый адрес. Корень CDN читает бакет как хранилище
// объектов: ключ /obekty сам по себе не находится, даже если есть obekty/index.html.
// Неизвестный ключ сейчас отдаёт index.html со статусом 404, поэтому для прямого
// захода нужен объект с тем же ключом и статусом 200.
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
const file = path.join(tmp, 'page.html');

function helpText() {
  const r = spawnSync('yc', ['storage', 's3api', 'put-object', '--help'], { encoding: 'utf8' });
  return (r.stdout || '') + '\n' + (r.stderr || '');
}

const bodyIsAtPath = /@path|literal string/.test(helpText());

function put(key, body) {
  fs.writeFileSync(file, body);
  let result;
  if (!key.endsWith('/')) {
    result = spawnSync('yc', [
      'storage', 's3', 'cp', file, 's3://' + bucket + '/' + key,
      '--content-type', 'text/html; charset=utf-8',
      '--cache-control', 'public, max-age=60'
    ], { stdio: 'inherit' });
  } else {
    result = spawnSync('yc', [
      'storage', 's3api', 'put-object',
      '--bucket', bucket,
      '--key', key,
      '--body', bodyIsAtPath ? '@' + file : file,
      '--content-type', 'text/html; charset=utf-8',
      '--cache-control', 'public, max-age=60'
    ], { stdio: 'inherit' });
  }
  if (result.status !== 0) {
    console.error('Не удалось загрузить ' + key);
    process.exit(result.status || 1);
  }
}

for (const route of info.routes) {
  const body = htmlForRoute(src, route);
  const key = route.replace(/^\//, '');
  put(key, body);
  put(key + '/', body);
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Загружены адреса: ' + info.routes.length + ', плюс вариант со слэшем на конце');
