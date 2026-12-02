// Simula o web service do Senior: o CPI chama em SOAP (executarelatorio; tipo e userId opcionais)
// e responde no mesmo formato do Senior real (executarelatorioResponse com retornobase64). Dados fictícios.
// POST /api/senior/soap  (Content-Type: text/xml)
// <soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ser="http://services.senior.com.br">
//   <soapenv:Body><ser:executarelatorio><user/><password/><encryption>0</encryption><parameters><tipo>declaracao-vinculo</tipo><userId>xxx</userId></parameters></ser:executarelatorio></soapenv:Body>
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
  // O WS real do Senior (executarelatorio) não tem parâmetro de colaborador.
  // Aqui tipo e userId são opcionais, com padrão, para o teste ponta a ponta.
  const tipo = tag(xml, 'tipo') || tag(xml, 'flowName') || 'declaracao-vinculo';
  const userId = tag(xml, 'userId') || tag(xml, 'flowInstanceID') || 'colaborador-teste';
  if (!TIPOS[tipo]) return fault(res, 400, `Tipo inválido. Tipos: ${Object.keys(TIPOS).join(', ')}`);
  let r;
  try { r = await gerar(tipo, userId); }
  catch (e) { return fault(res, 502, 'Falha ao gerar o relatório simulado: ' + e.message); }
  const b64 = r.pdf.toString('base64');
  // Mesmo formato de resposta do Senior (executarelatorioResponse/result).
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/xml; charset=utf-8');
  res.end('<?xml version="1.0" encoding="UTF-8"?>'
    + '<S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body>'
    + `<ns2:executarelatorioResponse xmlns:ns2="${NS}"><result>`
    + '<erroExecucao xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:nil="true"/>'
    + `<retornobase64>${b64}</retornobase64><retornopdf>${b64}</retornopdf>`
    + '</result></ns2:executarelatorioResponse></S:Body></S:Envelope>');
};
