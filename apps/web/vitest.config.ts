import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Test đọc thẳng mã nguồn của gói shared vì CI chạy test trước khi build dist.
export default defineConfig({
  resolve: {
    alias: {
      '@ag-go-video-editor/shared': fileURLToPath(
        new URL('../../packages/shared/src/index.ts', import.meta.url),
      ),
    },
  },
});
