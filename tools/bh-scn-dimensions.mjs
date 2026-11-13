export default async({page})=>{
 await page.waitForFunction(()=>window.__bh);
 await page.evaluate(()=>window.__bh.start('dimension-regression','survival'));
 await page.waitForFunction(()=>window.__bh.state==='playing');
 await page.keyboard.press('Escape');
 const checks=await page.evaluate(async()=>{
  const {buildPortal}=await import('/src/voxel/portals.ts'),{strongholds}=await import('/src/voxel/structures-overworld.ts'),{endSpikes}=await import('/src/voxel/structures-dimensions.ts'),{MODELS,buildModel,skinTexture,skinAtlasStats}=await import('/src/voxel/render/models.ts');
  const h=window.__bh,p=h.player,checks={},source=[p.body.x,p.body.y,p.body.z],{B,mk}=h;
  const wx=Math.floor(p.body.x),wz=Math.floor(p.body.z);h.world.ensure(wx>>4,wz>>4,0);
  h.world.set(wx,90,wz,mk(B.diamond_block));p.inv[0]={id:'iron_sword',n:1,d:7};p.inv[40]={id:'shield',n:1,d:12};
  buildPortal(h.world,wx,92,wz);p.body.set(wx+.5,92,wz+.5);p.body.vx=p.body.vy=p.body.vz=0;
  for(let i=0;i<81;i++)h.tick();checks.portalTravel=h.world.dim==='nether';
  checks.inventory=p.inv[0]?.d===7&&p.inv[40]?.d===12;
  const nx=Math.floor(p.body.x),ny=Math.floor(p.body.y),nz=Math.floor(p.body.z);h.world.set(nx+3,ny,nz,mk(B.gold_block));
  h.travel('overworld');checks.returnTrip=h.world.id(wx,90,wz)===B.diamond_block;
  h.travel('nether');checks.netherEdits=h.world.id(nx+3,ny,nz)===B.gold_block;
  // A real generated fortress must produce the resource needed for Eyes.
  let fort;for(let z=-48;z<48&&!fort;z+=4)for(let x=-48;x<48&&!fort;x+=4)fort=h.world.gen.structuresAt(x,z).find(s=>s.id==='nether_fortress');
  h.world.ensure(fort.x>>4,fort.z>>4,3);let sp;
  for(const c of h.world.chunks.values())for(let j=0;j<c.spawners.length;j+=2)if(c.spawners[j+1]===4&&c.blocks[c.spawners[j]]>>4===B.spawner){const i=c.spawners[j];sp=[c.cx*16+(i&15),i>>8,c.cz*16+((i>>4)&15)];break;}
  p.body.set(sp[0]+.5,sp[1]+1,sp[2]+.5);p.flying=true;p.creative=true;h.ents.clear();for(let i=0;i<220;i++)h.tick();
  checks.blazeSpawner=h.ents.mobs.filter(m=>m.kind==='blaze').length>=1;
  const blaze=h.ents.mobs.find(m=>m.kind==='blaze');let rod=false;for(let i=0;i<30;i++)rod||=blaze?.stats.drops().some(s=>s.id==='blaze_rod'&&s.n>0);checks.blazeRods=rod;
  h.travel('overworld');
  // Use the generated stronghold, including its real orientation and chest metadata.
  const [sx,sz]=strongholds(h.world.seed)[0];h.world.ensure(sx>>4,sz>>4,1);p.body.set(sx+.5,30,sz+.5);p.health=20;p.creative=true;
  const frames=[];for(let dz=-2;dz<=2;dz++)for(let dx=-2;dx<=2;dx++){const v=h.world.get(sx+dx,29,sz+dz);if(v>>4===B.end_portal_frame)frames.push({x:sx+dx,y:29,z:sz+dz,v});}
  checks.stronghold=frames.length===12;p.creative=false; p.inv[0]={id:'eye_of_ender',n:12};p.selected=0;
  for(const hit of frames){if(!(hit.v&4)){p.target={...hit,face:2,dist:1,px:hit.x+.5,py:29.8,pz:hit.z+.5};p.use();}}
  checks.eyeConsumption=(p.inv[0]?.n??0)===12-frames.filter(f=>!(f.v&4)).length;p.creative=true;
  checks.endActivation=h.world.id(sx,29,sz)===B.end_portal;
  const strongholdLoot=h.captureSave().blockEntities.filter(([k,be])=>{const [x,,z]=k.split(',').map(Number);return Math.abs(x-sx)<40&&Math.abs(z-sz)<40&&be.type==='chest'&&be.slots.some(Boolean);});checks.generatedLoot=strongholdLoot.length>=3;
  h.travel('end');h.world.ensure(0,0,3);h.tick();let boss=h.ents.mobs.find(m=>m.kind==='ender_dragon');checks.dragon=!!boss;
  boss.hp=180;h.dragon.hp=180;boss.age=9;boss.tick(h.ents.h);checks.crystalHealing=boss.hp===181;
  for(const s of endSpikes(h.world.seed))h.world.set(s.x,s.top+1,s.z,0);
  boss.hp=180;boss.age=19;boss.hurtTime=0;boss.tick(h.ents.h);checks.crystalsStoppedHealing=boss.hp===180;
  boss.hurtTime=0;const hpBefore=boss.hp;h.ents.shoot(boss.body.x+10,boss.body.y+2,boss.body.z,-3,0,0,6,true);const arrow=h.ents.list.at(-1);for(let i=0;i<4&&!arrow.dead;i++)arrow.tick(h.ents.h);checks.arrowDamage=boss.hp<hpBefore;
  boss.hurtTime=0;boss.hurt(h.ents.h,500,boss.body.x-1,boss.body.z,0);for(let i=0;i<102;i++)boss.tick(h.ents.h);
  checks.victory=h.dragon.defeated&&h.world.id(1,61,0)===B.end_portal&&h.world.id(0,65,0)===B.dragon_egg;
  checks.gateway=h.world.id(96,75,0)===B.end_gateway;
  p.body.set(96.5,75,2.5);p.body.vx=p.body.vy=p.body.vz=0;p.yaw=0;p.pitch=-.4;p.inv[0]={id:'ender_pearl',n:1};p.target=null;p.use();
  const pearl=h.ents.list.at(-1);for(let i=0;i<12&&!pearl.dead;i++)pearl.tick(h.ents.h);
  checks.outerGateway=Math.hypot(p.body.x,p.body.z)>1000;
  h.ents.h.gateway();checks.returnGateway=Math.hypot(p.body.x,p.body.z)<150;
  const saved=JSON.parse(JSON.stringify(h.captureSave()));h.restore(saved);
  checks.save=saved.dimension==='end'&&saved.dragon.defeated&&Object.keys(saved.dimensions).length===3;
  const mat=h.r.makeEntityMaterial(skinTexture);for(const kind of Object.keys(MODELS))buildModel(kind,mat);const before=skinAtlasStats();for(let i=0;i<200;i++)buildModel(Object.keys(MODELS)[i%Object.keys(MODELS).length],mat);checks.atlas=JSON.stringify(before)===JSON.stringify(skinAtlasStats())&&before.usedRows<before.size;mat.dispose();
  return checks;
 });
 if(Object.values(checks).some(v=>v!==true))throw new Error(JSON.stringify(checks));
 await page.waitForFunction(()=>window.__bh.state==='playing');
 const restored=await page.evaluate(()=>({dim:window.__bh.world.dim,victory:window.__bh.dragon.defeated,health:window.__bh.player.health}));
 if(restored.dim!=='end'||!restored.victory)throw new Error(JSON.stringify(restored));
 return {checks,restored};
};
