/** Generation, structures and portal rules without a browser. */
import assert from 'node:assert/strict';
import { Generator, BIOMES, BIOME_COLORS, BI, type Dim } from '../client/src/voxel/gen';
import { Generator as Legacy } from '../client/src/voxel/gen-legacy';
import { World } from '../client/src/voxel/world';
import { B,defs,mk } from '../client/src/voxel/blocks';
import { REGISTRY,instancesFor } from '../client/src/voxel/structures';
import { strongholds } from '../client/src/voxel/structures-overworld';
import { endSpikes } from '../client/src/voxel/structures-dimensions';
import { ignitePortal,netherFrame,buildPortal,activateEndPortal } from '../client/src/voxel/portals';
import { fillLoot,LOOT_TABLES } from '../client/src/voxel/loot';
import { items,craft } from '../client/src/voxel/items';
import { rng } from '../client/src/voxel/noise';
assert.equal(BIOME_COLORS.length,BIOMES.length);
const found=new Set<number>();
for(const dim of ['overworld','nether','end'] as Dim[]){
 const g=new Generator(123,dim),a=g.generate(-2,1),b=new Generator(123,dim).generate(-2,1);
 assert.deepEqual(a,b,`${dim} deterministic across independent generators`);
 for(let x=-16000;x<16000;x+=137)for(let z=-16000;z<16000;z+=137){found.add(g.column(x,z).biome);if(dim==='overworld')for(const y of [12,30])found.add(g.biomeAt(x,y,z));}
 for(const v of a.blocks)assert(defs[v>>4],`registered block ${v>>4}`);
}
for(let i=0;i<BIOMES.length;i++)assert(found.has(i),`reachable biome: ${BIOMES[i]}`);
assert.deepEqual(new Generator(99,'overworld',1).generate(2,-3).blocks,new Legacy(99).generate(2,-3).blocks,'legacy terrain remains identical');
assert.equal(REGISTRY.length,22);
for(const key of ['mangrove_roots','mushroom_stem','red_mushroom_block','brown_mushroom_block'])assert(B[key]>0,`feature material registered: ${key}`);
for(const def of REGISTRY){
 const g=new Generator(123,def.dim),r=rng(555),c=g.column(128,128),y=def.fit(g,128,128,r,c)??40;
 const [px,pz]=def.fixed?.(123)[0]??[128,128];const pieces=def.build(g,px,y,pz,0,r);assert(pieces.length>0,`${def.id} has pieces`);
 // Run every builder without clipping to catch unregistered blocks, tables and invalid geometry.
 const cells=new Map<string,number>();let writes=0;
 const ctx:any={rng:r,rot:0,gen:g,ox:128,oy:y,oz:128,set:(x:number,y:number,z:number,v:number)=>{assert(Number.isFinite(v)&&defs[v>>4],`${def.id} valid block`);cells.set(`${x},${y},${z}`,v);writes++;},get:(x:number,y:number,z:number)=>cells.get(`${x},${y},${z}`)??0,ground:()=>40,pillar:()=>{},mob:()=>{},chest:(_x:number,_y:number,_z:number,_f:number,t:string)=>{writes++;assert(LOOT_TABLES.includes(t),`${def.id}: known loot table ${t}`);},spawner:()=>{}};
 ctx.fill=(x0:number,y0:number,z0:number,x1:number,y1:number,z1:number,v:number|(()=>number))=>{for(let y=Math.min(y0,y1);y<=Math.max(y0,y1);y++)for(let z=Math.min(z0,z1);z<=Math.max(z0,z1);z++)for(let x=Math.min(x0,x1);x<=Math.max(x0,x1);x++)ctx.set(x,y,z,typeof v==='number'?v:v());};ctx.shell=ctx.fill;
 // Spikes have fixed positions, so inspect them separately below.
 if(def.id!=='end_spikes')for(const p of pieces)p.build(ctx);
 assert(writes>0||def.id==='end_spikes',def.id);
}
const end=new Generator(123,'end');
for(const s of endSpikes(123)){const d=end.generate(s.x>>4,s.z>>4),i=((s.top+1)<<8)|((s.z&15)<<4)|(s.x&15);assert.equal(d.blocks[i]>>4,B.end_crystal_block,'each spike has a crystal');}
const og=new Generator(123);for(const [x,z]of strongholds(123))assert(instancesFor(og,x>>4,z>>4).some(s=>s.id==='stronghold'),'eyes have a real stronghold target');
for(const table of LOOT_TABLES){const loot=fillLoot(table,rng(4),id=>!!items[id]);assert(loot.some(Boolean),`nonempty ${table}`);for(const s of loot)if(s)assert(items[s.id]&&s.n>0);}
assert.deepEqual(craft(['ender_pearl','blaze_powder',null,null],2),{id:'eye_of_ender',n:1});
const w=new World('portal-tests');for(let z=-1;z<=1;z++)for(let x=-1;x<=1;x++)w.genSync(x,z);
for(let z=-6;z<=6;z++)for(let x=-6;x<=6;x++)for(let y=80;y<93;y++)w.set(x,y,z,0);
for(const axis of [0,1]){buildPortal(w,0,82,0,axis);assert(netherFrame(w,0,82,0,axis));assert.equal(w.id(0,83,0),B.nether_portal);w.set(axis?0:-1,83,axis?-1:0,0);assert.equal(ignitePortal(w,0,82,0),false,'broken frame cannot ignite');for(let z=-3;z<=3;z++)for(let x=-3;x<=3;x++)for(let y=80;y<89;y++)w.set(x,y,z,0);}
for(let k=-1;k<=1;k++)for(const [x,z,face]of [[-2,k,3],[2,k,1],[k,-2,0],[k,2,2]])w.set(x,85,z,mk(B.end_portal_frame,face|4));
assert(activateEndPortal(w,-2,85,0));assert.equal(w.id(0,85,0),B.end_portal);
w.set(2,85,0,mk(B.end_portal_frame,3|4));assert(!activateEndPortal(w,-2,85,0),'eyes must face inward');
assert.equal(BI.THE_END,59);
console.log(`Dimension checks passed: ${found.size} biomes, 22 structures, legacy terrain, ten crystals, loot, progression crafting, and both portal types.`);
