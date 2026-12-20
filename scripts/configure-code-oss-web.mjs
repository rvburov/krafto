import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

export async function configureCodeOssWeb(output) {
  const productFile = join(output, 'product.json');
  const product = JSON.parse(await readFile(productFile, 'utf8'));
  const original = product.webviewContentExternalBaseUrlTemplate;
  if (typeof original !== 'string' || !/^[a-f0-9]{40}$/.test(product.commit)) {
    throw new Error('Code - OSS product metadata is missing the webview template or commit.');
  }

  // The upstream OSS template points at an older Insiders webview. Keep the
  // webview isolated on its own origin and use the protocol of this release.
  const endpoint = `https://{{uuid}}.vscode-cdn.net/stable/${product.commit}/out/vs/workbench/contrib/webview/browser/pre/`;
  for (const name of ['out/server-main.js', 'out/vs/code/browser/workbench/workbench.js']) {
    const file = join(output, name);
    const source = await readFile(file, 'utf8');
    if (!source.includes(original)) throw new Error(`Expected Code - OSS webview metadata in ${name}.`);
    await writeFile(file, source.replaceAll(original, endpoint));
  }

  product.webviewContentExternalBaseUrlTemplate = endpoint;
  await writeFile(productFile, JSON.stringify(product, null, '\t') + '\n');
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await configureCodeOssWeb(process.argv[2]);
}
