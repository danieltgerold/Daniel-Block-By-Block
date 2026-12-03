import { chromium } from '@playwright/test';
import { writeFile, mkdir } from 'node:fs/promises';
import { VoxelWorld } from '../src/voxel-world.js';
import { MovementController } from '../src/movement.js';
import { installTemples, travelTemple } from '../src/temple-progression.js';
import { captureWorld } from '../src/world-save.js';

// Builds isolated import fixtures, then uses the real title/import/play UI.
const output=process.env.TEMPLE_SMOKE_OUTPUT??'/tmp/temple-smoke';
await mkdir(output,{recursive:true});
const browser=await chromium.launch({headless:true,args:['--no-sandbox','--enable-unsafe-swiftshader']});
try {
  for(const scene of ['jenny','verity','third']) {
    const world=new VoxelWorld(),controller=new MovementController(world);
    world.doMobSpawning=false;world.doDaylightCycle=false;world.clock.dayTime=6000;
    const state=installTemples(world);
    if(scene==='third') {
      state.restored=state.opened=state.defeated.verity=true;
      world.templeTravel='third-temple';travelTemple(world,[controller],options=>new VoxelWorld(options));
    } else {
      const at=state.sites[scene];controller.teleport({x:at.x+.5,y:at.y,z:at.z+10.5});
    }
    const snapshot=captureWorld({name:'Temple smoke '+scene,world,controller},{yaw:0,pitch:scene==='third'?.12:.02});
    const file=`${output}/${scene}.world.json`;await writeFile(file,JSON.stringify(snapshot));
    const context=await browser.newContext({viewport:{width:1440,height:900}});
    const page=await context.newPage(),errors=[];
    page.on('console',message=>{if(message.type()==='error'&&errors.length<3)errors.push(message.text());});
    page.on('pageerror',error=>errors.length<3&&errors.push(error.stack??error.message));
    await page.route('**/src/main.js*',async route=>{const response=await route.fetch();await route.fulfill({response,body:(await response.text())+'\nwindow.__templeTest={get world(){return world},get controller(){return controller},get camera(){return camera},get scene(){return scene},get chunks(){return chunks}};'});});
    await page.goto(process.env.TEMPLE_SMOKE_URL??'http://127.0.0.1:5173');
    await page.locator('[data-title-page="worlds"]').first().click();
    await page.locator('[data-slot-action="import"]').first().click();
    await page.locator('#import-world-file').setInputFiles(file);
    await page.locator('[data-slot-action="play"]').first().click();
    await page.locator('.temple-hud').waitFor({state:'visible'});
    await page.waitForTimeout(1800);
    console.log(await page.evaluate(()=>{const {camera,scene,chunks}=window.__templeTest;return {camera:camera.position.toArray(),rotation:camera.rotation.toArray(),fov:camera.fov,stats:chunks.stats,objects:scene.children.length};}));
    const hint=await page.locator('.temple-hint').textContent();
    await page.screenshot({path:`${output}/${scene}.png`});
    if(errors.length)throw new Error(`${scene}: ${errors.join('\n')}`);
    console.log(JSON.stringify({scene,hint,screenshot:`${output}/${scene}.png`,errors}));
    await context.close();
  }
} finally {await browser.close();}
