import { access, cp, realpath } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [sourceArgument] = process.argv.slice(2);
if (!sourceArgument) {
  console.error('Usage: node prepare-local-assets.mjs <original _work/web3 directory>');
  process.exitCode = 1;
} else {
  try {
    const source = await realpath(sourceArgument);
    const destination = await realpath(fileURLToPath(new URL('./web3/', import.meta.url)));
    if (source === destination) throw new Error('Choose the web3 directory in the original project.');

    const files = ['scene.json', 'land-50m.json', 'countries-50m.json'];
    const directories = ['amap', 'fonts', 'lib'];
    const required = [
      ...files,
      'amap/amap.json', 'amap/detail.json', 'amap/ground.jpg', 'amap/amap_cls.png',
      'amap/tree_dens.png', 'amap/built.png', 'fonts/misans/MiSansVF.min.css',
      'lib/three/three.module.js',
    ];
    for (const entry of required) {
      const input = path.join(source, entry);
      await access(input);
    }
    for (const entry of [...files, ...directories]) {
      await cp(path.join(source, entry), path.join(destination, entry), { recursive: true });
    }
    console.log('Copied the local render assets into render/web3.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
