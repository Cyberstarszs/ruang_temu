import { pool } from '../config/database';

export async function ensureIngredientStationSchema(): Promise<void> {
  await pool.query(`
    ALTER TABLE ingredients
    ADD COLUMN IF NOT EXISTS station VARCHAR(16) NOT NULL DEFAULT 'UNASSIGNED';

    ALTER TABLE ingredients
    DROP CONSTRAINT IF EXISTS ingredients_station_check;

    ALTER TABLE ingredients
    ADD CONSTRAINT ingredients_station_check
    CHECK (station IN ('BAR', 'KITCHEN', 'SHARED', 'UNASSIGNED'));

    ALTER TABLE ingredients
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
  `);
}
