import { migrationRunner } from '@forge/sql';
import { TABLES } from './schema';

const TIMEOUT_MS = 60_000;
const RETRY_DELAY_MS = 2_000;

// migrationRunner records applied names, so a second run is a no-op.
export async function runMigrations() {
  for (const [table, ddl] of Object.entries(TABLES)) {
    migrationRunner.enqueue(`v001_create_${table}`, ddl);
  }
  const deadline = Date.now() + TIMEOUT_MS;
  for (;;) {
    try {
      return await migrationRunner.run();
    } catch (error) {
      if (Date.now() + RETRY_DELAY_MS > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
    }
  }
}
