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

  const orders = await (await fetch(`${API}/orders/mine`, { headers: { Authorization: `Bearer ${buyerToken}` } })).json();
  if (!orders.length) { console.log('No orders found. Run test-delivery.js first.'); return; }
  const orderId = orders[0].id;

  console.log('1. Connecting buyer & seller sockets...');
  const buyer = await connect(buyerToken);
  const seller = await connect(sellerToken);
  console.log('✅ Both authenticated over WebSocket.');

  buyer.on('chat_history', (h) => console.log(`📜 History loaded: ${h.length} message(s) from previous sessions`));
  seller.on('chat_message', (m) => console.log(`📥 Seller received: "${m.text}" (from ${m.sender.name})`));
  buyer.on('chat_message', (m) => console.log(`📥 Buyer received: "${m.text}" (from ${m.sender.name})`));
  seller.on('message_read', (r) => console.log(`✅✅ READ RECEIPT: seller read ${r.count} message(s)`));
  seller.on('typing', (t) => console.log(`⌨️ TYPING: buyer is typing = ${t.isTyping}`));
  buyer.on('presence', (p) => console.log(`🟢 PRESENCE: ${p.online ? 'user online' : 'user offline'}`));

  console.log('2. Joining order room (waiting for server ack)...');
  await Promise.all([joinRoom(buyer, orderId), joinRoom(seller, orderId)]);
  console.log('✅ Both participants confirmed in room.');
  await new Promise(r => setTimeout(r, 300));

  console.log('3. Buyer sends message...');
  buyer.emit('chat_message', { orderId, text: 'Is the matooke fresh? Sending the boda now.' });
  await new Promise(r => setTimeout(r, 1500));

  console.log('4. Buyer typing indicator...');
  buyer.emit('typing', { orderId, isTyping: true });
  await new Promise(r => setTimeout(r, 500));

  console.log('5. Seller opens chat -> waiting for READ RECEIPT event...');
  await new Promise((resolve) => {
    const timer = setTimeout(() => { console.log('⚠️ No read receipt within 8 seconds'); resolve(); }, 8000);
    seller.once('message_read', (r) => {
      console.log(`✅✅ READ RECEIPT: seller read ${r.count} message(s)`);
      clearTimeout(timer);
      resolve();
    });
    seller.emit('mark_read', { orderId });
  });

  console.log('🏁 Chat test complete.');
  buyer.close();
  seller.close();
  process.exit(0);
}

run().catch(e => { console.error('TEST FAILED:', e.message); process.exit(1); });