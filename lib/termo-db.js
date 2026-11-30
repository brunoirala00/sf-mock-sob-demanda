// Termos de periculosidade/insalubridade ("provedor de assinatura" simulado).
// Com DATABASE_URL (Neon) grava no Postgres; sem banco (local) guarda em memória.
const crypto = require('crypto');
const URL_DB = process.env.DATABASE_URL || process.env.POSTGRES_URL;

let sql = null;
let pronto = null;
const memoria = new Map();

async function garantirTabela() {
  if (!URL_DB) return;
  if (!sql) sql = require('@neondatabase/serverless').neon(URL_DB);
  if (!pronto) {
    pronto = sql.query(`create table if not exists termos (
      id text primary key,
      user_id text not null,
      dados jsonb not null,
      status text not null default 'PENDENTE',
      criado_em timestamptz not null default now(),
      assinado_em timestamptz,
      assinatura jsonb,
      sf jsonb
    )`).catch((e) => { pronto = null; throw e; });
  }
  await pronto;
}

function novoId() { return crypto.randomBytes(8).toString('hex'); }

async function criar(userId, dados) {
  const t = { id: novoId(), user_id: userId, dados, status: 'PENDENTE', criado_em: new Date().toISOString(), assinado_em: null, assinatura: null, sf: null };
  if (!URL_DB) { memoria.set(t.id, t); return t; }
  await garantirTabela();
  await sql.query('insert into termos (id, user_id, dados) values ($1, $2, $3)', [t.id, userId, JSON.stringify(dados)]);
  return t;
}

async function obter(id) {
  if (!URL_DB) return memoria.get(id) || null;
  await garantirTabela();
  const [r] = await sql.query('select * from termos where id = $1', [id]);
  return r || null;
}

async function listar() {
  if (!URL_DB) return [...memoria.values()].reverse();
  await garantirTabela();
  return sql.query('select * from termos order by criado_em desc limit 100');
}

// Evita termo repetido: já existe termo para o mesmo colaborador e a mesma data de movimentação?
async function existe(userId, dataMov) {
  const todos = URL_DB
    ? (await garantirTabela(), await sql.query('select dados from termos where user_id = $1', [userId]))
    : [...memoria.values()].filter((t) => t.user_id === userId);
  return todos.some((t) => t.dados && t.dados.dataMovimentacao === dataMov);
}

async function assinar(id, assinatura) {
  if (!URL_DB) { const t = memoria.get(id); Object.assign(t, { status: 'ASSINADO', assinado_em: new Date().toISOString(), assinatura }); return t; }
  await garantirTabela();
  await sql.query("update termos set status = 'ASSINADO', assinado_em = now(), assinatura = $2 where id = $1", [id, JSON.stringify(assinatura)]);
  return obter(id);
}

async function registrarSf(id, status, sf) {
  if (!URL_DB) { Object.assign(memoria.get(id), { status, sf }); return; }
  await garantirTabela();
  await sql.query('update termos set status = $2, sf = $3 where id = $1', [id, status, JSON.stringify(sf)]);
}

module.exports = { criar, obter, listar, existe, assinar, registrarSf, temBanco: () => !!URL_DB };
