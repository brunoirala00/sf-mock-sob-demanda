// Servidor local para testar sem Vercel: node server.js  ->  http://localhost:3000
// Sem DATABASE_URL usa data/banco-horas.json (só leitura). Com DATABASE_URL usa o Postgres.
const http = require('http');
const fs = require('fs');
const path = require('path');
const docs = require('./api/docs/[tipo].js');
const senior = require('./api/senior/relatorio.js');
const seniorSoap = require('./api/senior/soap.js');
const banco = require('./api/banco-horas/index.js');
const termoDisparo = require('./api/termo/disparo.js');
const termoLista = require('./api/termo/index.js');
const termoId = require('./api/termo/[id].js');

http.createServer((req, res) => {
  const p = new URL(req.url, 'http://local').pathname;
  if (p.startsWith('/sob-demanda/') || p.startsWith('/api/docs/')) return docs(req, res);
  if (p === '/api/senior/relatorio') return senior(req, res);
  if (p === '/api/senior/soap' || p === '/senior/soap') return seniorSoap(req, res);
  if (p === '/api/banco-horas') return banco(req, res);
  if (p === '/api/termo/disparo') return termoDisparo(req, res);
  if (p === '/api/termo') return termoLista(req, res);
  if (p === '/termo') { res.setHeader('Content-Type', 'text/html; charset=utf-8'); return res.end(fs.readFileSync(path.join(__dirname, 'public', 'termo.html'))); }
  if (p.startsWith('/termo/') || p.startsWith('/api/termo/')) return termoId(req, res);
  if (p === '/banco-horas') {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    return res.end(fs.readFileSync(path.join(__dirname, 'public', 'banco-horas.html')));
  }
  res.statusCode = 404; res.end('not found');
}).listen(process.env.PORT || 3000, () => console.log('mock em http://localhost:' + (process.env.PORT || 3000)));
