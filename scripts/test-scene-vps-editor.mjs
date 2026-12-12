// Against a local Next server. All team, upload and signed preview traffic is intercepted.
import assert from 'node:assert/strict';
import { Matrix4, Vector3 } from 'three';
import { chromium } from 'playwright-core';
import { checkReferencePixels, interceptReferenceDraw, referenceDepthFixture } from './test-support/scene-vps-depth.mjs';

const origin = process.env.MANAGE_TEST_ORIGIN ?? 'http://localhost:3000';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname));
const org = '11111111-1111-4111-8111-111111111111', scene = '22222222-2222-4222-8222-222222222222';
const base = `/api/organizations/${org}/vps-maps`;
const document = { schemaVersion: 6, content: { kind: 'composition', units: 'meters', durationSeconds: 10, loop: false, assets: {}, instances: [] } };
const calibration = {origin:[0,0,0], up:[0,1,0], xAxis:[1,0,0], metersPerUnit:1};
const first = {id: 'aaa', mapId:'a', revision:1, name:'Office', pointCount:2, calibration};
const next = {...first, id:'bbb', mapId:'b'};
const denseHeader = Buffer.from('ply\nformat binary_little_endian 1.0\nelement vertex 3\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n');
const densePly = Buffer.alloc(denseHeader.length + 3 * 15);
denseHeader.copy(densePly);
for (const [i, point] of [[0,0,0], [-2,-1,-2], [2,2,3]].entries()) {
  point.forEach((v, j) => densePly.writeFloatLE(v, denseHeader.length + i * 15 + j * 4));
  densePly[denseHeader.length + i * 15 + 12 + i] = 255;
}
const browser = await chromium.launch();
try {
  for (const [width, language, viewer, depthCase] of [[1440, 'en', false, true], [1440, 'en', false], [390, 'zh', false], [390, 'en', true]]) {
    const context = await browser.newContext({viewport:{width, height:width < 500 ? 680 : 900}, colorScheme:width < 500 ? 'dark' : 'light'});
    const depth = depthCase ? referenceDepthFixture(origin) : null;
    if (depth) await context.addInitScript(interceptReferenceDraw, depth.count);
    await context.addInitScript(() => {
      const draw = WebGL2RenderingContext.prototype.drawArrays;
      WebGL2RenderingContext.prototype.drawArrays = function(mode, first, count) {
        if (mode === this.POINTS) {
          window.vpsLastDrawCount = count;
          if (count === 3 && !window.vpsDenseView) {
            const program = this.getParameter(this.CURRENT_PROGRAM);
            window.vpsDenseView = Array.from(this.getUniform(program, this.getUniformLocation(program, 'modelViewMatrix')));
          }
        }
        return draw.call(this, mode, first, count);
      };
    });
    const txt = (en, zh) => language === 'zh' ? zh : en;
    let uploads = 0, completes = 0, previews = 0, version = depth ? next.id : viewer ? first.id : null;
    let lock = 1;
    const sceneDetail = () => ({id:scene, organization_id:org, name:'Test', lock_version:lock, state:'active', capabilities:{can_edit:!viewer, can_read:true}, referenced_resources:depth?.resources ?? [], document:depth?.document ?? document, vps_map_version_id:version});
    await context.addCookies([{name:'better-auth.session_token',value:'fixture',url:origin},{name:'language',value:language,url:origin}]);
    await context.route('**/api/**', async route => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      let data = [];
      if (path === '/api/auth/get-session') return route.fulfill({json:{user:{id:'fixture',name:'Owner',email:'test@example.invalid'},session:{id:'s',expiresAt:'2099-01-01'}}});
      if (path === '/api/auth/role') return route.fulfill({json:{role:'user'}});
      if (path === '/api/organizations') data = [{id:org,name:'Team',role:viewer?'viewer':'owner',allowed_file_types:['model']}];
      if (path === '/api/scenes/'+scene) {
        if (req.method() === 'PATCH') {
          assert.equal(viewer,false); assert.equal(req.postDataJSON().expectedLockVersion,lock++);
          version = req.postDataJSON().vpsMapVersionId;
        }
        data = sceneDetail();
      }
      if (path === base) {
        if (req.method() === 'POST') {
          assert.equal(Object.hasOwn(req.postDataJSON(), 'mapId'),false);
          assert.equal(req.postDataJSON().name,first.name);
          assert.deepEqual(req.postDataJSON().calibration,calibration);
          data = {id:next.id,uploadUrl:origin+'/api/signed-put',uploadHeaders:{'Content-Type':'application/zip','x-oss-forbid-overwrite':'true'}};
        } else data = depth || completes > 1 ? [next,first] : [first];
      }
      if (path === '/api/signed-put') {
        uploads++; assert.equal(req.method(),'PUT'); assert.equal(req.headers()['x-oss-forbid-overwrite'],'true');
        return route.fulfill({status:200,body:''});
      }
      if (path === base+'/'+next.id+'/complete') {
        completes++;
        if (completes === 1) return route.fulfill({status:503,json:{error:'Temporary failure'}});
        data = next;
      }
      if (path.endsWith('/preview')) {
        previews++;
        data = path === base+'/'+next.id+'/preview'
          ? {url:origin+'/api/dense-manifest', denseUrl:origin+'/api/points.ply'}
          : {url:origin+'/api/signed-preview'};
      }
      if (path === '/api/signed-preview') return route.fulfill({json:{positions:[0,0,0,1,.5,0], colors:[255,10,0,0,0,255]}});
      if (path === '/api/dense-manifest') return route.fulfill({json:{format:'binary-ply-rgb-v1',pointCount:depth?.count ?? 3}});
      if (path === '/api/points.ply') return route.fulfill({contentType:'application/octet-stream',body:depth?.ply ?? densePly});
      if (depth && path === '/api/depth-model.gltf') return route.fulfill({json:depth.model});
      await route.fulfill({json:{data,page:{total:0,hasMore:false}}});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(`${origin}/manage/scenes/${scene}?organizationId=${org}`,{waitUntil:'networkidle'});
    // Exercise the application hit targets without the local Next.js tools floating over them.
    await page.addStyleTag({content:'nextjs-portal{display:none!important}'});
    const button = page.getByRole('button',{name:txt('VPS map','VPS 地图'),exact:true});
    const canvas = page.locator('.scene-three-viewport canvas').first();
    await canvas.waitFor();
    if (depth) {
      await checkReferencePixels(page, canvas);
      assert.deepEqual(errors,[]);
      await context.close();
      console.log('PASS VPS reference, text and model WebGL depth pixels; isolated preview');
      continue;
    }
    await button.click();
    const select = page.getByRole('combobox',{name:txt('Map for this scene','场景绑定的地图')});
    await select.locator('option[value="aaa"]').waitFor({state:'attached'});
    if (viewer) {
      assert.ok(await select.isDisabled());
      assert.equal(await page.getByRole('button',{name:'Upload map ZIP'}).count(),0);
      assert.equal(previews,0);
    } else {
      await select.selectOption(first.id);
      const uploadMap = page.getByRole('button',{name:txt('Upload map ZIP','上传地图 ZIP')});
      await uploadMap.click();
      await page.getByRole('button',{name:txt('Back','返回'),exact:true}).click();
      assert.equal(await select.inputValue(),first.id);
      assert.ok(await uploadMap.evaluate(button => button === document.activeElement));
      await uploadMap.click();
      const axes = page.locator('details').filter({has: page.locator('summary').filter({hasText:txt('Origin and axes','原点与坐标轴')})});
      assert.equal(await axes.evaluate(panel => panel.open),false);
      await axes.locator('summary').click();
      assert.equal(await page.getByRole('spinbutton',{name:txt('Up direction Y','向上方向 Y')}).inputValue(),'1');
      const submit = page.getByRole('button',{name:txt('Import and select','导入并选择')});
      const footer = await submit.boundingBox();
      assert.ok(footer && footer.y >= 0 && footer.y + footer.height <= page.viewportSize().height);
      await axes.locator('summary').click();
      assert.equal(await page.getByRole('dialog').getByRole('checkbox').count(),0);
      const mapName = page.getByRole('textbox',{name:txt('Map name','地图名称'),exact:true});
      assert.equal(await mapName.inputValue(),'');
      await page.getByRole('dialog').locator('input[type=file]').setInputFiles({name:'Map.zip',mimeType:'application/zip',buffer:Buffer.from('fixture')});
      await page.getByText('Map.zip',{exact:true}).waitFor();
      assert.equal(await mapName.inputValue(),'Map');
      await mapName.fill(first.name);
      await page.locator('summary').filter({hasText:txt('Calculate scale from a measurement','用实测距离计算比例')}).click();
      await page.getByRole('spinbutton',{name:txt('Distance in map units','两点在地图中的距离'),exact:true}).fill('2');
      await page.getByRole('spinbutton',{name:txt('Measured distance (m)','两点的实测距离（米）'),exact:true}).fill('2');
      await page.getByRole('button',{name:txt('Apply scale','应用比例')}).click();
      assert.equal(await page.getByRole('spinbutton',{name:txt('Meters per map unit','每地图单位的米数'),exact:true}).inputValue(),'1');
      await submit.click();
      await page.getByText('Temporary failure',{exact:true}).waitFor();
      await page.getByRole('button',{name:txt('Retry import','重试导入')}).click();
      await page.getByRole('dialog').waitFor({state:'hidden'});
      assert.equal(uploads,1); assert.equal(completes,2);
      await canvas.focus(); await page.keyboard.press('ControlOrMeta+z');
      await button.click(); assert.equal(await select.inputValue(),first.id);
      await page.keyboard.press('Escape'); await canvas.focus(); await page.keyboard.press('ControlOrMeta+Shift+z');
      const save = page.waitForResponse(r=>r.url().endsWith('/api/scenes/'+scene) && r.request().method()==='PATCH');
      await page.keyboard.press('ControlOrMeta+s'); await save; assert.equal(version,next.id);
      await page.reload({waitUntil:'networkidle'});
      await button.click(); await select.locator('option[value="bbb"]').waitFor({state:'attached'});
      assert.equal(await select.inputValue(),next.id); assert.ok(previews > 0);
      assert.notEqual(await select.locator('option[value="aaa"]').textContent(),await select.locator('option[value="bbb"]').textContent());
      const metrics = page.getByRole('dialog').locator('dl');
      await metrics.getByText(txt('Dense preview points','稠密预览点'),{exact:true}).waitFor();
      assert.deepEqual(await metrics.locator('dd').allTextContents(), ['2','3']);
      await page.waitForFunction(() => window.vpsLastDrawCount === 3);
      const matrix = await page.evaluate(() => window.vpsDenseView);
      const eye = new Vector3().setFromMatrixPosition(new Matrix4().fromArray(matrix).invert());
      assert.ok(eye.distanceTo(new Vector3(0, 1.5, 2)) < .0001, 'open inside a dense map at the scene viewing position');
      await select.selectOption(''); await page.keyboard.press('Escape'); await canvas.focus();
      const clear = page.waitForResponse(r=>r.url().endsWith('/api/scenes/'+scene) && r.request().method()==='PATCH');
      await page.keyboard.press('ControlOrMeta+s'); await clear; assert.equal(version,null);
    }
    assert.deepEqual(errors,[]); assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false);
    await context.close();
    console.log(`PASS VPS map editor ${width}px ${language} readOnly=${viewer}`);
  }
} finally { await browser.close(); }
