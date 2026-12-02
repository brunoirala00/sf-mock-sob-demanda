// Simula o web service SOAP do Senior: recebe tipo + userId num envelope SOAP
// e devolve o PDF em base64 dentro da resposta SOAP. Dados fictícios.
// POST /api/senior/soap  (Content-Type: text/xml)
// <soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ser="http://services.senior.com.br">
//   <soapenv:Body><ser:GerarRelatorio><parameters><tipo>declaracao-vinculo</tipo><userId>xxx</userId></parameters></ser:GerarRelatorio></soapenv:Body>
// </soapenv:Envelope>
const { gerar, TIPOS } = require('../../lib/relatorios');

const NS = 'http://services.senior.com.br';

function lerCorpo(req) {
  if (typeof req.body === 'string') return Promise.resolve(req.body);
  if (Buffer.isBuffer(req.body)) return Promise.resolve(req.body.toString('utf8'));
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => { s += c; });
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}

// Pega o texto de uma tag ignorando prefixo de namespace.
function tag(xml, nome) {
  const m = xml.match(new RegExp(`<(?:[\\w-]+:)?${nome}[^>]*>([^<]*)</(?:[\\w-]+:)?${nome}>`));
  return m ? m[1].trim() : '';
}

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function envelope(corpo) {
  return '<?xml version="1.0" encoding="UTF-8"?>'
    + `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ser="${NS}">`
    + `<soapenv:Body>${corpo}</soapenv:Body></soapenv:Envelope>`;
}

function fault(res, status, msg) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'text/xml; charset=utf-8');
  res.end(envelope(`<soapenv:Fault><faultcode>soapenv:Client</faultcode><faultstring>${esc(msg)}</faultstring></soapenv:Fault>`));
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return fault(res, 405, 'Use POST com envelope SOAP');
  const xml = await lerCorpo(req);
  const tipo = tag(xml, 'tipo');
  const userId = tag(xml, 'userId');
  if (!tipo || !TIPOS[tipo] || !userId) {
    return fault(res, 400, `Informe tipo e userId. Tipos: ${Object.keys(TIPOS).join(', ')}`);
  }
  let r;
  try { r = await gerar(tipo, userId); }
  catch (e) { return fault(res, 502, 'Falha ao gerar o relatório simulado: ' + e.message); }
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/xml; charset=utf-8');
  res.end(envelope(
    '<ser:GerarRelatorioResponse><result>'
    + `<tipo>${esc(tipo)}</tipo>`
    + `<matricula>${esc(r.matricula)}</matricula>`
    + `<nomeArquivo>${esc(`${tipo}-${r.matricula}.pdf`)}</nomeArquivo>`
    + `<pdfBase64>${r.pdf.toString('base64')}</pdfBase64>`
    + '<erroExecucao/>'
    + '</result></ser:GerarRelatorioResponse>',
  ));
};
