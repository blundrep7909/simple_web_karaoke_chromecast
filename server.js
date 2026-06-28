const http = require('http');
const https = require('https');
const fs = require('fs');
const path = require('path');
const os = require('os');
const yts = require('yt-search');

const PORT = process.env.PORT || 3000;
const DIR = __dirname;
const YT_API_KEY = process.env.YOUTUBE_API_KEY || 'AIzaSyDJ-GWFn2Yq5aGNzLF6MsUAD26RfymtIrs';
const HISTORY_FILE = path.join(DIR, 'history.json');
let history = [];
try { history = JSON.parse(fs.readFileSync(HISTORY_FILE, 'utf8')); } catch {}
const state = { queue: [], current: null, history };
const sseClients = [];

function broadcast() {
  const data = JSON.stringify(state);
  sseClients.forEach(res => {
    try { res.write(`data: ${data}\n\n`); } catch {}
  });
}

function saveHistory() {
  fs.writeFile(HISTORY_FILE, JSON.stringify(history), () => {});
}

function getLocalIP() {
  const nets = os.networkInterfaces();
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) return net.address;
    }
  }
  return 'localhost';
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
};

function readBody(req) {
  return new Promise(resolve => {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => resolve(body));
  });
}

// NAV chart scraper
const NAV_URL = 'https://nav.co.id/charts.php';
const NAV_CACHE_FILE = path.join(DIR, 'nav_cache.json');
const NAV_SECTIONS = {
  'indonesia-top': 'Chart_Indonesia',
  'barat-top': 'Chart_English',
  mandarin: 'Chart_Mandarin',
  korea: 'Chart_Korea',
  'indo-new': 'Entry_Indonesia',
  'english-new': 'Entry_English',
};

function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) { h = ((h << 5) - h) + s.charCodeAt(i); h |= 0; }
  return h;
}

function parseNavHtml(html) {
  const data = {};
  for (const [key, marker] of Object.entries(NAV_SECTIONS)) {
    const idx = html.indexOf(marker);
    if (idx === -1) { data[key] = []; continue; }
    const chunk = html.substring(idx);
    const olStart = chunk.indexOf('<ol>');
    const olEnd = chunk.indexOf('</ol>');
    if (olStart === -1 || olEnd === -1) { data[key] = []; continue; }
    const olContent = chunk.substring(olStart + 4, olEnd);
    const songs = [];
    const re = /<li>(.*?)<\/li>/g;
    let m;
    while ((m = re.exec(olContent)) !== null) {
      const c = m[1].trim();
      const em = c.match(/^(.*?)\s*<em[^>]*>(.*?)<\/em>$/);
      if (em) songs.push({ title: em[1].trim(), artist: em[2].trim() });
      else if (c) songs.push({ title: c, artist: '' });
    }
    data[key] = songs;
  }
  return data;
}

async function searchYt(q) {
  try {
    const r = await yts(q + ' karaoke');
    return r.videos?.[0] || null;
  } catch { return null; }
}

async function getNavCharts(force) {
  let cache = {};
  try { cache = JSON.parse(fs.readFileSync(NAV_CACHE_FILE, 'utf8')); } catch {}
  // Return cached data immediately if exists and not forced
  if (!force && cache.data && cache.timestamp) {
    const age = Date.now() - cache.timestamp;
    if (age < 3600000) return cache.data; // < 1 hour, instant
    // Stale: refresh in background, return stale data for now
    refreshNavCache(cache);
    return cache.data;
  }
  return refreshNavCache(cache);
}

async function refreshNavCache(cache) {
  try {
    const res = await fetch(NAV_URL);
    const html = await res.text();
    const newHash = hashStr(html);
    if (cache.hash === newHash && cache.data) {
      cache.timestamp = Date.now();
      fs.writeFileSync(NAV_CACHE_FILE, JSON.stringify(cache));
      return cache.data;
    }
    const parsed = parseNavHtml(html);
    const result = {};
    for (const [key, songs] of Object.entries(parsed)) {
      const items = [];
      for (const s of songs) {
        const v = await searchYt(`${s.title} ${s.artist}`);
        await new Promise(r => setTimeout(r, 200));
        if (v) items.push({
          id: { videoId: v.videoId },
          snippet: {
            title: v.title,
            channelTitle: v.author?.name || '',
            thumbnails: { medium: { url: v.thumbnail }, default: { url: v.thumbnail } },
          },
        });
      }
      result[key] = items;
    }
    cache = { hash: newHash, timestamp: Date.now(), data: result };
    fs.writeFileSync(NAV_CACHE_FILE, JSON.stringify(cache));
    return result;
  } catch (e) { return cache.data || {}; }
}

http.createServer(async (req, res) => {
  const [url, qs] = req.url.split('?');
  const method = req.method;
  const cors = { 'Access-Control-Allow-Origin': '*' };

  // SSE
  if (url === '/api/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      ...cors,
    });
    res.write(`data: ${JSON.stringify(state)}\n\n`);
    sseClients.push(res);
    req.on('close', () => {
      const i = sseClients.indexOf(res);
      if (i >= 0) sseClients.splice(i, 1);
    });
    return;
  }

  // REST API
  if (url.startsWith('/api/')) {
    res.setHeader('Content-Type', 'application/json');
    Object.entries(cors).forEach(([k, v]) => res.setHeader(k, v));

    if (url === '/api/state' && method === 'GET') {
      res.end(JSON.stringify(state));
      return;
    }

    if (url === '/api/ip' && method === 'GET') {
      res.end(JSON.stringify({ ip: getLocalIP(), port: PORT }));
      return;
    }

    if (url === '/api/play' && method === 'POST') {
      const { id, title, channel, thumb } = JSON.parse(await readBody(req));
      state.current = { id, title, channel, thumb };
      const dup = history.findIndex(s => s.id === id);
      if (dup >= 0) history.splice(dup, 1);
      history.unshift(state.current);
      if (history.length > 100) history.length = 100;
      saveHistory();
      const idx = state.queue.findIndex(q => q.id === id);
      if (idx >= 0) state.queue.splice(idx, 1);
      broadcast();
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url === '/api/next' && method === 'POST') {
      if (state.queue.length === 0) { res.end(JSON.stringify({ ok: false })); return; }
      state.current = state.queue.shift();
      broadcast();
      res.end(JSON.stringify({ ok: true, current: state.current }));
      return;
    }

    if (url === '/api/queue' && method === 'POST') {
      const { id, title, channel, thumb } = JSON.parse(await readBody(req));
      if (state.queue.some(q => q.id === id)) {
        res.end(JSON.stringify({ ok: false, error: 'already in queue' }));
        return;
      }
      state.queue.push({ id, title, channel, thumb });
      broadcast();
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url === '/api/queue/remove' && method === 'POST') {
      const { index } = JSON.parse(await readBody(req));
      if (index >= 0 && index < state.queue.length) {
        state.queue.splice(index, 1);
        broadcast();
      }
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url === '/api/queue/move' && method === 'POST') {
      const { from, to } = JSON.parse(await readBody(req));
      if (from >= 0 && from < state.queue.length && to >= 0 && to < state.queue.length && from !== to) {
        const [m] = state.queue.splice(from, 1);
        state.queue.splice(to, 0, m);
        broadcast();
      }
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url === '/api/ended' && method === 'POST') {
      if (state.current) {
        const dup = history.findIndex(s => s.id === state.current.id);
        if (dup >= 0) history.splice(dup, 1);
        history.unshift(state.current);
        if (history.length > 100) history.length = 100;
        saveHistory();
      }
      if (state.queue.length > 0) {
        const next = state.queue.shift();
        state.current = next;
        broadcast();
      }
      res.end(JSON.stringify({ ok: true }));
      return;
    }

    if (url === '/api/search' && method === 'POST') {
      const { q } = JSON.parse(await readBody(req));
      try {
        const r = await yts(q + ' karaoke');
        const items = (r.videos || []).slice(0, 50).map(v => ({
          id: { videoId: v.videoId },
          snippet: {
            title: v.title,
            channelTitle: v.author?.name || '',
            thumbnails: {
              medium: { url: v.thumbnail },
              default: { url: v.thumbnail },
            },
          },
        }));
        res.end(JSON.stringify({ items }));
      } catch (e) {
        res.end(JSON.stringify({ error: { message: e.message } }));
      }
      return;
    }

    if (url === '/api/video' && method === 'POST') {
      const { id } = JSON.parse(await readBody(req));
      try {
        const r = await yts({ videoId: id });
        const items = r ? [{
          snippet: {
            title: r.title,
            channelTitle: r.author?.name || '',
            thumbnails: {
              medium: { url: r.thumbnail },
              default: { url: r.thumbnail },
            },
          },
        }] : [];
        res.end(JSON.stringify({ items }));
      } catch {
        res.end(JSON.stringify({ items: [] }));
      }
      return;
    }

    if (url === '/api/recommend' && method === 'GET') {
      const params = new URLSearchParams(qs);
      const cat = params.get('cat') || 'indonesia';
      const queries = {
        indonesia: ['lagu karaoke indonesia viral terbaru', 'karaoke lagu indonesia hits', 'karaoke indonesia 2025', 'karaoke indonesia populer', 'lagu karaoke indonesia enak'],
        barat: ['karaoke top 40 hits 2025 english', 'best english karaoke songs', 'western pop karaoke hits', 'english karaoke songs billboard', 'pop songs karaoke 2025 english', 'rock karaoke hits', 'pop karaoke 2000s', '90s karaoke hits', 'rnb karaoke songs', 'karaoke love songs english', 'party karaoke songs english', 'classic karaoke songs', 'indie karaoke songs', 'acoustic karaoke songs', 'karaoke duet songs english'],
      };
      if (cat === 'history') {
        res.end(JSON.stringify({ items: history.slice(0, 100).map(s => ({
          id: { videoId: s.id },
          snippet: { title: s.title, channelTitle: s.channel, thumbnails: { medium: { url: s.thumb }, default: { url: s.thumb } } },
        })) }));
        return;
      }
      const list = queries[cat] || queries.indonesia;
      const pick = (n) => list[Math.floor(Math.random() * list.length)];
      const q1 = pick(), q2 = pick();
      try {
        const [r1, r2] = await Promise.all([yts(q1), yts(q2)]);
        const seen = new Set();
        const items = [...(r1.videos || []), ...(r2.videos || [])].filter(v => {
          if (seen.has(v.videoId)) return false;
          seen.add(v.videoId);
          return true;
        }).slice(0, 50).map(v => ({
          id: { videoId: v.videoId },
          snippet: {
            title: v.title,
            channelTitle: v.author?.name || '',
            thumbnails: {
              medium: { url: v.thumbnail },
              default: { url: v.thumbnail },
            },
          },
        }));
        res.end(JSON.stringify({ items }));
      } catch (e) {
        res.end(JSON.stringify({ error: { message: e.message } }));
      }
      return;
    }

    if (url === '/api/nav-chart' && method === 'GET') {
      const params = new URLSearchParams(qs);
      const cat = params.get('cat') || 'mandarin';
      getNavCharts().then(data => {
        res.end(JSON.stringify({ items: data[cat] || [] }));
      }).catch(() => res.end(JSON.stringify({ items: [] })));
      return;
    }

    if (url === '/api/check-embed' && method === 'POST') {
      const { ids } = JSON.parse(await readBody(req));
      if (!ids || !ids.length) { res.end(JSON.stringify({ items: [] })); return; }
      try {
        const data = await new Promise((resolve, reject) => {
          const u = `https://www.googleapis.com/youtube/v3/videos?part=status&id=${ids.join(',')}&key=${YT_API_KEY}`;
          https.get(u, r => { let b = ''; r.on('data', c => b += c); r.on('end', () => resolve(JSON.parse(b))); }).on('error', reject);
        });
        res.end(JSON.stringify({ items: data.items || [] }));
      } catch {
        res.end(JSON.stringify({ items: [] }));
      }
      return;
    }

    res.writeHead(404);
    res.end(JSON.stringify({ error: 'not found' }));
    return;
  }

  // Static files
  let filePath = path.join(DIR, url === '/' ? 'index.html' : url);
  const ext = path.extname(filePath);
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('404 Not Found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, '0.0.0.0', () => {
  const ip = getLocalIP();
  console.log(`🎤 Karaoke Queue running at:`);
  console.log(`   http://localhost:${PORT}`);
  console.log(`   http://localhost:${PORT}/player.html`);
  console.log(`📱 Di HP (1 jaringan): http://${ip}:${PORT}`);
});
