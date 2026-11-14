/** Original modular architecture with biome placement, connected rooms, loot, traps and inhabitants. */
import { B,mk } from './blocks';
import { BI,OCEANS,SEA,type Gen } from './gen-common';
import { register,ri,type SCtx,type Piece,type StructDef } from './structures';
import { hash01 } from './noise';
const v=(key:string,meta=0)=>mk(B[key],meta);
const piece=(b:Piece['b'],build:Piece['build']):Piece=>({b,build});
const weathered=(c:SCtx)=>()=>v(c.rng()<.25?'mossy_stone_bricks':c.rng()<.2?'cracked_stone_bricks':'stone_bricks');
function room(c:SCtx,x:number,y:number,z:number,w:number,h:number,d:number,wall:number,floor:number){c.fill(x,y,z,x+w-1,y+h-1,z+d-1,0);c.shell(x,y,z,x+w-1,y+h-1,z+d-1,wall);c.fill(x,y,z,x+w-1,y,z+d-1,floor);}
/** One workstation per house, so the villager inside takes that profession. */
const JOBS=['composter','barrel','loom','fletching_table','lectern','cartography_table','brewing_stand','smoker','cauldron','stonecutter','blast_furnace','grindstone','smithing_table'].filter(k=>B[k]!==undefined);
function house(c:SCtx,x:number,y:number,z:number,wood='oak',table='village_house',job=false){
 const plank=v(`${wood}_planks`),log=v(`${wood}_log`);room(c,x,y,z,7,6,8,plank,v('cobblestone'));
 for(const xx of [x,x+6])for(const zz of [z,z+7]){c.fill(xx,y,zz,xx,y+4,zz,log);c.pillar(xx,y,zz,v('cobblestone'));}
 for(const xx of [x,x+6])c.fill(xx,y+2,z+3,xx,y+3,z+4,v('glass_pane'));
 c.fill(x+3,y+1,z+7,x+3,y+2,z+7,0);c.set(x+3,y+1,z+7,v(`${wood}_door`,2));c.set(x+3,y+2,z+7,v(`${wood}_door`,10));
 for(let k=0;k<4;k++)c.fill(x-1+k,y+5+k,z-1,x+7-k,y+5+k,z+8,plank);
 c.set(x+1,y+1,z+2,v('bed'));c.set(x+1,y+1,z+3,v('bed',4));c.set(x+5,y+1,z+1,v(job?['blast_furnace','grindstone','smithing_table'][Math.floor(c.rng()*3)]:JOBS[Math.floor(c.rng()*JOBS.length)]));c.set(x+1,y+1,z+5,v(job?'furnace':'crafting_table'));c.chest(x+4,y+1,z+1,0,table);c.set(x+3,y+3,z+6,v('torch'));c.mob(x+3,y+1,z+4,'villager');
}
const land=(g:Gen,x:number,z:number)=>{const c=g.column(x,z);return c.h>SEA+1&&c.h<92?c.h:null;};
register({id:'village',dim:'overworld',region:24,sep:8,chance:.75,radius:40,fit:(g,x,z)=>{const c=g.column(x,z);return [BI.PLAINS,BI.SUNFLOWER_PLAINS,BI.DESERT,BI.SAVANNA,BI.TAIGA,BI.SNOWY_PLAINS].includes(c.biome)&&c.h>SEA+1?c.h:null;},build:(g,x,_y,z)=>[piece([-24,-8,-24,24,14,24],c=>{
 const b=g.column(x,z).biome,wood=b===BI.SAVANNA?'acacia':b===BI.TAIGA||b===BI.SNOWY_PLAINS?'spruce':'oak',table=b===BI.DESERT?'village_desert':b===BI.SAVANNA?'village_savanna':b===BI.TAIGA?'village_taiga':b===BI.SNOWY_PLAINS?'village_snowy':'village_house';
 c.fill(-3,-1,-24,3,0,24,v('dirt'));c.fill(-24,-1,-3,24,0,3,v('dirt_path'));c.fill(-3,0,-24,3,0,24,v('dirt_path'));
 c.fill(-2,0,-2,2,0,2,v('cobblestone'));c.fill(-1,0,-1,1,0,1,v('water'));for(const xx of [-2,2])for(const zz of [-2,2])c.fill(xx,1,zz,xx,4,zz,v(`${wood}_fence`));c.fill(-3,5,-3,3,5,3,v(`${wood}_slab`));c.set(0,6,0,v('bell'));
 house(c,-15,0,-16,wood,table);house(c,8,0,-16,wood,'village_blacksmith',true);house(c,-15,0,8,wood,table);house(c,8,0,8,wood,table);
 for(let xx=-5;xx<=5;xx++)for(let zz=10;zz<=19;zz++){c.set(xx,0,zz,v(xx===0?'water':'farmland',7));if(xx!==0)c.set(xx,1,zz,v('wheat',7));}
 c.mob(5,1,0,'villager');c.mob(-5,1,4,'villager');if(c.rng()<.7)c.mob(4,1,5,'cat');if(b===BI.DESERT)c.mob(-6,1,-6,'camel');
})]});
register({id:'witch_hut',dim:'overworld',region:16,sep:6,chance:.8,radius:12,fit:(g,x,z)=>[BI.SWAMP,BI.MANGROVE_SWAMP].includes(g.column(x,z).biome)?Math.max(SEA+2,g.column(x,z).h+1):null,build:()=>[piece([-5,-10,-5,5,8,5],c=>{
 room(c,-3,0,-4,7,5,9,v('spruce_planks'),v('spruce_planks'));for(const xx of [-3,3])for(const zz of [-4,4]){c.fill(xx,-7,zz,xx,3,zz,v('oak_log'));c.pillar(xx,-7,zz,v('oak_log'),20);}c.fill(-4,5,-5,4,5,5,v('spruce_slab'));c.fill(-3,6,-4,3,6,4,v('spruce_slab'));c.fill(-1,1,4,1,2,4,0);c.set(2,1,-2,v('cauldron'));c.set(-2,1,-2,v('crafting_table'));c.set(2,1,0,v('brewing_stand'));c.chest(-2,1,1,0,'village_house');c.mob(0,1,0,'witch');
})]});
register({id:'desert_pyramid',dim:'overworld',region:20,sep:8,chance:.85,radius:20,fit:(g,x,z)=>g.column(x,z).biome===BI.DESERT?land(g,x,z):null,build:()=>[piece([-13,-14,-13,13,16,13],c=>{
 c.fill(-12,-1,-12,12,0,12,v('sandstone'));for(let y=1;y<12;y++)c.shell(-12+y,y,-12+y,12-y,y,12-y,v('sandstone'));
 room(c,-7,0,-7,15,6,15,v('sandstone'),v('smooth_sandstone'));c.fill(-2,1,7,2,3,12,0);
 for(const xx of [-9,9]){room(c,xx-2,0,7,5,11,5,v('cut_sandstone'),v('sandstone'));c.fill(xx-1,3,11,xx+1,7,11,v('orange_terracotta'));}
 for(let xx=-2;xx<=2;xx++)for(let zz=-2;zz<=2;zz++)c.set(xx,0,zz,v(Math.abs(xx)+Math.abs(zz)<3?'orange_terracotta':'sandstone'));c.set(0,0,0,v('blue_terracotta'));
 c.fill(-1,-11,-1,1,-1,1,0);room(c,-3,-13,-3,7,4,7,v('sandstone'),v('sandstone'));c.fill(-1,-14,-1,1,-14,1,v('tnt'));c.set(0,-12,0,v('stone_pressure_plate'));
 c.chest(-2,-12,0,3,'desert_pyramid');c.chest(2,-12,0,1,'desert_pyramid');c.chest(0,-12,-2,0,'desert_pyramid');c.chest(0,-12,2,2,'desert_pyramid');
})]});
register({id:'jungle_temple',dim:'overworld',region:18,sep:7,chance:.85,radius:16,fit:(g,x,z)=>[BI.JUNGLE,BI.BAMBOO_JUNGLE,BI.SPARSE_JUNGLE].includes(g.column(x,z).biome)?land(g,x,z):null,build:()=>[piece([-8,-6,-10,8,12,10],c=>{
 const stone=()=>v(c.rng()<.55?'mossy_cobblestone':'cobblestone');c.fill(-7,-1,-9,7,0,9,stone);for(let y=1;y<10;y++)c.shell(-7+Math.floor(y/4),y,-9+Math.floor(y/4),7-Math.floor(y/4),y,9-Math.floor(y/4),stone);
 c.fill(-5,1,-7,5,4,7,0);c.fill(-3,5,-5,3,8,5,0);c.fill(-1,1,7,1,3,9,0);
 for(let k=0;k<5;k++)c.fill(-1,k+1,5-k,1,k+1,6-k,v('cobblestone_stairs',2));
 room(c,-5,-5,-7,11,5,15,v('mossy_cobblestone'),v('cobblestone'));c.fill(-1,-4,5,1,0,7,0);for(let k=0;k<5;k++)c.set(0,-4+k,6,v('cobblestone_stairs',2));
 c.chest(-3,-4,-5,0,'jungle_temple');c.chest(4,-4,3,1,'jungle_temple');c.set(0,-4,-1,v('stone_pressure_plate'));c.set(4,-3,-1,v('dispenser',1));c.set(-3,3,7,v('vine',1));
})]});
register({id:'woodland_mansion',dim:'overworld',region:48,sep:16,chance:.8,radius:42,fit:(g,x,z)=>[BI.DARK_FOREST,BI.PALE_GARDEN].includes(g.column(x,z).biome)?land(g,x,z):null,build:()=>[piece([-20,-12,-24,20,25,24],c=>{
 c.fill(-19,-2,-23,19,0,23,v('cobblestone'));room(c,-19,0,-23,39,22,47,v('dark_oak_planks'),v('birch_planks'));
 for(const xx of [-19,19])for(let zz=-23;zz<=23;zz+=6){c.fill(xx,0,zz,xx,21,zz,v('dark_oak_log'));c.pillar(xx,0,zz,v('cobblestone'),16);for(let f=0;f<3;f++)c.fill(xx,f*7+2,zz+2,xx,f*7+4,Math.min(zz+4,22),v('glass_pane'));}
 for(let f=0;f<3;f++){const y=f*7;c.fill(-18,y,-22,18,y,22,v('birch_planks'));c.fill(-2,y+1,-22,2,y+1,22,v('red_carpet'));for(const side of [-1,1])for(let r=0;r<4;r++){const xx=side<0?-18:3,zz=-22+r*11;room(c,xx,y,zz,16,7,11,v('dark_oak_planks'),v('birch_planks'));c.fill(side<0?-3:3,y+1,zz+3,side<0?-3:3,y+3,zz+5,0);if(r%2===0){c.fill(xx+2,y+1,zz+1,xx+12,y+3,zz+1,v('bookshelf'));c.chest(xx+3,y+1,zz+3,0,'woodland_mansion');}else{c.set(xx+6,y+1,zz+4,v('crafting_table'));c.set(xx+8,y+1,zz+4,v('white_carpet'));}c.mob(xx+7,y+1,zz+6,f===2?'evoker':'vindicator');}}
 for(let f=0;f<2;f++)for(let k=0;k<7;k++)c.fill(-2,f*7+k+1,12-k,2,f*7+k+1,12-k,v('dark_oak_stairs',2));
 c.fill(-2,1,23,2,4,23,0);c.fill(-20,22,-24,20,22,24,v('dark_oak_slab'));c.fill(-18,23,-22,18,23,22,v('dark_oak_planks'));c.fill(-16,24,-20,16,24,20,v('dark_oak_slab'));
})]});
register({id:'dungeon',dim:'overworld',region:5,sep:1,chance:.8,radius:8,fit:(_g,_x,_z,r)=>ri(r,12,42),build:()=>[piece([-4,0,-4,4,5,4],c=>{
 room(c,-4,0,-4,9,6,9,v('cobblestone'),v('mossy_cobblestone'));c.fill(-4,1,-1,-4,2,1,0);c.spawner(0,1,0,['zombie','skeleton','spider'][ri(c.rng,0,2)] as 'zombie');c.chest(-3,1,-3,0,'dungeon');c.chest(3,1,3,2,'dungeon');
})]});
register({id:'mineshaft',dim:'overworld',region:12,sep:4,chance:.85,radius:40,fit:(_g,_x,_z,r)=>ri(r,14,38),build:()=>[piece([-34,-1,-34,34,7,34],c=>{
 for(let lane=-1;lane<=1;lane++){
  const q=lane*16;c.fill(-32,0,q-2,32,4,q+2,0);c.fill(q-2,0,-32,q+2,4,32,0);c.fill(-32,-1,q-2,32,-1,q+2,v('oak_planks'));c.fill(q-2,-1,-32,q+2,-1,32,v('oak_planks'));
  for(let k=-30;k<=30;k++){c.set(k,0,q,v('rail',1));c.set(q,0,k,v('rail'));if(k%5===0){for(const s of [-2,2]){c.fill(k,0,q+s,k,2,q+s,v('oak_fence'));c.fill(q+s,0,k,q+s,2,k,v('oak_fence'));}c.fill(k,3,q-2,k,3,q+2,v('oak_planks'));c.fill(q-2,3,k,q+2,3,k,v('oak_planks'));c.set(k,2,q+1,v('torch'));}if(c.rng()<.08)c.set(k,2,q-1,v('cobweb'));}
 }
 c.chest(-9,0,17,0,'mineshaft');c.chest(19,0,-15,2,'mineshaft');c.spawner(0,0,-18,'cave_spider');c.fill(-1,1,-22,1,2,-20,v('cobweb'));
})]});
export function strongholds(seed:number):[number,number][]{const start=hash01(seed,8,0,271)*Math.PI*2;return Array.from({length:3},(_,i)=>{const a=start+i*Math.PI*2/3,d=1280+hash01(seed,i,1,901)*512;return [Math.round(Math.cos(a)*d/16)*16+8,Math.round(Math.sin(a)*d/16)*16+8];});}
register({id:'stronghold',dim:'overworld',region:1,sep:0,chance:1,radius:48,fixed:strongholds,fit:()=>28,build:()=>[piece([-34,-1,-34,34,15,34],c=>{
 const brick=weathered(c);room(c,-8,0,-10,17,8,21,v('stone_bricks'),v('stone_bricks'));c.fill(-7,1,-9,7,6,9,0);c.fill(-4,0,-4,4,0,4,v('lava'));c.fill(-3,0,-3,3,0,3,v('stone_bricks'));
 for(let k=-1;k<=1;k++){c.set(-2,1,k,v('end_portal_frame',3|(c.rng()<.1?4:0)));c.set(2,1,k,v('end_portal_frame',1|(c.rng()<.1?4:0)));c.set(k,1,-2,v('end_portal_frame',c.rng()<.1?4:0));c.set(k,1,2,v('end_portal_frame',2|(c.rng()<.1?4:0)));}
 c.spawner(0,1,6,'silverfish');c.fill(-1,1,10,1,3,28,0);c.shell(-2,0,10,2,5,28,brick);
 for(const side of [-1,1]){room(c,side<0?-30:13,0,15,18,12,15,v('stone_bricks'),v('oak_planks'));c.fill(side<0?-12:2,1,20,side<0?-2:12,3,22,0);for(let k=0;k<4;k++)c.fill(side<0?-28:15,1,17+k*3,side<0?-16:27,3,17+k*3,v('bookshelf'));c.chest(side<0?-27:26,1,27,2,'stronghold_library');c.mob(side<0?-25:25,1,24,'enderman');}
 c.chest(5,1,8,2,'stronghold_corridor');c.fill(-7,2,-10,7,4,-10,v('iron_bars'));c.fill(-1,1,-10,1,3,-10,0);
 for(let k=0;k<18;k++)c.set(0,1+k,27,v('ladder',2));
})]});
register({id:'pillager_outpost',dim:'overworld',region:26,sep:9,chance:.65,radius:16,fit:(g,x,z)=>[BI.PLAINS,BI.DESERT,BI.SAVANNA,BI.TAIGA].includes(g.column(x,z).biome)?land(g,x,z):null,build:()=>[piece([-7,-6,-7,7,22,7],c=>{
 room(c,-4,0,-4,9,17,9,v('dark_oak_planks'),v('cobblestone'));for(const xx of [-4,4])for(const zz of [-4,4])c.fill(xx,0,zz,xx,18,zz,v('dark_oak_log'));
 for(let y=1;y<15;y++)c.set(-2,y,(y%6)-3,v('ladder',3));for(const y of [6,12,17])c.fill(-5,y,-5,5,y,5,v('dark_oak_planks'));c.fill(-1,1,4,1,3,4,0);c.fill(-5,18,-5,5,18,5,v('dark_oak_slab'));c.chest(2,18,2,2,'pillager_outpost');c.mob(0,1,0,'pillager');c.mob(2,13,2,'pillager');
})]});
register({id:'igloo',dim:'overworld',region:18,sep:7,chance:.75,radius:10,fit:(g,x,z)=>[BI.SNOWY_PLAINS,BI.SNOWY_TAIGA].includes(g.column(x,z).biome)?land(g,x,z):null,build:()=>[piece([-5,-24,-5,5,7,7],c=>{
 for(let y=0;y<=5;y++){const r=y<3?4:y===3?3:2;c.fill(-r,y,-r,r,y,r,v('snow_block'));if(y<4)c.fill(-r+1,y,-r+1,r-1,y,r-1,0);}c.fill(-1,0,3,1,2,6,0);c.set(-2,0,-2,v('bed'));c.set(-2,0,-1,v('bed',4));c.set(2,0,-2,v('furnace'));c.set(1,0,-2,v('crafting_table'));c.fill(0,-21,0,0,-1,0,0);for(let y=-21;y<0;y++)c.set(0,y,0,v('ladder'));room(c,-3,-23,-3,7,5,7,v('stone_bricks'),v('stone_bricks'));c.chest(-2,-22,-2,0,'igloo');c.set(2,-22,-2,v('brewing_stand'));c.mob(1,-22,1,'villager');
})]});
register({id:'ruined_portal',dim:'overworld',region:15,sep:5,chance:.7,radius:10,fit:land,build:()=>[piece([-6,-3,-6,6,9,6],c=>{
 c.fill(-5,-1,-4,5,0,4,v('netherrack'));for(let x=-2;x<=1;x++)for(let y=1;y<=5;y++)if(x===-2||x===1||y===1||y===5){if(c.rng()<.8)c.set(x,y,0,v(c.rng()<.1?'crying_obsidian':'obsidian'));}c.set(-3,1,1,v('gold_block'));c.chest(3,1,2,2,'ruined_portal');c.set(-4,1,-2,v('magma_block'));
})]});
register({id:'shipwreck',dim:'overworld',region:16,sep:6,chance:.8,radius:20,fit:(g,x,z)=>OCEANS.has(g.column(x,z).biome)?g.column(x,z).h+1:null,build:()=>[piece([-5,0,-14,5,13,14],c=>{
 for(let y=0;y<6;y++){const width=y<2?2:4;c.fill(-width,y,-12,width,y,12,v('spruce_planks'));if(y>0&&y<5)c.fill(-width+1,y,-11,width-1,y,11,0);}c.fill(-3,3,-11,3,3,11,v('spruce_planks'));c.fill(-3,6,-10,3,6,-3,v('oak_planks'));c.fill(-3,4,-10,3,5,-3,v('oak_planks'));c.fill(-2,4,-9,2,5,-4,0);c.fill(0,6,1,0,12,1,v('spruce_log'));c.fill(-4,10,1,4,10,1,v('spruce_fence'));c.chest(-2,1,-8,0,'shipwreck_supply');c.chest(2,4,-7,1,'shipwreck_treasure');c.chest(-2,4,5,0,'shipwreck_map');
})]});
register({id:'ocean_ruin',dim:'overworld',region:12,sep:4,chance:.7,radius:12,fit:(g,x,z)=>OCEANS.has(g.column(x,z).biome)?g.column(x,z).h:null,build:()=>[piece([-5,0,-5,5,7,5],c=>{
 room(c,-4,0,-4,9,6,9,v('stone_bricks'),v('gravel'));c.fill(-1,1,4,1,3,4,v('water'));c.fill(-3,1,-3,3,4,3,v('water'));for(let k=0;k<16;k++)c.set(ri(c.rng,-4,4),ri(c.rng,3,5),ri(c.rng,-4,4),v('water'));c.chest(2,1,-2,0,'underwater_ruin');
})]});
register({id:'buried_treasure',dim:'overworld',region:12,sep:4,chance:.8,radius:1,fit:(g,x,z)=>[BI.BEACH,BI.SNOWY_BEACH].includes(g.column(x,z).biome)?g.column(x,z).h-2:null,build:()=>[piece([0,0,0,0,0,0],c=>c.chest(0,0,0,0,'buried_treasure'))]});
register({id:'ocean_monument',dim:'overworld',region:32,sep:12,chance:.65,radius:28,fit:(g,x,z)=>OCEANS.has(g.column(x,z).biome)&&g.column(x,z).h<48?g.column(x,z).h:null,build:()=>[piece([-24,0,-24,24,22,24],c=>{
 c.fill(-24,0,-24,24,1,24,v('prismarine'));for(let y=2;y<=16;y++)c.shell(-24+Math.floor(y/2),y,-24+Math.floor(y/2),24-Math.floor(y/2),y,24-Math.floor(y/2),v('prismarine_bricks'));c.fill(-17,2,-17,17,13,17,v('water'));for(let x=-16;x<=16;x+=8)c.fill(x,2,-16,x,13,16,v('dark_prismarine'));c.fill(-2,2,17,2,5,24,v('water'));room(c,-4,2,-4,9,8,9,v('dark_prismarine'),v('prismarine_bricks'));c.fill(-1,3,-1,1,5,1,v('gold_block'));for(const x of [-14,14])for(const z of [-14,14]){c.fill(x,2,z,x,16,z,v('prismarine_bricks'));c.set(x,17,z,v('sea_lantern'));c.mob(x,5,z,'guardian');}c.fill(8,8,8,11,11,11,v('wet_sponge'));
})]});
register({id:'ancient_city',dim:'overworld',region:36,sep:12,chance:.65,radius:48,fit:(g,x,z)=>g.column(x,z).h>82?10:null,build:()=>[piece([-42,0,-42,42,19,42],c=>{
 c.fill(-42,0,-42,42,17,42,0);c.fill(-42,0,-42,42,0,42,v('deepslate_tiles'));c.fill(-40,1,-40,40,1,40,v('sculk'));
 for(const side of [-1,1]){c.fill(side*8,1,-35,side*8,3,35,v('deepslate_bricks'));for(let z=-32;z<=32;z+=16){room(c,side<0?-35:18,1,z,16,7,12,v('deepslate_bricks'),v('deepslate_tiles'));c.chest(side<0?-32:21,2,z+3,0,'ancient_city');c.set(side<0?-29:26,2,z+4,v('soul_lantern'));}}
 c.fill(-8,2,-4,-6,15,-2,v('reinforced_deepslate'));c.fill(6,2,-4,8,15,-2,v('reinforced_deepslate'));c.fill(-8,15,-4,8,18,-2,v('reinforced_deepslate'));c.fill(-5,2,-4,5,14,-2,0);
})]});
// Concrete architecture is exposed for deterministic generation tests and future structure packs.
export const overworldStructures:StructDef['dim']='overworld';
