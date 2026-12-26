import type { PrismaClient } from '../generated/prisma/client';
import { personas } from '../personas/personas';

const landlords = [
  ...personas.map(({ key, name, area, roomType }) => ({ key, personaKey: key, name, area, roomType })),
  // The one that never answers.
  { key: 'adamu', personaKey: null, name: 'Mr Adamu', area: 'Chanchaga', roomType: 'single room' },
];

/** Reads "musa=+1…, okafor=+1…": the Twilio numbers the simulated landlords answer. */
export function parseNumbers(setting: string | undefined): Record<string, string> {
  const numbers: Record<string, string> = {};
  for (const entry of (setting ?? '').split(',').filter((part) => part.trim())) {
    const [key, phone = ''] = entry.split('=').map((part) => part.trim());
    if (!landlords.some((landlord) => landlord.key === key)) {
      throw new Error(`No simulated landlord "${key}". Use: ${landlords.map((l) => l.key).join(', ')}`);
    }
    if (!/^\+[1-9]\d{7,14}$/.test(phone)) throw new Error(`Not a full phone number: "${phone}"`);
    if (Object.values(numbers).includes(phone)) throw new Error(`${phone} is used twice`);
    numbers[key] = phone;
  }
  return numbers;
}

/**
 * Adds the simulated landlords, or updates them. One with no number of its own
 * gets a number kept for fiction, and is called in text.
 */
export async function seedSimulatedLandlords(
  prisma: PrismaClient,
  numbers: Record<string, string> = {},
): Promise<void> {
  for (const [i, { key, personaKey, name, area, roomType }] of landlords.entries()) {
    const data = {
      name,
      personaKey,
      isSimulated: true,
      phone: numbers[key] ?? `+1202555010${i + 1}`,
    };
    const existing = await prisma.landlord.findFirst({ where: { isSimulated: true, name } });
    if (existing) await prisma.landlord.update({ where: { id: existing.id }, data });
    else await prisma.landlord.create({ data: { ...data, listings: { create: { area, roomType } } } });
  }
}
