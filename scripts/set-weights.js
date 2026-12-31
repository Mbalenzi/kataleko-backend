const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
const ROWS = [
  ['Gayaza Avocados', 30, 40, 30, 25],
  ['Forged Hand Hoe (heavy duty)', 5, 60, 20, 8],
  ['NPK 17-17-17 Fertilizer (50kg)', 50, 70, 40, 20],
];
(async () => {
  for (const [title, weightKg, lengthCm, widthCm, heightCm] of ROWS) {
    const r = await p.product.updateMany({ where: { title }, data: { weightKg, lengthCm, widthCm, heightCm } });
    console.log(title, '→', r.count);
  }
  const live = await p.product.updateMany({
    where: { category: 'livestock' },
    data: { weightKg: 120, lengthCm: 100, widthCm: 60, heightCm: 90 },
  });
  console.log('livestock →', live.count);
  await p.$disconnect();
})();