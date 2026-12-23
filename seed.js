const API = 'http://127.0.0.1:3000';

const HOURS = (h) => new Date(Date.now() + h * 3600 * 1000).toISOString();

const ITEMS = [
  { title: 'Fresh Mukono Matooke', description: 'Premium green bananas harvested this morning. Sweet, dense, ready to steam.', price: 15000, quantity: 50, category: 'crops', isPerishable: true, expiresAt: HOURS(23) },
  { title: 'Gayaza Hass Avocados', description: 'Creamy Hass avocados, orchard-ripened. 40-piece crate for restaurants and families.', price: 8000, quantity: 100, category: 'crops', isPerishable: true, expiresAt: HOURS(5) },
  { title: 'Kawempe Tomatoes (crate)', description: 'Firm red tomatoes picked at dawn. Ideal for sauces and market resale.', price: 22000, quantity: 12, category: 'crops', isPerishable: true, expiresAt: HOURS(2) },
  { title: 'Free-Range Village Eggs (tray)', description: '30-egg tray from free-range village hens. Deep yolks, firm whites.', price: 12000, quantity: 40, category: 'livestock', isPerishable: true, expiresAt: HOURS(48) },
  { title: 'Forged Hand Hoe (heavy duty)', description: 'Hand-forged steel hoe with hardwood handle. Built for Ugandan soil.', price: 35000, quantity: 25, category: 'tools', isPerishable: false },
  { title: 'NPK 17-17-17 Fertilizer (50kg)', description: 'Balanced basal fertilizer for maize, beans and vegetables. Sealed bag.', price: 180000, quantity: 8, category: 'inputs', isPerishable: false },
];

async function main() {
  const login = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'farmer@kataleko.ug', password: 'password123' }),
  }).then((r) => r.json());
  if (!login.access_token) throw new Error('Login failed: ' + JSON.stringify(login));
  console.log('✅ Logged in as Mukono Farmer.');

  for (const item of ITEMS) {
    const res = await fetch(`${API}/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${login.access_token}` },
      body: JSON.stringify(item),
    }).then((r) => r.json());
    if (!res.id) throw new Error('Create failed: ' + JSON.stringify(res));
    console.log(`🌽 Listed: ${res.title} — ${res.price.toLocaleString()} UGX${res.expiresAt ? ' (expires ' + res.expiresAt + ')' : ''}`);
  }
  console.log('🚀 Market seeded with fresh inventory.');
}

main().catch((e) => { console.error(e); process.exit(1); });