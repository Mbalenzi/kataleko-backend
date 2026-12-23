const API = 'http://127.0.0.1:3000';

async function runTest() {
  console.log('1. Logging in as Mukono Farmer...');
  const loginRes = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'farmer@kataleko.ug', password: 'password123' })
  });
  const loginData = await loginRes.json();
  const token = loginData.access_token;
  console.log('✅ Logged in. Token acquired.\n');

  console.log('2. Listing Perishable Matooke with FOMO Engine...');
  const productRes = await fetch(`${API}/products`, {
    method: 'POST',
    headers: { 
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}` // 🚨 Sending the token!
    },
    body: JSON.stringify({
      title: 'Fresh Mukono Matooke',
      description: 'Premium green bananas harvested this morning.',
      price: 15000,
      quantity: 50,
      category: 'crops',
      isPerishable: true // 🔥 Triggers the FOMO Engine
    })
  });
  const productData = await productRes.json();
  console.log('\n🚀 SUCCESS! Product Created with Aggressive Marketing:');
  console.log(JSON.stringify(productData, null, 2));
}

runTest().catch(console.error);