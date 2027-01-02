{
const $=i=>document.getElementById(i),esc=s=>String(s??'').replace(/[&<>"']/g,c=>'&#'+c.charCodeAt()+';');
const COLORS=[['Green','#1db57c'],['Pink','#ffc9d6'],['Yellow','#ffd84a'],['Blue','#8ec5ff'],['Orange','#ffa673'],['Lilac','#cbbbff'],['Lime','#c3e56e'],['Aqua','#83ddd6']];
const BASE={bizdev:{name:'Business development',color:0,goal:3,created:1},delivery:{name:'Delivery',color:3,goal:0,created:2},personal:{name:'Personal',color:1,goal:0,created:3}};
const isKind=id=>id=='bizdev'||id=='delivery',mine=t=>t.area=='personal',has=(id,t)=>isKind(id)?t.kind==id:t.area==id;
/* a work task has a client in area and a type in kind; early tasks used area 'bizdev' with no client */
const norm=t=>urgentToday(sort(t));
/* an urgent task with no date counts as due today, every day, until it is done or given a date */
const urgentToday=t=>t.urgency=='urgent'&&!t.done&&(!t.due||t.auto)?{...t,due:plus(0),auto:true}:t;
const sort=t=>t.area=='personal'?{...t,kind:''}:t.area=='bizdev'?{...t,area:'',kind:'bizdev'}:{...t,area:t.area||'',kind:isKind(t.kind)?t.kind:t.area?'delivery':''};
const RANK={urgent:0,soon:1,later:2},LAB={urgent:'Urgent',soon:'Soon',later:'Later'};
const pad=n=>String(n).padStart(2,'0'),ymd=d=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
let said=null;const today=()=>said?new Date(said):new Date();/* a spoken "tomorrow" counts from the day it was said */
const plus=n=>{const d=today();d.setHours(12,0,0,0);d.setDate(d.getDate()+n);return ymd(d)};
const local=s=>new Date(s+'T12:00:00'),gap=s=>Math.round((local(s)-local(plus(0)))/864e5);
const dueText=s=>{const g=gap(s);return g<-1?`${-g} days late`:g==-1?'Yesterday':g==0?'Today':g==1?'Tomorrow':local(s).toLocaleDateString(undefined,g<7?{weekday:'long'}:{day:'numeric',month:'short',...(g>300?{year:'numeric'}:{})})};
const dueIs=t=>gap(t.due)<-1?dueText(t.due):'due '+dueText(t.due).replace(/^(Today|Tomorrow|Yesterday)$/,x=>x.toLowerCase());
const monday=()=>{const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()-(d.getDay()+6)%7);return +d};
const n=(c,w)=>`${c} ${w}${c==1?'':'s'}`;
const pref={get(k,d){try{return JSON.parse(localStorage.getItem('fl-'+k))??d}catch{return d}},set(k,v){try{localStorage.setItem('fl-'+k,JSON.stringify(v))}catch{}}};

let raw={},tasks=[],ready=false,gotA=false,gotE=false,gotT=false,T,A,focus=null,lens=pref.get('lens','all'),showDone=false,doneMax=50,pin=null,skipped=[],editing=null,areaEdit=null,undo=null,toastT;
let timer=pref.get('timer',{left:1500,end:0});
$('group').value=pref.get('group','urgency');

const area=id=>{const a={...BASE[id],...raw[id]};return{id,name:a.name||'Removed client',color:COLORS[a.color]?a.color:2,goal:+a.goal||0,created:+a.created||0,archived:!!a.archived}};
const areas=()=>[...new Set([...Object.keys(BASE),...Object.keys(raw)])].map(area).filter(a=>!a.archived).sort((a,b)=>a.created-b.created);
const clients=()=>areas().filter(a=>!(a.id in BASE));
const col=t=>!t.area&&!t.kind?'#d3dad6':COLORS[area(t.area||t.kind).color][1],clientName=t=>t.area?area(t.area).name:'No client',kindName=t=>t.kind?area(t.kind).name:'';
const inLens=t=>lens=='all'||(lens=='personal')==mine(t);
const world=()=>focus?(focus=='personal'?'personal':'work'):lens;
const score=t=>(t.due&&gap(t.due)<0?-10:t.due&&gap(t.due)==0?-5:0)+(RANK[t.urgency]??1);
const order=(a,b)=>score(a)-score(b)||(a.due||'9').localeCompare(b.due||'9')||a.created-b.created;
const open=id=>tasks.filter(t=>!t.done&&(!id||has(id,t))).sort(order);

/* saving: one write at a time per document */
const chains={};
function save(c,id,op,data){
  if(!ready){say('Your saved list isn’t connected, so that wasn’t saved.');return Promise.resolve(false)}
  const k=c.path+id,run=async()=>{for(let i=0;;i++)try{await(data?c.doc(id)[op](data):c.doc(id)[op]());return true}catch(e){if(e?.code=='unavailable'&&!i){await new Promise(r=>setTimeout(r,500+Math.random()*600));continue}
    say(e?.code=='quota_exceeded'?'Storage is full. Delete some finished tasks.':'That change couldn’t be saved. Try again.');return false}};
  return chains[k]=(chains[k]||Promise.resolve()).then(run)}
const newId=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const strip=({id,auto,...r})=>auto?{...r,due:''}:r;
function say(m,u){undo=u||null;$('toast').firstElementChild.textContent=m;$('toast').lastElementChild.hidden=!u;$('toast').hidden=false;clearTimeout(toastT);toastT=setTimeout(()=>$('toast').hidden=true,7000)}

/* typed shortcuts: #client !urgent @fri */
const slug=s=>s.toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
function parse(s,o){
  let ta,tk;
  const eat=(re,f)=>{s=s.replace(re,(m,p,w)=>f(w)?p:m)};
  eat(/(^|\s)#(\p{L}[\p{L}\p{N}_-]*)(?=\s|$)/gu,w=>{const k=slug(w),all=areas().filter(a=>!isKind(a.id)),hit=a=>{o.area=a.id;o.fresh=null;ta=1;return true},e=all.find(a=>slug(a.name)==k);if(e)return hit(e);
    const kd=/^(bd|bizdev|businessdevelopment)$/.test(k)?'bizdev':k=='delivery'?k:['bizdev','delivery'].find(i=>slug(area(i).name)==k);if(kd){o.kind=kd;tk=1;return true}
    const a=all.find(a=>slug(a.name).startsWith(k));if(a)return hit(a);o.fresh=w.replace(/[-_]+/g,' ');ta=1;return true});
  if(tk&&!ta&&o.area=='personal')o.area='';
  eat(/(^|\s)!(urgent|soon|later)(?=\s|$)/gi,w=>o.urgency=w.toLowerCase());
  eat(/(^|\s)@(today|tomorrow|(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)(?=\s|$)/gi,w=>{w=w.toLowerCase();if(w=='today')return o.due=plus(0);if(w=='tomorrow')return o.due=plus(1);const i=['sun','mon','tue','wed','thu','fri','sat'].indexOf(w.slice(0,3));return o.due=plus((i-today().getDay()+7)%7||7)});
  o.title=s.replace(/\s+/g,' ').trim();return o}
function addArea(name,color,goal){
  const old=Object.keys(raw).map(area).find(a=>a.archived&&slug(a.name)==slug(name)),id=old?.id||newId('c');
  if(color==null){const used=areas().map(a=>a.color);color=COLORS.findIndex((_,i)=>!used.includes(i));if(color<0)color=2+used.length%6}
  const was=raw,doc={name,color,goal,created:old?.created||Date.now(),archived:false};raw={...raw,[id]:doc};save(A,id,'set',doc).then(ok=>{if(!ok&&raw[id]===doc){raw=was;draw()}});return id}

/* drawing */
function stats(a){const o=open(a.id),d=tasks.filter(t=>t.done&&has(a.id,t)),wk=d.filter(t=>t.done>=monday()).length,last=Math.max(0,...d.map(t=>t.done));
  return{o,wk,late:o.filter(t=>t.due&&gap(t.due)<0).length,urgent:o.filter(t=>t.urgency=='urgent').length,last:last?-gap(ymd(new Date(last))):null}}
const pips=(a,wk)=>a.goal?`<div class="pips" aria-hidden="true">${Array.from({length:a.goal},(_,i)=>`<i class="${i<wk?'on':''}"></i>`).join('')}</div><small>${wk} of ${a.goal} finished this week</small>`:'';
const lastText=s=>s.last==null?'Nothing finished yet':s.last<=0?'Last finished today':s.last==1?'Last finished yesterday':`Last finished ${s.last} days ago`;
function drawMap(){
  document.querySelectorAll('#lens button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.l==(evOpen?'events':lens)));
  const tile=a=>{const s=stats(a),own=!(a.id in BASE),bd=s.o.filter(t=>t.kind=='bizdev').length,bits=[s.late&&s.late+' late',s.urgent&&s.urgent+' urgent'].filter(Boolean).join(', ');
    return`<div class="tile" style="--c:${COLORS[a.color][1]}"><button class="go" data-k="go-${esc(a.id)}" data-go="${esc(a.id)}"><strong>${s.o.length}</strong><span><b>${esc(a.name)}</b>${bits?`<small>${bits}</small>`:''}${own&&s.o.length?`<small>${bd} business development, ${s.o.length-bd} delivery</small>`:''}${pips(a,s.wk)}<small>${lastText(s)}</small></span></button><button class="gear" data-k="set-${esc(a.id)}" data-set="${esc(a.id)}" aria-label="Edit ${esc(a.name)}">⋯</button></div>`};
  const work=lens!='personal';
  $('side').innerHTML=`<h2>Focus on</h2>${slices().map(i=>tile(area(i))).join('')}`+(work?`<h2>Clients</h2>${clients().map(tile).join('')}<button class="new" data-k="new" data-new>Add client</button>`:'');
  drawRadar()}

/* radar: distance from the centre is the due date, or the urgency when there is no date */
let sel=null;
const slices=()=>lens=='work'?['bizdev','delivery']:lens=='personal'?['personal']:['bizdev','delivery','personal'];
const SPAN={3:{bizdev:[150,270],delivery:[270,390],personal:[30,150]},2:{bizdev:[90,270],delivery:[270,450]},1:{personal:[-90,270]}};
const reach=t=>{if(!t.due)return{urgent:.52,soon:.78,later:.9}[t.urgency]??.78;const d=gap(t.due);return d<=0?.24:d<7?.4+.24*(d-1)/5:.74+.18*Math.min(1,(d-7)/30)};
const SIZE={urgent:14,soon:10,later:7},clip=(s,n)=>s.length>n?s.slice(0,n-1).trimEnd()+'…':s;
const hits=(a,b)=>Math.max(0,Math.min(a[2],b[2])-Math.max(a[0],b[0]))*Math.max(0,Math.min(a[3],b[3])-Math.max(a[1],b[1]));
function place(items,cx,cy,R,boxes){ /* greedy: try spots along each task's ring, keep the clearest */
  const out=[];
  const nth={};for(const{t,a0,a1}of items){const j=nth[a0]=(nth[a0]??-1)+1,want=(.5+j*.618)%1*18-.5;const s=SIZE[t.urgency]||10,txt=clip(t.title,R<200?15:22),tw=txt.length*7+4,base=reach(t);let best;
    const lo=base<.36?.17:base<.68?.4:.72,hi=base<.36?.3:base<.68?.64:.93,n=18;
    for(let i=0;i<n;i++)for(const dr of[0,-.07,.07]){const q=(a0+(a1-a0)*(i+.5)/n)*Math.PI/180,rr=Math.min(hi,Math.max(lo,base+dr))*R,x=cx+rr*Math.cos(q),y=cy+rr*Math.sin(q);
      const b0=[x-s-3,y-s-3,x+s+3,y+s+3],inA=(u,v)=>{let g=Math.atan2(v-cy,u-cx)*180/Math.PI;while(g<a0)g+=360;return g<=a1};
      const edge=[[x-s,y],[x+s,y],[x,y-s],[x,y+s]].filter(p=>!inA(...p)).length*500,hit=boxes.reduce((m,b)=>m+hits(b0,b),0)*6+edge+Math.abs(dr)*300+Math.abs(i-want)*1.5;
      for(const l of[[x-tw/2,y+s+6,'middle'],[x+s+9,y-8,'start'],[x-s-9-tw,y-8,'end'],[x-tw/2,y-s-22,'middle'],null]){let c=hit,bx=null;
        if(l){bx=[l[0],l[1],l[0]+tw,l[1]+16];const cs=[[bx[0],bx[1]],[bx[2],bx[1]],[bx[0],bx[3]],[bx[2],bx[3]]];
          c+=boxes.reduce((m,b)=>m+hits(bx,b),0)*4+cs.filter(p=>Math.hypot(p[0]-cx,p[1]-cy)>R).length*60+cs.filter(p=>!inA(...p)).length*45+(bx[0]<2||bx[2]>2*cx-2?1e4:0)}else c+=420;
        if(!best||c<best.c)best={c,t,x,y,s,l,txt,b0,bx}}}
    boxes.push(best.b0);if(best.bx)boxes.push(best.bx);out.push(best)}
  return out}
function drawRadar(){
  const W=$('radar').clientWidth;if(!W)return;
  const R=Math.min(W-8,620)/2,cx=W/2,cy=R+32,H=cy+R+(lens=='all'?28:8),ks=slices(),span=SPAN[ks.length],all=open().filter(t=>inLens(t)&&(mine(t)||t.kind)),rad=d=>d*Math.PI/180;
  const wedge=k=>{const[a,b]=span[k],f=`fill="color-mix(in srgb,${COLORS[area(k).color][1]} 32%,var(--bg))" data-go="${k}" data-k="w-${k}" tabindex="0" role="button" aria-label="Focus on ${esc(area(k).name)}"`,e=b-a>=360?b-.01:b,P=d=>`${cx+R*Math.cos(rad(d))} ${cy+R*Math.sin(rad(d))}`;
    return`<path ${f} d="M${cx} ${cy}L${P(a)}A${R} ${R} 0 ${e-a>180?1:0} 1 ${P(e)}Z"/>`};
  const rings=[['Today',.34],['Next 7 days',.68],['Later',1]],boxes=[[cx-9,cy-9,cx+9,cy+9]];
  rings.forEach(([l,f])=>boxes.push([cx-l.length*4,cy-R*f+4,cx+l.length*4,cy-R*f+20]));
  const cap=R<200?8:14,items=ks.flatMap(k=>all.filter(t=>k=='personal'?mine(t):t.kind==k).slice(0,cap).map(t=>({t,a0:span[k][0],a1:span[k][1]}))).sort((a,b)=>order(a.t,b.t));
  const pick=all.find(t=>t.id==sel)||all[0],dots=place(items,cx,cy,R,boxes);
  const NM={bizdev:[2,18,'start'],delivery:[W-2,18,'end'],personal:lens=='all'?[cx,H-6,'middle']:[2,18,'start']};
  $('radar').innerHTML=`<svg height="${H}" viewBox="0 0 ${W} ${H}" role="group" aria-label="Radar of open tasks. Closer to the centre is due sooner.">${ks.map(wedge).join('')}${rings.map(([l,f])=>`<circle cx="${cx}" cy="${cy}" r="${R*f}" fill="none" stroke="var(--ink)" stroke-opacity=".3" pointer-events="none"/><text class="rg" x="${cx}" y="${cy-R*f+16}" text-anchor="middle">${l}</text>`).join('')}<circle cx="${cx}" cy="${cy}" r="6" fill="var(--ink)" pointer-events="none"/>`+
    ks.map(k=>`<text class="nm" data-go="${k}" x="${NM[k][0]}" y="${NM[k][1]}" text-anchor="${NM[k][2]}">${esc(area(k).name)}</text>`).join('')+
    dots.map(({t,x,y,s,l,txt})=>`<g data-dot="${esc(t.id)}" data-k="d-${esc(t.id)}" tabindex="0" role="button" aria-label="${esc(t.title)}, ${esc(mine(t)?area('personal').name:clientName(t))}, ${t.due?dueIs(t):'no date'}, ${LAB[t.urgency]}"><circle cx="${x}" cy="${y}" r="22" fill="transparent"/>${t.id==pick?.id?`<circle cx="${x}" cy="${y}" r="${s+6}" fill="none" stroke="var(--ink)" stroke-width="2"/>`:''}<circle class="c" cx="${x}" cy="${y}" r="${s}" fill="${col(t)}" stroke="#101418" stroke-width="2" ${t.due?'':'stroke-dasharray="4 3"'}/>${l?`<text x="${l[2]=='middle'?x:l[2]=='start'?l[0]:l[0]+l_w(txt)}" y="${l[1]+12}" text-anchor="${l[2]}">${esc(txt)}</text>`:''}</g>`).join('')+'</svg>';
  $('card').hidden=!pick;const more=all.length-items.length;
  if(pick)$('card').innerHTML=`<small>${pick.id==sel?'Selected':'Next up'}</small><b>${esc(pick.title)}</b><small>${esc([mine(pick)?area('personal').name:clientName(pick)+', '+kindName(pick),LAB[pick.urgency],pick.due?dueIs(pick):'no date'].join(', '))}</small><div><button class="solid" data-k="c-fin" data-tick="${esc(pick.id)}">Mark done</button><button data-k="c-foc" data-focus="${esc(pick.id)}">Focus on this</button><button data-k="c-ed" data-edit="${esc(pick.id)}">Edit</button></div>${more>0?`<small>${n(more,'more task')} in the list below</small>`:''}`}
const l_w=t=>t.length*7+4;
const seen=new ResizeObserver(()=>{if(!focus)drawRadar()});seen.observe($('radar'));
function queue(){let o=open(focus);const p=o.find(t=>t.id==pin);if(p)return[p,...o.filter(t=>t!=p)];
  return[...o.filter(t=>!skipped.includes(t.id)),...skipped.map(i=>o.find(t=>t.id==i)).filter(Boolean)]}
const secs=()=>timer.end?Math.max(0,Math.ceil((timer.end-Date.now())/1000)):timer.left;
const clock=()=>{const s=secs();return Math.floor(s/60)+':'+pad(s%60)};
function drawHero(){
  const a=area(focus),s=stats(a),t=queue()[0],me=focus=='personal',other=me?0:open().filter(t=>!mine(t)).length-s.o.length,quiet=focus=='bizdev'?clients().filter(c=>!s.o.some(t=>t.area==c.id)).map(c=>c.name):[];$('hero').style.setProperty('--c',COLORS[a.color][1]);
  $('hero').innerHTML=`<div class="wrap"><div class="top"><button class="edge" data-k="back" data-back>${lens=='all'?'Show everything':'Back'}</button><span>${me?'':other?n(other,'other work task')+' hidden':'No other work waiting'}</span></div>
<h2>${esc(a.name)}</h2>${t?`<p class="now">${esc(t.title)}</p><div>${[!me&&esc(isKind(focus)?clientName(t):kindName(t)),LAB[t.urgency],t.due&&dueIs(t)].filter(Boolean).join(', ')}</div>${t.notes?`<p style="white-space:pre-wrap;max-width:65ch;overflow-wrap:anywhere">${esc(t.notes)}</p>`:''}
<div class="acts"><button class="main" data-k="fin" data-tick="${esc(t.id)}">Mark done</button>${s.o.length>1?`<button class="edge" data-k="skip" data-skip="${esc(t.id)}">Skip for now</button>`:''}<button class="edge" data-k="hedit" data-edit="${esc(t.id)}">Edit</button></div>`:`<p class="now">Nothing open here</p><p>Add the next step below to keep this moving.</p>`}
<div class="foot"><div class="clock"><output id="clock">${clock()}</output><button class="edge" data-k="timer" data-timer>${timer.end?'Pause':secs()<1500&&secs()?'Resume':'Start timer'}</button>${timer.end||secs()<1500?'<button data-k="reset" data-reset>Reset</button>':''}</div><div>${pips(a,s.wk)}<div><small>${lastText(s)}</small></div></div></div>${quiet.length?`<p style="margin:20px 0 0"><b>No next step yet for:</b> ${esc(quiet.join(', '))}</p>`:''}</div>`}
const kindShort=t=>({'Business development':'BD',Delivery:'Del'})[kindName(t)]||kindName(t);
const rowHtml=t=>`<li class="${t.done?'done':''}" style="--c:${col(t)}"><button class="tick" data-k="t-${esc(t.id)}" data-tick="${esc(t.id)}" aria-label="${t.done?'Reopen':'Finish'} ${esc(t.title)}"><i>${t.done?'✓':''}</i></button><div class="row" data-edit="${esc(t.id)}"><button class="ttl" data-k="e-${esc(t.id)}" data-edit="${esc(t.id)}">${esc(t.title)}${t.notes?`<span class="note">${esc(t.notes)}</span>`:''}</button><span class="tags">${t.due&&!t.done?`<span class="${gap(t.due)<0?'late':''}">${dueText(t.due)}</span>`:''}${t.done?`<span>${new Date(t.done).toLocaleDateString(undefined,{day:'numeric',month:'short'})}</span>`:`<button class="u ${LAB[t.urgency]?t.urgency:'soon'}" data-k="u-${esc(t.id)}" data-urg="${esc(t.id)}" aria-haspopup="menu" aria-label="Urgency: ${LAB[t.urgency]||'Soon'}. Change">${LAB[t.urgency]||'Soon'}</button>`}${mine(t)||isKind(focus)||!t.kind?'':`<abbr title="${esc(kindName(t))}">${esc(kindShort(t))}</abbr>`}${world()=='personal'||focus&&!isKind(focus)?'':t.area?`<em>${esc(clientName(t))}</em>`:'<span class="late nc">No client</span>'}</span></div>${focus&&!t.done&&queue()[0]?.id!=t.id?`<button data-k="p-${esc(t.id)}" data-pin="${esc(t.id)}">Do next</button>`:''}</li>`;
/* one or two taps give a captured thought its client and type */
let half={};
function sortHtml(t){const id=esc(t.id);if(half[t.id])return`<div class="sorts">${['bizdev','delivery'].map(k=>`<button data-k="sk-${id}-${k}" data-sortk="${k}" data-id="${id}" style="--c:${COLORS[area(k).color][1]}">${esc(area(k).name)}</button>`).join('')}<button class="pl" data-k="sb-${id}" data-sortk="" data-id="${id}">Back</button></div>`;
  return`<div class="sorts">${[...clients(),area('personal')].map(a=>`<button data-k="sa-${id}-${esc(a.id)}" data-sorta="${esc(a.id)}" data-id="${id}" style="--c:${COLORS[a.color][1]}">${esc(a.name)}</button>`).join('')}<button class="pl" data-k="sn-${id}" data-edit="${id}">Other…</button></div>`}
function sortTo(id,a,k){delete half[id];const t=tasks.find(t=>t.id==id);if(!t)return;const was={area:t.area,kind:t.kind};save(T,id,'update',{area:a,kind:a=='personal'?'':k}).then(ok=>ok&&say('Moved to '+area(a).name+(a=='personal'?'':', '+area(k).name.toLowerCase()),()=>save(T,id,'update',was)))}
function drawList(){
  const fk=$('fk').hidden?'':$('fk').value;let g=$('group').value;if(g=='area'&&focus&&!isKind(focus)||g=='kind'&&isKind(focus))g='urgency';
  const pass=t=>(focus?has(focus,t):inLens(t))&&(!fk||t.kind==fk);
  const o=open().filter(pass),d=tasks.filter(t=>t.done&&pass(t)).sort((a,b)=>b.done-a.done);
  const key=t=>{if(g=='area')return clientName(t);if(g=='kind')return mine(t)?area('personal').name:kindName(t);if(g=='due'){if(!t.due)return'No date';const x=gap(t.due);return x<0?'Late':x==0?'Today':x<7?'Next 7 days':'After that'}return LAB[t.urgency]||'Soon'};
  const ord=g=='due'?['Late','Today','Next 7 days','After that','No date']:g=='area'?['No client',...clients().map(a=>a.name),area('personal').name]:g=='kind'?['bizdev','delivery','personal'].map(i=>area(i).name):Object.values(LAB);
  const m={},pile=o.filter(t=>!t.area);o.forEach(t=>t.area&&(m[key(t)]??=[]).push(t));
  $('list').innerHTML=(gotT&&!o.length?`<div class="empty"><b>${fk?'No open tasks match':tasks.length?'All clear':'Your list is empty'}</b>${fk?'Try a different type of work.':tasks.length?'Everything here is finished.':'Tap + Task to add your first. It will appear on the radar, closer to the middle as its date approaches. Tap a slice or a client to hide the rest.'}</div>`:'')+
    (pile.length?`<section class="pile"><h3>To sort <span>${pile.length}</span></h3><ul>${pile.map(t=>rowHtml(t).replace(/<\/li>$/,sortHtml(t)+'</li>')).join('')}</ul></section>`:'')+Object.keys(m).sort((a,b)=>ord.indexOf(a)-ord.indexOf(b)).map(k=>`<section><h3>${esc(k)} <span>${m[k].length}</span></h3><ul>${m[k].map(rowHtml).join('')}</ul></section>`).join('')+
    (showDone&&d.length?`<section><h3>Finished <span>${d.length}</span></h3><ul>${d.slice(0,doneMax).map(rowHtml).join('')}</ul>${d.length>doneMax?'<button data-k="older" data-older>Show older</button>':''}</section>`:'');
  $('more').hidden=!d.length;$('more').textContent=showDone?'Hide finished':`Show ${d.length} finished`}
function fill(sel,keep){let v=keep??sel.value;const as=[...clients(),area('personal')];
  if(raw[v]?.archived)as.push(area(v));if(!as.some(a=>a.id==v))v='';
  const h=(v?'':'<option value="">Choose a client</option>')+as.map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')+'<option value="+new">Add a client…</option>';if(sel._h!=h){sel.innerHTML=h;sel._h=h}sel.value=v;kinds()}
function kinds(){$('e-kl').hidden=$('e-area').value=='personal'}
let areaFor=null;const newFrom=(sel,back)=>{fill(sel,back);openArea(null);areaFor=sel};
/* events: one document each; a yearly one is worked out for whichever year is shown */
let events=[],E,evOpen=false,evEdit=null,pastOpen=false,month=plus(0).slice(0,7),evView=pref.get('evv','list'),evWho=pref.get('evw','all');
const add=(d,k)=>{const x=local(d);x.setDate(x.getDate()+k);return ymd(x)},apart=(a,b)=>Math.round((local(b)-local(a))/864e5),isDay=d=>/^\d{4}-\d\d-\d\d$/.test(d||'');
const evCol=e=>e.area=='work'?'#d3dad6':COLORS[area(e.area).color][1],evName=e=>e.area=='work'?'Work':area(e.area).name;
const evIn=(e,w)=>w=='all'||(w=='work'?e.area!='personal':e.area==w);
function inYear(e,y){const len=Math.max(0,apart(e.date,e.end||e.date)),md=e.date.slice(5),a=y+'-'+(md=='02-29'&&new Date(y,2,0).getDate()<29?'02-28':md);return{e,a,b:add(a,len)}}
function times(e,from,to){if(!e.yearly)return e.date<=to&&(e.end||e.date)>=from?[{e,a:e.date,b:e.end||e.date}]:[];
  const out=[],y0=+e.date.slice(0,4);for(let y=Math.max(y0,+from.slice(0,4)-1);y<=+to.slice(0,4);y++){const o=inYear(e,y);if(o.a<=to&&o.b>=from)out.push(o)}return out}
const byDay=(x,y)=>x.a.localeCompare(y.a)||(x.e.time||'').localeCompare(y.e.time||'')||x.e.title.localeCompare(y.e.title);
function coming(w){const t=plus(0);return events.filter(e=>evIn(e,w)).map(e=>e.yearly?times(e,t,add(t,800))[0]:times(e,t,'9999-12-31')[0]).filter(Boolean).sort(byDay)}
const until=o=>{const g=gap(o.a);return g<0?gap(o.b)>=0?'On now':g>-60?n(-g,'day')+' ago':n(Math.round(-g/30.4),'month')+' ago':g==0?'Today':g==1?'Tomorrow':g<21?`In ${g} days`:g<70?`In ${Math.round(g/7)} weeks`:`In ${Math.round(g/30.4)} months`};
const fmt=(d,o)=>local(d).toLocaleDateString(undefined,o),clockOf=t=>{const[h,m]=t.split(':');return new Date(2000,0,1,h,m).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'})};
const evRow=o=>`<button class="ev" data-k="v-${esc(o.e.id)}" data-ev="${esc(o.e.id)}" style="--c:${evCol(o.e)}"><i>${fmt(o.a,{weekday:'short'})}<b>${+o.a.slice(8)}</b>${fmt(o.a,{month:'short'})}</i><span><b>${esc(o.e.title)}</b><small>${esc([evName(o.e),o.b>o.a&&'until '+fmt(o.b,{weekday:'short',day:'numeric',month:'short'}),o.e.time&&clockOf(o.e.time),o.e.yearly&&'every year'].filter(Boolean).join(', '))}</small>${o.e.notes?`<small class="note">${esc(o.e.notes)}</small>`:''}</span><em>${until(o)}</em></button>`;
function whoList(sel,head,v){const h=head+clients().map(a=>`<option value="${esc(a.id)}">${esc(a.name)}</option>`).join('')+(raw[v]?.archived?`<option value="${esc(v)}">${esc(area(v).name)}</option>`:'')+(sel.id=='v-area'?'<option value="+new">Add a client…</option>':'');if(sel._h!=h){sel.innerHTML=h;sel._h=h}sel.value=v;if(sel.selectedIndex<0)sel.selectedIndex=0}
const fillEv=v=>whoList($('v-area'),`<option value="personal">${esc(area('personal').name)}</option><option value="work">Work, no client</option>`,v??$('v-area').value);
function drawNext(){const o=coming(lens)[0];$('next').hidden=!o;$('next').innerHTML=o?`<button data-k="nx" data-l="events"><b>${esc(o.e.title)}</b> ${until(o).replace(/^./,c=>c.toLowerCase())}</button>`:''}
function drawEvents(){
  if(gotA&&!/^(all|work|personal)$/.test(evWho)&&!clients().some(a=>a.id==evWho))evWho='all';
  whoList($('evw'),`<option value="all">All events</option><option value="work">All work</option><option value="personal">${esc(area('personal').name)}</option>`,evWho);
  document.querySelectorAll('#evv button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.v==evView));
  if(evView=='list'){const m={},t=plus(0),past=events.filter(e=>!e.yearly&&evIn(e,evWho)&&(e.end||e.date)<t).map(e=>({e,a:e.date,b:e.end||e.date})).sort((x,y)=>byDay(y,x)),up=coming(evWho);
    up.forEach(o=>(m[(o.a<t?t:o.a).slice(0,7)]??=[]).push(o));
    $('evs').innerHTML=(up.length?Object.keys(m).sort().map(k=>`<section><h3>${fmt(k+'-01',{month:'long',year:'numeric'})}</h3>${m[k].map(evRow).join('')}</section>`).join(''):gotE?`<div class="empty"><b>No events coming up</b>Add the dates you can’t afford to miss: launches, renewals, conferences, birthdays, holidays.</div>`:'')+
      (past.length?`<button data-k="past" data-past style="margin-top:22px;border:1px solid var(--line)">${pastOpen?'Hide past events':`Show ${n(past.length,'past event')}`}</button>${pastOpen?`<section>${past.map(evRow).join('')}</section>`:''}`:'')+'';return}
  const first=month+'-01',start=add(first,-((local(first).getDay()+6)%7)),last=ymd(new Date(+month.slice(0,4),+month.slice(5),0,12)),cells=Math.ceil((apart(start,last)+1)/7)*7,stop=add(start,cells-1);
  const occ=events.filter(e=>evIn(e,evWho)).flatMap(e=>times(e,start,stop)).sort(byDay),inMon=occ.filter(o=>o.a<=last&&o.b>=first);
  $('evs').innerHTML=`<div class="mon"><h2 aria-live="polite">${fmt(first,{month:'long',year:'numeric'})}</h2><button data-k="mp" data-mon="-1" aria-label="Previous month">‹</button><button data-k="mt" data-mon="0">Today</button><button data-k="mn" data-mon="1" aria-label="Next month">›</button></div><div class="cal">${Array.from({length:7},(_,i)=>`<b>${fmt(add(start,i),{weekday:'short'})}</b>`).join('')}${Array.from({length:cells},(_,i)=>{const d=add(start,i),on=occ.filter(o=>o.a<=d&&o.b>=d);
    return`<div class="day${d.slice(0,7)==month?'':' out'}${d==plus(0)?' now':''}${on.length?' has':''}"${on.length?` style="--c:${evCol(on[0].e)}"`:''}><button class="num" data-k="n-${d}" data-newev="${d}" aria-label="Add event on ${fmt(d,{weekday:'long',day:'numeric',month:'long'})}"><span>${+d.slice(8)}</span></button>${on.map(o=>`<button class="chip" data-k="h-${d}-${esc(o.e.id)}" data-ev="${esc(o.e.id)}" style="--c:${evCol(o.e)}" title="${esc(o.e.title)}"><span>${esc(o.e.title)}</span></button>`).join('')}</div>`}).join('')}</div>
    <section>${inMon.length?`<h3>${fmt(first,{month:'long'})} <span>${inMon.length}</span></h3>${inMon.map(evRow).join('')}`:`<p>Nothing in ${fmt(first,{month:'long'})}. Tap a day to add an event.</p>`}</section>`}
function openEv(id,v){const e=events.find(e=>e.id==id);if(id&&!e&&!v)return;evEdit=id;
  v??=e?[e.title,e.date,e.end||'',e.time||'',e.notes||'',e.area,!!e.yearly]:['','','','','',evOpen&&evWho!='all'?evWho:!evOpen&&lens!='all'?lens:pref.get('eva','personal'),false];
  $('vdh').textContent=id?'Edit event':'Add an event';['title','date','end','time','notes'].forEach((k,i)=>$('v-'+k).value=v[i]);fillEv(v[5]);$('v-yearly').checked=v[6];$('v-err').hidden=true;$('v-del').hidden=!id;$('vd').showModal()}
function draw(){
  const k=document.activeElement?.dataset?.k;
  if(focus&&gotA&&!areas().some(a=>a.id==focus)){focus=null;history.replaceState(null,'','#all')}
  $('overview').hidden=!!focus;$('hero').hidden=!focus;$('map').hidden=$('tasks').hidden=evOpen;$('events').hidden=!evOpen;focus?drawHero():drawMap();if(evOpen)drawEvents();else if(!focus)drawNext();if($('vd').open)fillEv();
  const me=world()=='personal';$('fk').hidden=me||isKind(focus);const gp=pref.get('group','urgency');for(const k of['area','kind'])$('group').querySelector(`[value=${k}]`).hidden=me;$('group').value=me&&/area|kind/.test(gp)?'urgency':gp;fill($('e-area'));drawList();
  if(k)[...document.querySelectorAll('[data-k]')].find(e=>e.dataset.k==k)?.focus({preventScroll:true})}
function route(){const m=/^#focus-(.+)$/.exec(location.hash),was=focus;focus=m?m[1]:null;evOpen=location.hash=='#events';if(focus!=was){pin=null;skipped=[]}draw()}
const goTo=id=>{location.hash=id=='events'?id:id?'focus-'+id:'all';scrollTo(0,0)};

/* actions */
/* quick add: reads a thought the way it would be said aloud */
const DAYS=['sunday','monday','tuesday','wednesday','thursday','friday','saturday'],MON=['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'],NUM={a:1,an:1,one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10};
const MRE='(january|jan|february|feb|march|mar|april|apr|may|june|jun|july|jul|august|aug|september|sept|sep|october|oct|november|nov|december|dec)';
function dayOf(n,m){const i=MON.indexOf(m.slice(0,3).toLowerCase()),now=today();n=+n;for(let y=now.getFullYear();y<now.getFullYear()+2;y++){const d=new Date(y,i,n,12);if(d.getMonth()==i&&d.getDate()==n&&ymd(d)>=plus(0))return ymd(d)}return''}
/* the client named in a sentence, also when spelled out ("D A A") or possessive */
function clientIn(s){const loose=x=>x.toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim(),words=' '+loose(s)+' ',run=' '+loose(s).replace(/\b(\p{L}) (?=\p{L}\b)/gu,'$1')+' ';
  return clients().sort((a,b)=>b.name.length-a.name.length).find(a=>{const k=loose(a.name);return k&&(words.includes(' '+k+' ')||run.includes(' '+k+' ')||words.includes(' '+k+' s '))})}
function hear(text){
  const o=parse(text,{area:'',kind:'',urgency:'',due:''});let s=' '+o.title+' ';
  s=s.replace(/^\s*(?:(?:please|ok|okay|hey)[\s,]+)*(?:remind me to|remember to|i(?: need|'ve got|’ve got| have) to|i must|don['’]?t forget to|(?:add|new) (?:a )?task(?: to)?:?|to ?do:?)\s+/i,' ');
  /* take a phrase out of the title when it is clearly an aside: at either end, or after "by", "on" and so on */
  const take=(re,f,free)=>{s=s.replace(re,(m,...a)=>{const at=a.find(x=>typeof x=='number'),v=f(...a);if(!v)return m;const edge=!s.slice(0,at).trim()||!s.slice(at+m.length).replace(/[.,!]/g,'').trim();return free||edge||/^\s*(by|on|due|before|for|next|in)\s/i.test(m)?' ':m})};
  take(/\s(?:it['’]?s |very |really )?(?:urgent(?:ly)?|asap|a\.s\.a\.p\.?|high priority)(?=[\s,.:!])[,.:!]*/i,()=>o.urgency||='urgent');
  take(/\s(?:no rush|no hurry|low priority|whenever|not urgent)(?=[\s,.:!])[,.:!]*/i,()=>o.urgency='later');
  const P='\\s(?:(?:due|by|on|before|for|this)\\s+)*',E='(?=[\\s,.!?])[,]?',R=b=>new RegExp(P+b+E,'i'),when=(re,f,free)=>{if(!o.due)take(re,(...a)=>o.due=f(...a),free)};
  when(R('(?:the )?day after tomorrow'),()=>plus(2),1);when(R('(today|tonight|tomorrow)'),w=>plus(/tomorrow/i.test(w)?1:0),1);
  when(R('(\\d{1,2})(?:st|nd|rd|th)?(?: of)? '+MRE),dayOf,1);when(R(MRE+' (?:the )?(\\d{1,2})(?:st|nd|rd|th)?'),(m,d)=>dayOf(d,m),1);
  when(new RegExp('\\sin (\\d{1,2}|'+Object.keys(NUM).join('|')+') (day|week)s?(?: time)?'+E,'i'),(n,u)=>plus((NUM[n.toLowerCase()]||+n)*(/week/i.test(u)?7:1)),1);
  when(R('next week'),()=>plus((8-today().getDay())%7||7));
  when(R('next ('+DAYS.join('|')+')'),w=>{const t=(today().getDay()+6)%7;return plus(7-t+(DAYS.indexOf(w.toLowerCase())+6)%7)},1);
  when(R('('+DAYS.join('|')+')'),w=>plus((DAYS.indexOf(w.toLowerCase())-today().getDay()+7)%7||7));
  if(!o.kind)take(/\s(?:for )?(?:bd|b\.d\.|biz ?dev|business development)(?=[\s,.:!])[,.:!]*/i,()=>o.kind='bizdev',1);
  if(!o.area&&!o.fresh){const c=clientIn(s);
    if(c){o.area=c.id;if(!o.kind)take(/\s(?:for )?delivery(?=[\s,.:!])[,.:!]*/i,()=>o.kind='delivery')}else take(/\s(?:it['’]?s )?personal(?=[\s,.:!])[,.:!]*/i,()=>o.area='personal')}
  s=s.replace(/\s+/g,' ').replace(/\s+([,.!?])/g,'$1').replace(/^[\s,.:;-]+|[\s,:;.-]+$/g,'').replace(/^(?:and|to)\s+/i,'');
  o.title=s.replace(/^./u,c=>c.toUpperCase());return o}
const BDISH=/\b(proposals?|pitch|tender|rfp|rfi|rfq|bid|intro(?:duction)?|leads?|prospects?|quote|coffee|lunch|dinner|meet|catch ?up|follow ?up|renewal|upsell|network)\b/i;
const guess=(p,a)=>p.kind||(a&&a!='personal'?BDISH.test(p.title)?'bizdev':pref.get('kind','bizdev'):'');
/* starting with the word "event" makes an event: null when it isn't one, date '' when no day was given */
const EV=/^\s*(?:(?:please|ok|okay|hey|add|create|new|an?)[\s,]+)*event\b[\s,:;.–-]*/i,WORKISH=/\b(work|client|conference|workshop|board|agm|webinar|seminar|summit|offsite|deadline|launch|trade show)\b/i,LATEISH=/\b(tonight|evening|night|dinner|drinks|party|gig|concert|theatre)\b/i;
const M0=MRE.replace('(','(?:'),WD='(?:'+DAYS.join('|')+')',NO='(?:\\d{1,2}|'+Object.keys(NUM).join('|')+')',ORD='(?:st|nd|rd|th)?',TO='\\s*(?:to|until|till|through|and|-|–)\\s*(?:the )?',YR='(?:,? (?:20\\d\\d))?';
const FIXED=`(?:${WD},? (?:the )?)?(?:(?:the )?\\d{1,2}${ORD}(?: of)? ${M0}${YR}|${M0} (?:the )?\\d{1,2}${ORD}${YR}|\\d{1,2}/\\d{1,2}(?:/\\d{2,4})?)`,LOOSE=`(?:today|tonight|(?:the )?day after tomorrow|tomorrow|(?:(?:this|next|the) )?weekend|next week|${WD} the \\d{1,2}(?:st|nd|rd|th)|(?:(?:next|this) )?${WD}|in ${NO} (?:day|week|month)s?(?: time)?|the \\d{1,2}(?:st|nd|rd|th))`;
function dayFrom(w,after){w=w.toLowerCase();const base=after||plus(0),num=x=>NUM[x]||+x,make=(y,m,d)=>{const x=new Date(y,m,d,12);return x.getMonth()==m&&x.getDate()==d?ymd(x):''},y0=+base.slice(0,4);let m;
  const near=(mo,d)=>[y0,y0+1,y0+2,y0+3,y0+4].map(y=>make(y,mo,d)).find(x=>x&&x>=base)||'';
  if(m=/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/.exec(w)){let d=+m[1],mo=+m[2];if(mo>12)[d,mo]=[mo,d];return m[3]?make(+m[3]+(m[3].length==2?2000:0),mo-1,d):near(mo-1,d)}
  if(m=new RegExp(M0).exec(w)){const mo=MON.indexOf(m[0].slice(0,3)),y=/\b20\d\d\b/.exec(w),d=+/\b(\d{1,2})(?:st|nd|rd|th)?\b/.exec(w.replace(/\b20\d\d\b/,''))[1];return y?make(+y[0],mo,d):near(mo,d)}
  if(/day after/.test(w))return plus(2);if(/tomorrow/.test(w))return plus(1);if(/today|tonight/.test(w))return plus(0);
  const dow=local(base).getDay();
  if(/weekend/.test(w)){const k=(6-dow+7)%7;return add(base,/next/.test(w)?k+7:k)}
  if(m=/(\d{1,2})(?:st|nd|rd|th)/.exec(w)){for(let i=0;i<13;i++){const x=make(y0,0,1)&&new Date(y0,+base.slice(5,7)-1+i,1),d=make(x.getFullYear(),x.getMonth(),+m[1]);if(d&&d>=base)return d}return''}
  if(m=/^in (\S+) (day|week|month)/.exec(w)){const k=num(m[1]);if(m[2]!='month')return plus(k*(m[2]=='week'?7:1));const x=today(),d=x.getDate();x.setDate(1);x.setMonth(x.getMonth()+k);return make(x.getFullYear(),x.getMonth(),Math.min(d,new Date(x.getFullYear(),x.getMonth()+1,0).getDate()))}
  if(/next week/.test(w))return plus((8-dow)%7||7);
  const i=DAYS.findIndex(d=>w.includes(d));if(i<0)return'';if(!after&&/next/.test(w))return plus(7-(dow+6)%7+(i+6)%7);return add(base,(i-dow+7)%7||7)}
function hearEvent(text){if(!EV.test(text))return null;
  const o=parse(text.replace(EV,''),{area:'',kind:'',urgency:'',due:''}),e={title:'',date:o.due,end:'',time:'',area:o.area,fresh:o.fresh,yearly:false};let s=' '+o.title.replace(/\b([ap])\.\s?m\b\.?/gi,'$1m')+' ';
  const late=LATEISH.test(s),cut=(re,f)=>{const m=new RegExp(re,'i').exec(s);if(!m||f(m)===false)return false;s=s.slice(0,m.index)+' '+s.slice(m.index+m[0].length);return true};
  cut('[\\s,]+(?:and )?(?:it )?(?:repeats |repeating )?(?:every year|each year|yearly|annually)\\b',()=>{e.yearly=true});
  /* the time, without mistaking "14 to 16 March" for one */
  const at=(h,m,half)=>{h=+h;m=+(m||0);if(h>23||m>59||half&&(h>12||!h))return false;if(/p/i.test(half||''))h=h%12+12;else if(/a/i.test(half||''))h%=12;else if(h&&h<12&&!/\bmorning\b/i.test(s)&&(h<8||late))h+=12;e.time=pad(h)+':'+pad(m)},n=x=>NUM[x.toLowerCase()]||+x;
  cut('(?:\\b(?:at|from|between) )?(?<![\\w:/])(\\d{1,2})(?:[:.](\\d\\d))? ?(am|pm)?\\s*(?:to|until|till|and|-|–)\\s*(\\d{1,2})(?:[:.]\\d\\d)? ?(am|pm)\\b',m=>at(m[1],m[2],m[3]||(+m[1]%12>+m[4]%12?'am':m[5])))||
  cut('(?:\\b(?:at|from) )?(?<![\\w:/])(\\d{1,2})(?:[:.](\\d\\d))? ?(am|pm)\\b',m=>at(m[1],m[2],m[3]))||
  cut('(?:\\b(?:at|from) )?(?<![\\w:/])(\\d{1,2}):(\\d\\d)(?:\\s*(?:to|until|till|-|–)\\s*\\d{1,2}:\\d\\d)?\\b',m=>{if(m[1][0]=='0'){if(+m[2]>59)return false;e.time=m[1]+':'+m[2]}else return at(m[1],m[2])})||
  cut(`(?:\\bat )?\\b(half|quarter) (past|to) (${NO})\\b`,m=>{const q=/half/i.test(m[1])?30:/to/i.test(m[2])?-15:15,h=n(m[3]);return q<0?at(h==1?12:h-1,45,h==1?'pm':''):at(h,q)})||
  cut(`\\b(?:at )?(${NO}) o['’]?clock\\b`,m=>at(n(m[1])))||cut('\\b(?:at )?(?:noon|midday)\\b',()=>{e.time='12:00'})||
  cut(`\\bat (${NO})(?=\\s*(?:$|[,.]|\\d|(?:on|this|next|tomorrow|today|tonight|in the|every|for|with|${WD})\\b))`,m=>at(n(m[1])));
  cut('[\\s,]+in the (?:morning|afternoon|evening)\\b',()=>{});
  /* the day or days */
  const B='(?:\\b(?:on|from|for|at|starting|this|by|between)[\\s,]+)*(?<![\\w/])',Z='(?![\\w/])(?: (?:morning|afternoon|evening|night)\\b)?',span=m=>{const a=dayFrom(m[1]),b=a&&dayFrom(m[2],a);if(!b)return false;e.date=a;e.end=b>a?b:''},one=m=>{const d=dayFrom(m[1]);if(!d)return false;e.date=d;if(/weekend/i.test(m[1]))e.end=add(d,1)};
  if(!e.date){
    cut(`${B}(?:${WD},? )?(?:the )?(\\d{1,2})${ORD}${TO}(?:${WD},? (?:the )?)?(\\d{1,2})${ORD}(?: of)? (${M0}${YR})${Z}`,m=>{const b=dayFrom(m[2]+' '+m[3]);if(!b||+m[1]>+m[2])return false;e.date=b.slice(0,8)+pad(+m[1]);e.end=b>e.date?b:''})||
    cut(`${B}(${M0}) (?:the )?(\\d{1,2})${ORD}${TO}(\\d{1,2})${ORD}(${YR})${Z}`,m=>{const b=dayFrom(m[1]+' '+m[3]+m[4]);if(!b||+m[2]>+m[3])return false;e.date=b.slice(0,8)+pad(+m[2]);e.end=b>e.date?b:''})||
    cut(`${B}(${FIXED})${TO}(${FIXED}|${LOOSE})${Z}`,span)||cut(`${B}(${LOOSE})${TO}(${FIXED}|${LOOSE})${Z}`,span)||cut(`${B}(${FIXED})${Z}`,one)||cut(`${B}(${LOOSE})${Z}`,one)}
  if(e.date&&!e.end)cut(`[\\s,]+for (${NO}) (day|night|week)s?\\b`,m=>{const k=n(m[1])*(/week/i.test(m[2])?7:1)-(/night/i.test(m[2])?0:1);e.end=k>0?add(e.date,k):''});
  if(!e.area&&!e.fresh){const c=clientIn(s);if(c)e.area=c.id;else if(!cut('[\\s,]+(?:it[\'’]?s )?personal(?=[\\s,.!]*$)',()=>{e.area='personal'}))e.area=WORKISH.test(s)?'work':''}
  s=s.replace(/\s+/g,' ').replace(/\s+([,.!?])/g,'$1').replace(/([,.])(?:\s*[,.])+/g,'$1');for(let was;was!=s;){was=s;s=s.replace(/^[\s,.:;–-]+|[\s,:;.–-]+$/g,'').replace(/^(?:for|on|called|is|to|about|and)\s+/i,'').replace(/\s+(?:on|at|from|for|is|the|and|this)$/i,'')}
  if(/\b(birthday|anniversary)$/i.test(s)&&!e.end)e.yearly=true;if(e.yearly&&e.end&&apart(e.date,e.end)>300)e.yearly=false;
  e.title=s.replace(/^./u,c=>c.toUpperCase())||'Event';return e}
const evSays=e=>{const f=d=>local(d).toLocaleDateString(undefined,{weekday:'short',day:'numeric',month:'short',...(d.slice(0,4)!=plus(0).slice(0,4)?{year:'numeric'}:{})});return e.title+', '+f(e.date)+(e.end?' to '+f(e.end):'')+(e.time?', '+new Date(e.date+'T'+e.time).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}):'')+(e.yearly?', every year':'')};
/* a task or event said to Siri; the file name holds when */
function spoken(text,name){const d=/^(\d{4})-?(\d\d)-?(\d\d)/.exec(name),day=d&&new Date(+d[1],d[2]-1,+d[3],12),when=Date.parse(name)||+day||Date.now();
  said=+day||when;let p,e;try{const t=text.replace(/\s+/g,' ').slice(0,1000);e=hearEvent(t);p=e?{title:t,area:'',kind:''}:hear(t)}finally{said=null}
  if(e?.date&&!e.fresh)return{list:'events',title:e.title.slice(0,200),date:e.date,end:e.end,time:e.time,area:e.area||'personal',yearly:e.yearly,notes:e.title.length>200?text.slice(0,5000):'',created:Math.min(when,Date.now())};
  const a=p.fresh?'':p.area,full=p.title||text.replace(/\s+/g,' ');
  return{title:full.slice(0,300),area:a,kind:a=='personal'?'':guess(p,a),urgency:p.urgency||'soon',due:p.due||'',notes:full.length>300?text.slice(0,5000):'',done:0,created:Math.min(when,Date.now())}}
let hand={},kFresh='';
function quick(){const t=$('k-text').value,ev=hearEvent(t),p=ev||hear(t),w=world(),ctx=focus&&!isKind(focus)?focus:w=='personal'?'personal':'';kFresh=p.fresh||'';
  const a=hand.area??(p.fresh?'+fresh':p.area||ctx),h=(ev?'<option value="work">Work, no client</option>':'<option value="">To sort</option>')+(p.fresh?`<option value="+fresh">New: ${esc(p.fresh)}</option>`:'')+clients().map(c=>`<option value="${esc(c.id)}">${esc(c.name)}</option>`).join('')+`<option value="personal">${esc(area('personal').name)}</option><option value="+new">Add a client…</option>`,sel=$('k-area');
  if(sel._h!=h){sel.innerHTML=h;sel._h=h}sel.value=a;if(sel.selectedIndex<0)sel.value=ev?(w=='work'?'work':'personal'):'';
  $('k-urg').hidden=!!ev;$('qdh').textContent=ev?'New event':'What’s on your mind?';
  if(ev){$('k-kind').hidden=true;if(hand.due!=null&&hand.due!=ev.date){ev.date=hand.due;ev.end=''}$('k-due').value=ev.date;ev.isEvent=true;$('k-as').textContent=ev.date?'Event: '+evSays(ev):'Which day is it? Say or pick a date.';return ev}
  $('k-kind').hidden=sel.value=='personal';$('k-kind').value=hand.kind??(p.kind||(isKind(focus)?focus:guess(p,sel.value)));
  $('k-urg').value=hand.urg??(p.urgency||'soon');$('k-due').value=hand.due??p.due;
  $('k-as').textContent=!p.title?'Say who, when and if it’s urgent, or just the thought. Start with “event” to add an event.':p.title!=t.trim()?'Saves as: '+p.title:sel.value?'':'No client spotted, so it will wait in To sort.';return p}
function openQuick(){hand={};$('k-text').value=pref.get('draft','');quick();$('qd').showModal();$('k-text').focus()}
function keepQuick(more){const p=quick();if(!p.title){$('k-text').focus();return}
  if(!ready||!gotA){$('k-as').textContent='Still connecting to your saved list. Try again in a moment.';return}
  if(p.isEvent&&!p.date){$('k-due').focus();return}
  let a=$('k-area').value;const k=$('k-kind').value;if(a=='+fresh')a=addArea(kFresh,null,0);const id=newId(p.isEvent?'v':'t'),text=$('k-text').value;
  if(p.isEvent)save(E,id,'set',{title:p.title.slice(0,200),date:p.date,end:p.end,time:p.time,area:a||'personal',yearly:p.yearly,notes:'',created:Date.now()}).then(ok=>{if(!ok){pref.set('draft',text);return}say('Event added: '+evSays(p),()=>save(E,id,'delete'))});
  else save(T,id,'set',{title:p.title,area:a,kind:a=='personal'?'':k||(a?'bizdev':''),urgency:$('k-urg').value,due:$('k-due').value,notes:'',done:0,created:Date.now()}).then(ok=>{if(!ok){pref.set('draft',text);return}say(a?'Added to '+area(a).name:'Added to sort later',()=>save(T,id,'delete'))});
  pref.set('draft','');hand={};$('k-text').value='';if(more){quick();$('k-text').focus()}else $('qd').close()}
$('plus').onclick=openQuick;$('k-text').oninput=()=>{pref.set('draft',$('k-text').value);quick()};
for(const[i,k]of[['k-area','area'],['k-kind','kind'],['k-urg','urg'],['k-due','due']])$(i).onchange=()=>{const v=$(i).value;if(v=='+new'){quick();openArea(null);areaFor=$('k-area');return}hand[k]=v;if(k=='kind'&&v&&!isKind(focus))pref.set('kind',v);quick()};
$('qf').onsubmit=e=>{e.preventDefault();keepQuick()};$('k-more').onclick=()=>keepQuick(true);$('k-no').onclick=()=>{pref.set('draft','');$('qd').close()};

/* urgency menu */
let menuFor=null,menuY=0;
function openMenu(b){const t=tasks.find(t=>t.id==b.dataset.urg);if(!t)return;menuFor=t.id;menuY=scrollY;const m=$('um');
  m.innerHTML=Object.keys(LAB).map(u=>`<button role="menuitemradio" aria-checked="${(LAB[t.urgency]?t.urgency:'soon')==u}" data-set2="${u}">${LAB[u]}</button>`).join('')+'<button role="menuitem" data-set2="done">Done</button>';
  m.hidden=false;const r=b.getBoundingClientRect(),w=m.offsetWidth,h=m.offsetHeight;m.style.left=Math.max(8,Math.min(innerWidth-w-8,r.right-w))+'px';m.style.top=(r.bottom+h+8>innerHeight?Math.max(8,r.top-h-6):r.bottom+6)+'px';
  (m.querySelector('[aria-checked=true]')||m.firstChild).focus({preventScroll:true})}
function closeMenu(back){if(!menuFor)return;const id=menuFor;menuFor=null;$('um').hidden=true;if(back)document.querySelector(`[data-k="u-${CSS.escape(id)}"]`)?.focus({preventScroll:true})}
function pickUrgency(u){const id=menuFor,t=tasks.find(t=>t.id==id);closeMenu(true);if(!t)return;if(u=='done')return toggle(id);const was=t.urgency;if(u==was)return;
  save(T,id,'update',{urgency:u}).then(ok=>ok&&say(LAB[u]+': '+t.title.slice(0,60),()=>save(T,id,'update',{urgency:was})))}
addEventListener('click',e=>{if(menuFor&&!$('um').contains(e.target)){e.stopPropagation();e.preventDefault();closeMenu(true)}},true);
addEventListener('scroll',()=>Math.abs(scrollY-menuY)>40&&closeMenu(),{passive:true});addEventListener('resize',()=>closeMenu());
$('um').onkeydown=e=>{const o=[...$('um').children],i=o.indexOf(document.activeElement);if(e.key=='ArrowDown'||e.key=='ArrowUp'){e.preventDefault();o[(i+(e.key=='ArrowDown'?1:-1)+o.length)%o.length].focus()}else if(e.key=='Escape'||e.key=='Tab'){e.preventDefault();e.stopPropagation();closeMenu(true)}};
function toggle(id){const t=tasks.find(t=>t.id==id);if(!t)return;const was=t.done||0,now=was?0:Date.now();
  save(T,id,'update',{done:now}).then(ok=>ok&&now&&say('Finished: '+t.title.slice(0,60),()=>save(T,id,'update',{done:was})))}
function openTask(id,v){const t=tasks.find(t=>t.id==id);if(!t&&!v)return;editing=id;v??=[t.title,t.area,t.urgency,t.auto?'':t.due||'',t.notes||'',t.kind||pref.get('kind','bizdev')];
  fill($('e-area'),v[1]);['title','area','urg','due','notes','kind'].forEach((k,i)=>{if(k!='area'&&v[i]!=null)$('e-'+k).value=v[i]});kinds();$('td').showModal()}
$('sw').innerHTML=COLORS.map(([l,c],i)=>`<label><input type="radio" name="col" id="col-${i}" value="${i}" aria-label="${l}" style="--c:${c}"></label>`).join('');
function openArea(id,v){areaEdit=id;areaFor=null;const used=areas().map(a=>a.color),free=COLORS.findIndex((_,i)=>!used.includes(i)),a=id?area(id):{name:'',goal:0,color:free<0?2:free};v??=[a.name,a.goal,a.color];
  $('adh').textContent=id?'Edit '+a.name:'Add a client';$('a-name').value=v[0];$('a-goal').value=v[1];$('col-'+v[2]).checked=true;$('a-err').hidden=true;$('a-del').hidden=!id||id in BASE;$('ad').showModal()}
document.addEventListener('click',e=>{const b=e.target.closest('button,[data-dot],[data-go],[data-edit]');if(!b)return;const d=b.dataset;
  if(d.sorta){const t=tasks.find(t=>t.id==d.id);if(d.sorta=='personal'||t?.kind)sortTo(d.id,d.sorta,t?.kind);else{half[d.id]=d.sorta;drawList();document.querySelector(`[data-k="sk-${CSS.escape(d.id)}-bizdev"]`)?.focus({preventScroll:true})}}
  else if('sortk'in d){if(d.sortk)sortTo(d.id,half[d.id],d.sortk);else{delete half[d.id];drawList()}}
  else if(d.urg)openMenu(b);else if(d.set2)pickUrgency(d.set2);else if(d.go)goTo(d.go);else if(d.dot){sel=d.dot;drawRadar();document.querySelector(`[data-k="d-${CSS.escape(sel)}"]`)?.focus({preventScroll:true})}else if(d.focus){const t=tasks.find(t=>t.id==d.focus);if(t){goTo(mine(t)?'personal':t.area||t.kind);route();pin=t.id;draw()}}else if('back'in d)goTo();else if(d.set)openArea(d.set);else if('new'in d)openArea(null);
  else if(d.tick)toggle(d.tick);else if(d.edit)openTask(d.edit);
  else if(d.skip){pin=null;skipped=skipped.filter(i=>i!=d.skip).concat(d.skip);draw()}
  else if(d.pin){pin=d.pin;draw();scrollTo({top:0})}
  else if('older'in d){doneMax+=100;drawList()}
  else if('timer'in d){timer=timer.end?{left:secs(),end:0}:{left:0,end:Date.now()+(secs()||1500)*1000};pref.set('timer',timer);draw()}
  else if('reset'in d){timer={left:1500,end:0};pref.set('timer',timer);draw()}
  else if(d.l=='events')goTo('events');
  else if(d.l){lens=d.l;pref.set('lens',lens);if(evOpen){goTo();route()}else draw()}
  else if('newev'in d){openEv(null);if(d.newev)$('v-date').value=d.newev}else if(d.ev)openEv(d.ev)
  else if(d.v){evView=d.v;pref.set('evv',evView);draw()}else if('past'in d){pastOpen=!pastOpen;draw()}
  else if(d.mon){if(d.mon=='0')month=plus(0).slice(0,7);else{const x=local(month+'-01');x.setMonth(x.getMonth()+ +d.mon);month=ymd(x).slice(0,7)}draw()}
  else if('x'in d)b.closest('dialog').close()});
$('toast').lastElementChild.onclick=()=>{const u=undo;$('toast').hidden=true;u?.()};
$('more').onclick=()=>{showDone=!showDone;drawList()};
$('group').onchange=()=>{pref.set('group',$('group').value);drawList()};
$('tf').onsubmit=e=>{e.preventDefault();const title=$('e-title').value.trim();if(!title)return;
  save(T,editing,'update',{title,area:$('e-area').value,kind:$('e-area').value=='personal'?'':$('e-kind').value,urgency:$('e-urg').value,due:$('e-due').value,notes:$('e-notes').value.trim()}).then(ok=>ok&&$('td').close())};
let eWas;$('e-area').onfocus=()=>eWas=$('e-area').value;$('e-area').onchange=()=>{if($('e-area').value=='+new')newFrom($('e-area'),eWas);else{eWas=$('e-area').value;kinds()}};
$('evw').onchange=()=>{evWho=$('evw').value;pref.set('evw',evWho);draw()};
let vWas;$('v-area').onfocus=()=>vWas=$('v-area').value;$('v-area').onchange=()=>{if($('v-area').value=='+new'){fillEv(vWas||'personal');openArea(null);areaFor=$('v-area')}else vWas=$('v-area').value};
$('vf').onsubmit=e=>{e.preventDefault();const bad=m=>{$('v-err').textContent=m;$('v-err').hidden=false},title=$('v-title').value.trim(),date=$('v-date').value,end=$('v-end').value,yearly=$('v-yearly').checked;
  if(!title||!isDay(date))return bad('Give the event a name and a date.');if(end&&end<date)return bad('The last day is before the first day.');if(yearly&&end&&apart(date,end)>300)return bad('A yearly event has to be shorter than that.');
  if(!ready)return bad('Still connecting to your saved list. Try again in a moment.');
  const old=events.find(x=>x.id==evEdit),id=evEdit||newId('v'),area=$('v-area').value;
  save(E,id,'set',{title,date,end:end>date?end:'',time:$('v-time').value,area,yearly,notes:$('v-notes').value.trim(),created:old?.created||Date.now()}).then(ok=>{if(!ok)return bad('That couldn’t be saved. Try again.');$('vd').close();if(!old){pref.set('eva',area);if(evView=='cal'&&evOpen)month=date.slice(0,7);if(evOpen&&!evIn({area},evWho)){evWho='all';pref.set('evw','all')}draw();if(!evOpen)say('Event added: '+title.slice(0,60))}})};
$('v-del').onclick=()=>{const x=events.find(x=>x.id==evEdit);$('vd').close();if(x)save(E,x.id,'delete').then(ok=>ok&&say('Event deleted',()=>save(E,x.id,'set',strip(x))))};
$('e-del').onclick=()=>{const t=tasks.find(t=>t.id==editing);$('td').close();if(t)save(T,t.id,'delete').then(ok=>ok&&say('Task deleted',()=>save(T,t.id,'set',strip(t))))};
const areaErr=m=>{$('a-err').textContent=m;$('a-err').hidden=false};
$('af').onsubmit=e=>{e.preventDefault();const name=$('a-name').value.trim(),goal=Math.min(10,Math.max(0,Math.round(+$('a-goal').value||0))),color=+document.querySelector('[name=col]:checked').value;
  if(!name)return;if(!ready||!gotA)return areaErr('Still connecting to your saved list. Try again in a moment.');
  if(areas().some(a=>a.id!=areaEdit&&slug(a.name)==slug(name)))return areaErr('You already have one with that name.');
  if(areaEdit)save(A,areaEdit,'set',{name,color,goal,created:area(areaEdit).created,archived:false});else{const id=addArea(name,color,goal);if(areaFor==$('k-area')){hand.area=id;quick()}else if(areaFor)areaFor.id=='v-area'?fillEv(id):fill(areaFor,id);draw()}$('ad').close()};
$('a-del').onclick=()=>{const c=open(areaEdit).length,a=area(areaEdit);if(c)return areaErr(`${n(c,'open task')} still here. Finish, move or delete ${c==1?'it':'them'} first.`);
  $('ad').close();const{id,...r}=a;save(A,id,'set',{...r,archived:true}).then(ok=>ok&&say(a.name+' removed',()=>save(A,id,'set',r)))};
addEventListener('keydown',e=>{if((e.key=='Enter'||e.key==' ')&&e.target.closest?.('svg [data-k]')){e.preventDefault();e.target.dispatchEvent(new MouseEvent('click',{bubbles:true}));return}if(document.querySelector('dialog[open]')||e.metaKey||e.ctrlKey||e.altKey)return;const typing=/INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
  if(e.key=='Escape'){if(typing)e.target.blur();else if(focus)goTo()}else if(evOpen){if(!typing&&e.key=='n'){e.preventDefault();openEv(null)}}else if(!typing&&e.key=='n'){e.preventDefault();openQuick()}});
addEventListener('hashchange',route);
$('fk').onchange=drawList;
let day=plus(0);
setInterval(()=>{if(timer.end&&secs()==0){timer={left:1500,end:0};pref.set('timer',timer);say('25 minutes done. Take a break.');draw()}else if(timer.end&&$('clock'))$('clock').textContent=clock();if(day!=plus(0)){day=plus(0);tasks=tasks.map(urgentToday);draw()}},1000);

/* connect, then draw from the copy on this device while GitHub answers */
const note=m=>{$('status').hidden=!m;$('status').firstElementChild.textContent=m||''},S=FocusStore;
const owner=(/^([\w-]+)\.github\.io$/.exec(location.hostname)||[])[1]||'';
$('s-link').href='https://github.com/settings/personal-access-tokens/new?name=Focus+list&description=Lets+Focus+list+save+to+one+private+repository&contents=write'+(owner?'&target_name='+encodeURIComponent(owner):'');
function setup(why){$('plus').hidden=true;$('setup').hidden=false;$('app').hidden=true;note('');if(why)$('s-why').textContent=why;$('s-repo').value||=S.repo()||(owner?owner+'/focus-list-data':'')}
$('s-show').onchange=()=>$('s-key').type=$('s-show').checked?'text':'password';
$('s-form').onsubmit=async e=>{e.preventDefault();const b=$('s-go');b.disabled=true;b.textContent='Connecting…';$('s-err').hidden=true;
  try{await S.connect($('s-repo').value,$('s-key').value);$('s-key').value='';$('s-show').checked=false;$('s-key').type='password';$('setup').hidden=true;$('app').hidden=$('plus').hidden=false;start()}
  catch(x){$('s-err').textContent=x.message;$('s-err').hidden=false}
  b.disabled=false;b.textContent='Connect'};
const syncText=s=>({saved:'Saved to GitHub at '+new Date(s.at).toLocaleTimeString(undefined,{hour:'numeric',minute:'2-digit'}),saving:'Saving…',idle:'Checking for changes…'})[s.kind]||s.message;
$('sync-b').onclick=()=>{$('y-repo').textContent=S.repo();$('y-err').hidden=true;$('y-off').textContent='Remove from this device';$('yd').showModal()};
$('y-now').onclick=()=>S.sync();
$('y-key').onclick=()=>{$('yd').close();setup('Paste a new key. Everything on this device is kept.')};
$('y-copy').onclick=async()=>{try{await navigator.clipboard.writeText(S.backup());$('y-copy').textContent='Copied'}catch{$('y-copy').textContent='Couldn’t copy'}setTimeout(()=>$('y-copy').textContent='Copy a backup',2500)};
$('y-siri').onclick=()=>{$('yd').close();$('gd').showModal();$('gd').scrollTop=0};
$('gd').addEventListener('click',async e=>{const b=e.target.closest('[data-copy]');if(!b)return;const was=b.textContent;try{await navigator.clipboard.writeText(b.dataset.copy=='address'||b.dataset.copy=='auth'?S.siri()[b.dataset.copy]:b.dataset.copy);b.textContent='Copied'}catch{b.textContent='Couldn’t copy'}setTimeout(()=>b.textContent=was,1800)});
$('y-off').onclick=()=>{if($('y-off').textContent=='Yes, remove')return S.disconnect();$('y-err').textContent=S.unsaved()?'Some changes haven’t reached GitHub yet and would be lost.':'This clears the key and list from this device. Your list stays on GitHub.';$('y-err').hidden=false;$('y-off').textContent='Yes, remove'};
let started=false;
function start(){
  if(started)return draw();started=true;route();
  T=S.db.collection('tasks');A=S.db.collection('areas');E=S.db.collection('events');ready=gotA=gotT=gotE=true;note('');
  A.onSnapshot(q=>{raw=Object.fromEntries(q.docs.map(d=>[d.id,d.data()]));draw()});
  E.onSnapshot(q=>{events=q.docs.map(d=>({...d.data(),id:d.id})).filter(e=>isDay(e.date)).map(e=>({...e,title:String(e.title??''),area:e.area||'work',end:isDay(e.end)&&e.end>e.date?e.end:''}));draw()});
  T.onSnapshot(q=>{tasks=q.docs.map(d=>norm({created:0,...d.data(),title:String(d.data().title??''),id:d.id}));draw()});
  S.watch(s=>{$('sync').textContent=$('y-state').textContent=syncText(s);note(s.kind=='auth'?s.message+' Tap “Sync and key” below, then “Use a new key”. Your changes are safe on this device.':s.kind=='bad_file'?s.message:'')});
  S.spoken(spoken,l=>say(l.length>1?l.length+' added from Siri':(l[0].list=='events'?'Event from Siri: ':'From Siri: ')+l[0].title.slice(0,60)));
  S.sync()}
if(S.connected())start();else setup();
if('serviceWorker'in navigator&&location.protocol=='https:')navigator.serviceWorker.register('sw.js').catch(()=>{});
}
