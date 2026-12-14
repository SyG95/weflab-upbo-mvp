import {allocateDeliveryToRefs,type AggItem} from './api';
type Ref=NonNullable<AggItem['refs']>[number];
type Hint={doneCount:number;doneAt:string};
// Edit several occurrences of one holding at once (same rule as a single edit). Every occurrence not
// named in `requested` keeps its current allocation pinned, so one change cannot move another month's work.
export function editDeliveryRefs(refs:Ref[],total:number,hints:Record<string,Hint>,requested:Record<string,number>,now:string){
 const allocations=allocateDeliveryToRefs(refs,total,hints);
 const counts=new Map<number,number>();
 for(const [entryId,value] of Object.entries(requested)){
  const index=refs.findIndex(r=>r.entryId===entryId);
  if(index<0||!Number.isFinite(value))throw new Error('Invalid delivery occurrence');
  counts.set(index,Math.max(0,Math.min(refs[index].quantity,Math.trunc(value))));
 }
 const next:Record<string,Hint>={};let nextTotal=total;
 refs.forEach((ref,i)=>{
  const asked=counts.get(i);const n=asked??allocations[i].allocated;
  if(asked!==undefined)nextTotal+=asked-allocations[i].allocated;
  if(n>0)next[ref.entryId]={doneCount:n,doneAt:asked!==undefined&&n!==allocations[i].allocated?now:(hints[ref.entryId]?.doneAt??'')};
 });
 return {total:nextTotal,hints:next};
}
// Edit a single occurrence after allocating the full holding. Pin every other
// occurrence's allocation so changing one month cannot move another month's work.
export function editDeliveryRef(refs:Ref[],total:number,hints:Record<string,Hint>,entryId:string,requested:number,now:string){
 if(!refs.some(r=>r.entryId===entryId)||!Number.isFinite(requested))throw new Error('Invalid delivery occurrence');
 return editDeliveryRefs(refs,total,hints,{[entryId]:requested},now);
}
