// Real Irys Stateful Swarms integration: drives @iqidis/blackboard-mcp over MCP stdio.
// Usage: node scripts/run-irys-blackboard.mjs
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const claim = readFileSync(join(root, 'irys-comparison-claim-file.txt'), 'utf8');
const child = spawn('npx', ['-y', '@iqidis/blackboard-mcp'], { cwd: root, stdio: ['pipe','pipe','inherit'] });
let buf=''; const pending=new Map(); let id=0;
child.stdout.on('data', d=>{ buf+=d; let i; while((i=buf.indexOf('\n'))>=0){ const line=buf.slice(0,i); buf=buf.slice(i+1); if(!line.trim()) continue; const msg=JSON.parse(line); if(msg.id && pending.has(msg.id)){ pending.get(msg.id)(msg); pending.delete(msg.id);} }});
const send=(method,params)=>new Promise(res=>{ const mid=++id; pending.set(mid,res); child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:mid,method,params})+'\n'); });
const notify=(method)=>child.stdin.write(JSON.stringify({jsonrpc:'2.0',method})+'\n');
const call=async(name,args)=>{ const r=await send('tools/call',{name,arguments:args}); const text=r.result?.content?.map(c=>c.text).join('\n')||JSON.stringify(r); try{return JSON.parse(text);}catch{return text;} };
await send('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'claimmesh',version:'1.0'}}); notify('notifications/initialized');
const tools=await send('tools/list',{});
const created=await call('bb_create',{task:'ClaimMesh motor claim CLM-2026-5519: shared evidence state for customer, garage, surveyor and insurer',metadata:JSON.stringify({project:'ClaimMesh',claim:'CLM-2026-5519'})});
const bbId=created.blackboard_id||created.id||created.blackboardId||String(created).match(/Created blackboard ([a-z0-9]+)/i)?.[1];
if(!bbId) throw new Error('No blackboard id: '+JSON.stringify(created));
const doc=await call('bb_add_document',{blackboard_id:bbId,name:'irys-comparison-claim-file.txt',text:claim,sections:['Motor Policy Schedule','Motor Claim Intimation Form','FIR Extract','Repair Estimate','Email — Surveyor document request']});
const docId=doc.document_id||doc.id||String(doc).match(/(doc_[0-9]+)/i)?.[1]||'doc_1';
const entries=await call('bb_add_entries',{blackboard_id:bbId,entries:[
 {type:'observation',label:'Registration MH12KT4821 policy',content:'Policy, claim form, estimate and surveyor email list registration MH12KT4821.',source:{document:docId,section:'Motor Policy Schedule',evidence:'MH12KT4821'},confidence:0.98,tags:['registration','evidence']},
 {type:'observation',label:'FIR registration conflicts',content:'FIR lists MH12KT4281, reversing digits 2 and 8 versus MH12KT4821; conflict preserved for human decision.',source:{document:docId,section:'FIR Extract',evidence:'MH12KT4281'},confidence:0.97,tags:['registration','conflict'],opens_questions:['Which registration is correct for approval?'],contradicts_entries:['e1']},
 {type:'observation',label:'Accident location mismatch',content:'Claim form: 14 Dec 2026 9:40pm Hinjewadi Phase 2. FIR: Wakad bridge service road, reported 15 Dec.',source:{document:docId,section:'FIR Extract',evidence:'Wakad bridge service road'},confidence:0.95,tags:['location','conflict']},
 {type:'calculation',label:'Estimate exceeds claim',content:'Garage estimate Rs 2,14,300 minus claimed Rs 1,86,500 equals Rs 27,800 gap requiring item-wise approval.',source:{document:docId,section:'Repair Estimate',evidence:'Rs 2,14,300'},confidence:0.99,tags:['ledger','settlement']},
 {type:'gap',label:'Three documents missing',content:'Approval pending driving licence, RC book and cancelled cheque for NEFT; surveyor blocks approval.',source:{document:docId,section:'Email — Surveyor document request',evidence:'cancelled cheque'},confidence:0.98,tags:['checklist','blocker'],opens_questions:['Customer to upload licence, RC book and cancelled cheque']},
 {type:'strategy',label:'Human approves conflicts',content:'ClaimMesh preserves both candidate values, routes conflict to human approver, then recalculates ledger, SLA, tasks and settlement from shared blackboard state.',confidence:0.9,tags:['workflow','human-gate']}
]});
const markRead=await call('bb_mark_read',{blackboard_id:bbId,doc_id:docId});
const exported=await call('bb_export',{blackboard_id:bbId,path:join(root,'irys-proof','blackboard.html')});
const convergence=await call('bb_convergence',{blackboard_id:bbId});
const synthesis=await call('bb_synthesis',{blackboard_id:bbId});
const state=await call('bb_get_state',{blackboard_id:bbId});
mkdirSync(join(root,'irys-proof'),{recursive:true});
const proof={generatedAt:new Date().toISOString(),integration:'@iqidis/blackboard-mcp via MCP stdio (npx -y @iqidis/blackboard-mcp)',blackboardId:bbId,toolCount:tools.result.tools.length,tools:tools.result.tools.map(t=>t.name),document:doc,entries,markRead,exported,convergence,synthesis,stateSummary:typeof state==='object'?Object.keys(state):String(state).slice(0,500)};
writeFileSync(join(root,'irys-proof','blackboard-proof.json'),JSON.stringify(proof,null,2));
console.log(JSON.stringify({blackboardId:bbId,toolCount:proof.toolCount,convergence,synthesis:typeof synthesis==='string'?synthesis.slice(0,800):synthesis},null,2));
child.stdin.end(); child.kill();
