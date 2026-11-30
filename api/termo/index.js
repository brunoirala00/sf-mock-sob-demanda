// Lista os envelopes (tela /termo). GET /api/termo
const db = require('../../lib/termo-db');
const sf = require('../../lib/sf');
module.exports = async (req, res) => {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  try {
    const l = await db.listar();
    res.end(JSON.stringify({ banco: db.temBanco(), sfConfigurado: sf.configurado(), loginSf: sf.modoLogin(), termos: l.map((t) => ({ id: t.id, userId: t.user_id, nome: t.dados.nome, posicao: t.dados.posicao, gestor: t.dados.gestor, status: t.status, criadoEm: t.criado_em, assinadoEm: t.assinado_em, sf: t.sf })) }));
  } catch (e) { res.statusCode = 500; res.end(JSON.stringify({ erro: e.message })); }
};
