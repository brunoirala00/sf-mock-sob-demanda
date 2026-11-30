// PDF do termo de ciência do adicional (antes e depois da assinatura).
const { buildPdf } = require('./pdf');

function quebrar(texto, max) {
  const out = []; let linha = '';
  for (const p of texto.split(' ')) {
    if ((linha + ' ' + p).trim().length > max) { out.push(linha.trim()); linha = p; } else linha += ' ' + p;
  }
  if (linha.trim()) out.push(linha.trim());
  return out;
}

const br = (iso) => iso ? iso.slice(0, 10).split('-').reverse().join('/') : '-';

function gerarTermoPdf(termo) {
  const d = termo.dados;
  const tipo = [d.periculosidade && 'periculosidade', d.insalubridade && 'insalubridade'].filter(Boolean).join(' e ');
  const it = [];
  let y = 790;
  const t = (text, o = {}) => { it.push({ type: 'text', x: o.x || 60, y, size: o.size || 11, bold: !!o.bold, text }); y -= o.gap || 18; };
  t('TERMO DE CIÊNCIA DO GESTOR', { size: 15, bold: true, gap: 20 });
  t(`Adicional de ${tipo}`, { size: 12, gap: 14 });
  it.push({ type: 'line', x1: 60, y1: y, x2: 535, y2: y }); y -= 26;
  t('Colaborador', { bold: true, gap: 16 });
  t(`Nome: ${d.nome || '-'}`);
  t(`Matrícula (userId): ${d.userId}`);
  t(`Posição: ${d.posicao || '-'} (${d.codigoPosicao || '-'})`);
  t(`Data da movimentação: ${br(d.dataMovimentacao)}`, { gap: 26 });
  t('Adicional da posição', { bold: true, gap: 16 });
  t(`Periculosidade: ${d.periculosidade ? 'Sim' : 'Não'}`);
  t(`Insalubridade: ${d.insalubridade ? 'Sim' : 'Não'}${d.percentualInsalubridade ? ` (grau ${d.percentualInsalubridade}%)` : ''}`, { gap: 26 });
  const texto = `Declaro, na qualidade de gestor imediato, que estou ciente de que o colaborador acima foi movimentado para uma posição que exige o pagamento do adicional de ${tipo}, e que as condições da atividade, os equipamentos de proteção e as orientações de segurança aplicáveis serão observados conforme as normas internas e a legislação vigente.`;
  for (const l of quebrar(texto, 88)) t(l, { gap: 15 });
  y -= 30;
  t('Gestor responsável', { bold: true, gap: 16 });
  t(`Nome: ${d.gestor ? d.gestor.nome : '-'}`);
  t(`Usuário: ${d.gestor ? d.gestor.userId : '-'}`, { gap: 40 });
  if (termo.assinatura) {
    const a = termo.assinatura;
    t('ASSINADO ELETRONICAMENTE', { bold: true, size: 12, gap: 16 });
    t(`Por: ${a.nome}`);
    t(`Em: ${new Date(termo.assinado_em).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} (horário de Brasília)`);
    t(`IP: ${a.ip || '-'}`);
    t(`Envelope: ${termo.id}`);
  } else {
    it.push({ type: 'line', x1: 60, y1: y, x2: 300, y2: y }); y -= 14;
    t('Assinatura do gestor (pendente)', { size: 10 });
  }
  y = 60;
  t('Documento de simulação, sem valor jurídico. Gerado pelo mock de assinatura.', { size: 8 });
  return buildPdf(it, `Termo de ${tipo}`);
}

module.exports = { gerarTermoPdf };
