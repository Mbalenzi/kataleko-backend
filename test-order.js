const API = 'http://127.0.0.1:3000';

async function runTest() {
  // 1. Register a Buyer (response ignored if the buyer already exists)
  console.log('1. Registering Buyer...');
  await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'buyer@kataleko.ug', password: 'password123', name: 'Kampala Buyer', role: 'buyer' })
  });

  // 2. Login as Buyer
  console.log('2. Logging in as Buyer...');
  const loginRes = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'buyer@kataleko.ug', password: 'password123' })
  });
  const loginData = await loginRes.json();
  if (!loginData.access_token) {
    console.error('LOGIN FAILED:', loginData);
    return;
  }
  const token = loginData.access_token;
  console.log('✅ Token acquired.');

  // 3. Fetch products and locate the Matooke listing
  console.log('3. Fetching products...');
  const productsRes = await fetch(`${API}/products`);
  const products = await productsRes.json();
  const matooke = products.find(p => p.title === 'Fresh Mukono Matooke');
  if (!matooke) {
    console.error('No Matooke found. Run test-product.js first.');
    return;
  }
  console.log('✅ Found product:', matooke.id);

  // 4. Checkout. The 254 prefix routes automatically to Daraja M-Pesa.
  console.log('4. Initiating checkout (254 -> Daraja M-Pesa)...');
  const orderRes = await fetch(`${API}/orders/checkout`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`
    },
    body: JSON.stringify({
      productId: matooke.id,
      buyerPhone: '254708374148' // Daraja sandbox test MSISDN
    })
  });
  const orderData = await orderRes.json();
  console.log('\n🚀 CHECKOUT RESPONSE:');
  console.log(JSON.stringify(orderData, null, 2));
}

runTest().catch(console.error);