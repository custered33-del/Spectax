/**
 * Runs the scraper API on your computer: `npm run api` → http://localhost:8787
 * Point the app at it with VITE_API_URL=http://localhost:8787 npm run dev
 */
import { createServer } from 'node:http';
import { handle } from './http.mjs';

const port = Number(process.env.PORT || 8787);

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${port}`);
  const out = await handle({
    method: req.method,
    query: url.searchParams,
    origin: req.headers.origin,
    ip: req.socket.remoteAddress,
  });
  res.writeHead(out.status, out.headers);
  res.end(out.body);
}).listen(port, () => console.log(`Spectax API on http://localhost:${port}/?op=search&q=minecraft`));
