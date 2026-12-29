// Against a local Next server. All team, upload and signed storage traffic is intercepted.
import assert from 'node:assert/strict';
import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PerspectiveCamera, Vector3 } from 'three';
import { chromium } from 'playwright-core';

const origin = process.env.MANAGE_TEST_ORIGIN ?? 'http://localhost:3000';
assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname));
const shots = process.env.VPS_TEST_SHOTS;
const org = '11111111-1111-4111-8111-111111111111';
const base = `/api/organizations/${org}/vps-maps`;
const identity = {origin:[0,0,0], up:[0,1,0], xAxis:[1,0,0], metersPerUnit:1};
const now = Date.now(), ago = minutes => new Date(now - minutes * 60_000).toISOString();
const record = (id, name, state, extra = {}) => ({id, mapId:'m-'+id, name, state, source:'video', sourceName:name+'.mp4', sourceBytes:146_800_640,
  createdAt:ago(90), readyAt:state === 'ready' ? ago(60) : null, calibration:identity, pointCount:state === 'ready' ? 40845 : null,
  imageCount:state === 'ready' ? 137 : null, sceneCount:0, previewUrl:null, build:null, ...extra});
const status = (state, extra = {}) => ({attempt:'a', state, step:4, steps:9, stage:'sparse', progress:0.42, startedAt:ago(7), updatedAt:ago(0), issues:[], result:null, stalled:false, ...extra});
const done = {pointCount:40845, imageCount:137, areaMeters:[12,4.5], ceilingMeters:2.95, scaleSource:'camera_height', tests:45, located:45};
const office = record('aaa','Office','ready',{sceneCount:2, previewUrl:origin+'/api/preview.png', build:status('ready',{step:9,stage:'upload',progress:1,result:done})});
const fixtures = () => [
  record('ddd','Lobby','building',{build:status('running')}),
  record('eee','Stairs','failed',{build:status('failed',{issues:[{level:'fail',message:'画面太模糊',tip:'请走慢一点重新拍'}]})}),
  office,
  record('fff','Imported','ready',{source:'colmap-zip', sourceName:null, pointCount:3}),
];
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==','base64');
// A small room: a floor and two walls, a sample every 5 cm, so that any click on them finds a point.
const room = [];
for (let i = -40; i <= 40; i++) for (let j = -40; j <= 40; j++) room.push([i * .05, 0, j * .05, 150, 150, 150]);
for (let i = -40; i <= 40; i++) for (let k = 1; k <= 50; k++) room.push([i * .05, k * .05, -2, 90, 120, 200], [-2, k * .05, i * .05, 200, 110, 90]);
const header = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${room.length}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n`);
const ply = Buffer.alloc(header.length + room.length * 15);
header.copy(ply);
room.forEach((point, i) => { const at = header.length + i * 15; for (let j = 0; j < 3; j++) ply.writeFloatLE(point[j], at + j * 4); for (let j = 0; j < 3; j++) ply[at + 12 + j] = point[3 + j]; });
const near = (a, b, tolerance = 1e-6) => assert.ok(Math.abs(a - b) <= tolerance, `${a} vs ${b}`);

const browser = await chromium.launch();
try {
  for (const [width, language, viewer] of [[1440, 'zh', false], [390, 'en', false], [1440, 'en', true]]) {
    const context = await browser.newContext({viewport:{width, height:width < 500 ? 760 : 900}, colorScheme:width < 500 ? 'dark' : 'light'});
    const txt = (en, zh) => language === 'zh' ? zh : en;
    const tags = [1,2,3].map(n => String(n).repeat(32));
    let attempts = 0;
    let maps = fixtures(), lists = 0, puts = 0, started = null, built = 0, completed = 0, patches = [], conflict = false, stored = identity;
    await context.addCookies([{name:'better-auth.session_token',value:'fixture',url:origin},{name:'language',value:language,url:origin}]);
    await context.route('**/api/**', async route => {
      const req = route.request(), url = new URL(req.url()), path = url.pathname;
      let data = [];
      if (path === '/api/auth/get-session') return route.fulfill({json:{user:{id:'fixture',name:'Owner',email:'test@example.invalid'},session:{id:'s',expiresAt:'2099-01-01'}}});
      if (path === '/api/auth/role') return route.fulfill({json:{role:'user'}});
      if (path === '/api/organizations') data = [{id:org,name:'Team',role:viewer?'viewer':'owner',allowed_file_types:['model']}];
      if (path === '/api/preview.png') return route.fulfill({contentType:'image/png',body:png});
      if (path.startsWith('/api/part/')) {
        const part = Number(path.split('/').at(-1));
        assert.equal(req.method(), 'PUT');
        assert.equal(req.postDataBuffer().length, [900,900,248][part]);
        if (part === 1 && attempts++ === 0) return route.fulfill({status:503,body:''});
        return route.fulfill({status:200,headers:{ETag:'"'+tags[part]+'"'},body:''});
      }
      if (path === '/api/signed-put') {
        puts++; assert.equal(req.method(),'PUT'); assert.equal(req.headers()['x-oss-forbid-overwrite'],'true'); assert.equal(req.headers()['content-type'],'application/octet-stream');
        return route.fulfill({status:200,body:''});
      }
      if (path === '/api/dense-manifest') return route.fulfill({json:{format:'binary-ply-rgb-v1',pointCount:room.length}});
      if (path === '/api/points.ply') return route.fulfill({contentType:'application/octet-stream',body:ply});
      if (path === base) {
        if (req.method() === 'POST') {
          assert.equal(viewer,false); started = req.postDataJSON();
          const upload = {uploadUrl:origin+'/api/signed-put',uploadHeaders:{'Content-Type':'application/octet-stream','x-oss-forbid-overwrite':'true'}};
          if (started.kind === 'files') {
            maps = [record('ggg',started.name,'uploading',{source:'files',sourceName:'index.bin, points.ply',sourceBytes:started.indexSize+started.pointsSize,createdAt:ago(0)}),...maps];
            data = {id:'ggg',index:upload,points:upload};
          } else {
            maps = [record('ccc',started.name,'uploading',{sourceName:started.fileName,sourceBytes:started.size,createdAt:ago(0)}),...maps];
            data = width < 500 ? {id:'ccc',partBytes:900,parts:tags.map((_,i)=>origin+'/api/part/'+i)} : {id:'ccc',...upload};
          }
        } else { assert.equal(url.searchParams.get('view'),'library'); lists++; data = maps; }
      }
      if (path === base+'/ccc/build') {
        if (width < 500) {
          assert.deepEqual(req.postDataJSON(), {etags:tags});
          assert.equal(attempts, 2, 'only the failed part was retried');
          puts++;
        }
        built++; assert.equal(puts,1,'the build starts after the video has arrived');
        maps = maps.map(map => map.id === 'ccc' ? {...map,state:'building',build:status('running',{step:1,stage:'starting',progress:0,startedAt:null,updatedAt:null})} : map);
        data = maps[0];
      }
      if (path === base+'/ggg/complete') {
        completed++; assert.equal(puts,3,'the files are checked after both have arrived');
        maps = maps.map(map => map.id === 'ggg' ? {...map,state:'ready',pointCount:5,imageCount:3,readyAt:ago(0)} : map);
      }
      if (path === base+'/eee/build') {
        maps = maps.map(map => map.id === 'eee' ? {...map,state:'building',build:status('running',{step:2,stage:'frames',progress:.04})} : map);
        data = maps.find(map => map.id === 'eee');
      }
      if (path === base+'/aaa') {
        if (req.method() === 'PATCH') {
          assert.equal(viewer,false); patches.push(req.postDataJSON());
          if (conflict) return route.fulfill({status:409,json:{error:'地图已被其他人调整，请重新载入后再改',code:'LOCK_VERSION_CONFLICT'}});
          const body = req.postDataJSON();
          if (body.calibration) { assert.deepEqual(body.expectedCalibration,stored); stored = body.calibration; }
        }
        data = {...office, calibration:stored, name:patches.findLast(body => body.name)?.name ?? office.name};
      }
      if (path === base+'/aaa/preview') data = {url:origin+'/api/dense-manifest', denseUrl:origin+'/api/points.ply'};
      await route.fulfill({json:{data,page:{total:0,hasMore:false}}});
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    const shot = async name => { if (shots) await page.screenshot({path:`${shots}/${name}-${width}-${language}.png`}); };

    // The library: finished maps as cards, videos on their way as rows with progress.
    await page.goto(`${origin}/manage/vps?organizationId=${org}`,{waitUntil:'networkidle'});
    await page.addStyleTag({content:'nextjs-portal{display:none!important}'});
    await page.getByRole('heading',{level:1,name:txt('VPS maps','定位地图')}).waitFor();
    if (width > 1000) assert.equal(await page.getByRole('link',{name:txt('VPS maps','定位地图'),exact:true}).first().getAttribute('aria-current'),'page');
    const jobs = page.getByRole('region',{name:txt('Maps being processed','正在处理的地图')});
    const lobby = jobs.getByRole('listitem').filter({hasText:'Lobby'});
    await lobby.getByText(txt('Computing the camera path','计算拍摄路线')).waitFor();
    await lobby.getByText(txt('Step 4 of 9','第 4 步，共 9 步')).waitFor();
    assert.equal(await lobby.getByRole('progressbar').getAttribute('aria-valuenow'),'42');
    const stairs = jobs.getByRole('listitem').filter({hasText:'Stairs'});
    await stairs.getByText('画面太模糊').waitFor(); await stairs.getByText('请走慢一点重新拍').waitFor();
    const card = page.getByRole('listitem').filter({has:page.getByRole('link',{name:'Office',exact:true})});
    await card.getByText(txt('About 12.0 × 4.5 m','范围约 12.0 × 4.5 米')).waitFor();
    await card.getByText(txt('Used by 2 scenes','2 个场景在用')).waitFor();
    await card.getByText(txt('Size is estimated','大小是估算的')).waitFor();
    assert.equal(await card.getByRole('link',{name:'Office',exact:true}).getAttribute('href'),`/manage/vps/aaa?organizationId=${org}`);
    await page.getByRole('link',{name:'Imported',exact:true}).waitFor();
    const uploadButton = page.getByRole('button',{name:txt('Add map','添加地图')});
    if (viewer) {
      assert.equal(await uploadButton.count(),0);
      await page.getByText(txt('This team is read-only. Maps cannot be uploaded or adjusted.','当前团队为只读，无法上传或调整地图。')).waitFor();
      assert.equal(await stairs.getByRole('button',{name:txt('Build again','重新生成')}).count(),0);
    } else {
      await uploadButton.click();
      const dialog = page.getByRole('dialog');
      const submit = dialog.getByRole('button',{name:txt('Upload and build','上传并生成')});
      await submit.click();
      await dialog.getByRole('alert').getByText(txt('Choose one .360, MP4 or MOV video up to 20 GB.','请选择一个 .360、MP4 或 MOV 视频，最大 20 GB。')).waitFor();
      await dialog.locator('input[type=file]').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('x')});
      assert.equal(await dialog.getByText('notes.txt').count(),0);
      await dialog.locator('input[type=file]').setInputFiles({name:'Hall walk.MP4',mimeType:'video/mp4',buffer:Buffer.alloc(2048,1)});
      await dialog.getByText('Hall walk.MP4',{exact:true}).waitFor();
      const name = dialog.getByRole('textbox',{name:txt('Map name','地图名称')});
      assert.equal(await name.inputValue(),'Hall walk');
      const ceiling = dialog.getByRole('spinbutton',{name:txt('Ceiling height (m)','房间层高（米）')});
      await ceiling.fill('280'); await submit.click();
      await dialog.getByText(txt('The ceiling height must be between 1.8 and 30 m.','层高要在 1.8 到 30 米之间。')).waitFor();
      assert.equal(started,null);
      await ceiling.fill('2.8');
      await shot('upload');
      await submit.click();
      await dialog.waitFor({state:'hidden'});
      const hall = jobs.getByRole('listitem').filter({hasText:'Hall walk'});
      await hall.getByText(txt('Building','正在生成')).waitFor();
      assert.deepEqual(started,{kind:'video',name:'Hall walk',size:2048,fileName:'Hall walk.MP4',ceilingHeight:2.8});
      assert.equal(puts,1); assert.equal(built,1);
      await hall.getByText(txt('Starting','正在启动')).waitFor();
      await shot('library');
      // A build that is going on is followed without anyone asking.
      const before = lists;
      maps = maps.map(map => map.id === 'ccc' ? {...map,build:status('running',{step:5,stage:'dense',progress:.6})} : map);
      await hall.getByText(txt('Building the point cloud','生成立体点云')).waitFor({timeout:12_000});
      assert.ok(lists > before);
      await stairs.getByRole('button',{name:txt('Build again','重新生成')}).click();
      await stairs.getByText(txt('Choosing sharp frames','挑选清晰的画面')).waitFor();
      await stairs.getByRole('button',{name:txt('Build again','重新生成')}).waitFor({state:'detached'});
      // A map built on one's own computer: its two files go up, the server checks them, and it is ready at once.
      await uploadButton.click();
      await dialog.getByRole('tab',{name:txt('Upload a built map','上传建好的地图')}).click();
      assert.equal(await dialog.getByRole('spinbutton').count(),0,'a finished map needs no ceiling height');
      await dialog.getByText(/index\.bin.*1\.5 GB/).waitFor();
      // Sparse files exercise the real browser size check without uploading the test payload.
      const directory = await mkdtemp(join(tmpdir(), 'vps-index-'));
      try {
        const index = join(directory, 'index.bin'), choose = dialog.locator('input[type=file]');
        await writeFile(index, '');
        const selectIndex = async bytes => {
          // Dropzone clears the value before opening the picker. Direct setInputFiles bypasses that click.
          await choose.evaluate(input => { input.value = ''; });
          await truncate(index, bytes);
          await choose.setInputFiles(index);
        };
        await selectIndex(0);
        await dialog.getByRole('alert').getByText(/index\.bin.*(empty|空文件)/).waitFor();
        await selectIndex(1_500_000_001);
        await dialog.getByRole('alert').getByText(/index\.bin.*1\.5 GB/).waitFor();
        await selectIndex(1_500_000_000);
        await dialog.getByText('1.5 GB', {exact:true}).waitFor();
        await dialog.getByRole('alert').waitFor({state:'hidden'});
      } finally {
        await rm(directory, { recursive:true, force:true });
      }
      const send = dialog.getByRole('button',{name:txt('Upload','上传'),exact:true});
      await send.click();
      const twoFiles = txt('Choose the two files written by the mapping script: index.bin and points.ply.','请选择建图脚本生成的 index.bin 和 points.ply 两个文件。');
      await dialog.getByRole('alert').getByText(twoFiles).waitFor();
      await dialog.locator('input[type=file]').setInputFiles([{name:'map.json',mimeType:'application/json',buffer:Buffer.from('{}')}]);
      await dialog.getByRole('alert').getByText(twoFiles).waitFor();
      await dialog.locator('input[type=file]').setInputFiles([{name:'index.bin',mimeType:'application/octet-stream',buffer:Buffer.alloc(8192,2)}]);
      assert.equal(await dialog.getByText(txt('Not chosen yet','还没有选')).count(),1,'the other file is still missing');
      await send.click();
      await dialog.getByRole('alert').getByText(twoFiles).waitFor();
      await dialog.locator('input[type=file]').setInputFiles([
        {name:'points.ply',mimeType:'application/octet-stream',buffer:Buffer.alloc(3000,3)},{name:'map.json',mimeType:'application/json',buffer:Buffer.from('{}')}]);
      assert.equal(await dialog.getByText(txt('Not chosen yet','还没有选')).count(),0);
      await send.click();
      await dialog.getByRole('alert').getByText(txt('Enter a map name.','请输入地图名称。')).waitFor();
      await dialog.getByRole('textbox',{name:txt('Map name','地图名称')}).fill('Hall, built here');
      await shot('upload-files');
      assert.equal(await dialog.evaluate(node => node.scrollWidth > node.clientWidth),false,'nothing in the dialog is cut off at the side');
      await send.click();
      await dialog.waitFor({state:'hidden'});
      await page.getByRole('link',{name:'Hall, built here',exact:true}).waitFor();
      assert.deepEqual(started,{kind:'files',name:'Hall, built here',indexSize:8192,pointsSize:3000});
      assert.equal(puts,3); assert.equal(completed,1); assert.equal(built,1,'nothing is built for a finished map');
      assert.equal(await jobs.getByRole('listitem').filter({hasText:'Hall, built here'}).count(),0);
      await page.getByRole('searchbox').or(page.getByPlaceholder(txt('Search maps','搜索地图'))).first().fill('offi');
      await page.getByRole('link',{name:'Imported',exact:true}).waitFor({state:'detached'});
      assert.equal(await jobs.count(),0);
    }
    assert.deepEqual(errors,[]); assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false);

    // The adjustment page: what is saved is the calibration phones compute with.
    await page.goto(`${origin}/manage/vps/aaa?organizationId=${org}`,{waitUntil:'networkidle'});
    await page.addStyleTag({content:'nextjs-portal{display:none!important}'});
    const scale = page.getByRole('textbox',{name:txt('Meters per map unit','地图 1 个单位等于多少米')});
    await scale.waitFor();
    assert.equal(await scale.inputValue(),'1.0000');
    const save = page.getByRole('button',{name:txt('Save','保存'),exact:true});
    if (viewer) {
      assert.ok(await scale.isDisabled()); assert.equal(await save.count(),0);
      await page.getByText(txt('Read-only members see the numbers but not the point cloud, and cannot change them.','只读成员可以查看数值，不能查看点云或修改。')).waitFor();
      assert.equal(await page.locator('canvas').count(),0);
    } else {
      const canvas = page.locator('main canvas').first();
      await canvas.waitFor();
      const toolbar = page.getByRole('toolbar',{name:txt('Tools','工具')});
      assert.ok(await save.isDisabled());
      await scale.fill('1.05'); await scale.press('Enter');
      await page.getByText(txt('5.0% larger than last saved','比上次保存大 5.0%')).waitFor();
      await page.getByRole('alert').filter({hasText:txt('2 scenes use this map','有 2 个场景在用这张地图')}).waitFor();
      assert.ok(await save.isEnabled());
      // Two clicks on the cloud measure a distance. Saying what it really is corrects the scale.
      await toolbar.getByRole('button',{name:txt('Measure','量距离')}).click();
      const box = await canvas.boundingBox();
      const cx = box.x + box.width / 2, cy = box.y + box.height / 2;
      await page.mouse.click(cx, cy);
      await page.getByText(txt('First point set. Click the second point.','已选第一个点，再点第二个点。')).waitFor();
      await page.mouse.click(cx + Math.min(120, box.width / 4), cy + 30);
      const measured = page.getByText(txt(/^Measures [\d.]+ m now$/, /^现在量到 [\d.]+ 米$/));
      await measured.waitFor();
      const meters = Number((await measured.textContent()).match(/[\d.]+/)[0]);
      assert.ok(meters > 0.05 && meters < 6, `a distance inside the room: ${meters}`);
      await page.mouse.move(cx - 200, cy + 200);
      await shot('measure');
      await page.getByRole('textbox',{name:txt('Real distance (m)','实际距离（米）')}).fill(String(meters * 2));
      await page.getByRole('button',{name:txt('Correct to real distance','按实际距离校正')}).click();
      const size = Number(await scale.inputValue());
      near(size,2.1,0.003);
      near(Number((await measured.textContent()).match(/[\d.]+/)[0]),meters * 2,0.002);
      await save.click();
      await page.getByText(txt('Saved. Phones use the new position and scale the next time they open a scene.','已保存。手机下次打开场景时按新的位置和比例定位。')).waitFor();
      await shot('saved');
      // On a narrow screen the notice lies over the Save button, and it stays for as long as the pointer rests on it.
      await page.mouse.move(width / 2, 500);
      assert.equal(patches.length,1); near(patches[0].calibration.metersPerUnit,size,1e-4);
      assert.deepEqual(patches[0].calibration.origin.map(Math.abs),[0,0,0]); assert.equal('name' in patches[0],false);
      assert.ok(await save.isDisabled());
      // Heading 90°: the scene's X axis now runs along the map's Z.
      const heading = page.getByRole('textbox',{name:txt('Rotation (°) Heading','旋转（度） 水平')});
      await heading.fill('90'); await heading.press('Tab');
      const x = page.getByRole('textbox',{name:txt('Position (m) X','位置（米） X')});
      await x.fill('1.5'); await x.press('Enter');
      await page.getByRole('textbox',{name:txt('Map name','地图名称')}).fill('Office, level 2');
      await save.click();
      await page.getByRole('heading',{level:1,name:'Office, level 2'}).waitFor();
      assert.equal(patches.length,2); assert.equal(patches[1].name,'Office, level 2');
      const turned = patches[1].calibration;
      [0,0,1].forEach((value,i) => near(turned.xAxis[i],value)); [0,1,0].forEach((value,i) => near(turned.up[i],value));
      near(turned.metersPerUnit,size,1e-4);
      // p_scene = s·R·(p − o) puts the map's origin at x = 1.5: R·o = −1.5/s along x, and x reads the map's z.
      near(turned.origin[2],-1.5/size,1e-3); near(turned.origin[0],0); near(turned.origin[1],0);
      assert.equal(await heading.inputValue(),'90.0'); assert.equal(await x.inputValue(),'1.500');
      // On narrow screens hovering the save toast pauses its timer over the toolbar.
      await page.mouse.move(1, 500);
      await page.locator('[data-sonner-toast][data-type="success"]').first().waitFor({state:'hidden'});
      // Resizing by hand: dragging up enlarges the map evenly around the origin, by the same share for the same distance.
      await x.fill('0'); await x.press('Enter');
      await toolbar.getByRole('button',{name:txt('Show whole map','看全图')}).click();
      await toolbar.getByRole('button',{name:txt('Scale','缩放'),exact:true}).click();
      const view = await canvas.boundingBox();
      const mx = view.x + view.width / 2, my = view.y + view.height / 2;
      await page.mouse.move(mx, my); await page.mouse.down();
      await page.mouse.move(mx + 15, my - 60, {steps:6}); await page.mouse.up();
      const resized = Number(await scale.inputValue());
      near(resized / size, Math.exp(60 / 240), 0.01);
      assert.equal(await x.inputValue(),'0.000','around the origin');
      await page.mouse.move(mx, my); await page.mouse.down();
      await page.mouse.move(mx, my + 60, {steps:6}); await page.mouse.up();
      near(Number(await scale.inputValue()), size, 0.01);
      // Moving by hand: the handle sits at the scene's origin. The view looks at the middle of the room from a fixed direction.
      const extent = new Vector3(4 * size, 2.5 * size, 4 * size), middle = new Vector3(0, 1.25 * size, 0);
      const camera = new PerspectiveCamera(50, view.width / view.height, 0.05, 4000);
      camera.position.copy(middle).add(new Vector3(0.75, 0.85, 0.95).multiplyScalar(Math.max(extent.length() / 2, 1) * 1.25));
      camera.lookAt(middle); camera.updateMatrixWorld();
      const spot = new Vector3(0, 0, 0).project(camera);
      const handle = {x:view.x + (spot.x + 1) / 2 * view.width, y:view.y + (1 - spot.y) / 2 * view.height};
      await toolbar.getByRole('button',{name:txt('Move','移动'),exact:true}).click();
      assert.deepEqual(await toolbar.getByRole('button',{pressed:true}).allTextContents(),[txt('Move','移动')]);
      await page.mouse.move(handle.x, handle.y); await page.mouse.down();
      await page.mouse.move(handle.x + 70, handle.y + 10, {steps:8}); await page.mouse.up();
      assert.notEqual(await x.inputValue() + await page.getByRole('textbox',{name:txt('Position (m) Z','位置（米） Z')}).inputValue(),'0.0000.000','dragging the handle moves the map');
      await shot('align');
      conflict = true;
      await save.click();
      await page.getByRole('alert').filter({hasText:txt('Someone else just adjusted this map.','这张地图刚被其他人调整过。')}).waitFor();
      conflict = false;
      await page.getByRole('button',{name:txt('Reload','重新载入')}).click();
      await page.waitForFunction(() => document.querySelector('input[aria-label*="X"]')?.value === '1.500');
      assert.ok(await save.isDisabled());
    }
    assert.deepEqual(errors,[]); assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth > innerWidth),false);
    await context.close();
    console.log(`PASS VPS map library and adjustment ${width}px ${language} readOnly=${viewer}`);
  }
} finally { await browser.close(); }
