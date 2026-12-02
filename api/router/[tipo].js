// "Router" de teste: faz o papel do App Router do BTP sem login do IAS.
// GET /router/<tipo>?userId=<userId SF>  ->  chama o iFlow HTTPS do CPI e devolve o PDF na aba.
// Variáveis no Vercel (cadastradas pelo dono do projeto, nunca no código):
//   CPI_URL (endpoint do iFlow), CPI_TOKEN_URL, CPI_CLIENT_ID, CPI_CLIENT_SECRET (service key do Process Integration Runtime)
let cache = { token: null, exp: 0 };

async function token() {
  if (cache.token && Date.now() < cache.exp) return cache.token;
  const basic = Buffer.from(`${process.env.CPI_CLIENT_ID}:${process.env.CPI_CLIENT_SECRET}`).toString('base64');
  const r = await fetch(process.env.CPI_TOKEN_URL, {
    method: 'POST',
    headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: 'grant_type=client_credentials',
  });
  if (!r.ok) throw new Error(`token ${r.status}`);
  const j = await r.json();
  cache = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  return cache.token;
}

module.exports = async (req, res) => {
  const faltando = ['CPI_URL', 'CPI_TOKEN_URL', 'CPI_CLIENT_ID', 'CPI_CLIENT_SECRET'].filter((k) => !process.env[k]);
  if (faltando.length) { res.statusCode = 503; return res.end('Router de teste sem configuração: ' + faltando.join(', ')); }
  const u = new URL(req.url, 'http://x');
  const tipo = (req.query && req.query.tipo) || u.pathname.split('/').pop();
  const qs = new URLSearchParams({ tipo, userId: u.searchParams.get('userId') || '' });
  if (u.searchParams.get('download') === '1') qs.set('download', '1');
  try {
    const r = await fetch(`${process.env.CPI_URL}?${qs}`, { headers: { Authorization: `Bearer ${await token()}` } });
    res.statusCode = r.status;
    for (const h of ['content-type', 'content-disposition', 'cache-control']) {
      const v = r.headers.get(h); if (v) res.setHeader(h, v);
    }
    res.end(Buffer.from(await r.arrayBuffer()));
  } catch (e) {
    res.statusCode = 502; res.end('Falha ao chamar o CPI: ' + e.message);
  }
};
