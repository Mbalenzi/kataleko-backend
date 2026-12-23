const API = 'http://127.0.0.1:3000';

async function login(email, password) {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const data = await res.json();
  if (!data.access_token) throw new Error(`Login failed for ${email}: ${JSON.stringify(data)}`);
  return data.access_token;
}

async function register(email, name, role) {
  await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123', name, role }),
  });
}

async function run() {
  console.log('1. Ensuring driver account...');
  await register('driver@kataleko.ug', 'Boda Brian', 'driver');
  const driverToken = await login('driver@kataleko.ug', 'password123');
  const driverProfile = await (await fetch(`${API}/auth/profile`, { headers: { Authorization: `Bearer ${driverToken}` } })).json();
  console.log('✅ Driver:', driverProfile.id);

  const buyerToken = await login('buyer@kataleko.ug', 'password123');
  const sellerToken = await login('farmer@kataleko.ug', 'password123');

  console.log('2. Fetching buyer orders...');
  const orders = await (await fetch(`${API}/orders/mine`, { headers: { Authorization: `Bearer ${buyerToken}` } })).json();
  const pending = orders.find(o => o.status === 'PENDING_PAYMENT');
  if (!pending) { console.log('No PENDING_PAYMENT order found. Run test-order.js first.'); return; }
  console.log('✅ Order:', pending.id);

  console.log('3. Buyer confirms M-Pesa payment -> IN_ESCROW...');
  const paid = await (await fetch(`${API}/orders/${pending.id}/confirm-payment`, { method: 'POST', headers: { Authorization: `Bearer ${buyerToken}` } })).json();
  console.log('✅ Status:', paid.status);

  console.log('4. Seller assigns driver -> IN_TRANSIT...');
  const assigned = await (await fetch(`${API}/orders/${pending.id}/assign-driver`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
    body: JSON.stringify({ driverId: driverProfile.id }),
  })).json();
  console.log('✅ Status:', assigned.status, '| Driver:', assigned.driverId);

  console.log('5. Driver streams GPS location (Kampala)...');
  const loc = await (await fetch(`${API}/orders/${pending.id}/location`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${driverToken}` },
    body: JSON.stringify({ lat: 0.3476, lng: 32.5825 }),
  })).json();
  console.log('✅ GPS:', loc.currentLat, loc.currentLng);

  console.log('6. Buyer confirms delivery -> ESCROW RELEASE...');
  const delivered = await (await fetch(`${API}/orders/${pending.id}/confirm-delivery`, { method: 'POST', headers: { Authorization: `Bearer ${buyerToken}` } })).json();
  console.log('✅', delivered.message);
  console.log('   Released to seller UGX:', delivered.releasedToSeller);
  console.log('   Kataleko commission UGX:', delivered.katalekoCommission);

  console.log('7. Verifying seller wallet...');
  const sellerProfile = await (await fetch(`${API}/auth/profile`, { headers: { Authorization: `Bearer ${sellerToken}` } })).json();
  console.log('🚀 SELLER WALLET BALANCE:', sellerProfile.wallet.balance, sellerProfile.wallet.currency);
}

run().catch(e => console.error('TEST FAILED:', e.message));