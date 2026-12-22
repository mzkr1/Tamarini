/* Reads a workout plan out of a PDF: training days, exercises, sets x reps, rest, cues, supersets and stretches.
   readPdf()   positioned text of every page, through pdf.js
   parsePlan() that text turned into days with exercises
   matcher()   finds each exercise name in the app's library
   index.html loads this file, and pdf.js, only when a PDF is imported. */

/* ---------- PDF to positioned text ---------- */
const MAX_PAGES=80;
export async function readPdf(L,data){
 const task=L.getDocument({data,isEvalSupported:false,disableFontFace:true}),doc=await task.promise,pages=[];
 try{
  for(let i=1;i<=Math.min(doc.numPages,MAX_PAGES);i++){
   const pg=await doc.getPage(i),vp=pg.getViewport({scale:1}),tc=await pg.getTextContent(),items=[],gaps=[];
   for(const t of tc.items){
    if(!t.str)continue;
    const m=L.Util.transform(vp.transform,t.transform),h=Math.hypot(m[2],m[3]),o={s:t.str,x:m[4],y:m[5],w:t.width,h};
    if(!t.str.trim()){gaps.push(o);continue}
    if(!h||Math.abs(m[1])>Math.abs(m[0])*.2)continue; // rotated text: watermarks, side labels
    items.push(o)}
   for(const g of gaps)for(const o of items)if(Math.abs(o.y-g.y)<o.h*.3){const n=o.h*.15;if(Math.abs(o.x-g.x-g.w)<n)o.sl=1;if(Math.abs(o.x+o.w-g.x)<n)o.sr=1}
   pages.push({w:vp.width,h:vp.height,items});pg.cleanup()}
 }finally{task.destroy()}
 return pages}

/* ---------- lines and cells ---------- */
const RTL=/[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufeff]/;
const dash=t=>t.replace(/[\u2010-\u2015\u2212]/g,'-');
/* Items of one line, left to right on the page, as text in reading order. */
function text(it){
 const cls=t=>RTL.test(t)?'r':/[a-z]/i.test(t)?'l':'n',space=(a,b)=>a.sr||b.sl||b.x-(a.x+a.w)>b.h*.14,runs=[];let ar=0,la=0;
 it.forEach((i,k)=>{const c=cls(i.s),q=runs[runs.length-1];if(c==='r')ar+=i.s.length;if(c==='l')la+=i.s.length;if(q&&(q.c===c&&c!=='n'||!space(it[k-1],i)&&(c==='n'&&q.c!=='r'||q.c==='n'&&c==='l'))){q.it.push(i);if(c!=='n')q.c=c}else runs.push({c,it:[i]})});
 const back=ar>la,o=[];let t='';
 for(const q of back?runs.reverse():runs)o.push(...(q.c==='r'?q.it.reverse():q.it));
 o.forEach((i,k)=>{const p=o[k-1];if(p){const a=it.indexOf(p),b=it.indexOf(i);t+=Math.abs(a-b)===1?(space(it[Math.min(a,b)],it[Math.max(a,b)])?' ':''):' '}t+=i.s});
 return t.normalize('NFKC').replace(/\s+/g,' ').replace(/ ([:,;])/g,'$1').trim()}
const seg=it=>({it,t:text(it),x0:Math.min(...it.map(i=>i.x)),x1:Math.max(...it.map(i=>i.x+i.w)),h:Math.max(...it.map(i=>i.h))});
function toLines(p,pi){
 const out=[];
 for(const i of[...p.items].sort((a,b)=>a.y-b.y||a.x-b.x)){
  let l=null;for(let k=out.length-1;k>=0&&k>out.length-4;k--)if(Math.abs(out[k].y-i.y)<=.3*Math.min(out[k].h,i.h)+.3){l=out[k];break}
  if(l){l.it.push(i);l.h=Math.max(l.h,i.h)}else out.push({p:pi,ph:p.h,y:i.y,h:i.h,it:[i]})}
 for(const l of out){l.it.sort((a,b)=>a.x-b.x);let c=null;const g=[];
  for(const i of l.it){if(c&&i.x-c.end<Math.max(i.h,c.h)*1.1){c.it.push(i);c.end=Math.max(c.end,i.x+i.w)}else g.push(c={it:[i],end:i.x+i.w,h:i.h})}
  l.seg=g.map(z=>seg(z.it));l.t=l.seg.map(s=>s.t).join('  ')}
 return out}
/* Page numbers and running titles: the same words near the edge of several pages. */
function noFurniture(pages){
 const key=l=>l.t.replace(/\d+/g,'#').toLowerCase(),edge=l=>l.y<l.ph*.07||l.y>l.ph*.92,n={};
 for(const p of pages)for(const k of new Set(p.filter(edge).map(key)))n[k]=(n[k]||0)+1;
 return pages.map(p=>p.filter(l=>!(edge(l)&&(n[key(l)]>1||/\bpage\s*#\s*(of|\/)\s*#/.test(key(l))||/^#(\s*\/\s*#)?$/.test(key(l))))))}

/* ---------- table headers ---------- */
const COL=[
 ['name',/^(exercises?|exercise name|movements?|(main |accessory )?lifts?|drills?|activity|name|التمرين|التمارين|تمرين|egzersiz(ler)?|hareket|ڕاهێنان)$/],
 ['sxr',/^(sets?\s*([x×*&\/+-]|and|by)?\s*(reps?|repetitions?|rep range|time|duration|reps?\s*\/\s*time)|volume|scheme|prescription|set\s*x\s*tekrar)$/],
 ['sets',/^((working |# ?|no\.? of )?sets?|rounds?|جولات|الجولات|المجموعات|مجموعات|set sayısı)$/],
 ['reps',/^(reps?|repetitions?|rep range|reps?\s*(\/|or)\s*(time|duration|secs?|distance)|time|duration|تكرار|التكرار|التكرارات|عدات|tekrar(lar)?)( ?\(.*\))?$/],
 ['rest',/^(rest( ?(time|period|between sets))?|راحة|الراحة|dinlenme)( ?\(.*\))?$/],
 ['rpe',/^(rpe|rir|effort|intensity)$/],
 ['load',/^(load|weight|kg|lbs?|% ?1?rm|%|الوزن|ağırlık)( ?\(.*\))?$/],
 ['tempo',/^tempo$/],
 ['note',/^(cues?|notes?|comments?|instructions?|technique|tips?|description|details|form( cues?)?|coaching( cues?| notes?)?|key cues?|ملاحظات|ملاحظة|not(lar)?)$/],
 ['mus',/^(target( muscles?)?|muscles?( groups?)?( worked)?|body ?parts?|focus|العضلة)$/],
 ['day',/^((after |training )?day|session|اليوم|gün)$/],
 ['str',/^(stretch(es|ing)?|mobility)$/],
 ['wk',/^(week|wk|w)\s*\d{1,2}$/],
 ['ord',/^(#|no\.?|order)$/]];
const kind=t=>{t=dash(t).toLowerCase().replace(/[:.*]+$/,'').trim();const c=COL.find(c=>c[1].test(t));return c?c[0]:''};
function header(l){
 if(l.seg.length<2&&l.it.length<2)return null;
 const c=[];for(const s of l.seg){const k=kind(s.t);if(k||s.it.length<2){c.push({k,t:s.t,x0:s.x0,x1:s.x1});continue}
  const q=s.it.map(i=>[kind(i.s),i]);if(q.every(z=>z[0]))for(const[k2,i]of q)c.push({k:k2,x0:i.x,x1:i.x+i.w});else c.push({k:'',x0:s.x0,x1:s.x1})}
 const has=(...k)=>c.some(z=>k.includes(z.k)),known=c.filter(z=>z.k).length;
 if(known<2||known<c.length/2)return null;
 return has('name')&&has('sxr','sets','reps','wk')||has('day')&&has('str')?c:null}
/* A header whose cells wrap ("Sets x" over "Reps") is spread over two or three lines. */
function headerAt(L,i){
 const c=header(L[i]);if(c)return{c,to:i};
 const nx=L[i+1];if(!nx||nx.p!==L[i].p||header(nx)||/\d/.test(L[i].t)||![L[i],nx].some(l=>l.seg.some(s=>kind(s.t)==='name')))return null;
 let g=L[i].seg.map(s=>({...s}));
 for(let k=i+1;k<=i+2&&L[k]&&L[k].p===L[i].p&&L[k].y-L[k-1].y<L[k].h*1.7&&!/\d/.test(L[k].t);k++){
  g=g.map(s=>({...s}));for(const s of L[k].seg){const o=g.find(z=>s.x0<z.x1+2&&s.x1>z.x0-2);if(o){o.t+=' '+s.t;o.it=[o.it[0]];o.x0=Math.min(o.x0,s.x0);o.x1=Math.max(o.x1,s.x1)}else g.push({...s})}
  const m=header({seg:g.sort((a,b)=>a.x0-b.x0),it:[1,1]});if(m)return{c:m,to:k}}
 return null}
/* Days printed next to each other: two tables side by side, or a week grid with one column per day. Puts them one after another. */
function unfold(L){
 const out=[];
 for(let i=0;i<L.length;i++){
  const l=L[i],c=header(l),n=c&&c.filter(z=>z.k==='name'),grid=!c&&l.seg.length>1&&l.seg.every(s=>isDay(s)||isRest(s))&&!L.slice(i+1,i+4).some(z=>header(z));
  if(!(n&&n.length>1)&&!grid){out.push(l);continue}
  const of=grid?s=>{let b=1e9,g=0;l.seg.forEach((z,k)=>{const d=Math.min(Math.abs(s.x0-z.x0),Math.abs(s.x0+s.x1-z.x0-z.x1)/2);if(d<b){b=d;g=k}});return g}:s=>{let g=0;n.forEach((z,k)=>{if(k&&s.x0>=(c[c.indexOf(z)-1].x1+z.x0)/2)g=k});return g};
  const N=grid?l.seg.length:n.length,part=Array.from({length:N},()=>[]),put=q=>{const g=Array.from({length:N},()=>[]);for(const s of q.seg)g[of(s)].push(s);g.forEach((s,k)=>{if(s.length)part[k].push({...q,seg:s,it:s.flatMap(z=>z.it),t:s.map(z=>z.t).join('  ')})})};
  const up=[];while(!grid&&up.length<3&&out.length&&out[out.length-1].p===l.p&&out[out.length-1].seg.length>1&&!header(out[out.length-1]))up.unshift(out.pop());
  up.forEach(put);put(l);
  for(i++;i<L.length&&L[i].p===l.p;i++){const h=header(L[i]);if(grid?h||L[i].seg.length>1&&L[i].seg.every(s=>isDay(s)):h&&h.filter(z=>z.k==='name').length!==N)break;put(L[i])}
  i--;out.push(...part.flat())}
 return out}

/* ---------- training days ---------- */
const WD='mon|tues|wednes|thurs|fri|satur|sun';
const DAY=new RegExp(`^(?:(?:training |workout |gym )?day\\s*[#:]?\\s*(?:\\d{1,2}|one|two|three|four|five|six|seven|[a-g])\\b|(?:${WD})day\\b|(?:workout|session)\\s*[#:]?\\s*(?:\\d{1,2}|[a-g])\\b|week\\s*\\d+\\b.*\\bday\\s*\\d+|[a-z &+/,]{3,40}\\s(?:day|workout|session)(?:\\s+[a-d1-9])?$|(?:اليوم|يوم|ڕۆژی)\\s*\\S|\\d+\\.\\s*gün|gün\\s*\\d)`,'i');
const REST=new RegExp(`^((?:day\\s*\\d{1,2}|(?:${WD})day)(?:\\s*(?:,|&|\\+|and)\\s*(?:day\\s*)?\\d{1,2})?)\\s*[-:(]*\\s*((?:full |complete |active )?(?:rest|off|recovery)\\b)[): .-]*(.*)$`,'i');
const isRest=l=>REST.exec(dash(l.t));
const isDay=l=>l.t.length<=90&&!/[.;,]$/.test(l.t)&&DAY.test(dash(l.t))&&!/\b(is|are|was|has|should|will)\b/i.test(l.t);
const caps=t=>/[A-Z]{3}/.test(t)&&t===t.toUpperCase();
const SMALL=new Set(['and','or','of','the','with','for','to','in','a']),KEEP=new Set(['HIIT','LISS','PPL','AMRAP','EMOM','RPE','RIR','PR','PM','AM','II','III','IV']);
export const nice=t=>!caps(t)?t:t.split(' ').map((w,i)=>KEEP.has(w)?w:i&&SMALL.has(w.toLowerCase())?w.toLowerCase():w.toLowerCase().replace(/(^|[\/(&+-])([a-z])/g,(m,a,b)=>a+b.toUpperCase())).join(' ');
const dayNo=t=>{const m=/\bday\s*[#:]?\s*(\d{1,2})\b/i.exec(t)||/^(?:اليوم|يوم)\s*(\d+)/.exec(t);return m?+m[1]:0};

/* ---------- sets, reps, rest ---------- */
const R='\\d+(?:\\.\\d+)?(?:\\s*-\\s*\\d+(?:\\.\\d+)?)?';
const lo=t=>parseFloat(String(t).split('-')[0]);
const unit=u=>!u?'':/^(s|secs?|seconds?|"|″|′′)$/.test(u)?'s':/^(minutes?|mins?|'|′)$/.test(u)?'min':/^(metres?|meters?|m)$/.test(u)?'m':/^(yards?|yds?)$/.test(u)?'yd':/^(ft|feet)$/.test(u)?'ft':/^cal/.test(u)?'cal':/^steps?$/.test(u)?'steps':/^km$/.test(u)?'km':'';
const SETS=new RegExp(`^(${R})\\s*(?:(?:working |hard )?(?:sets?|rounds?)\\s*(?:x|of|,|-|:)?|x)\\s*(.*)$`);
const REPS=new RegExp(`^(${R}(?:\\s*[,/]\\s*${R})*\\+?)\\s*(seconds?|secs?|s|"|″|′′|minutes?|mins?|'|′|metres?|meters?|m|km|yards?|yds?|ft|feet|steps?|calories|cals?|breaths?|reps?)?(?![a-z\\d])\\s*(.*)$`);
/* One prescription: "4x5 @RPE 8", "3 sets of 8-10", "3x30-45s", "3x8 each arm", "45 min". */
export function presc(raw){
 let t=dash(String(raw||'').toLowerCase()).replace(/[×✕✖х]/g,'x').replace(/(\d)\s*\*\s*(\d)/g,'$1x$2').replace(/(\d)\s+to\s+(\d)/g,'$1-$2').replace(/\s+/g,' ').trim(),m,eff='',each='';
 if(!t||/^[-–.]+$/.test(t))return null;
 const cut=x=>{t=t.replace(x,' ').replace(/\s+/g,' ').trim()};
 if(m=/[@(,]?\s*\b(rpe|rir)\b\s*[:=@]?\s*(\d+(?:\.\d+)?(?:\s*-\s*\d+(?:\.\d+)?)?)\s*\)?/.exec(t)){eff='@'+m[1].toUpperCase()+' '+m[2].replace(/\s/g,'');cut(m[0])}
 else if(m=/@\s*(\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?\s*(?:%(?:\s*1?rm)?|kg|lbs?))/.exec(t)){eff='@'+m[1].replace(/rm/,'RM');cut(m[0])}
 else if(m=/@\s*((?:10|[5-9])(?:\.5)?(?:-(?:10|[5-9])(?:\.5)?)?)(?=\s|$)/.exec(t)){eff='@RPE '+m[1];cut(m[0])}
 if(m=/\(?\s*(?:(?:\/|per|each|ea\.?|e\/)\s*(arm|leg|side|way|direction|hand|foot)s?|\b(?:ea\.?|each|e\/s)(?=\s|$|\)))\s*\)?/.exec(t)){each=' each '+(m[1]||'side');cut(m[0])}
 let sets=null,r=t;if(m=SETS.exec(t)){sets=Math.round(lo(m[1]));r=m[2].trim()}
 let reps='',u='',tail='';
 if(m=REPS.exec(r)){reps=m[1].replace(/\s/g,'');u=unit(m[2]);tail=m[3]}
 else if(m=/^\(?(amrap|as many as possible|max(?:imum)?(?: reps?| effort)?|to failure|failure|till failure|until failure)\)?\s*(.*)$/.exec(r)){reps=/^(amrap|as many)/.test(m[1])?'AMRAP':'max';tail=m[2]}
 else if(sets==null)return null;else tail=r;
 tail=tail.replace(/\bholds?\b|\breps?\b/g,'').replace(/^[\s,;:()+-]+|[\s,;:(+-]+$/g,'').trim();
 return{sets,reps:(reps+(u&&u!=='s'&&u!=='min'?' '+u:'')+each+(eff?' '+eff:'')).trim(),unit:u,tail}}
/* Rest in seconds; a range gives its shorter end, so the timer rings when you may start again. null: not said. */
export function rest(raw){
 const t=dash(String(raw||'').toLowerCase()).replace(/\s+/g,' ').trim();if(!t)return null;if(/^(-+|none|no rest|0|n\/a)$/.test(t))return 0;
 let m=/(\d+):(\d\d)/.exec(t);if(m)return+m[1]*60+ +m[2];
 m=/(\d+)\s*(?:'|′|min\w*|m)\s*(\d+)\s*(?:"|″|s\w*)/.exec(t);if(m)return+m[1]*60+ +m[2];
 m=new RegExp(`(${R})\\s*(seconds?|secs?|s\\b|"|″|minutes?|mins?|m\\b|'|′)?`).exec(t);if(!m)return null;
 const n=lo(m[1]),min=m[2]?/^(m|'|′)/.test(m[2]):n<=10;return Math.min(900,Math.round(n*(min?60:1)))}

/* ---------- table rows ---------- */
const plus=t=>{const o=[];let d=0,c='';for(const ch of t){if(ch==='(')d++;if(ch===')')d--;if(ch==='+'&&d<=0){o.push(c);c=''}else c+=ch}o.push(c);return o.map(x=>x.trim()).filter(Boolean)};
const commas=t=>{const o=[];let d=0,c='';for(const ch of t){if(ch==='(')d++;if(ch===')')d--;if((ch===','||ch===';'||ch==='•')&&d<=0){o.push(c);c=''}else c+=ch}o.push(c);return o.map(x=>x.trim().replace(/^and\s+/i,'').replace(/\.$/,'')).filter(Boolean)};
const setLike=(t,k)=>/^[-\u2010-\u2015\u2212]+$/.test(t)||(k==='sets'?/^\d/.test(t):!!presc(t)&&/\d|amrap|max|fail/i.test(t));
function cells(l,cols){
 const o=[];for(const s of l.seg){let c=[];if(RTL.test(s.t)){o.push(seg(s.it));continue}
  s.it.forEach((i,k)=>{const p=s.it[k-1];if(p&&i.x-(p.x+p.w)>i.h*.2&&cols.some((z,n)=>n&&Math.abs(z.x0-i.x)<=2.5)){o.push(seg(c));c=[]}c.push(i)});o.push(seg(c))}
 const D=o.map(p=>cols.map(z=>z.ok&&Math.min(p.x1,z.x1)-Math.max(p.x0,z.x0)>(p.x1-p.x0)*.6?0:Math.min(Math.abs(p.x0-z.x0),Math.abs((p.x0+p.x1)/2-(z.x0+z.x1)/2)+1,Math.abs(p.x1-z.x1)+1))),T=[],F=[];
 D.forEach((d,i)=>{T.push([]);F.push([]);d.forEach((v,n)=>{let b=i?1e9:0,f=-1;if(i)for(let k=0;k<=n;k++){const c=T[i-1][k]+(k===n?25:0);if(c<b){b=c;f=k}}T[i][n]=b+v;F[i][n]=f})});
 for(let i=o.length-1,n=i<0?0:T[i].indexOf(Math.min(...T[i]));i>=0;i--){o[i].c=n;o[i].y=l.y;o[i].off=D[i][n];n=F[i][n]}
 return o}
/* Headers are often centred over left-aligned cells: complete rows show how wide each column really is. */
function widen(ls,cols){
 const b=cols.map(c=>({...c}));
 for(const l of ls){const g=l.seg;if(g.length===cols.length)g.forEach((p,k)=>{b[k].x0=Math.min(b[k].x0,p.x0);b[k].x1=Math.max(b[k].x1,p.x1)})}
 return b.every((z,k)=>!k||z.x0>b[k-1].x1-1)?b.map(z=>({...z,ok:1})):cols}
/* A line that runs across column edges is not a row: a sentence, a heading, or the end of the table. */
const spans=(ps,cols)=>ps.some(p=>cols.some((z,n)=>n>p.c&&p.x1>z.x0+p.h&&p.x0<z.x0-p.h));
/* Shares lines (one column, top to bottom) among rows whose centres are known, keeping their order. */
function share(ys,an){
 const m=ys.length,k=an.length,INF=1e12,D=[...Array(k+1)].map(()=>Array(m+1).fill(INF)),B=[...Array(k+1)].map(()=>Array(m+1).fill(0));D[0][0]=0;
 for(let a=1;a<=k;a++)for(let j=0;j<=m;j++)for(let i=0;i<=j;i++){if(D[a-1][i]>=INF)continue;let c=0;if(j>i){const d=(ys[i]+ys[j-1])/2-an[a-1];c=d*d}if(D[a-1][i]+c<D[a][j]){D[a][j]=D[a-1][i]+c;B[a][j]=i}}
 const r=Array(m).fill(0);for(let a=k,j=m;a>0;a--){const i=B[a][j];for(let q=i;q<j;q++)r[q]=a-1;j=i}return r}
function rows(ls,cols){
 if(!ls.length)return[];
 const at=k=>cols.findIndex(c=>c.k===k),nm=at('name'),nc=nm>=0?nm:at('day'),ac=nm<0?nc:[at('sxr'),at('sets'),at('reps'),at('wk')].find(i=>i>=0);
 // lines that touch or nearly touch belong together; a clear jump in spacing separates rows
 const gap=ls.slice(1).map((l,i)=>l.p!==ls[i].p?1e3:(l.y-l.h*.8)-(ls[i].y+ls[i].h*.2)),gs=[...new Set(gap.filter(g=>g>0&&g<1e3).map(g=>Math.round(g*2)/2))].sort((a,b)=>a-b);
 let thr=0,j=0;for(let i=1;i<gs.length;i++)if(gs[i]-gs[i-1]>j&&gs[i]>gs[i-1]*1.45){j=gs[i]-gs[i-1];thr=(gs[i]+gs[i-1])/2}
 if(!thr)thr=gs.length&&gs[0]<ls[0].h*.75&&gs[gs.length-1]<ls[0].h*.75?1e2:ls[0].h*.5;
 const groups=[[ls[0]]];ls.slice(1).forEach((l,i)=>gap[i]>thr?groups.push([l]):groups[groups.length-1].push(l));
 const out=[];
 const mk=ps=>{const c=cols.map(()=>[]);for(const p of ps.sort((a,b)=>a.y-b.y||(RTL.test(a.t+b.t)?b.x0-a.x0:a.x0-b.x0)))c[p.c].push(p);out.push(c)};
 for(const g of groups){
  const ps=g.flatMap(l=>l.ps),an=[];
  for(const p of ps.filter(p=>p.c===ac).sort((a,b)=>a.y-b.y)){const q=an[an.length-1];if(q&&(/(\+|[x×*@,/-]|of|sets?)$/i.test(dash(q.t))||/^(\+|[x×*@/-]|reps?\b|each|per\b|sec|min)/i.test(dash(p.t)))){q.t+=' '+p.t;q.y=(q.y+p.y)/2;continue}if(nm<0?/\d|day/i.test(p.t):setLike(p.t,cols[ac].k))an.push({y:p.y,t:p.t})}
  if(an.length<2){
   if(!ps.some(p=>p.c===nc)&&!an.length&&out.length){for(const p of ps)out[out.length-1][p.c].push(p);continue}
   mk(ps);continue}
  const ys=an.map(a=>a.y),mid=ps.some(p=>p.c!==ac&&p.y<ys[0]-ls[0].h*.35),b=an.map(()=>[]);
  for(let c=0;c<cols.length;c++){const q=ps.filter(p=>p.c===c).sort((a,b)=>a.y-b.y);if(!q.length)continue;
   if(mid&&c!==ac){share(q.map(p=>p.y),ys).forEach((r,i)=>b[r].push(q[i]))}
   else for(const p of q){let r=0;ys.forEach((y,i)=>{if(p.y>=y-ls[0].h*.3)r=i});b[r].push(p)}}
  b.forEach(mk)}
 return out}

const STAR=/[★☆⭐✦✪]/g;
function cleanName(t){
 let star=false,k='';t=t.replace(STAR,()=>{star=true;return''}).trim();
 let m=/^\(?([A-H])\s*(\d)\s*[.):-]?\s+(?=\S)/.exec(t);if(m){k=m[1].toUpperCase();t=t.slice(m[0].length)}
 else if(m=/^\(?(\d{1,2}|[A-H])\s*[.)]\s+(?=\S)/.exec(t))t=t.slice(m[0].length);
 return{t:t.replace(/^[•·▪◦●○■□✓✔➤►\-–—\s]+|[\s:;,–—-]+$/g,'').trim(),star,k}}
let SSN=0;
/* One table row or line to one exercise, or to several when it is a superset. */
function toEx(o){
 const nm=cleanName(o.name);if(!/[a-z\u0600-\u06ff]{2}/i.test(nm.t))return[];
 let ps=o.sets!==undefined&&o.sets!==''?[o.reps?`${o.sets} x ${o.reps}`:/^\d+$/.test(o.sets.trim())?`${o.sets} sets`:o.sets]:o.reps?[o.reps]:[];
 const parts=ps.length?plus(ps[0]):[];
 if(parts.length>1&&parts.every(p=>presc(p)))ps=parts;
 let names=plus(nm.t);const said=/super\s?set|سوبرسيت/i.test(o.note||'')||ps.length>1;
 if(names.length<2||!said||(ps.length>1&&ps.length!==names.length))names=[nm.t];
 if(names.length===1&&ps.length>1)ps=[o.reps?`${o.sets} x ${o.reps}`:parts.join(' + ')];
 const key=names.length>1?'s'+(++SSN):nm.k?'k'+nm.k:'';
 return names.map((n,i)=>{
  const q=presc(ps[i]||ps[0]),note=[...(o.pre||[]),q&&q.tail,o.note].filter(Boolean).join(' · ');
  let reps=q?q.reps:'';if(o.eff&&!/@/.test(reps))reps=(reps+' '+o.eff).trim();
  n=n.replace(/^[a-z]/,c=>c.toUpperCase());return{n:(nm.star?'★ ':'')+n,name:n,sets:q?Math.max(1,Math.min(12,q.sets||1)):0,reps,unit:q?q.unit:'',rest:o.rest??null,note,ss:key,eq0:i?names[0]:'',mus:o.mus||''}})}
const join=(ps,sep=' ')=>ps.map(p=>p.t).join(sep).replace(/(\w)- (?=[a-z])/g,'$1-').trim();
function rowEx(r,cols){
 const o={pre:[]};
 cols.forEach((c,i)=>{let ps=r[i];if(!ps.length)return;
  if(c.k==='name'){const H=Math.max(...ps.map(p=>p.h)),sub=ps.filter(p=>p.h<H*.9);ps=ps.filter(p=>p.h>=H*.9);o.name=join(ps);if(sub.length)o.sub=join(sub);return}
  const t=join(ps);
  if(c.k==='sxr')o.reps=t;else if(c.k==='sets')o.sets=t;else if(c.k==='reps')o.reps=t;else if(c.k==='rest')o.rest=rest(t);
  else if(c.k==='wk'){if(!o.reps&&presc(t))o.reps=t;else if(!/^-*$/.test(dash(t)))o.pre.push(c.t+': '+t)}
  else if(c.k==='rpe'){if(/\d/.test(t))o.eff='@'+(/rir/i.test(t)?'RIR ':/%/.test(t)?'':'RPE ')+t.replace(/r(pe|ir)/i,'').trim()}
  else if(c.k==='load'){if(/\d/.test(t))o.pre.push(t)}else if(c.k==='tempo'){if(/\d/.test(t))o.pre.push('Tempo '+t)}
  else if(c.k==='note')o.note=t;else if(c.k==='mus')o.mus=t;else if(c.k==='day')o.day=t;else if(c.k==='ord')o.ord=t});
 if(o.name&&/^[A-H]\s*\d$/i.test(o.ord||''))o.name=o.ord+'. '+o.name;
 if(cols.some(c=>c.k==='sxr'))o.sets=undefined;
 if(o.sub)o.note=[o.sub,o.note].filter(Boolean).join(' · ');
 return o}

/* ---------- the whole plan ---------- */
export function parsePlan(pages,known=()=>false){
 SSN=0;
 const L=unfold(noFurniture(pages.map(toLines)).flat()),days=[],stretch=[];
 if(!L.length)return{title:'',days:[],empty:true};
 const chars={};for(const l of L)chars[Math.round(l.h*2)/2]=(chars[Math.round(l.h*2)/2]||0)+l.t.length;
 const body=+Object.entries(chars).sort((a,b)=>b[1]-a[1])[0][0],big=Math.max(...L.filter(l=>l.p===0).map(l=>l.h),0),tl=L.find(l=>l.p===0&&l.h>=big*.98);
 // "Week 2" over a group of days; a row of week columns has several of them and is a table header
 const WK=/^((?:weeks?|wk)\s*#?\s*\d{1,2}(?:\s*-\s*\d{1,2})?|ال[اأ]سبوع\s+\S+)(?![^\s:|–—,.(-])/i,week=l=>{const m=l.t.length<=48&&l.seg.length<3&&!isDay(l)&&WK.exec(dash(l.t));return m?nice(m[1]):''};
 const title=tl&&big>body*1.15&&week(tl).length<tl.t.length-2?tl.seg.map(s=>nice(s.t)).join(' · ').slice(0,90):'';
 const headish=l=>l.t.length<=80&&!/[.;,:]$/.test(l.t)&&(isDay(l)||l.h>=body*1.1||caps(l.t));
 let pos=0;const wkAt=()=>{for(let i=Math.min(pos,L.length-1);i>=0;i--){const w=week(L[i]);if(w&&(headish(L[i])||w.length>=L[i].t.length-1))return w}return''};
 const add=(name,o={})=>{const d={name:nice(name).slice(0,60),no:dayNo(name),ex:[],wk:wkAt(),...o};days.push(d);return d};
 const heads=[];for(let i=0;i<L.length;i++){const h=headerAt(L,i);if(h){heads.push([i,h.c,h.to]);i=h.to}}
 let end=0,cur=null,last=null;
 const restAt=(a,b)=>{for(let i=a;i<b;i++){const m=isRest(L[i]);if(m){pos=i;let t=m[3];for(let k=i+1;k<b&&t&&!/[.!]$/.test(t)&&L[k].p===L[i].p&&L[k].y-L[k-1].y<L[k].h*1.7&&!headish(L[k]);k++)t+=' '+L[k].t;add(nice(m[1]),{rest:true,note:t.trim()})}}};
 for(let[hi,cols,hto]of heads){
  if(hi<end)continue;
  restAt(end,hi);pos=hi;
  // the heading over this table: the nearest one above it, with "Day 2" added when that stands on its own line
  let H='',pre='';for(let i=hi-1;i>=end&&i>=hi-14;i--){const l=L[i];if(isRest(l)||header(l))break;if(headish(l)){H=l.t.replace(/\s{2,}/g,' — ');
    const a=L[i-1];if(!isDay(l)&&a&&i-1>=end&&isDay(a)&&!isRest(a)&&a.p===l.p&&l.y-a.y<l.h*3)H=a.t+' — '+H;break}pre=l.t+' '+pre}
  const st=cols.some(c=>c.k==='str')&&!cols.some(c=>c.k==='name'),byDay=!st&&cols.some(c=>c.k==='day'),ls=[];let i=hto+1,H0=0,up=false;
  {let k=i;while(k<L.length&&!isRest(L[k])&&!headerAt(L,k)&&(st||byDay||!isDay(L[k])))k++;cols=widen(L.slice(i,k),cols)}
  for(;i<L.length;i++){const l=L[i];
   if(i>hto+1&&headerAt(L,i)||isRest(l)||(!st&&!byDay&&isDay(l)))break;
   if(H0&&l.seg.length===1&&(l.h>H0*1.08||caps(l.t)&&!up)&&headish(l)&&l.y-L[i-1].y>l.h*1.6)break;
   if(H0&&l.h>H0*1.18)break;
   const ps=cells(l,cols);
   if(l.p!==L[i-1].p&&(ps.length<2||ps.some(p=>p.off>4)))break;
   if(spans(ps,cols)){if(/^(super\s?set|circuit|giant set|finisher|warm[- ]?up|main|accessor)/i.test(l.t)&&l.t.length<60)continue;break}
   if(!H0){H0=l.h;up=caps(l.t)}l.ps=ps;ls.push(l)}
  end=i;
  const rs=rows(ls,cols);
  if(st){
   const m=/(\d+)(?:\s*-\s*\d+)?\s*(?:holds?|sets?|x|rounds?)\s*(?:of\s*)?(\d+(?:\s*-\s*\d+)?)\s*(?:s\b|sec)/i.exec(dash(pre)),dc=cols.findIndex(c=>c.k==='day'),tc=cols.findIndex(c=>c.k==='str');
   for(const r of rs){const no=dayNo(join(r[dc]));if(no&&r[tc].length)stretch.push({no,list:commas(join(r[tc])),sets:m?+m[1]:2,reps:m?m[2].replace(/\s/g,''):'30'})}
   continue}
  // a header repeated after a page break, with no heading in between, goes on with the same day
  if(!byDay&&(H||!last))cur=add(H||title||'Workout');
  const O=rs.map(r=>({...rowEx(r,cols),y:Math.min(...r.flat().map(p=>p.y)),dy:byDay&&(r[cols.findIndex(c=>c.k==='day')][0]||{}).y})).filter(o=>o.name||o.day);
  // a day cell that covers several rows stands in the middle of them
  const lab=O.filter(o=>o.day),mid=lab.length&&!O[0].day,own=mid?share(O.map(o=>o.y),lab.map(o=>o.dy)).map(k=>lab[k].day):O.map(o=>o.day);
  O.forEach((o,k)=>{if(byDay&&own[k])cur=days.find(d=>!d.rest&&d.name===nice(own[k])&&d.wk===wkAt())||add(own[k]);
   if(!o.name||(!o.reps&&!o.sets&&!o.note&&o.rest==null&&!known(cleanName(o.name).t)))return;
   (cur||(cur=add(title||'Workout'))).ex.push(...toEx(o))})
  last=cols}
 if(heads.length)restAt(end,L.length);
 // no table anywhere: lines such as "Bench press 3x10" or "3 sets of 10 squats" under day headings
 if(!days.some(d=>d.ex.length)){days.length=0;cur=null;let pr=null;
  const X=new RegExp(`(?:^|[\\s:,(-])(\\d+(?:\\s*-\\s*\\d+)?\\s*(?:x|sets?\\s*(?:x|of|,|-|\\/)?)\\s*(?:${R}(?:\\s*[,/]\\s*${R})*|amrap|max|failure)(?:\\s*(?:reps?|seconds?|secs?|s|minutes?|mins?|m|metres?|meters?))?(?:\\s*(?:each|per|\\/)\\s*(?:arm|leg|side))?(?:\\s*@\\s*(?:rpe|rir)?\\s*\\d+(?:\\.\\d+)?)?)(?=$|[\\s,;:.)(-])`,'i');
  let up=null,seen=0,sure=0;
  for(const l of L){pos=L.indexOf(l);
   let t=dash(l.t).replace(/[×✕✖х]/g,'x').replace(/(\d)\s*\*\s*(\d)/g,'$1x$2');const rm=isRest(l),f=l.seg.map(s=>s.t);
   if(f.length>2&&/^\d{1,2}$/.test(f[1])&&/^\d+(\s*-\s*\d+)?$/.test(dash(f[2])))t=[f[0],f[1]+'x'+dash(f[2]),...f.slice(3)].join('  '); // a table without a header
   const m=X.exec(t);
   if(rm){add(nice(rm[1]),{rest:true,note:rm[3]});cur=pr=up=null;continue}
   if(/^(full |active )?(rest|off|recovery)( day)?$/i.test(l.t)&&cur&&!cur.ex.length){cur.rest=true;cur.note='';continue}
   if(m){const at=m.index+m[0].indexOf(m[1]),a=t.slice(0,at).replace(/[\s:,(|-]+$/,'').trim(),z=t.slice(at+m[1].length).replace(/^[\s:,;)|-]+/,'').trim();let n=a,no=z;const word=x=>/[a-z\u0600-\u06ff]{3}/i.test(cleanName(x).t);
    if(!word(a)){const q=/^(?:of\s+)?([^,;(@]+?)(?:\s*[,;(]\s*(.*))?$/.exec(z);n=q&&word(q[1])&&!/^rest\b/i.test(z)?q[1]:'';no=n?q[2]||'':z;if(!n&&up&&up.p===l.p&&l.y-up.y<l.h*2.2)n=up.t} // the name can stand on the line above
    n=cleanName(n).t;
    if(n&&n.split(/\s+/).length<=9&&!/[.!?]\s/.test(n)){
     const rm2=/(?:rest\s*:?\s*)?(\d+(?:\s*-\s*\d+)?\s*(?:s|secs?|seconds?|mins?|minutes?)\b)(?:\s*rest)?|rest\s*:?\s*(\d+:\d\d)/i.exec(no),ex=toEx({name:n,reps:m[1],rest:rm2?rest(rm2[1]||rm2[2]):null,note:(rm2?no.replace(rm2[0],''):no).replace(/^[\s,;:()|-]+|[\s,;:(|-]+$/g,'')});
     if(ex.length){(cur||(cur=add(title||'Workout'))).ex.push(...ex);seen++;if(known(n))sure++;pr=l;up=null;continue}}}
   if(headish(l)&&l!==tl){cur=add(l.t.replace(/\s{2,}/g,' — '));pr=up=null;continue}
   up=l;
   if(pr&&cur&&l.p===pr.p&&l.y-pr.y<l.h*1.8&&l.seg[0].x0>=pr.seg[0].x0-2&&!L[L.indexOf(l)+1]?.t.match(/^\d+\s*(x|×|sets?)/i)){const e=cur.ex[cur.ex.length-1];if(e&&(e.note+l.t).length<220){e.note=(e.note+' '+l.t.replace(/^[•·▪◦●○\-–—\s]+/,'')).trim();pr=l}}
   else pr=null}
  if(!sure||sure<seen*.25)days.length=0} // "2 x 10 boxes" in an invoice is not a workout
 // A1/A2 labels make a superset only when neighbours share the letter
 for(const d of days)d.ex.forEach((e,i)=>{if(e.ss[0]==='k'&&(d.ex[i-1]||{}).ss!==e.ss&&(d.ex[i+1]||{}).ss!==e.ss)e.ss=''});
 for(const s of stretch){const d=days.find(d=>d.no===s.no&&!d.rest);if(d)for(const n of s.list)d.ex.push({n:n[0].toUpperCase()+n.slice(1),name:n,sets:s.sets,reps:s.reps,unit:'s',rest:0,note:'',ss:'',eq0:'',mus:'',st:1})}
 return{title,days:apart(days.filter(d=>d.rest||d.ex.length))}}
/* Days that share a name get their week in front, or else a number. */
function apart(D){
 const twice=()=>{const n={};for(const d of D)n[d.name.toLowerCase()]=(n[d.name.toLowerCase()]||0)+1;return d=>n[d.name.toLowerCase()]>1};
 if(new Set(D.map(d=>d.wk)).size>1&&D.some(d=>d.wk&&!d.rest&&twice()(d)))for(const d of D)if(d.wk)d.name=(d.wk+' · '+d.name).slice(0,60);
 const t=twice(),n={};for(const d of D)if(!d.rest&&t(d)){const k=d.name.toLowerCase();n[k]=(n[k]||0)+1;if(n[k]>1)d.name=d.name.slice(0,55)+' ('+n[k]+')'}
 return D}

/* ---------- exercise names ---------- */
/* Names people use for exercises in the library. "~" marks a near match the user should look at. */
const NAMES=`Barbell Bench Press - Medium Grip=bench press,flat bench press,flat bench,barbell bench,barbell bench press,flat barbell bench press,flat barbell press,competition bench press
Barbell Incline Bench Press - Medium Grip=incline bench press,incline bench,incline barbell press,incline barbell bench press
Decline Barbell Bench Press=decline bench press,decline barbell press,decline bench
Close-Grip Barbell Bench Press=close grip bench press,close grip bench,close grip barbell press,narrow grip bench press
Dumbbell Bench Press=dumbbell press,flat dumbbell press,flat dumbbell bench press,dumbbell chest press,dumbbell bench
Incline Dumbbell Press=incline dumbbell bench press,incline dumbbell bench,low incline dumbbell press,incline dumbbell chest press
Decline Dumbbell Bench Press=decline dumbbell press
Dumbbell Flyes=chest fly,dumbbell chest fly,flat dumbbell fly,pec fly
Incline Dumbbell Flyes=incline fly,incline chest fly
Butterfly=pec deck,pec dec,pec deck fly,machine fly,machine chest fly,pec fly machine,machine pec fly,chest fly machine
Cable Crossover=cable fly,cable chest fly,standing cable fly,high cable fly,high to low cable fly,cable pec fly
Low Cable Crossover=low cable fly,low to high cable fly
Leverage Chest Press=chest press machine,machine chest press,chest press,seated chest press,seated machine chest press,hammer strength chest press,plate loaded chest press
Leverage Incline Chest Press=incline machine press,incline chest press machine,incline machine chest press,hammer strength incline press,incline hammer strength press,incline chest press
Leverage Decline Chest Press=decline machine press,decline chest press machine
Smith Machine Bench Press=smith bench press,flat smith machine press,smith machine flat bench press
Smith Machine Incline Bench Press=incline smith press,smith incline press,incline smith machine press,incline smith machine bench press,smith machine incline press
Dips - Chest Version=dip,chest dip,weighted dip,weighted chest dip,parallel bar dip weighted
Dips - Triceps Version=triceps dip,bodyweight dip
~Dip Machine=assisted dip,machine dip,assisted dip machine
Bench Dips=bench dip
Pushups=push up,bodyweight push up
Push-Ups - Close Triceps Position=diamond push up,close grip push up,triceps push up
Straight-Arm Dumbbell Pullover=pullover,dumbbell pullover
Standing Military Press=overhead press,standing overhead press,barbell overhead press,standing barbell overhead press,strict press,barbell strict press
Seated Barbell Military Press=seated barbell overhead press,seated overhead press
Dumbbell Shoulder Press=dumbbell overhead press
Seated Dumbbell Press=seated dumbbell overhead press
Standing Dumbbell Press=standing dumbbell overhead press
Machine Shoulder (Military) Press=machine overhead press,overhead press machine,seated machine overhead press
Smith Machine Overhead Shoulder Press=smith overhead press,smith machine overhead press,seated smith machine overhead press
Arnold Dumbbell Press=arnold press,seated arnold press
Single-Arm Linear Jammer=landmine press,one arm landmine press,half kneeling landmine press,standing landmine press,landmine chest press,landmine shoulder press,one arm landmine shoulder press
Side Lateral Raise=lateral raise,dumbbell lateral raise,standing lateral raise,standing dumbbell lateral raise
Seated Side Lateral Raise=seated lateral raise,seated dumbbell lateral raise
Standing Low-Pulley Deltoid Raise=cable lateral raise,one arm cable lateral raise,standing cable lateral raise,behind the back cable lateral raise,cable side delt raise,leaning cable lateral raise,one arm leaning cable lateral raise
~Side Lateral Raise=machine lateral raise,lateral raise machine
Front Dumbbell Raise=front raise,dumbbell front raise
Front Cable Raise=cable front raise
Front Plate Raise=plate front raise
Face Pull=cable face pull,rope face pull,cable rope face pull,standing face pull,band face pull
Reverse Flyes=rear delt fly,dumbbell rear delt fly,reverse dumbbell fly,bent over rear delt fly,rear delt raise,bent over lateral raise,rear lateral raise,dumbbell rear delt raise,bent over reverse fly
Seated Bent-Over Rear Delt Raise=seated rear delt fly,seated rear delt raise,seated reverse fly
Reverse Machine Flyes=reverse pec deck,rear delt machine,machine rear delt fly,rear delt fly machine,machine reverse fly,rear delt pec deck,reverse pec dec
Cable Rear Delt Fly=cable reverse fly,rear delt cable fly
Upright Barbell Row=upright row,barbell upright row,ez upright row
Standing Dumbbell Upright Row=dumbbell upright row
Upright Cable Row=cable upright row
Barbell Shrug=shrug,barbell shrug
~Barbell Shrug=trap bar shrug,machine shrug
Cable Shrugs=cable shrug
Dumbbell Shrug=dumbbell shrug
Barbell Deadlift=deadlift,conventional deadlift,barbell conventional deadlift
Trap Bar Deadlift=trap bar deadlift,hex bar deadlift,high handle trap bar deadlift
Rack Pulls=rack pull,barbell rack pull
Bent Over Barbell Row=barbell row,bent over row,barbell bent over row
~Bent Over Barbell Row=pendlay row,barbell pendlay row
Reverse Grip Bent-Over Rows=underhand barbell row,yates row,reverse grip barbell row,underhand bent over row,supinated barbell row
Bent Over Two-Dumbbell Row=bent over dumbbell row,two arm dumbbell row
One-Arm Dumbbell Row=dumbbell row,one arm row,kroc row
Dumbbell Incline Row=chest supported row,chest supported dumbbell row,incline dumbbell row,incline bench dumbbell row
~Lying Cambered Barbell Row=seal row,barbell seal row
Lying T-Bar Row=chest supported t bar row,t bar row chest supported
T-Bar Row with Handle=t bar row,landmine row
Leverage Iso Row=machine row,chest supported machine row,seated machine row,machine chest supported row,iso row,hammer strength row,plate loaded row,iso lateral row,machine low row
Leverage High Row=high row,machine high row,iso lateral high row
Seated Cable Rows=cable row,seated cable row,seated row,low row,cable low row,close grip cable row,close grip seated cable row,neutral grip cable row
Wide-Grip Lat Pulldown=lat pulldown,pulldown,cable lat pulldown,wide grip pulldown,wide lat pulldown
Close-Grip Front Lat Pulldown=close grip lat pulldown,close grip pulldown
V-Bar Pulldown=neutral grip lat pulldown,neutral grip pulldown
Underhand Cable Pulldowns=underhand lat pulldown,reverse grip lat pulldown,supinated lat pulldown,underhand pulldown,supinated pulldown,reverse grip pulldown
One Arm Lat Pulldown=one arm pulldown,one arm cable pulldown
Straight-Arm Pulldown=straight arm lat pulldown,cable pullover,lat prayer,straight arm cable pulldown,lat pullover cable,straight arm pushdown,straight arm cable pushdown
Rope Straight-Arm Pulldown=straight arm rope pulldown
Pullups=pull up,bodyweight pull up,wide grip pull up
Weighted Pull Ups=weighted pull up
~Weighted Pull Ups=weighted chin up
Band Assisted Pull-Up=assisted pull up,machine assisted pull up,assisted chin up
Chin-Up=chin up,bodyweight chin up
V-Bar Pullup=neutral grip pull up
Inverted Row=australian pull up,bodyweight row,ring row,barbell inverted row
Hyperextensions (Back Extensions)=back extension,hyperextension,45 degree back extension,45 degree hyperextension,weighted back extension,roman chair back extension,45 back extension,45 hyperextension
Barbell Squat=squat,back squat,barbell back squat,high bar squat,low bar squat,high bar back squat,low bar back squat,barbell high bar squat
~Barbell Squat=safety bar squat,ssb squat,safety squat bar squat,tempo squat
Front Barbell Squat=front squat,barbell front squat
Goblet Squat=goblet squat,dumbbell goblet squat
Hack Squat=hack squat,machine hack squat,hack squat machine
~Hack Squat=pendulum squat,belt squat
Leg Press=leg press,machine leg press,45 degree leg press,45 leg press,incline leg press
~Leg Press=one leg press,one leg leg press
~One-Arm Side Deadlift=suitcase deadlift
Smith Machine Squat=smith squat
Dumbbell Lunges=lunge,dumbbell lunge
Bodyweight Walking Lunge=walking lunge,bodyweight lunge
~Dumbbell Lunges=dumbbell walking lunge,weighted walking lunge
Dumbbell Rear Lunge=reverse lunge,dumbbell reverse lunge
~Elevated Back Lunge=barbell reverse lunge,deficit reverse lunge
Split Squat with Dumbbells=bulgarian split squat,dumbbell bulgarian split squat,split squat,dumbbell split squat,rear foot elevated split squat
~Smith Single-Leg Split Squat=smith machine bulgarian split squat,smith machine split squat
Dumbbell Step Ups=step up,dumbbell step up
Leg Extensions=leg extension,quad extension,seated leg extension,machine leg extension,leg extension machine
Single-Leg Leg Extension=one leg extension
Lying Leg Curls=leg curl,lying leg curl,prone leg curl,machine leg curl,lying machine leg curl
Seated Leg Curl=seated leg curl,seated machine leg curl
Romanian Deadlift=romanian deadlift,barbell romanian deadlift
~Romanian Deadlift=b stance romanian deadlift,staggered stance romanian deadlift,smith machine romanian deadlift
Stiff-Legged Dumbbell Deadlift=dumbbell romanian deadlift,dumbbell stiff leg deadlift
Stiff-Legged Barbell Deadlift=stiff leg deadlift,barbell stiff leg deadlift,straight leg deadlift
~Kettlebell One-Legged Deadlift=one leg romanian deadlift,dumbbell one leg romanian deadlift,one leg deadlift
Barbell Hip Thrust=hip thrust,barbell hip thrust,glute hip thrust
~Barbell Hip Thrust=machine hip thrust,smith machine hip thrust,hip thrust machine,one leg hip thrust,b stance hip thrust
Barbell Glute Bridge=barbell glute bridge
Single Leg Glute Bridge=one leg glute bridge
Reverse Hyperextension=reverse hyper
Butt Lift (Bridge)=glute bridge,hip bridge,bodyweight glute bridge
Floor Glute-Ham Raise=nordic curl,nordic,nordic leg curl,nordic ham curl,bodyweight nordic curl
Pull Through=cable pull through,cable glute pull through
One-Legged Cable Kickback=cable kickback,cable glute kickback
~One-Legged Cable Kickback=glute kickback machine,machine glute kickback
Thigh Abductor=hip abduction,hip abductor,machine hip abduction,abductor machine,hip abduction machine,seated hip abduction,abduction machine
Thigh Adductor=hip adduction,hip adductor,machine hip adduction,adductor machine,hip adduction machine,seated hip adduction,adduction machine
Standing Calf Raises=calf raise,standing calf raise,machine calf raise,standing machine calf raise,machine standing calf raise
Seated Calf Raise=seated calf raise,seated machine calf raise,machine seated calf raise,seated calf
Donkey Calf Raises=donkey calf raise
Calf Press On The Leg Press Machine=leg press calf raise,leg press calf press,calf raise leg press,leg press toe press,calf press leg press
Standing Dumbbell Calf Raise=dumbbell calf raise
~Standing Dumbbell Calf Raise=one leg calf raise,dumbbell one leg calf raise,bodyweight calf raise
Weighted Sissy Squat=sissy squat
Bodyweight Squat=air squat
~One-Arm Kettlebell Swings=kettlebell swing,russian kettlebell swing
Barbell Curl=barbell curl,standing barbell curl,barbell biceps curl
EZ-Bar Curl=ez curl,ez biceps curl,standing ez curl
Dumbbell Bicep Curl=dumbbell curl,biceps curl,curl,standing dumbbell curl,standing biceps curl
Dumbbell Alternate Bicep Curl=alternating dumbbell curl,alternating biceps curl
Seated Dumbbell Curl=seated curl
Incline Dumbbell Curl=incline curl,incline biceps curl,incline dumbbell biceps curl,seated incline dumbbell curl
Hammer Curls=hammer curl,dumbbell hammer curl
Cross Body Hammer Curl=cross body curl,pinwheel curl,dumbbell cross body hammer curl
Cable Hammer Curls - Rope Attachment=rope hammer curl,cable hammer curl,rope curl,cable rope hammer curl
Preacher Curl=preacher curl,ez preacher curl,barbell preacher curl
Machine Preacher Curls=preacher curl machine
Machine Bicep Curl=biceps curl machine,machine curl
Concentration Curls=concentration curl,dumbbell concentration curl
Standing Biceps Cable Curl=cable curl,cable biceps curl,standing cable curl
~Standing One-Arm Cable Curl=bayesian curl,bayesian cable curl,behind the back cable curl
Reverse Barbell Curl=reverse curl,barbell reverse curl,ez reverse curl
Standing Dumbbell Reverse Curl=dumbbell reverse curl
Seated Dumbbell Palms-Up Wrist Curl=wrist curl,dumbbell wrist curl,seated wrist curl,seated dumbbell wrist curl
Seated Dumbbell Palms-Down Wrist Curl=reverse wrist curl,dumbbell reverse wrist curl,wrist extension,dumbbell wrist extension
Palms-Up Barbell Wrist Curl Over A Bench=barbell wrist curl
Palms-Down Wrist Curl Over A Bench=barbell reverse wrist curl
Triceps Pushdown=triceps pushdown,cable pushdown,pushdown,cable triceps pushdown,straight bar pushdown
Triceps Pushdown - Rope Attachment=rope pushdown,rope triceps pushdown,cable rope pushdown,triceps rope pushdown,cable rope triceps pushdown
EZ-Bar Skullcrusher=skullcrusher,ez skullcrusher,lying triceps extension,ez lying triceps extension,barbell skullcrusher
Decline EZ Bar Triceps Extension=decline skullcrusher,decline ez skullcrusher,decline triceps extension
Lying Dumbbell Tricep Extension=dumbbell skullcrusher,dumbbell lying triceps extension
Cable Rope Overhead Triceps Extension=rope overhead triceps extension,cable overhead triceps extension,overhead rope extension,overhead cable extension,rope overhead extension,overhead cable rope extension,cable overhead extension
Standing Dumbbell Triceps Extension=overhead triceps extension,dumbbell overhead triceps extension,dumbbell overhead extension,overhead extension
Tricep Dumbbell Kickback=triceps kickback,dumbbell kickback,dumbbell triceps kickback
Plank=plank,front plank,forearm plank,elbow plank
~Plank=weighted plank,rkc plank,long lever plank
Side Bridge=side plank
Hanging Leg Raise=hanging leg raise,hanging straight leg raise
~Knee/Hip Raise On Parallel Bars=hanging knee raise,knee raise
Knee/Hip Raise On Parallel Bars=captain chair knee raise,captain chair leg raise
~Hanging Pike=toe to bar
Flat Bench Lying Leg Raise=leg raise,lying leg raise
Cable Crunch=cable crunch,kneeling cable crunch,rope crunch
Ab Crunch Machine=machine crunch,crunch machine,ab machine
Ab Roller=ab wheel,ab wheel rollout,ab rollout,kneeling ab wheel rollout
Air Bike=bicycle crunch
Alternate Heel Touchers=heel tap,heel touch
~Jackknife Sit-Up=v up,jackknife
Standing Cable Wood Chop=woodchop,cable woodchop,high to low woodchop,high to low cable woodchop
Standing Cable Lift=low to high woodchop,low to high cable woodchop,reverse woodchop,cable reverse woodchop,cable lift
Pallof Press=pallof press,cable pallof press
Stomach Vacuum=vacuum,stomach vacuum,ab vacuum
Farmer's Walk=farmer carry,farmer walk,dumbbell farmer carry,dumbbell farmer walk,kettlebell farmer carry,farmer hold
~Farmer's Walk=suitcase carry,loaded carry
Sled Push=sled push,prowler push
Sled Drag - Harness=sled drag,sled pull
Battling Ropes=battle rope
Front Box Jump=box jump
~One-Arm Medicine Ball Slam=ball slam,medicine ball slam
~Kettlebell Pistol Squat=pistol squat,bodyweight pistol squat
~One-Arm Long Bar Row=meadows row
Stairmaster=stair,stair climber,stairmaster,stair stepper,stair climbing,stair machine
Step Mill=stepmill
Walking, Treadmill=walk,walking,treadmill walk,incline treadmill,incline walk,incline treadmill walk,treadmill incline walk,walking treadmill incline,outdoor walk,brisk walk
Running, Treadmill=run,running,treadmill,treadmill run
Jogging, Treadmill=jog,jogging,light jog
Bicycling, Stationary=bike,stationary bike,cycling,spin bike,exercise bike,spinning,indoor cycling
Fan Bike=assault bike,echo bike
Elliptical Trainer=elliptical,cross trainer
Rowing, Stationary=rowing,rower,rowing machine,row erg
Rope Jumping=jump rope,skipping,skipping rope,skip rope
Triceps Stretch=triceps stretch,overhead triceps stretch
Shoulder Stretch=shoulder stretch,cross body shoulder stretch,cross body stretch,rear delt stretch,cross body rear delt stretch
Kneeling Hip Flexor=hip flexor stretch,kneeling hip flexor stretch,half kneeling hip flexor stretch
~Standing Toe Touches=standing hamstring stretch,toe touch stretch,forward fold,standing forward fold
~On Your Side Quad Stretch=standing quad stretch
Calf Stretch Hands Against Wall=calf stretch,calf wall stretch,standing calf stretch
Side Neck Stretch=upper trap stretch,trap stretch,neck stretch
~Kneeling Forearm Stretch=forearm stretch,seated forearm stretch,wrist stretch,wrist flexor stretch
~One Arm Against Wall=lat stretch,overhead lat stretch
~Standing Biceps Stretch=biceps stretch,doorway biceps stretch,doorway biceps front delt stretch
~Seated Floor Hamstring Stretch=hamstring stretch,seated hamstring stretch
Child's Pose=child pose
Cat Stretch=cat cow,cat camel,cat cow stretch
~Ankle On The Knee=figure four stretch,figure 4 stretch,piriformis stretch,glute stretch,pigeon stretch,pigeon pose
IT Band and Glute Stretch=it band stretch
World's Greatest Stretch=world greatest stretch
-=wall sit,dead hang,bar hang,passive hang,windshield wiper,tibialis raise,wall ball,liss,hiit,cardio,cobra stretch,couch stretch,90 90 stretch,butterfly stretch,shoulder dislocate,doorway chest stretch,doorway stretch,doorway pec stretch,chest stretch,pec stretch,dragon flag,hollow hold,hollow body hold,bird dog,copenhagen plank,l sit,foam rolling,foam roll,warm up,cool down,stretching,mobility,mobility work,dynamic warm up,rest`;
const SUB=[[/['’`]s\b/g,'s'],[/['’`]/g,''],[/&/g,' and '],[/\bw\//g,' with '],[/°/g,' degree '],[/[-_/.,:;()"°]+/g,' '],[/(\d) degrees?\b/g,'$1 degree'],
 [/\bpull ?ups?\b/g,'pullup'],[/\bchin ?ups?\b/g,'chinup'],[/\bpush ?ups?\b|\bpress ?ups?\b/g,'pushup'],[/\bsit ?ups?\b/g,'situp'],[/\bstep ?ups?\b/g,'stepup'],[/\bmuscle ?ups?\b/g,'muscleup'],
 [/\bpull ?downs?\b/g,'pulldown'],[/\b(push|press) ?downs?\b/g,'pushdown'],[/\bkick ?backs?\b/g,'kickback'],[/\bcross ?overs?\b/g,'crossover'],[/\bpull ?overs?\b/g,'pullover'],[/\bpull ?throughs?\b/g,'pullthrough'],[/\broll ?outs?\b/g,'rollout'],
 [/\bskull ?crushers?\b/g,'skullcrusher'],[/\bv ?ups?\b/g,'vup'],[/\be ?z( curl)?( bar)?\b/g,'ez'],[/\bt ?bar\b/g,'tbar'],[/\bv ?bar\b/g,'vbar'],[/\b(trap|hex) ?bar\b/g,'trapbar'],
 [/\b(single|one|1) ?(arm|hand)(ed)?\b|\bsa\b/g,'onearm'],[/\b(single|one|1) ?leg(ged)?\b|\bsl\b/g,'oneleg'],
 [/\bohp\b/g,'overhead press'],[/\brdls?\b/g,'romanian deadlift'],[/\bsldls?\b/g,'stiff leg deadlift'],[/\bcgbp\b/g,'close grip bench press'],[/\bghrs?\b/g,'glute ham raise'],[/\bbss\b/g,'bulgarian split squat'],
 [/\bbb\b/g,'barbell'],[/\bdbs?\b|\bdumb ?bells?\b/g,'dumbbell'],[/\bkbs?\b|\bkettle ?bells?\b/g,'kettlebell'],[/\boh\b/g,'overhead'],[/\bbw\b|\bbody ?weight\b/g,'bodyweight'],[/\blow to high\b/g,'lowhigh'],[/\bhigh to low\b/g,'highlow'],[/\bcg\b/g,'close grip'],[/\bwg\b/g,'wide grip'],[/\bincl\b/g,'incline'],[/\bdecl\b/g,'decline'],[/\balt\b|\balternate\b/g,'alternating'],
 [/\b(military|shoulder) press\b/g,'overhead press'],[/\b(side laterals?|side|lat) raises?\b/g,'lateral raise'],[/\bside laterals?\b|\blaterals\b/g,'lateral raise'],[/\b(flyes|flies|flys|flye|flyers?)\b/g,'fly'],[/\bwood ?chop(per)?s?\b/g,'woodchop'],[/\b(hamstrings?|ham|leg) curls?\b/g,'leg curl'],
 [/\btriceps?\b|\btris?\b/g,'triceps'],[/\bbiceps?\b/g,'biceps'],[/\bcalves\b/g,'calf'],[/\bexts?\b/g,'extension'],[/\bstiff legged\b/g,'stiff leg'],[/\bstair ?master\b/g,'stairmaster'],[/\bstep ?mill\b/g,'stepmill'],[/\bdelts?\b|\bdeltoids?\b/g,'delt'],[/\bquadriceps\b|\bquads?\b/g,'quad'],[/\babductors?\b/g,'abductor'],[/\badductors?\b/g,'adductor']];
const STOP=new Set('with the a an on to and of for in at grip medium version your using or bar attachment heavy light strict pause paused slow controlled tempo'.split(' ')),NOS=new Set(['press','triceps','biceps','cross','abs','across','glutes','ups','cross']);
const one=w=>w.length<4||NOS.has(w)||/ss$|us$|is$/.test(w)?w:/[^aeiou]ies$/.test(w)?w.slice(0,-3)+'y':/(sses|ches|shes|xes)$/.test(w)?w.slice(0,-2):w.replace(/s$/,'');
function toks(n){let t=' '+n.toLowerCase().normalize('NFKC')+' ';for(const[a,b]of SUB)t=t.replace(a,b);return[...new Set(t.split(/[^a-z0-9\u0600-\u06ff]+/).filter(Boolean).map(one).filter(w=>!STOP.has(w)))]}
const key=n=>toks(n).sort().join(' ');
const EQT={barbell:'bar',dumbbell:'db',cable:'cab',rope:'cab',machine:'mac',smith:'mac',leverage:'mac',kettlebell:'kb',band:'band',ez:'ez',bodyweight:'body'};
/* What to record for an exercise the library does not have. */
const MUSW=[[/chest|pec|bench|push ?-?up|\bdip/,'ch'],[/tricep|skull|push ?-?down/,'tri'],[/forearm|wrist|grip|\bhangs?\b/,'fo'],[/bicep|curl/,'bi'],[/\btrap|shrug/,'tr'],[/\bneck/,'ne'],[/shoulder|delt|overhead press|ohp|lateral raise/,'sh'],[/\blats?\b|pull ?-?up|chin ?-?up|pull ?-?down/,'la'],[/\brow\b|\bback\b/,'mb'],[/\babs?\b|core|plank|crunch|flag|hollow|sit ?-?up|oblique|vacuum|bird ?dog|twist|l-?sit/,'ab'],[/calf|calves|tibialis/,'ca'],[/hamstring|\bham|deadlift|rdl|nordic/,'ha'],[/glute|hip|bridge/,'gl'],[/adductor|groin/,'add'],[/quad|squat|lunge|leg|stair|bike|run|step|wall ?-?sit|couch|treadmill|walk|cardio|hiit|liss/,'qu']];
export function own(e,dayName=''){
 const t=e.name.toLowerCase(),q=toks(e.name),st=e.st||/stretch|mobility|foam|pose\b/.test(t),m=[t,(e.mus||'').toLowerCase(),dayName.toLowerCase()].map(s=>MUSW.find(w=>w[0].test(s))).find(Boolean);
 const eq=q.map(w=>EQT[w]).find(Boolean)||(st||/plank|flag|hollow|push ?-?up|sit ?-?up|bird|dead ?bug|l-?sit|hold|jump|crawl|hangs?\b|wall ?-?sit|wiper/.test(t)?'body':'oth');
 const ty=e.unit==='s'||st||!/\d/.test(e.reps||'')&&/\bhangs?\b|hold|plank|l-?sit|wall ?-?sit/.test(t)?'t':e.unit==='min'?'c':eq==='body'?'r':'w';
 return{p:[m?m[1]:'ab'],e:eq,c:st?'str':ty==='c'?'car':'st',ty}}
export function matcher(EXL){
 const by={},raw={},A=new Map(),NO=new Set(),df={};
 for(const x of EXL){by[x.n]=x;raw[x.n.toLowerCase()]=x}
 const T=EXL.map(x=>{const t=toks(x.n);for(const w of t)df[w]=(df[w]||0)+1;return{x,t}});
 const w=t=>Math.log(1+EXL.length/(df[t]||.6)),bad=[];
 for(const l of NAMES.split('\n')){const i=l.indexOf('='),near=l[0]==='~',n=l.slice(near?1:0,i);
  for(const a of l.slice(i+1).split(',')){const k=key(a);if(n==='-'){NO.add(k);continue}if(!by[n]){bad.push(n);break}const o=A.get(k);if(o&&o.x!==by[n])bad.push('twice: '+a);else if(!o)A.set(k,{x:by[n],near})}}
 for(const{x}of T){const k=key(x.n);if(!A.has(k)&&!NO.has(k))A.set(k,{x,near:false})}
 function rank(n,e){
  const q=toks(n),qe=new Set(q.map(t=>EQT[t]).filter(Boolean)),core=q.filter(t=>!EQT[t]),sq=core.reduce((a,t)=>a+w(t),0);if(!core.length)return[];
  return T.map(({x,t})=>{const c=t.filter(z=>!EQT[z]),hit=core.filter(z=>c.includes(z)).reduce((a,z)=>a+w(z),0);if(!hit)return null;
   let s=2*hit/(sq+c.reduce((a,z)=>a+w(z),0));if(qe.size&&!qe.has(x.e))s*=.62;else if(!qe.size&&(x.e==='band'||x.e==='kb'||x.e==='eb'||x.e==='mb'))s*=.85;
   if((x.c==='str')!==!!(e.st||/stretch/i.test(n)))s*=.5;if((x.c==='car')!==(e.unit==='min'))s*=e.unit==='min'?.6:.8;if(x.c==='ol'||x.c==='ply')s*=.92;
   return{x,s}}).filter(Boolean).sort((a,b)=>b.s-a.s)}
 /* e: {name, unit, st, eq0}. Returns {id, check, alts}: id '' when the library has nothing close, check when a person should look. */
 const find=e=>{
  const full=e.name,bare=full.replace(/\([^)]*\)/g,' ').replace(/\s+/g,' ').trim()||full,eq=e.eq0&&toks(e.eq0).find(t=>EQT[t]);
  const r=rank(bare,e),alts=r.slice(0,8).map(z=>z.x.id),res=(x,check)=>({id:x.id,check:!!check,alts:[x.id,...alts.filter(a=>a!==x.id)].slice(0,8)});
  if(raw[full.toLowerCase()])return res(raw[full.toLowerCase()]);
  // "DB wrist curl + reverse curl": the second name leans on the first one, for the equipment and here for "wrist" too
  if(e.eq0&&!NO.has(key(bare))){
   const c=[A.get(key(e.eq0+' '+bare)),eq&&!toks(bare).some(t=>EQT[t])&&A.get(key(eq+' '+bare)),A.get(key(bare))].filter(Boolean).map(a=>a.x.id);
   if(c.length&&c[0]!==(A.get(key(bare))||{x:{}}).x.id)return{id:c[0],check:true,alts:[...new Set([...c,...alts])].slice(0,8)}}
  for(const n of[full,bare]){const k=key(n);if(NO.has(k))return{id:'',check:false,alts};const a=A.get(k);if(a)return res(a.x,a.near)}
  const alt=/^(.+?)\s+(?:or|\/)\s+(.+)$/i.exec(bare)||/^(.{4,}?)\s*\/\s*(.{4,})$/.exec(bare);if(alt)for(const n of[alt[1],alt[2]]){const a=A.get(key(n));if(a)return res(a.x,1)}
  const b=r[0];return b&&b.s>=.9?res(b.x):b&&b.s>=.66?res(b.x,1):{id:'',check:!!(b&&b.s>=.45),alts}};
 find.bad=bad;return find}
