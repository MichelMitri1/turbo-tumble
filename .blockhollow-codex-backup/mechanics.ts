/** Small gameplay rules kept independent of rendering so edge cases are testable. */
export const TOOL_LIFE:Record<string,number>={pick:59,stonepick:131,ironpick:250,sword:131,axe:131,shovel:131,hoe:131};
export function combatHit(base:number,charge:number,state:{vy:number;grounded:boolean;water:boolean;flying:boolean;sprinting:boolean}){
 const strength=Math.max(0,Math.min(1,charge));
 const critical=strength>.9&&state.vy<-.1&&!state.grounded&&!state.water&&!state.flying&&!state.sprinting;
 return {damage:base*(.2+strength*strength*.8)*(critical?1.5:1),critical,knockback:state.sprinting&&strength>.9?1.1:.35};
}
export const fallDamage=(distance:number,water:boolean)=>water?0:Math.max(0,Math.ceil(distance-3));
export const crackStage=(progress:number)=>Math.max(0,Math.min(9,Math.floor(progress*10)));
export function spendExhaustion(hunger:number,saturation:number,exhaustion:number){
 while(exhaustion>=4){exhaustion-=4;if(saturation>0)saturation=Math.max(0,saturation-1);else hunger=Math.max(0,hunger-1);}
 return {hunger,saturation,exhaustion};
}
export const canSprint=(hunger:number,creative:boolean)=>creative||hunger>6;
