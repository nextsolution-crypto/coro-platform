import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

// Le mot de passe n'est jamais versionné (dépôt public) : SEED_TEST_PASSWORD (12+ caractères).
function requireSeedPassword(): string {
  const value = process.env.SEED_TEST_PASSWORD;
  if (!value || value.length < 12) {
    throw new Error('Définir SEED_TEST_PASSWORD (12 caractères minimum) avant de lancer ce script.');
  }
  return value;
}

async function main() {
  const testOrg = await prisma.organization.create({
    data: {
      name: 'Firme Test ABC',
      isInternal: false,
      licenseType: 'STANDARD',
    },
  });

  const hashedPassword = await bcrypt.hash(requireSeedPassword(), 10);
  const testUser = await prisma.user.create({
    data: {
      email: 'test@firmeabc.com',
      password: hashedPassword,
      firstName: 'Test',
      lastName: 'Utilisateur',
      role: 'ADMIN',
      organizationId: testOrg.id,
    },
  });
}

main()
  .catch(e => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });