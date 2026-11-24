import {build} from 'esbuild';
import {spawnSync} from 'node:child_process';
const result=spawnSync(process.execPath,['node_modules/vite/bin/vite.js','build','--config','standalone/vite.config.mjs'],{stdio:'inherit'});if(result.status)process.exit(result.status);
await build({entryPoints:['lib/api.ts'],bundle:true,platform:'node',format:'esm',outfile:'dist-local/api.mjs',target:'node22'});

await build({entryPoints:['lib/table-import.mjs'],bundle:true,platform:'node',format:'esm',outfile:'dist-local/table-import.mjs',target:'node22'});

await build({entryPoints:['lib/support-push.mjs'],bundle:true,platform:'node',format:'esm',outfile:'dist-local/support-push.mjs',target:'node22',banner:{js:"import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"}});
