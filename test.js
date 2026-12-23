fetch('http://127.0.0.1:3000/auth/register', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    email: 'farmer@kataleko.ug',
    password: 'password123',
    name: 'Mukono Farmer',
    role: 'farmer'
  })
})
.then(res => res.json())
.then(data => console.log('\nSUCCESS:', JSON.stringify(data, null, 2)))
.catch(err => console.error('\nERROR:', err));