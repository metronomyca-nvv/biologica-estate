const http = require('http');
const fs = require('fs');
const path = require('path');
const { readIndex, routesFromHtml, htmlForRoute } = require('./routes');

const root = path.join(__dirname, '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.webp': 'image/webp',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml',
  '.json': 'application/json',
  '.ico': 'image/x-icon'
};

function start(port) {
  const indexHtml = readIndex(root);
  const routeSet = new Set(routesFromHtml(indexHtml).routes);
  const server = http.createServer((req, res) => {
    let pathname;
    try {
      pathname = decodeURIComponent(new URL(req.url, 'http://127.0.0.1').pathname);
    } catch (e) {
      res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('bad url');
      return;
    }
    const bare = pathname.length > 1 ? pathname.replace(/\/+$/, '') : (pathname || '/');
    if (bare === '/' || routeSet.has(bare)) {
      const body = htmlForRoute(indexHtml, bare);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Cache-Control': 'no-store'
      });
      res.end(body);
      return;
    }
    const rel = pathname.replace(/^\/+/, '');
    const abs = path.resolve(root, rel);
    if (abs.startsWith(root + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      const ext = path.extname(abs).toLowerCase();
      res.writeHead(200, {
        'Content-Type': TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(abs).pipe(res);
      return;
    }
    res.writeHead(404, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Bio-Missing': '1'
    });
    res.end(indexHtml);
  });
  return new Promise(resolve => {
    server.listen(port || 0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port, routes: [...routeSet] });
    });
  });
}

if (require.main === module) {
  start(Number(process.env.PORT || 8765)).then(({ port }) => {
    console.log('http://127.0.0.1:' + port);
  });
}

module.exports = { start };
