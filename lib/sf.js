// Cliente OData do SuccessFactors (faz o papel do CPI na simulação).
// Variáveis de ambiente (configuradas no Vercel, nunca no código):
//   SF_API_URL       ex.: https://api19.sapsf.com
// Login por OAuth 2.0 SAML bearer (preferido):
//   SF_COMPANY_ID    ex.: wegequipamD2
//   SF_CLIENT_ID     API Key do cliente OAuth (Manage OAuth2 Client Applications)
//   SF_OAUTH_USER    userId do usuário técnico em nome de quem o token é gerado
//   SF_PRIVATE_KEY   chave privada do certificado X.509 do cliente OAuth (conteúdo do arquivo baixado)
// Ou login por senha (alternativa):
//   SF_USER          usuario@companyId
//   SF_PASSWORD      senha do usuário técnico
// Sem essas variáveis o mock funciona só com os dados enviados no disparo e não grava no SF.

// Nomes dos objetos e campos. Ajustar aqui se mudarem no tenant.
const CFG = {
  campoPerigo: 'cust_hazard',          // Position, picklist yesNo
  campoRisco: 'cust_health_risk',      // Position, picklist yesNo
  campoPercentual: 'cust_Insalubridade',
  mdfPai: 'cust_TermosColaborador',    // externalCode = userId (aparece no People Profile)
  mdfFilho: 'cust_TermoAdicional',     // um registro por termo
  campoAnexo: 'cust_anexo',            // campo Attachment do filho
};

const base = () => (process.env.SF_API_URL || '').replace(/\/$/, '');
const temOAuth = () => !!(process.env.SF_COMPANY_ID && process.env.SF_CLIENT_ID && process.env.SF_OAUTH_USER && process.env.SF_PRIVATE_KEY);
const temSenha = () => !!(process.env.SF_USER && process.env.SF_PASSWORD);
const configurado = () => !!(process.env.SF_API_URL && (temOAuth() || temSenha()));
const modoLogin = () => (temOAuth() ? 'oauth' : temSenha() ? 'senha' : null);

// Chave privada para o /oauth/idp: o SF espera só o base64 da chave (PKCS#8), sem cabeçalho.
// Aceita o arquivo .pem baixado do SF inteiro: o bloco PRIVATE KEY vem codificado em base64
// por cima de "<chave>###<companyId>", e o bloco CERTIFICATE (se vier junto) é ignorado.
function chaveBase64() {
  let k = (process.env.SF_PRIVATE_KEY || '').replace(/\\n/g, '\n').trim();
  const bloco = k.match(/-----BEGIN [A-Z ]*PRIVATE KEY-----([\s\S]*?)-----END [A-Z ]*PRIVATE KEY-----/);
  if (bloco) k = bloco[1];
  k = k.replace(/\s+/g, '');
  if (!k.includes('###')) {
    // Se o conteúdo decodificado tiver "###", é o formato do SF: a chave é a parte antes dele.
    try {
      const dec = Buffer.from(k, 'base64').toString('utf8');
      if (dec.includes('###')) k = dec;
    } catch { /* fica como veio */ }
  }
  return k.split('###')[0].replace(/\s+/g, '');
}

let tokenCache = null; // { token, expira }

async function formPost(path, campos) {
  const r = await fetch(base() + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: '*/*' }, // /oauth/idp responde texto; Accept JSON dá 406
    body: new URLSearchParams(campos).toString(),
  });
  const txt = await r.text();
  if (!r.ok) throw new Error(`SF ${r.status} em ${path}: ${txt.slice(0, 300)}`);
  return txt;
}

async function tokenOAuth() {
  if (tokenCache && tokenCache.expira > Date.now() + 60000) return tokenCache.token;
  // 1) Asserção SAML gerada pelo próprio SF a partir da chave privada (endpoint /oauth/idp).
  const assertion = (await formPost('/oauth/idp', {
    client_id: process.env.SF_CLIENT_ID,
    user_id: process.env.SF_OAUTH_USER,
    token_url: base() + '/oauth/token',
    private_key: chaveBase64(),
  })).trim();
  // 2) Troca a asserção pelo access token.
  const resp = JSON.parse(await formPost('/oauth/token', {
    company_id: process.env.SF_COMPANY_ID,
    client_id: process.env.SF_CLIENT_ID,
    grant_type: 'urn:ietf:params:oauth:grant-type:saml2-bearer',
    assertion,
  }));
  tokenCache = { token: resp.access_token, expira: Date.now() + (Number(resp.expires_in) || 3600) * 1000 };
  return tokenCache.token;
}

async function cabecalhoAuth() {
  if (temOAuth()) return 'Bearer ' + (await tokenOAuth());
  return 'Basic ' + Buffer.from(`${process.env.SF_USER}:${process.env.SF_PASSWORD}`).toString('base64');
}

async function chamar(path, opts = {}) {
  const r = await fetch(base() + path, {
    ...opts,
    headers: { Authorization: await cabecalhoAuth(), Accept: 'application/json', 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const txt = await r.text();
  let corpo; try { corpo = JSON.parse(txt); } catch { corpo = txt; }
  if (!r.ok) throw new Error(`SF ${r.status} em ${path.split('?')[0]}: ${typeof corpo === 'string' ? corpo.slice(0, 300) : JSON.stringify(corpo).slice(0, 300)}`);
  return corpo;
}

const sim = (v) => v === 'Y' || v === 'y' || v === true || v === 'Sim';

// Lê o colaborador, a posição atual e a anterior, e o gestor.
async function lerMovimentacao(userId) {
  const sel = ['userId', 'startDate', 'seqNumber', 'position', 'managerId', 'eventReason',
    `positionNav/code`, `positionNav/externalName_defaultValue`, `positionNav/${CFG.campoPerigo}`, `positionNav/${CFG.campoRisco}`, `positionNav/${CFG.campoPercentual}`].join(',');
  const q = `/odata/v2/EmpJob?$format=json&$filter=userId eq '${encodeURIComponent(userId)}'&fromDate=1900-01-01&$orderby=startDate desc,seqNumber desc&$top=2&$expand=positionNav&$select=${sel}`;
  const regs = (await chamar(q)).d.results;
  if (!regs.length) throw new Error('Job Info não encontrado para ' + userId);
  const [atual, anterior] = regs;
  const u = (await chamar(`/odata/v2/User('${encodeURIComponent(userId)}')?$format=json&$select=userId,defaultFullName,email`)).d;
  let gestor = null;
  if (atual.managerId && atual.managerId !== 'NO_MANAGER') {
    gestor = (await chamar(`/odata/v2/User('${encodeURIComponent(atual.managerId)}')?$format=json&$select=userId,defaultFullName,email`)).d;
  }
  const pos = (j) => j && j.positionNav ? j.positionNav : {};
  const pa = pos(atual), pb = pos(anterior);
  const ms = (d) => d ? new Date(Number(String(d).match(/\d+/)[0])).toISOString().slice(0, 10) : null;
  return {
    userId,
    nome: u.defaultFullName,
    dataMovimentacao: ms(atual.startDate),
    posicao: pa.externalName_defaultValue || atual.position,
    codigoPosicao: atual.position,
    periculosidade: sim(pa[CFG.campoPerigo]),
    insalubridade: sim(pa[CFG.campoRisco]),
    percentualInsalubridade: pa[CFG.campoPercentual] || null,
    anteriorTinha: anterior ? (sim(pb[CFG.campoPerigo]) || sim(pb[CFG.campoRisco])) : false,
    mesmaPosicao: anterior ? anterior.position === atual.position : false,
    gestor: gestor ? { userId: gestor.userId, nome: gestor.defaultFullName, email: gestor.email } : null,
  };
}

// Grava o PDF assinado como Attachment e cria o registro do termo no MDF do colaborador.
async function gravarTermo(termo, pdf) {
  const d = termo.dados;
  const att = await chamar('/odata/v2/Attachment', {
    method: 'POST',
    body: JSON.stringify({ fileName: `termo-adicional-${d.userId}-${termo.id}.pdf`, module: 'GENERIC_OBJECT', userId: d.userId, fileContent: pdf.toString('base64'), viewable: true }),
  });
  const attachmentId = att.d.attachmentId;
  await chamar('/odata/v2/upsert?$format=json', { method: 'POST', body: JSON.stringify({ __metadata: { uri: `${CFG.mdfPai}('${d.userId}')` }, externalCode: d.userId }) });
  const tipo = [d.periculosidade && 'Periculosidade', d.insalubridade && 'Insalubridade'].filter(Boolean).join(' e ');
  const r = await chamar('/odata/v2/upsert?$format=json', {
    method: 'POST',
    body: JSON.stringify({
      __metadata: { uri: `${CFG.mdfFilho}(${CFG.mdfPai}_externalCode='${d.userId}',externalCode='${termo.id}')` },
      externalName: `Termo de ${tipo}`,
      cust_tipoAdicional: tipo,
      cust_posicao: d.posicao,
      cust_dataMovimentacao: `/Date(${Date.parse(d.dataMovimentacao)})/`,
      cust_gestor: d.gestor ? d.gestor.userId : null,
      cust_dataAssinatura: `/Date(${Date.parse(termo.assinado_em)})/`,
      cust_idEnvelope: termo.id,
      [`${CFG.campoAnexo}Nav`]: { __metadata: { uri: `Attachment(attachmentId=${attachmentId}L)` } },
    }),
  });
  const st = r.d && r.d[0];
  if (st && st.status !== 'OK') throw new Error('Upsert do termo: ' + (st.message || st.status));
  return { attachmentId };
}

module.exports = { configurado, modoLogin, lerMovimentacao, gravarTermo, CFG };
