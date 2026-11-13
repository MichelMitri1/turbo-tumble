/** Java-style equipment rules, independent of the UI and renderer. Inventory indices remain save-compatible. */
import type { Stack } from './blocks';
export const EQUIP = { boots:36, leggings:37, chestplate:38, helmet:39, offhand:40 } as const;
export const INVENTORY_SIZE=41;
export const ARMOR_MATERIALS={
 leather:{points:[1,2,3,1],multiplier:5,toughness:0,color:0xa87549,label:'Leather'},
 golden:{points:[1,3,5,2],multiplier:7,toughness:0,color:0xeac650,label:'Golden'},
 chainmail:{points:[1,4,5,2],multiplier:15,toughness:0,color:0x9dabb0,label:'Chainmail'},
 iron:{points:[2,5,6,2],multiplier:15,toughness:0,color:0xcbd2d3,label:'Iron'},
 diamond:{points:[3,6,8,3],multiplier:33,toughness:2,color:0x49d9c8,label:'Diamond'},
 netherite:{points:[3,6,8,3],multiplier:37,toughness:3,color:0x4a3f46,label:'Netherite'},
} as const;
export type ArmorPart='boots'|'leggings'|'chestplate'|'helmet';
export function armorInfo(id:string){const split=id.lastIndexOf('_'),material=id.slice(0,split) as keyof typeof ARMOR_MATERIALS,part=id.slice(split+1) as ArmorPart,m=ARMOR_MATERIALS[material];if(!m||!['boots','leggings','chestplate','helmet'].includes(part))return null;const slot=EQUIP[part],i=slot-36;return {slot,part,material,points:m.points[i],durability:[13,15,16,11][i]*m.multiplier,toughness:m.toughness,color:m.color};}
export function armorTotals(inv:(Stack|null)[]){let points=0,toughness=0;for(let i=36;i<40;i++){const s=inv[i],a=s&&armorInfo(s.id);if(a&&a.slot===i){points+=a.points;toughness+=a.toughness;}}return {points,toughness};}
export function armorDamage(damage:number,points:number,toughness:number){const protection=Math.min(20,Math.max(points/5,points-damage/(2+toughness/4)));return damage*(1-protection/25);}
export function shieldFaces(yaw:number,x:number,z:number,fromX:number,fromZ:number){const dx=fromX-x,dz=fromZ-z,len=Math.hypot(dx,dz);return len>.001&&(-Math.sin(yaw)*dx-Math.cos(yaw)*dz)/len>0;}
export function normalizeInventory(inv:(Stack|null)[]){return Array.from({length:INVENTORY_SIZE},(_,i)=>{const s=inv[i]??null;if(i>=36&&i<40&&s&&armorInfo(s.id)?.slot!==i)return null;return s;});}
