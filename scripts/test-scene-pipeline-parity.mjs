import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

const bundle = await build({ entryPoints: ['scripts/test-support/scene-pipeline-browser.mjs'], bundle: true, write: false, format: 'iife', platform: 'browser', define: { 'process.env.NEXT_PUBLIC_MEDIA_BASE_URL': '""' } });
const instance = (id, extra) => ({ id, position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 1, 1], animation: null, ...extra });
const model = name => [instance(name, { asset: name })];
const text = (color, backgroundColor) => [instance('text', { position: [0, .5, 0], text: { content: '光影之间 Story', fontSize: .25, width: 2, color, align: 'center', ...(backgroundColor && { backgroundColor }) } })];
const cases = [
  ...['textured', 'blend', 'metal', 'unlit', 'clearcoat', 'glass'].map(name => ({ name, instances: model(name) })),
  // A phone that cannot render half-float targets used to lose all environment light without an error.
  ...['textured', 'metal'].map(name => ({ name: `${name} without float targets`, instances: model(name), withoutFloatTargets: true })),
  { name: 'text', instances: text('#224466', '#ffffff') },
  { name: 'distant light text', instances: text('#ffffff'), camera: [0, 1.5, 9] },
];
const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  const errors = []; page.on('pageerror', error => errors.push(error.message)); page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addScriptTag({ content: bundle.outputFiles[0].text });
  for (const item of cases) {
    const result = await page.evaluate(value => globalThis.comparePipelines(value), item);
    assert.deepEqual(errors, [], item.name);
    assert.ok(result.drawnChannels > 100, `${item.name} drew nothing: ${JSON.stringify(result)}`);
    assert.ok(result.averageError < .05 && result.maxError <= 8, JSON.stringify(result));
  }
  console.log(`PASS ${cases.length} scenes match between the editor adapter and the mini-program player on one GPU`);
} finally { await browser.close(); }
