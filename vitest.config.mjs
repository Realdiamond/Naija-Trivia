// The site's unit tests. The Hostinger version has its own (cd hostinger && npm test).
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({ test: { exclude: [...configDefaults.exclude, 'hostinger/**'] } });
