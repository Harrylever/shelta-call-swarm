import 'dotenv/config';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { parseNumbers, seedSimulatedLandlords } from './seed';

async function main() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  const prisma = new PrismaClient({ adapter });
  try {
    await seedSimulatedLandlords(prisma, parseNumbers(process.env.SIMULATED_LANDLORD_NUMBERS));
    console.log(`${await prisma.landlord.count({ where: { isSimulated: true } })} simulated landlords.`);
  } finally {
    await prisma.$disconnect();
  }
}
void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
