import { readFileSync, writeFileSync } from 'node:fs';

const destination = process.argv[2];
if (!destination) throw new Error('Usage: npm run export -- <path-to-standalone-html>');

const builtFiles = new URL('../dist/', import.meta.url);
const readAsset = path => readFileSync(new URL(path, builtFiles), 'utf8');
const fonts = ['golos-text', 'geologica', 'jetbrains-mono'];

function inlineStylesheet(path) {
  const css = readAsset(path).replace(/url\(["']?(\/assets\/[\w.-]+\.woff2)["']?\)/g, (_, asset) => {
    const base64 = readFileSync(new URL(asset.slice(1), builtFiles)).toString('base64');
    return `url("data:font/woff2;base64,${base64}")`;
  });
  return `<style>\n${css}\n</style>`;
}

const html = readAsset('index.html')
  .replace(/<script type="module" crossorigin src="\/(assets\/[^"]+)"><\/script>/g, (_, path) => {
    const script = readAsset(path).replace(/<\/script/gi, '<\\/script');
    return `<script type="module">\n${script}\n</script>`;
  })
  .replace(/<link rel="stylesheet" crossorigin href="\/(assets\/[^"]+)">/g, (_, path) => inlineStylesheet(path));

if (/["']\/assets\/|url\(\s*["']?\/assets\//i.test(html)) throw new Error('Standalone HTML still references build assets');

const notices = fonts.map(name => {
  const license = new URL(`../node_modules/@fontsource/${name}/LICENSE`, import.meta.url);
  return readFileSync(license, 'utf8').trim();
});
for (const path of ['marked/LICENSE', 'dompurify/LICENSE']) {
  notices.push(readFileSync(new URL(`../node_modules/${path}`, import.meta.url), 'utf8').trim());
}
writeFileSync(destination, html.replace(/<\/html>\s*$/i, () => `<!--\n${notices.join('\n\n')}\n-->\n</html>`));
