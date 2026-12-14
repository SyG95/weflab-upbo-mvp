const fs=require('node:fs'),ts=require('typescript'),assert=require('node:assert/strict');
require.extensions['.ts']=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,f);
const {groupRowsByProduct,planGroupCounts,productGroupKey}=require('../lib/deliveryGroup.ts');
const {editDeliveryRefs,editDeliveryRef}=require('../lib/deliveryRefEdit.ts');
const {allocateDeliveryToRefs}=require('../lib/api.ts');

const row=(aKey,itemName,label,quantity,ms,allocated=0)=>({aKey,it:{itemName,amountRangeLabel:label},ref:{quantity,recordedAtMs:ms},alloc:{allocated}});

// 1) 묶기: 금액(555·888)이 달라도 같은 상품명은 한 묶음, 정가만 따로. 순서는 처음 나온 자리 그대로.
{
  const rows=[row('a','꾸래방 1곡','888',1,10),row('b','D 단컷 2장','555',1,11),row('c','꾸래방 1곡','888',1,12),row('d','D 단컷 2장','888',1,13),row('e','꾸래방 1곡','정가',1,14)];
  const g=groupRowsByProduct(rows);
  assert.deepEqual(g.map(x=>[x.key,x.rows.map(r=>r.aKey)]),[['r@@꾸래방 1곡',['a','c']],['r@@D 단컷 2장',['b','d']],['f@@꾸래방 1곡',['e']]]);
  assert.equal(productGroupKey(rows[1]),productGroupKey(rows[3]));
}

// 2) 늘리면 오래된 줄부터, 줄이면 최근 줄부터. 입력 순서(표 순서)와 무관하게 시각 기준.
{
  const rows=[row('new','x','888',1,300),row('old','x','888',1,100),row('mid','x','888',2,200)];
  assert.deepEqual(planGroupCounts(rows,1),[0,1,0]);
  assert.deepEqual(planGroupCounts(rows,3),[0,1,2]);
  assert.deepEqual(planGroupCounts(rows,99),[1,1,2]); // 총량(4)에서 멈춘다
  const done=[row('new','x','888',1,300,1),row('old','x','888',1,100,1),row('mid','x','888',2,200,2)];
  assert.deepEqual(planGroupCounts(done,3),[0,1,2]); // 최근 것부터 푼다
  assert.deepEqual(planGroupCounts(done,0),[0,0,0]);
  assert.deepEqual(planGroupCounts(done,-5),[0,0,0]);
  assert.deepEqual(planGroupCounts(done,Number.NaN),[1,1,2]); // 잘못된 입력은 그대로
}

// 3) 낱개로 골라 둔 완료는 지키고 달라진 만큼만 움직인다.
{
  // 최근 것(new)만 낱개로 완료해 둔 상태에서 1 → 2: new 는 그대로, 가장 오래된 old 가 채워진다.
  const rows=[row('old','x','888',1,100),row('mid','x','888',1,200),row('new','x','888',1,300,1)];
  assert.deepEqual(planGroupCounts(rows,2),[1,0,1]);
  // 시각 없는 조각은 채우기 맨 뒤, 풀기 맨 앞.
  const odd=[row('nots','x','888',1,null),row('t','x','888',1,100)];
  assert.deepEqual(planGroupCounts(odd,1),[0,1]);
  assert.deepEqual(planGroupCounts([row('nots','x','888',1,null,1),row('t','x','888',1,100,1)],1),[0,1]);
}

// 4) 여러 조각 동시 수정 = 낱개 수정을 차례로 한 것과 같은 장부·배정 결과.
{
  const refs=[{entryId:'a',quantity:1,recordedAtMs:1},{entryId:'b',quantity:1,recordedAtMs:2},{entryId:'c',quantity:2,recordedAtMs:3},{entryId:'d',quantity:1,recordedAtMs:4}];
  // 이미 d 를 낱개로 완료(힌트) + 장부 1.
  let state=editDeliveryRef(refs,0,{},'d',1,'t0');
  assert.deepEqual(allocateDeliveryToRefs(refs,state.total,state.hints).map(a=>a.allocated),[0,0,0,1]);
  const many=editDeliveryRefs(refs,state.total,state.hints,{a:1,c:2},'t1');
  let seq=editDeliveryRef(refs,state.total,state.hints,'a',1,'t1');
  seq=editDeliveryRef(refs,seq.total,seq.hints,'c',2,'t1');
  assert.deepEqual(many,seq);
  assert.equal(many.total,4);
  assert.deepEqual(allocateDeliveryToRefs(refs,many.total,many.hints).map(a=>a.allocated),[1,0,2,1]);
  assert.equal(many.hints.d.doneAt,'t0'); // 건드리지 않은 조각의 완료 시각은 그대로
  // 내리기: d 만 풀어도 a·c 는 그대로 남는다(엉뚱한 줄이 풀리지 않음).
  const down=editDeliveryRefs(refs,many.total,many.hints,{d:0},'t2');
  assert.deepEqual(allocateDeliveryToRefs(refs,down.total,down.hints).map(a=>a.allocated),[1,0,2,0]);
  assert.throws(()=>editDeliveryRefs(refs,0,{},{missing:1},'t'));
  assert.throws(()=>editDeliveryRefs(refs,0,{},{a:Number.NaN},'t'));
}

// 5) 합친 줄 입력 → 낱개 배분 → 장부 반영까지 한 번에: 화면이 보여 줄 값과 장부 결과가 같다.
{
  const refs=[{entryId:'e1',quantity:1,recordedAtMs:10},{entryId:'e2',quantity:1,recordedAtMs:20},{entryId:'e3',quantity:1,recordedAtMs:30}];
  let total=0,hints={};
  const view=()=>{const al=allocateDeliveryToRefs(refs,total,hints);return refs.map((r,i)=>row(r.entryId,'x','888',r.quantity,r.recordedAtMs,al[i].allocated));};
  for(const want of [2,3,1,0,2]){
    const rows=view();const counts=planGroupCounts(rows,want);
    const req={};rows.forEach((r,i)=>{if(counts[i]!==r.alloc.allocated)req[r.aKey]=counts[i];});
    ({total,hints}=editDeliveryRefs(refs,total,hints,req,'t'+want));
    assert.deepEqual(view().map(r=>r.alloc.allocated),counts,`want ${want}`);
    assert.equal(total,want);
  }
}

console.log('delivery-group: product grouping, oldest-first fill, newest-first release, multi-edit = sequential edits');
