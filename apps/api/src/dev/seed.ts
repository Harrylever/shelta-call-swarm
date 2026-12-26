import type { PrismaClient } from '../generated/prisma/client';
import { personas } from '../personas/personas';

/**
 * Adds the simulated landlords: the five personas, and one that never answers.
 * The numbers are ones kept for fiction, until the Twilio numbers are bought.
 */
export async function seedSimulatedLandlords(prisma: PrismaClient): Promise<void> {
  const landlords = [
    ...personas.map(({ key, name, area, roomType }) => ({ key, name, area, roomType })),
    { key: null, name: 'Mr Adamu', area: 'Chanchaga', roomType: 'single room' },
  ];
  for (const [i, { key, name, area, roomType }] of landlords.entries()) {
    const phone = `+1202555010${i + 1}`;
    const landlord = { name, isSimulated: true, personaKey: key };
    await prisma.landlord.upsert({
      where: { phone },
      create: { ...landlord, phone, listings: { create: { area, roomType } } },
      update: landlord,
    });
  }
}
