#!/usr/bin/env node
// Zero-dependency static server that mirrors the GitHub Pages clean-URL mapping
// without generating a build directory. Run from the repo root:
//   node tools/serve.mjs [--port 8799 | 8799]

import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const webRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'web');

function parsePort(argv, envPort) {
  let cliPort;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--port') {
      const value = argv[i + 1];
      if (value === undefined || value.startsWith('--')) {
        throw new Error('--port requires a value');
      }
      cliPort = value;
      i += 1;
    } else if (arg.startsWith('--port=')) {
      cliPort = arg.slice('--port='.length);
    } else if (!arg.startsWith('-') && cliPort === undefined) {
      cliPort = arg;
    }
  }

  const raw = cliPort ?? envPort ?? '8000';
  const port = Number(raw);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`Invalid port: ${raw}`);
  }
  return port;
}

function mimeType(filePath) {
  switch (path.extname(filePath).toLowerCase()) {
    case '.html': return 'text/html; charset=utf-8';
    case '.js': return 'text/javascript; charset=utf-8';
    case '.mjs': return 'text/javascript; charset=utf-8';
    case '.css': return 'text/css; charset=utf-8';
    case '.svg': return 'image/svg+xml';
    case '.webmanifest': return 'application/manifest+json';
    case '.json': return 'application/json; charset=utf-8';
    case '.txt': return 'text/plain; charset=utf-8';
    default: return 'application/octet-stream';
  }
}

async function isFile(filePath) {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function resolveFile(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;

  const relative = decoded.replace(/\\/g, '/').replace(/^\/+/, '');
  const target = path.resolve(webRoot, relative);
  const fromRoot = path.relative(webRoot, target);
  if (fromRoot.startsWith('..') || path.isAbsolute(fromRoot)) return null;

  // Direct files: /common.css, /quoridor.html, /index.html, etc.
  if (await isFile(target)) return target;

  // Directory indexes: / -> web/index.html, /<game>/ -> web/<game>/index.html.
  if (decoded.endsWith('/')) {
    const indexFile = path.join(target, 'index.html');
    if (await isFile(indexFile)) return indexFile;
  }

  // Clean URLs with no real directory index fall back to web/<game>.html.
  const segments = relative.split('/').filter(Boolean);
  if (segments.length > 0) {
    const game = segments[0];
    const gameDirIndex = path.join(webRoot, game, 'index.html');
    const hasGameDirIndex = await isFile(gameDirIndex);

    if (segments.length === 1) {
      if (hasGameDirIndex) return gameDirIndex;
    } else if (hasGameDirIndex) {
      // A real game directory owns its subpaths; only the fallback applies
      // when web/<game>/index.html does not exist.
      return null;
    }

    const gameHtml = path.join(webRoot, `${game}.html`);
    if (await isFile(gameHtml)) return gameHtml;
  }

  return null;
}

function sendNotFound(res, method) {
  const body = 'Not found';
  res.writeHead(404, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(method === 'HEAD' ? undefined : body);
}

let port;
try {
  port = parsePort(process.argv.slice(2), process.env.PORT);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const server = createServer(async (req, res) => {
  const method = req.method ?? 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }

  let pathname;
  try {
    pathname = new URL(req.url ?? '/', 'http://localhost').pathname;
  } catch {
    sendNotFound(res, method);
    return;
  }

  const filePath = await resolveFile(pathname);
  if (!filePath) {
    sendNotFound(res, method);
    return;
  }

  try {
    const info = await stat(filePath);
    if (!info.isFile()) throw new Error('Not a file');

    res.writeHead(200, {
      'Content-Type': mimeType(filePath),
      'Content-Length': info.size,
    });
    if (method === 'HEAD') {
      res.end();
      return;
    }

    const stream = createReadStream(filePath);
    stream.on('error', () => res.destroy());
    stream.pipe(res);
  } catch {
    if (!res.headersSent) sendNotFound(res, method);
    else res.destroy();
  }
});

server.on('error', (error) => {
  console.error(`Server error: ${error.message}`);
  process.exit(1);
});

server.listen(port, () => {
  console.log(`Serving ${webRoot} at http://localhost:${server.address().port}/`);
});
