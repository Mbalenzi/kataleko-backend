require('dotenv').config();
const axios = require('axios');

const key = process.env.DARAJA_CONSUMER_KEY || '';
const secret = process.env.DARAJA_CONSUMER_SECRET || '';

console.log('--- CREDENTIAL SANITY CHECK ---');
console.log('Key present:', !!key, '| length:', key.length);
console.log('Secret present:', !!secret, '| length:', secret.length);
console.log('Key contains whitespace/newlines:', /\s/.test(key));
console.log('Secret contains whitespace/newlines:', /\s/.test(secret));
console.log('Key preview:', key.slice(0, 4) + '...' + key.slice(-4));
console.log('Secret preview:', secret.slice(0, 4) + '...' + secret.slice(-4));

(async () => {
  const basic = Buffer.from(`${key}:${secret}`).toString('base64');
  try {
    const res = await axios.get('https://sandbox.safaricom.co.ke/oauth/v1/generate?grant_type=client_credentials', {
      headers: { Authorization: `Basic ${basic}` },
    });
    console.log('\n✅ AUTH SUCCESS. Token preview:', String(res.data.access_token).slice(0, 12) + '...');
  } catch (error) {
    console.log('\n❌ AUTH FAILED');
    console.log('Status:', error.response?.status);
    console.log('Body:', JSON.stringify(error.response?.data));
    console.log('Axios code:', error.code);
  }
})();