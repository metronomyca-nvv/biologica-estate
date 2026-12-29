const fs = require('fs');
const path = require('path');
const { readIndex, routesFromHtml, assertCatalog } = require('./routes');

const root = path.join(__dirname, '..');
const src = readIndex(root);
try {
  require('./seo').assertFormsConfig(src);
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
if (src.includes('href="#/')) {
  console.error('В index.html остались внутренние ссылки с #/');
  process.exit(1);
}
if (!src.includes('function legacyHashUrl') || !src.includes('function onSiteClick')) {
  console.error('В index.html нет перехода на адреса без #');
  process.exit(1);
}
const info = routesFromHtml(src);
assertCatalog(info);
const outDir = path.join(root, 'dist');
fs.mkdirSync(outDir, { recursive: true });
const manifest = {
  home: '/',
  routes: info.routes,
  places: info.places,
  objects: info.objects,
  materials: info.mats,
  rubrics: info.rubs
};
fs.writeFileSync(path.join(outDir, 'routes.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log('Адреса без решётки: ' + info.routes.length);
info.routes.forEach(route => console.log(route));

// sitemap.xml в корне сайта: все страницы для поиска (без старых адресов-переадресаций).
const { sitemap, withPageTitles } = require('./seo');
const synced = withPageTitles(src);
if (synced !== src) fs.writeFileSync(path.join(root, 'index.html'), synced);
fs.writeFileSync(path.join(root, 'sitemap.xml'), sitemap(info.routes));
const robots = fs.readFileSync(path.join(root, 'robots.txt'), 'utf8');
if (!/^Sitemap: https:\/\/biologica\.estate\/sitemap\.xml$/m.test(robots)) {
  console.error('В robots.txt нет строки Sitemap');
  process.exit(1);
}
console.log('sitemap.xml: ' + (sitemap(info.routes).match(/<loc>/g) || []).length + ' адресов');
