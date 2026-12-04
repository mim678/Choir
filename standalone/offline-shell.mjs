import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

async function publicFiles(root, directory) {
  const files = [];
  for (const entry of await readdir(join(root, directory), {withFileTypes: true})) {
    const name = directory + '/' + entry.name;
    if (entry.isDirectory()) files.push(...await publicFiles(root, name));
    else if (entry.isFile() && /\.(js|css|png|svg|ttf|woff2?)$/.test(name)) files.push(name);
  }
  return files;
}

// Ship only the files needed by this build. No API responses, server-rendered
// documents, import artifacts or user-dependent URLs can enter this inventory.
export async function writeOfflineWorker(root, html, bundleDirectories) {
  const background = await build({
    entryPoints:[fileURLToPath(new URL('./background-sync.mjs', import.meta.url))],
    bundle:true, write:false, format:'iife', platform:'browser', minify:true, target:'es2022'
  });
  const shell = await readFile(new URL('../public/sw.js', import.meta.url), 'utf8');
  const template = shell + '\n' + background.outputFiles[0].text;
  const manifest = await readFile(join(root, 'manifest.webmanifest'), 'utf8');
  const assets = {};
  const paths = ['icon-192.png', 'icon-512.png', 'icon.svg', 'favicon.svg'];
  for (const dir of [...bundleDirectories, 'fonts', 'help']) paths.push(...await publicFiles(root, dir));

  for (const file of paths.sort()) {
    const bytes = await readFile(join(root, file));
    assets['/' + file] = 'sha256-' + createHash('sha256').update(bytes).digest('base64');
  }
  const script = /<script\b[^>]*\bsrc="([^"]+)"/i.exec(html)?.[1];
  if (!script || !assets[script]) throw new Error('Offline HTML must load a precached entry module');
  const version = createHash('sha256').update(JSON.stringify([template, html, manifest, assets])).digest('hex').slice(0, 20);
  const marker = 'null /* OFFLINE_RELEASE */';
  if (!template.includes(marker)) throw new Error('Missing service worker release marker');
  const release = JSON.stringify({version, html, manifest, assets});
  await writeFile(join(root, 'sw.js'), template.replace(marker, () => release));
}
