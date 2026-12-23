// Synthetic drill-down examples for local browser checks only.
module.exports=function sample(data){
 const batch=data.market?.batch
 if(data.customers?.[0]?.id!=='demo001'||!batch||batch.profiles)return data
 const base=batch.allocations[0],{area,name,channel}=base
 const other="演示协作渠道", industry="机床"
 const row=(name,states,seen,threshold=false,capacity=800)=>({...base,name,states,seen,windowMatchCount:seen?1:0,industry,sub:'数控机床',level:'A',capacity,threshold,windowRef:seen?'样本 · customers[0]':null,
   candidate:name===base.name?'demo001':null,references:[...base.references,['abcd/6']]})
 const entry=(name,value,ref)=>({name,value,ref})
 const profile=(channel,clients)=>({area,channel,doc:'doc_demo',date:'2026-12-14',
   sales:[entry(industry,86,'表1 · 2行')],visits:[entry(industry,12,'表5 · 2行')],
   products:[entry('小型PLC',32,'表3 · 2行'),entry('交流伺服',54,'表3 · 3行')],
   ranking:clients.map((n,i)=>entry(n,22,'表2 · '+(i+2)+'行')),
   minutes:clients.map((n,i)=>entry(n,3,'表6 · '+(i+2)+'行'))})
 const rows=[row(name,'0001',other,true),row('示例智造','1101',other,false),
   row('示例自动化','1001',channel),row('示例设备','0001',null),row('示例数控','0000',null,false,1200),
   row('示例精工','0000',null,false,350),row('示例电子','0000',null,false,600)]
 rows[0].windowAmount=67890.12
 const period={assigned:'20261112',dates:['20260930','20261031','20261110','20261130'],window:'2026-06-01 ~ 2026-11-30',pending:false,sheets:[['公海客户清单'],['公海客户清单'],['Sheet'],['公海客户清单']]}
 rows[6].industry='3C电子'
 rows[6].windowMatchCount=2
 const second={...data.customers[0],name:'示例数控',id:'sample02',owner:'示例负责人乙',date:null}
 rows[4].candidate=second.id
 const pool=[batch.pool[0],batch.pool[1],{...batch.pool[1],date:'20261110'},batch.pool[2]].map((p,i)=>{
   const yes=rows.filter(r=>r.states[i]==='1').length
   return {...p,yes,total:rows.length,no:rows.length-yes}
 })
 return {...data,channels:[...data.channels,{area,name:other,count:1}],customers:[{...data.customers[0],products:['交流伺服','小型PLC'],currentProducts:['交流伺服']},second],
   market:{...data.market,batch:{...batch,period,pool,allocations:rows,profiles:[profile(channel,['示例自动化']),profile(other,[name,'示例智造'])],
   projects:[{area,customer:name,stage:'样机测试',level:'A',model:'装配机',name:'演示装配线',industry,created:'2026-09-15',ref:'示例 · 项目清单[0]'}],
   regional:[{area,customer:name,series:'交流伺服',model:'示例系列',amounts:['12万','3万','4万','5万','—'],ref:'示例 · rows[0]',asof:'2026-09-22'}]}}}
}
