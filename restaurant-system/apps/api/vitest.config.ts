import os from 'node:os';
import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    // config/env.ts validates these on import; tests never touch a real database
    // (restaurant settings come from the fake restaurant_settings row).
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test',
      JWT_SECRET: 'test-secret-at-least-16-chars',
      // Uploaded test images go to a temp folder, never into apps/api/uploads.
      UPLOAD_DIR: path.join(os.tmpdir(), 'studio-cafe-test-uploads'),
    },
  },
});
