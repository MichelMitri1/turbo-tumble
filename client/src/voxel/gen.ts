/** Versioned, seeded terrain for the Overworld, Nether and End. Workers and tests share this implementation. */
import { Noise, hashI, hash01, rng, clamp, lerp, smooth } from './noise';
import { B, mk, defs } from './blocks';
import { Generator as Legacy, BIOMES as LEGACY_BIOMES } from './gen-legacy';
import { H, SEA, VOL, BI, BIOMES, BIOME_COLORS, COLD, OCEANS, rgb, type Dim, type Column, type ChunkData, type BiomeName, type Blocks } from './gen-common';
import { tree, treeFor, type TreeKind } from './features';
import { applyStructures, instancesFor } from './structures';
import './structures-overworld';
import './structures-dimensions';
export * from './gen-common';

const forest = new Map<number,[number,[TreeKind,number][]]>();
const mix=(name:BiomeName,chance:number,...trees:[TreeKind,number][])=>forest.set(BIOMES.indexOf(name),[chance,trees]);
mix('Plains',.04,['oak',1]);mix('Sunflower Plains',.025,['oak',1]);mix('Forest',.72,['oak',7],['birch',2],['fancy_oak',1]);mix('Flower Forest',.45,['oak',3],['birch',1]);
mix('Birch Forest',.65,['birch',1]);mix('Old Growth Birch Forest',.6,['tall_birch',1]);mix('Dark Forest',.85,['dark_oak',8],['huge_red_mushroom',1],['huge_brown_mushroom',1]);
for(const n of ['Taiga','Snowy Taiga','Grove'] as BiomeName[])mix(n,.65,['spruce',4],['pine',1]);
mix('Old Growth Spruce Taiga',.55,['mega_spruce',3],['spruce',1]);mix('Old Growth Pine Taiga',.55,['mega_pine',3],['spruce',1]);mix('Snowy Plains',.025,['spruce',1]);
mix('Jungle',.85,['jungle',5],['mega_jungle',2],['jungle_bush',3]);mix('Sparse Jungle',.25,['jungle',3],['jungle_bush',2]);mix('Bamboo Jungle',.45,['mega_jungle',1],['jungle_bush',2]);
for(const n of ['Savanna','Savanna Plateau','Windswept Savanna'] as BiomeName[])mix(n,.15,['acacia',4],['oak',1]);mix('Swamp',.3,['swamp_oak',1]);mix('Mangrove Swamp',.7,['mangrove',1]);
mix('Meadow',.03,['oak',1]);mix('Cherry Grove',.55,['cherry',1]);mix('Wooded Badlands',.3,['oak',1]);mix('Windswept Forest',.45,['oak',1],['spruce',2]);
mix('Mushroom Fields',.3,['huge_red_mushroom',1],['huge_brown_mushroom',1]);mix('Pale Garden',.85,['pale_oak',1]);mix('Crimson Forest',.6,['crimson_fungus',1]);mix('Warped Forest',.6,['warped_fungus',1]);

/** Climate classification is deliberately explicit so every implemented region has distinct terrain and features. */
export function surfaceBiome(temp:number,wet:number,cont:number,ero:number,pv:number,h:number,river:number):number{
 if(cont<-.13){if(temp<.24)return cont<-.37?BI.DEEP_FROZEN_OCEAN:BI.FROZEN_OCEAN;if(temp<.4)return cont<-.37?BI.DEEP_COLD_OCEAN:BI.COLD_OCEAN;if(temp>.76)return BI.WARM_OCEAN;if(temp>.62)return cont<-.37?BI.DEEP_LUKEWARM_OCEAN:BI.LUKEWARM_OCEAN;return cont<-.37?BI.DEEP_OCEAN:BI.OCEAN;}
 if(river>.65&&h<SEA+1)return temp<.25?BI.FROZEN_RIVER:BI.RIVER;
 if(cont<-.07&&pv>.52)return BI.MUSHROOM_FIELDS;
 if(h<=SEA+1&&cont<.04)return temp<.25?BI.SNOWY_BEACH:ero<-.2?BI.STONY_SHORE:BI.BEACH;
 if(h>96){if(temp<.31)return pv>.35?BI.JAGGED_PEAKS:BI.FROZEN_PEAKS;return temp>.59?BI.STONY_PEAKS:BI.SNOWY_SLOPES;}
 if(h>83&&temp<.36)return wet>.52?BI.GROVE:BI.SNOWY_SLOPES;
 if(ero<-.28&&h>75){if(temp>.69)return BI.WINDSWEPT_SAVANNA;return wet>.58?BI.WINDSWEPT_FOREST:pv>.1?BI.WINDSWEPT_GRAVELLY_HILLS:BI.WINDSWEPT_HILLS;}
 if(h>78&&temp>.34&&temp<.66)return pv>.1?BI.CHERRY_GROVE:BI.MEADOW;
 if(temp<.24)return wet>.53?BI.SNOWY_TAIGA:pv>.18?BI.ICE_SPIKES:BI.SNOWY_PLAINS;
 if(temp<.4)return wet>.66?(pv>.05?BI.OLD_GROWTH_SPRUCE_TAIGA:BI.OLD_GROWTH_PINE_TAIGA):BI.TAIGA;
 if(temp>.71){if(wet<.31)return pv>.18?BI.ERODED_BADLANDS:wet>.22?BI.WOODED_BADLANDS:BI.BADLANDS;if(wet<.53)return BI.DESERT;return h>76?BI.SAVANNA_PLATEAU:BI.SAVANNA;}
 if(wet>.77&&h<68)return temp>.56?BI.MANGROVE_SWAMP:BI.SWAMP;
 if(temp>.59&&wet>.64)return wet>.84?BI.BAMBOO_JUNGLE:pv<-.16?BI.SPARSE_JUNGLE:BI.JUNGLE;
 if(wet>.7)return pv>.2?BI.PALE_GARDEN:BI.DARK_FOREST;
 if(wet>.57)return pv>.2?BI.FLOWER_FOREST:BI.FOREST;
 if(wet>.46)return pv>.1?BI.OLD_GROWTH_BIRCH_FOREST:BI.BIRCH_FOREST;
 return pv>.18?BI.SUNFLOWER_PLAINS:BI.PLAINS;
}
export class Generator {
 private n:Noise;private m:Noise;private cave:Noise;private cols=new Map<string,Column>();private legacy:Legacy|null;
 constructor(public readonly seed:number,public readonly dim:Dim='overworld',public readonly version=2){this.n=new Noise(seed);this.m=new Noise(seed^0x5bd1e995);this.cave=new Noise(seed^0x27d4eb2f);this.legacy=version===1&&dim==='overworld'?new Legacy(seed):null;}
 column(x:number,z:number):Column{
  x=Math.floor(x);z=Math.floor(z);const key=`${x},${z}`,cached=this.cols.get(key);if(cached)return cached;
  if(this.legacy){const c=this.legacy.column(x,z);return {...c,biome:BIOMES.indexOf(LEGACY_BIOMES[c.biome] === 'Mountains' ? 'Windswept Hills' : LEGACY_BIOMES[c.biome] as BiomeName),cont:0,ero:0,pv:0,river:0,cave:0};}
  const n=this.n,m=this.m,temp=clamp(.5+n.fbm2(x*.0012+4000,z*.0012-2500,3)*1.4,0,1),wet=clamp(.5+m.fbm2(x*.0015-7000,z*.0015+1200,3)*1.4,0,1);
  const cont=n.fbm2(x*.0019,z*.0019,4)*1.6+.08,ero=m.fbm2(x*.0031+500,z*.0031-300,3)*1.4,pv=n.n2(x*.007+700,z*.007-300),cave=m.n2(x*.006-900,z*.006+600);
  let h=0,biome=0,river=0;
  if(this.dim==='nether'){
   h=Math.floor(36+n.fbm2(x*.012,z*.012,3)*26+m.n2(x*.006,z*.006)*8);const a=n.n2(x*.006+77,z*.006-55),b=m.n2(x*.006-20,z*.006+20);
   biome=a>.22?BI.CRIMSON_FOREST:a<-.22?BI.WARPED_FOREST:b>.2?BI.BASALT_DELTAS:b<-.2?BI.SOUL_SAND_VALLEY:BI.NETHER_WASTES;
  }else if(this.dim==='end'){
   const d=Math.hypot(x,z);
   if(d<112){h=Math.floor(58+Math.max(-22,1-d/90)*10+n.n2(x*.04,z*.04)*3);if(d>96)h-=Math.floor((d-96)*1.8);biome=BI.THE_END;}
   else{let best=-1;const gx=Math.floor(x/128),gz=Math.floor(z/128);for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){const ix=gx+dx,iz=gz+dz;if(Math.hypot(ix*128,iz*128)<980||hash01(ix,1,iz,this.seed)>.72)continue;const px=ix*128+hash01(ix,2,iz,this.seed)*80,pz=iz*128+hash01(ix,3,iz,this.seed)*80,r=36+hash01(ix,4,iz,this.seed)*52;best=Math.max(best,1-Math.hypot(x-px,z-pz)/r);}
    h=best>0?Math.floor(44+best*30+n.n2(x*.05,z*.05)*3):0;biome=d<1000||h<48?BI.SMALL_END_ISLANDS:h>64?BI.END_HIGHLANDS:h>54?BI.END_MIDLANDS:BI.END_BARRENS;
   }
  }else{
   const mountain=smooth(.06,.38,cont)*smooth(.12,-.34,ero);h=cont<-.13?lerp(59,32,smooth(-.13,-.6,cont)):65+Math.max(0,cont)*12;
   h+=mountain*(18+Math.max(0,pv)*30)+n.fbm2(x*.012,z*.012,3)*(4+mountain*7);
   const rv=Math.abs(n.n2(x*.0042+77,z*.0042-33)+m.n2(x*.012,z*.012)*.12);river=cont>-.13?smooth(.048,.008,rv)*(1-mountain):0;h=lerp(h,58,river);
   if(wet>.77&&temp>.4&&temp<.71&&mountain<.15&&cont>-.05)h=lerp(h,62+n.n2(x*.055,z*.055)*2,.9);
   h=clamp(Math.floor(h),8,112);biome=surfaceBiome(temp,wet,cont,ero,pv,h,river);
  }
  const c={h,biome,temp,wet,cont,ero,pv,river,cave};if(this.cols.size>50000)this.cols.clear();this.cols.set(key,c);return c;
 }
 structuresAt(cx:number,cz:number){return instancesFor(this,cx,cz);}
 biomeName(x:number,z:number):BiomeName{return BIOMES[this.column(x,z).biome];}
 biomeAt(x:number,y:number,z:number):number{const c=this.column(x,z);if(this.dim!=='overworld'||this.legacy||y>c.h-7)return c.biome;return y<22&&c.ero<-.08?BI.DEEP_DARK:c.cave>.16?BI.LUSH_CAVES:c.cave<-.16?BI.DRIPSTONE_CAVES:c.biome;}
 findSpawn():[number,number]{if(this.dim==='end')return [100,0];if(this.dim==='nether')return [0,0];if(this.legacy)return this.legacy.findSpawn();for(let ring=0;ring<80;ring++)for(let i=0;i<Math.max(1,ring*8);i++){const a=i/Math.max(1,ring*8)*Math.PI*2,x=Math.round(Math.cos(a)*ring*12),z=Math.round(Math.sin(a)*ring*12),c=this.column(x,z);if(c.h>SEA+1&&c.h<90&&!OCEANS.has(c.biome)&&c.biome!==BI.MANGROVE_SWAMP&&c.biome!==BI.SWAMP)return [x,z];}return [0,0];}
 private surface(c:Column,y:number,x:number,z:number):number{
  const d=c.h-y,b=c.biome;if(d>7)return y<24?B.deepslate:B.stone;
  if([BI.BADLANDS,BI.ERODED_BADLANDS,BI.WOODED_BADLANDS].includes(b)){if(d===0&&b!==BI.WOODED_BADLANDS)return B.red_sand;const bands=[B.terracotta,B.red_terracotta,B.orange_terracotta,B.yellow_terracotta,B.white_terracotta];return bands[Math.floor(y/3)%bands.length];}
  if(b===BI.DESERT||b===BI.BEACH||b===BI.SNOWY_BEACH)return d<4?B.sand:B.sandstone;
  if(b===BI.STONY_SHORE||b===BI.STONY_PEAKS||b===BI.WINDSWEPT_HILLS)return B.stone;
  if(b===BI.WINDSWEPT_GRAVELLY_HILLS)return d<3?B.gravel:B.stone;
  if(COLD.has(b)&&c.h>94)return d<3?(b===BI.FROZEN_PEAKS?B.packed_ice:B.snow_block):B.stone;
  if(c.h<SEA){if(b===BI.SWAMP||b===BI.MANGROVE_SWAMP)return d<3?B.clay:B.stone;return d<3?(c.temp<.4||SEA-c.h>12?B.gravel:B.sand):B.stone;}
  if(d===0){if(b===BI.MUSHROOM_FIELDS)return B.mycelium;if(b===BI.MANGROVE_SWAMP)return B.mud;if([BI.OLD_GROWTH_PINE_TAIGA,BI.OLD_GROWTH_SPRUCE_TAIGA].includes(b))return B.podzol;return B.grass;}
  void x;void z;return d<4?B.dirt:B.stone;
 }
 generate(cx:number,cz:number):ChunkData{
  if(this.legacy){const d=this.legacy.generate(cx,cz);for(let i=0;i<256;i++)d.biome[i]=BIOMES.indexOf(LEGACY_BIOMES[d.biome[i]] === 'Mountains' ? 'Windswept Hills' : LEGACY_BIOMES[d.biome[i]] as BiomeName);return d;}
  const blocks=new Uint16Array(VOL),biome=new Uint8Array(256),tint=new Uint8Array(256*9),d:ChunkData={blocks,biome,tint},ox=cx*16,oz=cz*16;
  const put=(x:number,y:number,z:number,v:number)=>{if(x>=ox&&x<ox+16&&z>=oz&&z<oz+16&&y>0&&y<H)blocks[(y<<8)|((z-oz)<<4)|(x-ox)]=v;};
  for(let z=0;z<16;z++)for(let x=0;x<16;x++){
   const wx=ox+x,wz=oz+z,c=this.column(wx,wz),ci=z*16+x;biome[ci]=c.biome;tint.set(BIOME_COLORS[c.biome].flatMap(rgb),ci*9);
   for(let y=0;y<H;y++){
    let id=0;
    if(this.dim==='overworld'){
     if(y===0||y<4&&hash01(wx,y,wz,this.seed)<1-y*.25)id=B.bedrock;
     else if(y>c.h)id=y<=SEA?(y===SEA&&COLD.has(c.biome)?B.ice:B.water):0;
     else{id=this.surface(c,y,wx,wz);if(y>4&&y<c.h-4){const a=this.cave.n3(wx*.026,y*.04,wz*.026),b=this.cave.n3(wx*.026+100,y*.04+50,wz*.026-70);if(a*a+b*b<.007||y<48&&this.n.n3(wx*.04,y*.055,wz*.04)>.5)id=y<10?B.lava:0;}}
    }else if(this.dim==='nether'){
     if(y===0||y>=H-2||y<4&&hash01(wx,y,wz,this.seed)<.6)id=B.bedrock;
     else if(y<=31&&y>c.h)id=B.lava;
     else if(y>=H-7||y<=c.h||(y>c.h+10&&this.cave.n3(wx*.026,y*.035,wz*.026)>.28))id=B.netherrack;
     else if(y<=31)id=B.lava;
     if(id===B.netherrack&&y===c.h){id=c.biome===BI.SOUL_SAND_VALLEY?(hash01(wx,y,wz,this.seed)>.5?B.soul_sand:B.soul_soil):c.biome===BI.CRIMSON_FOREST?B.crimson_nylium:c.biome===BI.WARPED_FOREST?B.warped_nylium:c.biome===BI.BASALT_DELTAS?B.basalt:B.netherrack;}
    }else if(c.h>0&&y<=c.h&&y>c.h-(Math.hypot(wx,wz)<112?25:14)-this.n.n2(wx*.04,wz*.04)*5)id=B.end_stone;
    blocks[(y<<8)|ci]=mk(id);
   }
  }
  this.ores(cx,cz,blocks);
  // Deterministic features are evaluated through an overlay, including across chunk borders.
  const overlay=new Map<string,number>();
  const w:Blocks={get:(x,y,z)=>{if(y<0||y>=H)return mk(B.bedrock);const key=`${x},${y},${z}`,v=overlay.get(key);if(v!==undefined)return v;if(x>=ox&&x<ox+16&&z>=oz&&z<oz+16)return blocks[(y<<8)|((z-oz)<<4)|(x-ox)];const c=this.column(x,z);return y>c.h?(this.dim==='overworld'&&y<=SEA?mk(B.water):0):mk(this.dim==='end'?B.end_stone:this.dim==='nether'?B.netherrack:this.surface(c,y,x,z));},set:(x,y,z,v)=>{overlay.set(`${x},${y},${z}`,v);put(x,y,z,v);}};
  for(let gz=Math.floor((oz-9)/5);gz<=Math.floor((oz+24)/5);gz++)for(let gx=Math.floor((ox-9)/5);gx<=Math.floor((ox+24)/5);gx++){
   const r=rng(hashI(gx,21,gz,this.seed)),x=gx*5+Math.floor(r()*5),z=gz*5+Math.floor(r()*5),c=this.column(x,z),spec=forest.get(c.biome);
   if(!spec||r()>spec[0]||this.dim==='overworld'&&c.h<=SEA||this.dim==='nether'&&c.h<=31||c.h>94)continue;
   tree(w,treeFor(spec[1],r),x,c.h+1,z,r);
  }
  for(let z=0;z<16;z++)for(let x=0;x<16;x++)this.decorate(w,ox+x,oz+z);
  applyStructures(this,cx,cz,d);
  // Overlapping structures can replace cells; discard markers for removed containers/spawners.
  const retain=(entries:number[]|undefined,id:number)=>entries?.filter((_,i)=>blocks[entries[i-(i%2)]]>>4===id);
  d.loot=retain(d.loot,B.chest);d.spawners=retain(d.spawners,B.spawner);
  d.marks=d.marks?.filter((_,i)=>!defs[blocks[d.marks![i-(i%2)]]>>4].solid);
  return d;
 }
 private ores(cx:number,cz:number,blocks:Uint16Array){
  const veins=this.dim==='nether'?[[B.nether_quartz_ore,16,12,10,115],[B.nether_gold_ore,10,8,10,110],[B.ancient_debris,2,3,8,24],[B.blackstone,8,20,4,90]]:this.dim==='overworld'?[[B.coal_ore,18,13,8,126],[B.iron_ore,16,8,6,70],[B.gold_ore,3,8,6,33],[B.redstone_ore,6,7,6,20],[B.diamond_ore,3,6,6,18],[B.lapis_ore,2,6,6,32],[B.copper_ore,8,10,15,75],[B.emerald_ore,1,3,40,100],[B.granite,4,25,8,90],[B.diorite,4,25,8,90],[B.andesite,4,25,8,90],[B.tuff,3,25,5,25]]:[];
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){const r=rng(hashI(cx+dx,77,cz+dz,this.seed));for(const [id,tries,size,y0,y1]of veins)for(let t=0;t<tries;t++){let x=dx*16+r()*16,y=y0+r()*(y1-y0),z=dz*16+r()*16;for(let i=0;i<size;i++){const bx=Math.floor(x),by=Math.floor(y),bz=Math.floor(z);if(bx>=0&&bx<16&&bz>=0&&bz<16&&by>0&&by<H){const index=(by<<8)|(bz<<4)|bx,old=blocks[index]>>4;if(old===B.stone||old===B.deepslate||old===B.netherrack){const key=defs[id].key;blocks[index]=mk(old===B.deepslate&&B[`deepslate_${key}`]!==undefined?B[`deepslate_${key}`]:id);}}x+=(r()-.5)*2.2;y+=(r()-.5)*1.8;z+=(r()-.5)*2.2;}}}
 }
 private decorate(w:Blocks,x:number,z:number){
  const c=this.column(x,z),b=c.biome,y=c.h+1,r=rng(hashI(x,99,z,this.seed)),n=r(),empty=w.get(x,y,z)===0;
  const set=(id:number,yy=y,meta=0)=>w.set(x,yy,z,mk(id,meta));
  if(this.dim==='end'){if(c.h>0&&Math.hypot(x,z)>1000&&empty&&n<.02)tree(w,'chorus',x,y,z,r);return;}
  if(this.dim==='nether'){
   if(empty&&c.h>31){if(b===BI.BASALT_DELTAS&&n<.08)for(let dy=0;dy<2+Math.floor(r()*7);dy++)set(B.basalt,y+dy);else if(n<.04)set(b===BI.SOUL_SAND_VALLEY?B.soul_fire:B.fire);else if(n<.18&&b===BI.CRIMSON_FOREST)set(r()<.2?B.crimson_fungus:B.crimson_roots);else if(n<.18&&b===BI.WARPED_FOREST)set(r()<.2?B.warped_fungus:B.warped_roots);}
   if(n<.045)for(let yy=H-8;yy>c.h+4;yy--)if(w.get(x,yy,z)===0&&w.get(x,yy+1,z)>>4===B.netherrack){for(let k=0;k<2+Math.floor(r()*3);k++)set(B.glowstone,yy-k);break;}return;
  }
  if(c.h<SEA){if(COLD.has(b)&&n<.04)for(let k=SEA;k<SEA+2+Math.floor(r()*7);k++)set(B.packed_ice,k);
   else if(w.get(x,y,z)>>4===B.water&&n<.18){set(b===BI.WARM_OCEAN&&n<.05?B.tube_coral_block:B.seagrass,y);if(n<.06&&!COLD.has(b))for(let yy=y;yy<Math.min(SEA,y+2+Math.floor(r()*10));yy++)set(B.kelp,yy);}
  }else if(empty){const ground=w.get(x,y-1,z)>>4;
   if(b===BI.DESERT||b===BI.BADLANDS||b===BI.ERODED_BADLANDS){if(n<.014)for(let dy=0;dy<2+Math.floor(r()*2);dy++)set(B.cactus,y+dy);else if(n<.06)set(B.dead_bush);}
   else if(COLD.has(b)){if(b===BI.ICE_SPIKES&&n<.02)for(let dy=0;dy<4+Math.floor(r()*12);dy++)set(B.packed_ice,y+dy);else if(ground!==B.ice)set(B.snow);}
   else if(ground===B.grass||ground===B.podzol||ground===B.mud){
    if(b===BI.BAMBOO_JUNGLE&&n<.25)for(let dy=0;dy<4+Math.floor(r()*10);dy++)set(B.bamboo,y+dy);
    else if(b===BI.MUSHROOM_FIELDS&&n<.15)set(r()<.5?B.red_mushroom:B.brown_mushroom);
    else if(b===BI.CHERRY_GROVE&&n<.25)set(B.pink_petals);
    else if(b===BI.SUNFLOWER_PLAINS&&n<.12){set(B.sunflower);set(B.sunflower,y+1,8);}
    else if(n<(b===BI.FLOWER_FOREST?.3:.035)){const flowers=[B.poppy,B.dandelion,B.cornflower,B.oxeye_daisy,B.allium,B.tulip];set(flowers[Math.floor(r()*flowers.length)]);}
    else if(n<.34)set(b===BI.TAIGA||b===BI.OLD_GROWTH_PINE_TAIGA?B.fern:B.tall_grass);
   }
   if((b===BI.SWAMP||b===BI.MANGROVE_SWAMP)&&c.h===SEA&&n<.1)set(B.lily_pad,SEA+1);
   if(c.h===SEA+1&&n>.93)for(let dy=0;dy<3;dy++)set(B.sugar_cane,y+dy);
  }
  for(let yy=6;yy<c.h-5;yy++)if(w.get(x,yy,z)===0){const cb=this.biomeAt(x,yy,z);if(w.get(x,yy-1,z)!==0){if(cb===BI.LUSH_CAVES){set(B.moss_block,yy-1);if(r()<.05)set(B.azalea,yy);}else if(cb===BI.DRIPSTONE_CAVES&&r()<.12){set(B.dripstone_block,yy-1);set(B.pointed_dripstone,yy);}else if(cb===BI.DEEP_DARK){set(B.sculk,yy-1);if(r()<.01)set(B.sculk_catalyst,yy);}}
   if(w.get(x,yy+1,z)!==0&&cb===BI.LUSH_CAVES&&r()<.08)for(let k=0;k<3&&w.get(x,yy-k,z)===0;k++)set(B.cave_vines,yy-k);
  }
 }
}
