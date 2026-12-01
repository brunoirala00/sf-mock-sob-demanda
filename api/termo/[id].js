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
  const quando = (v) => new Date(v).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short' });
  const gestor = d.gestor && d.gestor.nome;
  let aviso = '';
  if (msg && msg.tipo === 'erro') aviso = `<p class="erro">${esc(msg.texto)}</p>`;
  if (t.sf && t.sf.erro) aviso += `<p class="erro">Assinado, mas não foi possível gravar no SuccessFactors: ${esc(t.sf.erro)}</p>`;
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Termo de ciência - ${esc(d.nome)}</title>
<style>
*{box-sizing:border-box}
body{margin:0;background:#fff;color:#222;font:15px/1.5 -apple-system,"Segoe UI",Roboto,Arial,sans-serif}
.topo{border-bottom:1px solid #ddd;padding:12px 20px;font-size:14px;color:#555}
main{max-width:720px;margin:0 auto;padding:24px 20px 40px}
h1{font-size:20px;font-weight:600;margin:0 0 16px}
dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 16px;margin:0 0 20px}
dt{color:#666}dd{margin:0}
iframe{width:100%;height:520px;border:1px solid #ccc}
.assinar{margin-top:20px;padding-top:20px;border-top:1px solid #ddd}
label{display:block;margin-bottom:6px}
input[type=text]{width:100%;max-width:360px;padding:8px;font:inherit;border:1px solid #999;border-radius:3px}
.check{display:flex;gap:8px;align-items:flex-start;margin:14px 0}
.check input{margin-top:4px}
button{background:#0a5aa8;color:#fff;border:0;border-radius:3px;padding:9px 20px;font:inherit;cursor:pointer}
button:hover{background:#084a8a}
.feito{margin-top:20px;padding:12px 14px;border:1px solid #b7d7b9;background:#f1f8f1}
.erro{color:#b00020}
.rodape{margin-top:28px;font-size:12px;color:#888}
@media(max-width:560px){dl{grid-template-columns:1fr}dt{margin-top:6px}iframe{height:420px}}
</style></head>
<body><div class="topo">Assinatura de documento</div><main>
<h1>Termo de ciência do adicional de ${esc(tipo)}</h1>
<dl><dt>Colaborador</dt><dd>${esc(d.nome)} (${esc(d.userId)})</dd>
<dt>Posição</dt><dd>${esc(d.posicao)}</dd>
<dt>Data da movimentação</dt><dd>${esc(d.dataMovimentacao ? d.dataMovimentacao.split('-').reverse().join('/') : '')}</dd>
<dt>Gestor</dt><dd>${esc(gestor)}</dd></dl>
<iframe src="/termo/${esc(t.id)}?pdf=1" title="Termo em PDF"></iframe>
${aviso}
${assinado
  ? `<div class="feito">Documento assinado por ${esc(t.assinatura.nome)} em ${esc(quando(t.assinado_em))}.${t.sf && !t.sf.erro ? ' Uma cópia foi arquivada no perfil do colaborador.' : ''}</div>`
  : `<form method="post" class="assinar"><label for="nome">Nome completo</label><input id="nome" name="nome" type="text" required value="${esc(gestor)}">
<div class="check"><input id="ciente" type="checkbox" name="ciente" required><label for="ciente">Li o documento e estou ciente do seu conteúdo.</label></div>
<button type="submit">Assinar</button></form>`}
<p class="rodape">Documento ${esc(t.id)}. Ambiente de teste, sem valor jurídico.</p>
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
