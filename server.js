import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runSiLoop } from './src/siLoop.js';
import { checkPeerFeedback } from './src/guardrail.js';
import { compileStandaloneHtml } from './src/exporter.js';
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 3001);
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};
async function readJsonBody(req) {
  let body = '';
  for await (const chunk of req) body += chunk;
  return JSON.parse(body || '{}');
}
export function createServer() {
  return http.createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/api/generate') {
      try {
        const { prompt, injectDemoFaults = true } = await readJsonBody(req);
        const result = await runSiLoop(prompt, { injectDemoFaults: Boolean(injectDemoFaults) });
        res.writeHead(200, { 'Content-Type': MIME['.json'] });
        res.end(JSON.stringify(result));
      } catch {
        res.writeHead(400, { 'Content-Type': MIME['.json'] });
        res.end(JSON.stringify({ status: 'error', message: 'Invalid JSON request.' }));
      }
      return;
    }
    if (req.method === 'POST' && req.url === '/api/feedback') {
      try {
        const { feedback } = await readJsonBody(req);
        const result = checkPeerFeedback(feedback);
        res.writeHead(200, { 'Content-Type': MIME['.json'] });
        res.end(JSON.stringify(result));
      } catch {
        res.writeHead(400, { 'Content-Type': MIME['.json'] });
        res.end(JSON.stringify({ status: 'error', message: 'Invalid JSON request.' }));
      }
      return;
    }
    if (req.method === 'POST' && req.url === '/api/export') {
      try {
        const { world } = await readJsonBody(req);
        const html = compileStandaloneHtml(world);
        res.writeHead(200, {
          'Content-Type': MIME['.html'],
          'Content-Disposition': 'attachment; filename="saudade-memory-game.html"',
        });
        res.end(html);
      } catch (err) {
        res.writeHead(422, { 'Content-Type': MIME['.json'] });
        res.end(JSON.stringify({ status: 'error', message: err.message }));
      }
      return;
    }
    const reqPath = req.url === '/' ? '/index.html' : req.url.split('?')[0];
    const safePath = path.normalize(reqPath).replace(/^(\.\.[/\\])+/, '');
    const filePath = path.join(__dirname, safePath);
    try {
      const content = await fs.readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
      res.end(content);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const server = createServer();
  server.listen(PORT, () => {
    console.log(`Saudade Workshop Prototype running at http://localhost:${PORT}`);
  });
}