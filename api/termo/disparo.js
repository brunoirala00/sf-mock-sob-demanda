// Faz o papel do CPI no disparo: recebe a movimentação (do Integration Center ou da tela de teste),
// confere a regra e cria o envelope de assinatura para o gestor.
// POST /api/termo/disparo   corpo: {userId} | [{userId}, ...] | {d:{results:[...]}}  (aceita o JSON do IC)
// Opcional: cabeçalho X-Termo-Key igual à variável TERMO_KEY, se ela estiver configurada.
const db = require('../../lib/termo-db');
const sf = require('../../lib/sf');

function json(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj, null, 2));
}

function lerCorpo(req) {
  if (req.body && typeof req.body === 'object') return Promise.resolve(req.body);
  return new Promise((ok) => {
    let s = ''; req.on('data', (c) => (s += c));
    req.on('end', () => { try { ok(JSON.parse(s || '{}')); } catch { ok({}); } });
  });
}

// Normaliza o que vier: objeto, lista, formato OData do IC, ou campos com prefixo de navegação.
function itens(corpo) {
  let l = Array.isArray(corpo) ? corpo : corpo && corpo.d && corpo.d.results ? corpo.d.results
    : corpo && Array.isArray(corpo.EmpJob) ? corpo.EmpJob : corpo && Array.isArray(corpo.items) ? corpo.items : [corpo];
  return l.filter(Boolean).map((x) => ({ ...x, userId: x.userId || x.UserId || x.user_id }));
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { erro: 'Use POST' });
  if (process.env.TERMO_KEY && req.headers['x-termo-key'] !== process.env.TERMO_KEY) return json(res, 401, { erro: 'Chave inválida' });
  const corpo = await lerCorpo(req);
  const base = `https://${req.headers['x-forwarded-host'] || req.headers.host}`;
  const resultado = [];
  for (const it of itens(corpo)) {
    if (!it.userId) { resultado.push({ status: 'IGNORADO', motivo: 'sem userId' }); continue; }
    try {
      // Com SF configurado, lê tudo do SF (fonte da verdade). Sem SF, usa os dados enviados (teste).
      const d = sf.configurado() ? await sf.lerMovimentacao(it.userId) : {
        userId: it.userId, nome: it.nome || 'Colaborador de teste', dataMovimentacao: it.dataMovimentacao || new Date().toISOString().slice(0, 10),
        posicao: it.posicao || 'Posição de teste', codigoPosicao: it.codigoPosicao || '-', periculosidade: !!it.periculosidade, insalubridade: !!it.insalubridade,
        percentualInsalubridade: it.percentualInsalubridade || null, anteriorTinha: !!it.anteriorTinha, mesmaPosicao: false,
        gestor: { userId: it.gestorUserId || 'gestor', nome: it.gestorNome || 'Gestor de teste', email: it.gestorEmail || null },
      };
      if (!d.periculosidade && !d.insalubridade) { resultado.push({ userId: it.userId, status: 'IGNORADO', motivo: 'posição atual sem adicional' }); continue; }
      if (d.anteriorTinha) { resultado.push({ userId: it.userId, status: 'IGNORADO', motivo: 'posição anterior já tinha adicional' }); continue; }
      if (!d.gestor) { resultado.push({ userId: it.userId, status: 'ERRO', motivo: 'colaborador sem gestor' }); continue; }
      if (await db.existe(it.userId, d.dataMovimentacao)) { resultado.push({ userId: it.userId, status: 'IGNORADO', motivo: 'termo já criado para esta movimentação' }); continue; }
      const t = await db.criar(it.userId, d);
      resultado.push({ userId: it.userId, status: 'ENVIADO', envelope: t.id, linkAssinatura: `${base}/termo/${t.id}`, gestor: d.gestor });
    } catch (e) {
      resultado.push({ userId: it.userId, status: 'ERRO', motivo: e.message });
    }
  }
  return json(res, 200, { recebidos: resultado.length, resultado });
};
