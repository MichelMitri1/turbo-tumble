import assert from 'node:assert/strict';
import { ARMOR_MATERIALS, armorInfo, armorTotals, armorDamage, shieldFaces, normalizeInventory, EQUIP } from '../client/src/voxel/equipment';
import { craft, items, durabilityOf, SMELT } from '../client/src/voxel/items';
import type { Slot } from '../client/src/voxel/inventory';
import { newFurnace, tickFurnace } from '../client/src/voxel/inventory';
for(const [material,input]of [['leather','leather'],['golden','gold_ingot'],['iron','iron_ingot'],['diamond','diamond']]){
 for(const [part,pattern]of [['helmet',['mmm','m m']],['chestplate',['m m','mmm','mmm']],['leggings',['mmm','m m','m m']],['boots',['m m','m m']]] as const){
  const grid:Slot[]=Array(9).fill(null);pattern.forEach((row,y)=>[...row].forEach((v,x)=>{if(v==='m')grid[y*3+x]={id:input,n:1};}));
  assert.equal(craft(grid.map(v=>v?.id??null),3)?.id,`${material}_${part}`);
  const a=armorInfo(`${material}_${part}`)!;assert.equal(items[`${material}_${part}`].stack,1);assert.equal(durabilityOf(`${material}_${part}`),a.durability);
 }
}
const inv:Slot[]=normalizeInventory(Array(36).fill(null));assert.equal(inv.length,41);
['boots','leggings','chestplate','helmet'].forEach((p,i)=>inv[36+i]={id:`iron_${p}`,n:1});
assert.deepEqual(armorTotals(inv),{points:15,toughness:0});assert.equal(armorDamage(10,15,0),6);
['boots','leggings','chestplate','helmet'].forEach((p,i)=>inv[36+i]={id:`diamond_${p}`,n:1});
assert.deepEqual(armorTotals(inv),{points:20,toughness:8});assert(armorDamage(20,20,8)<armorDamage(20,20,0));
assert.equal(armorInfo('leather_helmet')!.durability,55);assert.equal(armorInfo('diamond_chestplate')!.durability,528);
assert.equal(armorInfo('iron_sword'),null);assert.equal(durabilityOf('shield'),336);
assert(shieldFaces(0,0,0,0,-4));assert(!shieldFaces(0,0,0,0,4));assert(shieldFaces(Math.PI/2,0,0,-4,0));assert(!shieldFaces(Math.PI/2,0,0,4,0));
assert.equal(craft(['oak_planks','iron_ingot','birch_planks','spruce_planks','oak_planks','acacia_planks',null,'oak_planks',null],3)?.id,'shield');
assert.equal(craft([null,'stick','string','stick',null,'string',null,'stick','string'],3)?.id,'bow');
assert.deepEqual(craft(['flint',null,null,'stick',null,null,'feather',null,null],3),{id:'arrow',n:4});
assert(!Object.keys(items).some(id=>id.startsWith('chainmail_')&&!armorInfo(id)));
inv[EQUIP.offhand]={id:'shield',n:1,d:51};const restored=normalizeInventory(JSON.parse(JSON.stringify(inv)));assert.equal(restored[40]!.d,51);assert.equal(armorTotals(restored).points,20);
for(const raw of ['cod','salmon']){const f=newFurnace();f.slots=[{id:raw,n:1},{id:'coal',n:1},null];for(let i=0;i<200;i++)tickFurnace(f);assert.equal(f.slots[2]?.id,SMELT[raw]);}
assert.equal(Object.keys(ARMOR_MATERIALS).length,6);
console.log('Equipment checks passed: armor recipes/stats/durability, damage/toughness, shield recipe/facing, bow/arrows, equipment save compatibility, and fish cooking.');
