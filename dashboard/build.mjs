// Builds the Dashboard 2 widgets into resources/<widget>.umd.js, which Node-RED serves at
// /resources/@nortif/node-red-dashboard-2-rotator/<widget>.umd.js.
//
// Dashboard 2 loads each widget's file and then reads window[<widget type>][<component>] (importExternalComponent in
// FlowFuse/node-red-dashboard ui/src/util.mjs), so every widget is its own UMD build with its node type as the
// library name. Vue is left out: Dashboard 2 provides it as the global Vue. The map data and d3-geo are bundled.
import { rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vue from '@vitejs/plugin-vue';
import { build } from 'vite';
import cssInjectedByJs from 'vite-plugin-css-injected-by-js';

const root = dirname(fileURLToPath(import.meta.url));
const outDir = join(root, 'resources');

/** Node type (the key in package.json "node-red-dashboard-2".widgets) → entry module. */
const WIDGETS = {
  'ui-nortif-azimuth': 'ui/azimuth.js',
  'ui-nortif-elevation': 'ui/elevation.js',
};

rmSync(outDir, { recursive: true, force: true });
for (const [name, entry] of Object.entries(WIDGETS)) {
  await build({
    configFile: false,
    root,
    logLevel: 'warn',
    plugins: [vue(), cssInjectedByJs()],
    build: {
      outDir,
      emptyOutDir: false,
      sourcemap: false,
      lib: {
        entry: join(root, entry),
        name,
        formats: ['umd'],
        fileName: () => `${name}.umd.js`,
      },
      rollupOptions: {
        external: ['vue'],
        output: { globals: { vue: 'Vue' } },
      },
    },
  });
  console.log(`built resources/${name}.umd.js`);
}
