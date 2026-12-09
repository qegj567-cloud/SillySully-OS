// Build immutable browser assets before publishing a Pocket Phone release.
// Keep earlier assets available to tabs that have not yet reloaded their manifest.
import { createHash } from 'node:crypto';
import { readFile, writeFile, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import webpack from 'webpack';

const root = fileURLToPath(new URL('../', import.meta.url));
const compiler = webpack({
    mode: 'production',
    context: root,
    entry: './index.js',
    experiments: { outputModule: true },
    externalsType: 'module',
    externals: ['/script.js', '/lib.js', '/scripts/openai.js', '/scripts/world-info.js'],
    // Keep wallpaper URLs relative to the emitted module beside the wallpapers folder.
    module: { parser: { javascript: { url: false, importMeta: false } } },
    output: {
        path: root,
        filename: 'phone.[contenthash:12].js',
        chunkFilename: 'phone-screen.[contenthash:12].js',
        module: true,
        chunkLoading: 'import',
    },
    devtool: false,
});

let stats;
try {
    stats = await new Promise((resolve, reject) => compiler.run((error, value) => error ? reject(error) : resolve(value)));
} finally {
    await new Promise((resolve, reject) => compiler.close(error => error ? reject(error) : resolve()));
}
if (stats.hasErrors()) throw new Error(stats.toString({ all: false, errors: true }));
const entry = stats.compilation.entrypoints.get('main').getFiles().find(name => name.endsWith('.js'));
const css = await readFile(path.join(root, 'style.css'));
const style = 'phone.' + createHash('sha256').update(css).digest('hex').slice(0, 12) + '.css';
await writeFile(path.join(root, style), css);
const manifestPath = path.join(root, 'manifest.json');
const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
await writeFile(manifestPath + '.tmp', JSON.stringify({ ...manifest, js:entry, css:style }, null, 4) + '\n');
await rename(manifestPath + '.tmp', manifestPath);
console.log('Pocket Phone', manifest.version, entry, style);
