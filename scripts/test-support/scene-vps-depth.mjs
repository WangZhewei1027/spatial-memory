import assert from 'node:assert/strict';
import sharp from 'sharp';
import { PerspectiveCamera, Vector3 } from 'three';
import { require as requireTs } from 'tsx/cjs/api';

const { modelGltf } = requireTs('./model-thumbnail-fixtures.ts', import.meta.url);
const assetId = '3b7c28f0-e1ee-44fe-a2df-988d09366d26';
const viewerPosition = [0, 0, 4];
const transform = {rotation:[0,0,0],scale:[1,1,1],animation:null};
const text = {content:'█',color:'#ff0000',fontSize:.34,width:.72,align:'center'};
const label = (id, position) => ({...transform,id,position,text,opacity:.5});

// A wall of green points, without any holes at the sample positions. Two outliers bound the viewing position.
export function referenceDepthFixture(origin) {
  const columns = 401, rows = 301, count = columns * rows + 2;
  const header = Buffer.from(`ply\nformat binary_little_endian 1.0\nelement vertex ${count}\nproperty float x\nproperty float y\nproperty float z\nproperty uchar red\nproperty uchar green\nproperty uchar blue\nend_header\n`);
  const ply = Buffer.alloc(header.length + count * 15);
  header.copy(ply);
  let offset = header.length;
  function vertex(x, y, z) {
    ply.writeFloatLE(x, offset); ply.writeFloatLE(y, offset+4); ply.writeFloatLE(z, offset+8);
    ply[offset+13] = 255;
    offset += 15;
  }
  for (let y=0; y<rows; y++) for (let x=0; x<columns; x++) vertex(x*.01-2, y*.01-1.5, 0);
  vertex(-3,-2,-2); vertex(3,2,5);
  const model = modelGltf();
  model.extensionsUsed = ['KHR_materials_unlit'];
  model.materials[0].extensions = {KHR_materials_unlit:{}};
  model.materials[0].pbrMetallicRoughness.baseColorFactor = [0,0,1,1];
  return {
    ply, count, model,
    resources:[{resource_alias:'triangle',asset_id:assetId,asset_name:'Occluder',file_type:'model',asset_state:'active',asset_lock_version:1,url:origin+'/api/depth-model.gltf',animations:[]}],
    document:{schemaVersion:6,content:{kind:'composition',units:'meters',durationSeconds:10,loop:false,viewerPosition,
      assets:{triangle:{assetId}},instances:[
        label('in-front',[-.7,.2,.45]), label('behind',[.7,.2,-.45]), label('occluded',[0,-.72,-.45]),
        {...transform,id:'occluder',asset:'triangle',position:[0,-.72,.7],scale:[.5,.5,.5]},
      ]}},
  };
}

export function interceptReferenceDraw(count) {
  const draw = WebGL2RenderingContext.prototype.drawArrays;
  WebGL2RenderingContext.prototype.drawArrays = function(mode, start, length) {
    if (mode === this.POINTS && length === count) {
      window.referenceDrawn = true;
      if (window.skipReferenceDraw) return;
    }
    return draw.call(this, mode, start, length);
  };
}

const capture = async element => sharp(await element.screenshot()).removeAlpha().raw().toBuffer({resolveWithObject:true});
const green = (r,g,b) => g>170 && r<40 && b<40;
const blue = (r,g,b) => b>170 && r<45 && g<45;
const mixed = (r,g,b) => r>80 && g>80 && b<40;
const redOnGray = (r,g,b) => r>g+65 && Math.abs(g-b)<25;

function fraction(image, predicate, center) {
  const {width,height} = image.info;
  const camera = new PerspectiveCamera(50,width/height,.01,100);
  camera.position.fromArray(viewerPosition); camera.lookAt(0,0,0); camera.updateMatrixWorld();
  const ndc = center && new Vector3(...center).project(camera);
  const x = ndc && Math.round((ndc.x+1)*width/2), y = ndc && Math.round((1-ndc.y)*height/2);
  const left = ndc ? x-5 : 0, top = ndc ? y-5 : 0, right = ndc ? x+6 : width, bottom = ndc ? y+6 : height;
  let matches = 0;
  for (let j=top; j<bottom; j++) for (let i=left; i<right; i++) {
    const p = (j*width+i)*3;
    if (predicate(image.data[p],image.data[p+1],image.data[p+2])) matches++;
  }
  return matches / ((bottom-top)*(right-left));
}

export async function checkReferencePixels(page, canvas) {
  await page.waitForFunction(() => window.referenceDrawn);
  async function showCloud(visible) {
    await page.evaluate(async value => {
      window.skipReferenceDraw = !value;
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    }, visible);
  }
  const front = [-.7,.44,.45], behind = [.7,.44,-.45], occluder = [.09,-.48,.7];
  await showCloud(false);
  const baseline = await capture(canvas);
  assert.ok(fraction(baseline,redOnGray,front)>.8 && fraction(baseline,redOnGray,behind)>.8, 'both translucent text surfaces appear without the reference');
  assert.ok(fraction(baseline,blue,occluder)>.8, 'opaque performance model occludes the third text surface');
  await showCloud(true);
  const stage = await capture(canvas);
  assert.ok(fraction(stage,green,[-1.2,-.5,0])>.8, 'green reference rendered on the main stage');
  assert.ok(fraction(stage,mixed,front)>.8, '50% red text in front of the wall must blend over the green reference');
  assert.ok(fraction(stage,green,behind)>.8, 'closer reference points must occlude text behind the wall');
  assert.ok(fraction(stage,blue,occluder)>.8, 'reference compositing preserves depth between authored objects');
  await page.getByRole('button',{name:'Camera preview',exact:true}).first().click();
  const inset = page.locator('.scene-preview-frame');
  await inset.waitFor();
  const withCloud = await capture(inset);
  await showCloud(false);
  const withoutCloud = await capture(inset);
  assert.ok(fraction(withCloud,blue)>.001, 'the inset actually renders performance content');
  assert.equal(fraction(withCloud,green),0,'reference color must stay out of the camera preview');
  assert.ok(withCloud.data.equals(withoutCloud.data),'camera preview pixels must be independent of reference visibility');
}
