// Dirt Rush online board: unique player names (one per device) and the top 5 scores.
// Needs Node.js 18 or newer. No packages to install.
//   node dirt-rush-server.js              -> runs on http://localhost:3000
//   PORT=8080 node dirt-rush-server.js    -> another port
// Put the server's address in LB_URL inside index.html (without a slash at the end).

const http = require('http');
const fs = require('fs');
const path = require('path');

const PORT = process.env.PORT || 3000;
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'dirt-rush-data.json');
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{0,10}[\p{L}\p{N}]$/u;   // 2 to 12 characters
const DEVICE_RE = /^[A-Za-z0-9-]{8,100}$/;
const TOP_KEEP = 500;

// names: deviceId -> { name, key }      keys: lowercase name -> deviceId      scores: list
let db = { names: {}, keys: {}, scores: [] };
try { db = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch (e) { /* first run: start empty */ }

function persist(){
  const tmp = DATA_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  fs.renameSync(tmp, DATA_FILE);
}

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Content-Type': 'application/json; charset=utf-8'
};
function send(res, code, body){ res.writeHead(code, CORS); res.end(JSON.stringify(body)); }
function readJson(req, cb){
  let data = '';
  req.on('data', c => { data += c; if (data.length > 10000) req.destroy(); });
  req.on('end', () => { try { cb(JSON.parse(data || '{}')); } catch (e) { cb(null); } });
}

const server = http.createServer((req, res) => {
  if (req.method === 'OPTIONS'){ res.writeHead(204, CORS); return res.end(); }
  const url = req.url.split('?')[0];

  // top 5 scores, always showing each player's current name
  if (req.method === 'GET' && url === '/top'){
    const top = [...db.scores].sort((a, b) => b.score - a.score).slice(0, 5).map(s => ({
      name: db.names[s.deviceId] ? db.names[s.deviceId].name : '?',
      score: s.score, vehicle: s.vehicle, dist: s.dist
    }));
    return send(res, 200, top);
  }

  // SAVE claims a name for this device, UPDATE changes it. Either way the name must be free.
  if (req.method === 'POST' && url === '/names'){
    return readJson(req, body => {
      if (!body || typeof body.deviceId !== 'string' || !DEVICE_RE.test(body.deviceId))
        return send(res, 400, { ok: false, error: 'invalid' });
      const name = String(body.name || '').normalize('NFC').trim().replace(/\s+/g, ' ');
      if (!NAME_RE.test(name) || (body.mode !== 'save' && body.mode !== 'update'))
        return send(res, 400, { ok: false, error: 'invalid' });

      const id = body.deviceId, key = name.toLowerCase(), mine = db.names[id];
      if (body.mode === 'save' && mine) return send(res, 409, { ok: false, error: 'already_saved', name: mine.name });
      if (body.mode === 'update' && !mine) return send(res, 409, { ok: false, error: 'not_saved' });

      const owner = db.keys[key];
      if (owner && owner !== id) return send(res, 409, { ok: false, error: 'taken' });

      if (mine) delete db.keys[mine.key];          // the old name becomes free again
      db.names[id] = { name, key };
      db.keys[key] = id;
      persist();
      send(res, 200, { ok: true, name });
    });
  }

  // a score is only accepted from a device that has a saved name
  if (req.method === 'POST' && url === '/scores'){
    return readJson(req, body => {
      if (!body || typeof body.deviceId !== 'string' || !DEVICE_RE.test(body.deviceId))
        return send(res, 400, { ok: false, error: 'invalid' });
      if (!db.names[body.deviceId]) return send(res, 403, { ok: false, error: 'no_name' });
      const score = Math.floor(Number(body.score));
      if (!Number.isFinite(score) || score < 0) return send(res, 400, { ok: false, error: 'invalid' });
      db.scores.push({
        deviceId: body.deviceId, score,
        vehicle: String(body.vehicle || '').slice(0, 20),
        dist: Math.max(0, Math.floor(Number(body.dist) || 0))
      });
      db.scores.sort((a, b) => b.score - a.score);
      db.scores = db.scores.slice(0, TOP_KEEP);
      persist();
      send(res, 200, { ok: true });
    });
  }

  send(res, 404, { ok: false, error: 'not_found' });
});

server.listen(PORT, () => console.log('Dirt Rush board running on port ' + PORT));
