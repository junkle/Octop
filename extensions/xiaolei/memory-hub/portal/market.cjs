'use strict'
const {createHash}=require('node:crypto')
const {execFile}=require('node:child_process')
const topics=['客户分析','单渠道分析','公海池客户分配','公海池与成交分析','区域市场分析','销售团队分析','渠道运营']
const allowed=path=>path.startsWith('区域/')&&!path.split('/').some(x=>!x||x.startsWith('.')||/敏感|回收站|渠道版|经销商版|\\/.test(x))
function directory(objects){
 const files=new Map(),docs=[],groups=new Map(),versions=new Map()
 for(const {name:path,etag,size} of objects){
   const p=path.split('/'),[_,area,topic]=p
   if(!size||p.length<4||!topics.includes(topic)||!allowed(path))continue
   const key=area+'/'+topic
   if(!groups.has(key))groups.set(key,{area,topic,count:0,structured:0})
   const g=groups.get(key)
   g.count++
   if((topic==='单渠道分析'&&p.length>4&&/\.(json|html)$/i.test(path)&&size<=4*1024*1024)||
     (['区域市场分析','销售团队分析','公海池与成交分析'].includes(topic)&&/\.json$/i.test(path))||
     (topic==='公海池与成交分析'&&/\.xlsx$/i.test(path)&&/20[0-9]{6}/.test(path))||
     (topic==='公海池客户分配'&&/20[0-9]{6}/.test(path)&&/\.(xlsx|csv)$/i.test(path)))versions.set(path,etag)
   if(/\.(json|csv|xlsx)$/i.test(path)){
     g.structured++

   }
   if(topic==='客户分析'||!path.toLowerCase().endsWith('.html')||size>4*1024*1024)continue
   const name=p.at(-1).slice(0,-5)
   const id='doc_'+createHash('sha256').update(path+'\n'+etag).digest('hex').slice(0,40)
   const subject=p.length>4?p[3]:''
   const date=(path.match(/20\d{2}[-年_]?(?:0[1-9]|1[0-2])[-月_]?(?:0[1-9]|[12]\d|3[01])/g)||[]).at(-1)?.replace(/\D/g,'')||''
   files.set(id,{key:path,etag,date:date?date.slice(0,4)+'-'+date.slice(4,6)+'-'+date.slice(6):topic})
   docs.push({id,area,topic,name,subject,date})
 }
 docs.sort((a,b)=>b.date.localeCompare(a.date)||a.name.localeCompare(b.name,'zh'))
 return {docs,files,groups:[...groups.values()],versions}
}
let state=null,pending=null,last=0
function prime(){
 if(!pending){
   pending=new Promise(resolve=>{
     execFile(process.env.GRAPH_PYTHON || 'python3',['-IB',__dirname+'/market.py'],{maxBuffer:12*1024*1024,timeout:180000,encoding:'utf8'},(err,output)=>{
       try{state=err?null:JSON.parse(output)}catch{state=null}
       if(!state)console.log('market snapshot unavailable')
       last=Date.now()
       pending=null
       resolve()
     })
   })
 }
 return pending
}
const norm=s=>s.replace(/\s+/g,'').replace(/（/g,'(').replace(/）/g,')').toLowerCase()
function enrich(info,customers){
 const valid=state&&state.versions.length===info.versions.size&&state.versions.every(([k,v])=>info.versions.get(k)===v)
 if(!pending&&((!valid&&Date.now()-last>30000)||Date.now()-last>600000))prime()
 const result={docs:info.docs,groups:info.groups}
 if(!valid)return result
 const byName=new Map()
 for(const c of customers){
   const k=c.area+'/'+norm(c.name)
   byName.set(k,byName.has(k)?null:c.id)
 }
 result.batch={period:state.period,profiles:state.profiles,projects:state.projects,regional:state.regional,at:state.at,pool:state.pool,insights:state.insights,allocations:state.allocations.map(a=>({...a,candidate:byName.get(a.area+'/'+norm(a.name))||null}))}
 return result
}
module.exports={directory,enrich,prime,allowed}
