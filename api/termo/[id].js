// Tela de assinatura do gestor e PDF do termo.
// GET  /termo/<id>          -> tela com o termo e o botão Assinar
// GET  /termo/<id>?pdf=1    -> PDF (assinado, se já foi)
// POST /termo/<id>          -> assina {nome} e, com SF configurado, grava o PDF no perfil do colaborador
const db = require('../../lib/termo-db');
const sf = require('../../lib/sf');
const { gerarTermoPdf } = require('../../lib/termo-pdf');

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((ok) => {
    let s = ''; req.on('data', (c) => (s += c));
    req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok(Object.fromEntries(new URLSearchParams(s))); } });
  });
}

function pagina(t, msg) {
  const d = t.dados;
  const tipo = [d.periculosidade && 'periculosidade', d.insalubridade && 'insalubridade'].filter(Boolean).join(' e ');
  const assinado = t.status !== 'PENDENTE';
  const sfInfo = t.sf ? (t.sf.erro ? `<p class="erro">Falha ao gravar no SuccessFactors: ${esc(t.sf.erro)}</p>` : `<p class="ok">Gravado no perfil do colaborador (anexo ${esc(t.sf.attachmentId)}).</p>`) : '';
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Assinatura do termo</title>
<style>body{font-family:Arial,sans-serif;margin:0;background:#f4f6f8;color:#1f2937}main{max-width:760px;margin:0 auto;padding:16px}
.card{background:#fff;border:1px solid #d1d5db;border-radius:8px;padding:20px;margin-bottom:16px}h1{font-size:20px;margin:0 0 4px}
.sub{color:#6b7280;margin:0 0 12px}iframe{width:100%;height:560px;border:1px solid #d1d5db;border-radius:6px}
label{display:block;margin:12px 0 4px;font-weight:bold}input[type=text]{width:100%;padding:8px;border:1px solid #9ca3af;border-radius:6px;box-sizing:border-box}
button{margin-top:14px;background:#1f4e78;color:#fff;border:0;border-radius:6px;padding:10px 18px;font-size:15px;cursor:pointer}
.ok{color:#166534;font-weight:bold}.erro{color:#b91c1c;font-weight:bold}.tag{display:inline-block;padding:2px 8px;border-radius:10px;background:#e5e7eb;font-size:12px}</style></head>
<body><main><div class="card"><h1>Termo de ciência: adicional de ${esc(tipo)}</h1>
<p class="sub">Colaborador ${esc(d.nome)} (${esc(d.userId)}) · Posição ${esc(d.posicao)} · Gestor ${esc(d.gestor && d.gestor.nome)}</p>
<span class="tag">${esc(t.status)}</span> <span class="tag">Envelope ${esc(t.id)}</span>
${msg ? `<p class="${msg.tipo}">${esc(msg.texto)}</p>` : ''}${sfInfo}</div>
<div class="card"><iframe src="/termo/${esc(t.id)}?pdf=1" title="Termo em PDF"></iframe></div>
${assinado ? `<div class="card"><p class="ok">Assinado por ${esc(t.assinatura.nome)} em ${esc(new Date(t.assinado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' }))}.</p></div>` :
`<div class="card"><form method="post"><label for="nome">Nome completo do gestor</label><input id="nome" name="nome" type="text" required value="${esc(d.gestor && d.gestor.nome)}">
<label><input type="checkbox" name="ciente" required> Li o termo e assino como gestor responsável.</label><button type="submit">Assinar</button></form>
<p class="sub">Simulação de assinatura eletrônica, sem valor jurídico.</p></div>`}
</main></body></html>`;
}

module.exports = async (req, res) => {
  const url = new URL(req.url, 'http://local');
  const id = (req.query && req.query.id) || url.pathname.split('/').filter(Boolean).pop();
  const t = await db.obter(id).catch(() => null);
  if (!t) { res.statusCode = 404; res.setHeader('Content-Type', 'text/plain; charset=utf-8'); return res.end('Envelope não encontrado.'); }

  if (req.method === 'GET' && url.searchParams.get('pdf')) {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="termo-${t.dados.userId}-${t.id}.pdf"`);
    res.setHeader('Cache-Control', 'no-store');
    return res.end(gerarTermoPdf(t));
  }

  let msg = null;
  let atual = t;
  if (req.method === 'POST' && t.status === 'PENDENTE') {
    const b = await lerCorpo(req);
    const nome = String(b.nome || '').trim().slice(0, 120);
    if (!nome || !b.ciente) msg = { tipo: 'erro', texto: 'Informe o nome e marque a confirmação.' };
    else {
      const ip = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || null;
      atual = await db.assinar(t.id, { nome, ip });
      msg = { tipo: 'ok', texto: 'Termo assinado.' };
      if (sf.configurado()) {
        try {
          const r = await sf.gravarTermo(atual, gerarTermoPdf(atual));
          await db.registrarSf(t.id, 'GRAVADO_SF', r);
        } catch (e) { await db.registrarSf(t.id, 'ERRO_SF', { erro: e.message }); }
        atual = await db.obter(t.id);
      }
    }
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(pagina(atual, msg));
};
