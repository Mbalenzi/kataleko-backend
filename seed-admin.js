const API = 'http://127.0.0.1:3000';

async function main() {
  const res = await fetch(`${API}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Platform Owner',
      email: 'admin@kataleko.ug',
      password: 'password123',
      role: 'buyer',
    }),
  });
  console.log(res.status, await res.text());
}
main();