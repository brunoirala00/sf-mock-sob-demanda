// Faz o papel do App Router + CPI para os documentos que ficam no MinIO
// (holerite, 13º, PLR, informe). No real, o CPI busca o objeto no MinIO pela
// chave gravada no SF e devolve o PDF; aqui o PDF é montado na hora, só com
// os dados que vieram no link.
// GET /arquivo/<id>?tipo=HOLERITE&userId=<userId>&ref=<competência ou ano-base>
const { buildPdf } = require('../../lib/pdf');

const NOMES = {
  HOLERITE: 'Holerite',
  DECIMO_TERCEIRO: '13º salário',
  PLR: 'PLR',
  INFORME: 'Informe de rendimentos',
};

module.exports = (req, res) => {
  const url = new URL(req.url, 'http://local');
  const id = (req.query && req.query.id) || url.pathname.split('/').filter(Boolean).pop();
  const tipo = (url.searchParams.get('tipo') || '').toUpperCase();
  const userId = url.searchParams.get('userId') || '';
  const ref = url.searchParams.get('ref') || '';
  const titulo = NOMES[tipo] || 'Documento';

  const items = [
    { type: 'text', x: 50, y: 790, size: 9, text: 'AMBIENTE DE TESTE - DADOS FICTÍCIOS - SEM VALOR LEGAL' },
    { type: 'text', x: 50, y: 760, size: 16, bold: true, text: titulo + (ref ? ' ' + ref : '') },
    { type: 'line', x1: 50, y1: 748, x2: 545, y2: 748 },
    { type: 'text', x: 50, y: 725, size: 10, bold: true, text: 'Colaborador (userId SF):' },
    { type: 'text', x: 210, y: 725, size: 10, text: userId },
    { type: 'text', x: 50, y: 707, size: 10, bold: true, text: 'Documento:' },
    { type: 'text', x: 210, y: 707, size: 10, text: id },
    { type: 'text', x: 50, y: 670, size: 10, text: 'Arquivo simulado. No ambiente real este PDF vem do MinIO, gerado pelo Senior.' },
  ];
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${tipo.toLowerCase() || 'documento'}-${id}.pdf"`);
  res.setHeader('Cache-Control', 'no-store');
  res.end(buildPdf(items, titulo));
};
