const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
const PINS = [
  ['driver@kataleko.ug', 0.35, 32.75],   // Boda Brian — Mukono
  ['driver2@kataleko.ug', 0.31, 32.58],  // second driver — Kampala
];
(async () => {
  for (const [email, homeLat, homeLng] of PINS) {
    const r = await p.user.updateMany({ where: { email }, data: { homeLat, homeLng } });
    console.log(email, '→', r.count);
  }
  const byName = await p.user.updateMany({
    where: { role: 'driver', name: { contains: 'kidandala', mode: 'insensitive' } },
    data: { homeLat: 0.3476, homeLng: 32.5825 },
  });
  console.log('kidandala →', byName.count);
  const rest = await p.user.findMany({ where: { role: 'driver', homeLat: null }, select: { email: true, name: true } });
  console.log('drivers still without a pin:', rest.map((d) => d.email || d.name).join(', ') || 'none');
  await p.$disconnect();
})();