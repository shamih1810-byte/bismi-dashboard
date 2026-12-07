import 'dotenv/config';
import { createDb, runMigrations } from './db.js';

async function main() {
  const db = await createDb();
  try {
    const applied = await runMigrations(db);
    if (applied.length) {
      console.log(`Applied migrations (${db.driver}): ${applied.join(', ')}`);
    } else {
      console.log(`Database schema is up to date (${db.driver}).`);
    }
  } finally {
    await db.close();
  }
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
