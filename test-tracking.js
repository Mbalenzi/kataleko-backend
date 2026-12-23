const { io } = require('socket.io-client');
const API = 'http://127.0.0.1:3000';

async function login(email) {
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: 'password123' }),
  });
  return (await res.json()).access_token;
}

function connect(token) {
  return new Promise((resolve, reject) => {
    const socket = io(API, { auth: { token }, transports: ['websocket'] });
    socket.on('authenticated', () => resolve(socket));
    socket.on('connect_error', (e) => reject(e));
  });
}

function joinRoom(socket, orderId) {
  return new Promise((resolve, reject) => {
    socket.once('joined', () => resolve());
    socket.once('error', (e) => reject(new Error(e.message)));
    socket.emit('join_order', { orderId });
  });
}

async function run() {
  const buyerToken = await login('buyer@kataleko.ug');
  const sellerToken = await login('farmer@kataleko.ug');
  const driverToken = await login('driver@kataleko.ug');

  console.log('1. Creating a fresh order...');
  const products = await (await fetch(`${API}/products`)).json();
  const matooke = products.find(p => p.title === 'Fresh Mukono Matooke');
  const checkout = await (await fetch(`${API}/orders/checkout`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${buyerToken}` },
    body: JSON.stringify({ productId: matooke.id, buyerPhone: '254708374148' }),
  })).json();
  const orderId = checkout.order.id;
  console.log('✅ Order:', orderId);

  console.log('2. Payment -> Escrow -> Dispatch...');
  await fetch(`${API}/orders/${orderId}/confirm-payment`, { method: 'POST', headers: { Authorization: `Bearer ${buyerToken}` } });
  const driverProfile = await (await fetch(`${API}/auth/profile`, { headers: { Authorization: `Bearer ${driverToken}` } })).json();
  await fetch(`${API}/orders/${orderId}/assign-driver`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${sellerToken}` },
    body: JSON.stringify({ driverId: driverProfile.id }),
  });
  console.log('✅ Order IN_TRANSIT. Driver assigned.');

  console.log('3. Connecting buyer & driver sockets...');
  const buyer = await connect(buyerToken);
  const driver = await connect(driverToken);
  await Promise.all([joinRoom(buyer, orderId), joinRoom(driver, orderId)]);
  console.log('✅ Buyer & driver in tracking room.');

  let received = 0;
  buyer.on('location_update', (l) => {
    received++;
    console.log(`🛰️ BUYER LIVE MAP: boda at (${l.lat}, ${l.lng})`);
  });

  console.log('4. Driver streams GPS (Mukono -> Kampala route)...');
  const route = [
    { lat: 0.3476, lng: 32.5825 },
    { lat: 0.3401, lng: 32.5790 },
    { lat: 0.3320, lng: 32.5755 },
    { lat: 0.3155, lng: 32.5650 },
  ];
  for (const point of route) {
    driver.emit('update_location', { orderId, ...point });
    await new Promise(r => setTimeout(r, 700));
  }
  await new Promise(r => setTimeout(r, 1000));
  console.log(`✅ Buyer received ${received} live GPS pings.`);

  console.log('5. Verifying persisted GPS...');
  const orders = await (await fetch(`${API}/orders/mine`, { headers: { Authorization: `Bearer ${buyerToken}` } })).json();
  const live = orders.find(o => o.id === orderId);
  console.log('🚀 PERSISTED GPS:', live.currentLat, live.currentLng);

  buyer.close();
  driver.close();
  process.exit(0);
}

run().catch(e => { console.error('TEST FAILED:', e.message); process.exit(1); });