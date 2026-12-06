const fs = require('fs');
const path = require('path');
const { readIndex, routesFromHtml, assertCatalog } = require('./routes');

const root = path.join(__dirname, '..');
const src = readIndex(root);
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
