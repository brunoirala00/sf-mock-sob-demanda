// Cliente OData do SuccessFactors (faz o papel do CPI na simulação).
// Variáveis de ambiente (configuradas no Vercel, nunca no código):
//   SF_API_URL   ex.: https://api19.sapsf.com
//   SF_USER      usuário técnico no formato usuario@companyId
//   SF_PASSWORD  senha do usuário técnico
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
const configurado = () => !!(process.env.SF_API_URL && process.env.SF_USER && process.env.SF_PASSWORD);

async function chamar(path, opts = {}) {
  const auth = Buffer.from(`${process.env.SF_USER}:${process.env.SF_PASSWORD}`).toString('base64');
  const r = await fetch(base() + path, {
    ...opts,
    headers: { Authorization: 'Basic ' + auth, Accept: 'application/json', 'Content-Type': 'application/json', ...(opts.headers || {}) },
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

module.exports = { configurado, lerMovimentacao, gravarTermo, CFG };
