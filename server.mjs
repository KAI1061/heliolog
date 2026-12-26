import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(fileURLToPath(new URL('.', import.meta.url)));
const publicRoot = join(projectRoot, 'public');
const port = Number(process.env.PORT) || 4173;
const host = process.env.HOST || '127.0.0.1';
const basePath = process.env.BASE_PATH
  ? `/${process.env.BASE_PATH.replace(/^\/+|\/+$/g, '')}`
  : '';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

function send(res, status, body, headers = {}) {
  res.writeHead(status, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(body);
}

const server = createServer(async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method || '')) {
    send(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
    return;
  }

  try {
    const url = new URL(req.url || '/', 'http://localhost');
    let pathname;
    try {
      pathname = decodeURIComponent(url.pathname);
    } catch {
      send(res, 400, 'Bad request');
      return;
    }

    let relative;
    if (basePath) {
      if (pathname === basePath) {
        res.writeHead(302, { Location: `${basePath}/` });
        res.end();
        return;
      }
      if (!pathname.startsWith(`${basePath}/`)) {
        send(res, 404, 'Not found');
        return;
      }
      relative = pathname.slice(basePath.length + 1) || 'index.html';
    } else {
      relative = pathname.replace(/^\/+/, '');
    }
    if (relative === '') relative = 'index.html';
    const filePath = resolve(publicRoot, relative);
    if (filePath !== publicRoot && !filePath.startsWith(publicRoot + sep)) {
      send(res, 403, 'Forbidden');
      return;
    }

    let target = filePath;
    try {
      const info = await stat(target);
      if (info.isDirectory()) target = join(target, 'index.html');
      const body = await readFile(target);
      const isHead = req.method === 'HEAD';
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[extname(target).toLowerCase()] || 'application/octet-stream',
        'Content-Length': body.byteLength,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'strict-origin-when-cross-origin',
      });
      res.end(isHead ? undefined : body);
    } catch {
      send(res, 404, 'Not found');
    }
  } catch {
    send(res, 500, 'Internal server error');
  }
});

server.listen(port, host, () => {
  console.log(`HELIOLOG local preview: http://${host}:${port}${basePath}/`);
  console.log('The production build is static: deploy the public/ directory.');
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Set another port with PORT=4174 npm start.`);
  } else {
    console.error(error);
  }
  process.exitCode = 1;
});
