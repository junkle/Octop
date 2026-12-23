'use strict'
const area='示例战区',channel='演示渠道',name='演示客户'
const groups=['客户分析','单渠道分析','公海池客户分配','公海池与成交分析','区域市场分析','销售团队分析','渠道运营'].map(topic=>({topic,area,count:1,structured:0}))
const docs=groups.slice(1).map(({topic})=>({topic,area,subject:channel,id:'doc_demo',name:topic+'演示报告',date:'20261130'}))
const pool=['20260930','20261031','20261130'].map((date,i)=>({date,area,total:2,yes:i===2?2:1,no:i===2?0:1}))
const allocations=[{name,area,channel,states:'001',seen:channel,office:'演示代表处',candidate:'demo001',threshold:false,moved:false,references:[['abcd/2'],['abcd/3'],['abcd/4'],['abcd/5']]}]
const insights=[{area,channel,fields:{行业构成:'机床',团队投入:'演示内容'}}]
module.exports={customers:[{id:'demo001',name,owner:'演示负责人',area,industry:'机床',level:'S',date:'2026-11-30'}],channels:[{name:channel,area,count:1}],market:{groups,docs,batch:{pool,allocations,insights,at:Math.floor(Date.now()/1000)}}}
