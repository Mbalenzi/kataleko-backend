const API = 'http://127.0.0.1:3000';

async function main() {
  const login = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'buyer@kataleko.ug', password: 'password123' }),
  }).then((r) => r.json());
  if (!login.access_token) throw new Error('Login failed: ' + JSON.stringify(login));

  const products = await fetch(`${API}/products`).then((r) => r.json());
  const hoe = products.find((p) => p.title.includes('Hoe'));
  if (!hoe) throw new Error('Hoe product not found');

  const res = await fetch(`${API}/orders/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.access_token}` },
    body: JSON.stringify({ productId: hoe.id, buyerPhone: '254708374148' }),
  });
  console.log('STATUS:', res.status);
  console.log('BODY:', await res.text());
}

main().catch((e) => { console.error(e); process.exit(1); });