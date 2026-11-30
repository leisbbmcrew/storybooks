/* Database di Storybooks: un gruppo (o canale) Telegram, letto e scritto dal browser con l'account dell'utente.
   Ogni libro = un messaggio con il documento <id>.json (nella didascalia: titolo e autore su due righe).
   Il catalogo è l'elenco dei messaggi del gruppo: niente catalog.json, niente messaggio fissato.
   Il pallino in alto (#tgout) mostra lo stato: verde = sincronizzato, giallo = in corso, rosso = problema, grigio = Telegram non collegato. */
import {tgConfigured,hasSession,clearSession,loadTg,newClient,tgLogin,tgClient,tgReset,tgEntity,tgErrText,tgSendFile,withTimeout,libSource,shimError,consoleLog,tgMe} from "./telegram.js";
import {TG_CHANNEL} from "./telegram-config.js";

/* ---------- finestre di dialogo ---------- */
const ov=document.createElement('div');
ov.style.cssText='position:fixed;inset:0;z-index:999;background:rgba(0,0,0,.55);display:flex;align-items:center;justify-content:center;padding:20px';
const card=document.createElement('div');
card.style.cssText='background:var(--bg,#fff);color:var(--fg,#1a1a1a);border-radius:18px;padding:22px;max-width:390px;width:100%;box-shadow:0 10px 40px rgba(0,0,0,.4);font:15px/1.4 system-ui,sans-serif;max-height:90vh;overflow:auto';
ov.appendChild(card);
const BTN='font:inherit;font-weight:600;border:0;border-radius:20px;padding:10px 18px;background:var(--acc,#ff5a1f);color:#fff;cursor:pointer;width:100%;margin-top:6px';
const LINK='font:inherit;font-size:13px;border:0;background:none;color:var(--mut,#6b6b6b);text-decoration:underline;cursor:pointer;margin-top:10px;display:block;width:100%';
const el=(tag,text,css)=>{const e=document.createElement(tag);if(text!=null)e.textContent=text;if(css)e.style.cssText=css;return e};
const show=()=>{if(!ov.isConnected)document.body.appendChild(ov);card.textContent=''};
let notaEl=null;
const setInfo=t=>{if(notaEl)notaEl.textContent=t};

/* fields: [{type,ph,ac}]; opts.sms: "Non arriva? Invia via SMS". Restituisce i valori, '__SMS__', oppure null se l'utente sceglie "Più tardi" */
function ask(title,text,fields,opts={}){
  show();
  card.append(el('h2',title,'margin:0 0 8px;font-size:20px'),el('p',text,'margin:0 0 12px;font-size:14px;line-height:1.45;color:var(--mut,#6b6b6b)'));
  notaEl=el('p','','margin:0 0 10px;font-size:13px;color:var(--acc,#ff5a1f)');card.appendChild(notaEl);
  const inputs=fields.map(f=>{const i=el('input');i.type=f.type||'text';i.placeholder=f.ph||'';if(f.ac)i.autocomplete=f.ac;
    i.style.cssText='font:inherit;width:100%;padding:11px 12px;border-radius:12px;border:1px solid var(--line,#ccc);background:var(--card,#f3f1ee);color:inherit;margin-bottom:10px';card.appendChild(i);return i});
  const b=el('button','Continua',BTN);card.appendChild(b);
  return new Promise(res=>{
    const go=()=>{const v=inputs.map(i=>i.value);if(v.some(x=>!x.trim()))return;res(v)};
    b.onclick=go;inputs.forEach(i=>i.onkeydown=e=>{if(e.key==='Enter')go()});
    if(opts.sms){const s=el('button','Non arriva? Invia via SMS',LINK);s.onclick=()=>res('__SMS__');card.appendChild(s)}
    const k=el('button','Più tardi',LINK);k.onclick=()=>res(null);card.appendChild(k);
    inputs[0].focus();
  });
}
const righe=[];
function stato(t){
  righe.push(t);if(righe.length>6)righe.shift();
  show();notaEl=null;
  card.append(el('h2','Collegamento a Telegram','margin:0 0 8px;font-size:20px'),el('p','Attendi, non chiudere la pagina.','margin:0 0 12px;font-size:14px;color:var(--mut,#6b6b6b)'),
    el('pre',righe.join('\n'),'font-size:12px;white-space:pre-wrap;color:var(--mut,#6b6b6b);margin:0'));
}
/* messaggio con pulsante principale e, se serve, "Chiudi"; restituisce 'retry' o 'close' */
function avviso(title,msg,dett,btn,close){
  show();notaEl=null;
  card.append(el('h2',title,'margin:0 0 8px;font-size:20px'),el('p',msg,'margin:0 0 12px;font-size:14px;line-height:1.45'));
  if(dett)card.appendChild(el('pre',dett,'font-size:11px;white-space:pre-wrap;color:var(--mut,#6b6b6b);margin:0 0 12px;max-height:160px;overflow:auto'));
  const b=el('button',btn||'Riprova',BTN);card.appendChild(b);
  return new Promise(res=>{b.onclick=()=>res('retry');if(close){const k=el('button','Chiudi',LINK);k.onclick=()=>{ov.remove();res('close')};card.appendChild(k)}});
}
const dettagli=e=>[shimError&&('Buffer: '+shimError),libSource&&('Libreria: '+libSource),...(e&&e.details||[]),...consoleLog.slice(-5)].filter(Boolean).join('\n');

/* ---------- pallino di stato ---------- */
const LED={net:['#8A94A6','Offline: puoi ascoltare i libri scaricati'],ok:['#2E9E5B','Sincronizzato con Telegram'],busy:['#E0A800','Sincronizzazione in corso…'],err:['#D93025','Problema di sincronizzazione'],off:['#8A94A6','Telegram non collegato: tocca per collegare']};
let busyN=0,lastErr='',verified=false;
const ledState=()=>!tgConfigured()||!hasSession()?'off':!navigator.onLine?'net':lastErr?'err':(busyN>0||!verified)?'busy':'ok';
function ledUpdate(){
  const b=document.getElementById('tgout');if(!b)return;
  const s=ledState(),c=LED[s];
  b.dataset.s=s;b.style.setProperty('--c',c[0]);
  const t=s==='err'?c[1]+': '+lastErr:c[1];b.title=t;b.setAttribute('aria-label','Stato Telegram: '+t);
}
const accountLabel=()=>tgMe?[tgMe.firstName,tgMe.phone?'+'+tgMe.phone:''].filter(Boolean).join(' · '):'';

/* ---------- accesso (una volta per dispositivo; la sessione resta nel browser) ---------- */
/* restituisce true se ora c'è una sessione, false se l'utente ha scelto "Più tardi" */
async function accessoTelegram(){
  const chiedi=async(...a)=>{const r=await ask(...a);if(r===null)throw new Error('ANNULLATO');return r};
  const ui={
    phone:async()=>(await chiedi('Collega Telegram','Inserisci il numero, con prefisso (es. +39…), dell’account Telegram che è proprietario o amministratore del gruppo «'+TG_CHANNEL+'».',[{type:'tel',ph:'+39…',ac:'tel'}]))[0],
    code:async()=>{const r=await chiedi('Codice Telegram','Il codice arriva nell’app Telegram (chat «Telegram») se l’account è già aperto su un altro dispositivo, altrimenti via SMS.',[{ph:'Codice',ac:'one-time-code'}],{sms:true});return r==='__SMS__'?r:r[0].trim()},
    password:async()=>(await chiedi('Password Telegram','Inserisci la password a due fattori di Telegram.',[{type:'password',ph:'Password'}]))[0],
    info:setInfo
  };
  for(;;){
    let client=null;
    try{
      righe.length=0;stato('Carico la libreria Telegram…');
      const tg=await loadTg(stato);
      stato('Connessione a Telegram…');
      client=newClient(tg,'');
      await withTimeout(client.connect(),30000,'TIMEOUT_CONNECT');
      stato('Connesso.');
      await tgLogin(tg,client,ui,stato);
      try{await client.disconnect()}catch(e){}
      ov.remove();ledUpdate();return true;
    }catch(e){
      try{if(client)await client.disconnect()}catch(_){}
      clearSession();
      if(e&&e.message==='ANNULLATO'){ov.remove();ledUpdate();return false}
      await avviso('Telegram non collegato',tgErrText(e),dettagli(e),'Riprova');
    }
  }
}
let loginP=null;
const login=()=>loginP||(loginP=accessoTelegram().finally(()=>{loginP=null}));

/* ---------- connessione ---------- */
async function conn(){
  if(!tgConfigured()){
    await avviso('Configurazione mancante','Scrivi api_id e api_hash (da my.telegram.org) in telegram-config.js e ricarica la pagina.','','Ho capito');
    ov.remove();throw new Error('NO_CONFIG');
  }
  const apri=async()=>{const c=await tgClient();const ent=await tgEntity();verified=true;return {...c,ent}};
  if(!hasSession()&&!(await login()))throw new Error('NO_LOGIN');
  try{return await apri()}
  catch(e){if(e&&e.message==='NO_SESSION'){if(!(await login()))throw new Error('NO_LOGIN');return await apri()}throw e}
}
/* esegue fn; se la connessione è caduta la riapre e riprova una volta */
async function run(fn){
  try{return await fn(await conn())}
  catch(e){
    const m=(e&&e.message)||'';
    if(/^TIMEOUT|CONNECTION|not connected|disconnected|Cannot send requests/i.test(m)){tgReset();return await fn(await conn())}
    throw e}
}
/* ogni operazione accende il pallino giallo; un errore lo rende rosso, un successo verde */
const wrap=fn=>async(...a)=>{
  busyN++;ledUpdate();
  try{const r=await fn(...a);lastErr='';return r}
  catch(e){
    console.error(e);
    const msg=e&&e.message==='NO_LOGIN'?'Telegram non collegato':tgErrText(e);
    if(!(e&&(e.message==='NO_LOGIN'||e.message==='NO_CONFIG')))lastErr=msg;
    const x=new Error(msg);x.cause=e;throw x}
  finally{busyN=Math.max(0,busyN-1);ledUpdate()}
};

/* ---------- libri ---------- */
const idx=new Map();      /* id libro → id del messaggio nel gruppo */
const covIdx=new Map();   /* id libro → id del messaggio con la copertina (c<id>.jpg) */
const audIdx=new Map();   /* id libro → {indice capitolo → id del messaggio audio a<id>_<NNN>.mp3} */
const fname=m=>(m.file&&m.file.name)||((m.document&&m.document.attributes)||[]).find(a=>a.className==='DocumentAttributeFilename')?.fileName||'';
const saveCache=l=>{try{localStorage.setItem('sb_cat',JSON.stringify(l))}catch(e){}};
const readCache=()=>{try{return JSON.parse(localStorage.getItem('sb_cat')||'[]')}catch(e){return[]}};
/*CAP-START*/
/* Didascalia del messaggio del libro: titolo, autore e, se note, genere, durata e trama (una riga ciascuno). Limite Telegram: 1024 caratteri. */
const CAPMAX=1000;
function parseCap(text){
  const L=String(text||'').split('\n'),e={title:L[0]||'',author:L[1]||'',genres:[],minutes:0,synopsis:'',lang:'',size:0,nch:0,nparts:0};
  for(const l of L.slice(2)){
    if(l.startsWith('g:'))e.genres=l.slice(2).split(',').map(x=>x.trim()).filter(Boolean);
    else if(l.startsWith('m:'))e.minutes=+l.slice(2)||0;
    else if(l.startsWith('l:'))e.lang=l.slice(2).trim();
    else if(l.startsWith('z:'))e.size=+l.slice(2)||0;
    else if(l.startsWith('k:'))e.nch=+l.slice(2)||0;
    else if(l.startsWith('p:'))e.nparts=+l.slice(2)||0;
    else if(l.startsWith('s:'))e.synopsis=l.slice(2).trim();
  }
  return e;
}
function buildCap(e){
  const o1=s=>String(s||'').replace(/\s+/g,' ').trim();
  let cap=o1(e.title).slice(0,150)+'\n'+o1(e.author).slice(0,100);
  if((e.genres||[]).length)cap+='\ng:'+e.genres.join(', ').slice(0,90);
  if(e.minutes)cap+='\nm:'+Math.round(e.minutes);
  if(e.lang==='en')cap+='\nl:en';
  if(e.size)cap+='\nz:'+Math.round(e.size);
  if(e.nch)cap+='\nk:'+Math.round(e.nch);
  if(e.nparts)cap+='\np:'+Math.round(e.nparts);
  const room=CAPMAX-cap.length-3;
  if(e.synopsis&&room>60){
    let t=o1(e.synopsis);
    if(t.length>room){t=t.slice(0,room-1);const k=Math.max(t.lastIndexOf('. '),t.lastIndexOf(' '));t=(k>room*.6?t.slice(0,k):t).replace(/[,;:\s]+$/,'')+'…'}
    cap+='\ns:'+t;
  }
  return cap;
}
/*CAP-END*/
function cached(){
  try{const l=JSON.parse(localStorage.getItem('sb_cat')||'[]');l.forEach(b=>{idx.set(b.id,b.msg);if(b.cover)covIdx.set(b.id,b.cover);if(b.audio&&Object.keys(b.audio).length)audIdx.set(b.id,b.audio)});queueMicrotask(()=>sweep(l));return l}
  catch(e){return[]}
}
const annuncia=l=>window.dispatchEvent(new CustomEvent('sbtg-catalog',{detail:l}));

/* ---------- raccolte ----------
   Una raccolta (serie, es. «Harry Potter») raggruppa e ordina libri e audiolibri. Su Telegram è un piccolo file
   r<id>.json con nome ed elenco ordinato degli id; si trova uguale su ogni dispositivo. Le modifiche valgono subito sul
   dispositivo e vengono inviate appena c'è internet (anche se le fai offline): il messaggio nuovo sostituisce il vecchio. */
const COLS='sb_cols',DIRTY='sb_cols_dirty',DELS='sb_cols_del';
const jget=(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||'null')||d}catch(e){return d}};
const jset=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const readCols=()=>jget(COLS,[]);
const colsAnn=l=>window.dispatchEvent(new CustomEvent('sbtg-collections',{detail:l}));
const saveCols=l=>{jset(COLS,l)};
const readIds=k=>jget(k,[]);
const collections=()=>readCols();
let colTimer=0,colPush=0;
const schedulePush=()=>{clearTimeout(colTimer);colTimer=setTimeout(pushCols,1200)};
function saveCollection(col){
  const l=readCols();let c=col.id&&l.find(x=>x.id===col.id);
  if(!c){c={id:'r'+Date.now().toString(36)+Math.random().toString(36).slice(2,5),added:Date.now(),msg:0,v:0};l.push(c)}
  c.name=String(col.name||'').replace(/\s+/g,' ').trim()||'Raccolta';
  c.items=[...new Set(col.items||[])];c.v=(c.v||0)+1;
  saveCols(l);jset(DIRTY,[...new Set([...readIds(DIRTY),c.id])]);colsAnn(l);schedulePush();
  return c.id;
}
function deleteCollection(id){
  const l=readCols(),c=l.find(x=>x.id===id);if(!c)return;
  const rest=l.filter(x=>x.id!==id);saveCols(rest);
  jset(DIRTY,readIds(DIRTY).filter(x=>x!==id));
  if(c.msg)jset(DELS,[...readIds(DELS),{id,msg:c.msg}]);
  colsAnn(rest);schedulePush();
}
/* un libro eliminato esce da tutte le raccolte */
function colsWithout(bookId){
  const l=readCols();let ch=false;const dirty=new Set(readIds(DIRTY));
  for(const c of l)if(c.items.includes(bookId)){c.items=c.items.filter(x=>x!==bookId);c.v=(c.v||0)+1;dirty.add(c.id);ch=true}
  if(ch){saveCols(l);jset(DIRTY,[...dirty]);colsAnn(l);schedulePush()}
}
/* invia a Telegram le raccolte modificate (e cancella quelle eliminate); se qualcosa va storto riprova al prossimo giro */
async function pushCols(){
  if(colPush||!navigator.onLine)return;
  if(!readIds(DIRTY).length&&!readIds(DELS).length)return;
  colPush=1;
  try{
    await run(async({client,tg,ent})=>{
      for(let guard=0;guard<100;guard++){
        const id=readIds(DIRTY)[0];if(!id)break;
        const c=readCols().find(x=>x.id===id);
        if(!c){jset(DIRTY,readIds(DIRTY).filter(x=>x!==id));continue}
        const sentV=c.v||0,old=c.msg;
        const file=new File([JSON.stringify({v:1,name:c.name,items:c.items})],c.id+'.json',{type:'application/json'});
        const msg=await tgSendFile(tg,client,ent,file,()=>{},one(c.name).slice(0,180)+'\nn:'+c.items.length);
        const cols=readCols(),now=cols.find(x=>x.id===id);
        if(now){now.msg=msg.id;saveCols(cols);if((now.v||0)===sentV)jset(DIRTY,readIds(DIRTY).filter(x=>x!==id))}   /* se nel frattempo c'è stata un'altra modifica, resta da inviare */
        if(old)try{await client.deleteMessages(ent,[old],{revoke:true})}catch(e){}
      }
      const dels=readIds(DELS);
      for(const d of dels)try{if(d.msg)await client.deleteMessages(ent,[d.msg],{revoke:true})}catch(e){}
      jset(DELS,readIds(DELS).filter(x=>!dels.some(d=>d.id===x.id&&d.msg===x.msg)));
    });
  }catch(e){console.warn('Raccolte: invio rimandato:',(e&&e.message)||e)}
  finally{colPush=0}
}
/* dall'elenco dei messaggi: si scarica il file di una raccolta solo se è cambiato (o non c'è ancora sul dispositivo) */
async function syncCols(client,colMsgs){
  const local=readCols(),dirty=new Set(readIds(DIRTY)),dels=readIds(DELS).map(x=>x.id),out=[];
  for(const [id,m] of colMsgs){
    if(dels.includes(id))continue;
    const l=local.find(x=>x.id===id);
    if(l&&dirty.has(id)){out.push({...l,msg:m.id});continue}          /* modifiche locali ancora da inviare: vincono */
    if(l&&l.msg===m.id){out.push(l);continue}
    try{
      const buf=await withTimeout(client.downloadMedia(m,{}),60000,'TIMEOUT_DOWNLOAD');
      const j=JSON.parse(new TextDecoder().decode(buf));
      out.push({id,name:j.name||'Raccolta',items:Array.isArray(j.items)?j.items:[],added:(m.date||0)*1000,msg:m.id,v:0});
    }catch(e){if(l)out.push({...l,msg:m.id})}
  }
  for(const l of local)if(dirty.has(l.id)&&!colMsgs.has(l.id)&&!dels.includes(l.id))out.push(l);   /* creata offline, non ancora su Telegram */
  out.sort((a,b)=>(a.added||0)-(b.added||0));
  saveCols(out);colsAnn(out);queueMicrotask(pushCols);
}
async function _list({client,ent}){
  const ms=await withTimeout(client.getMessages(ent,{limit:10000}),180000,'TIMEOUT_LIST');
  const out=[],covs=new Map(),auds=new Map(),colMsgs=new Map();idx.clear();covIdx.clear();audIdx.clear();
  for(const m of ms){
    const n=fname(m),mc=/^c([bk][0-9a-z]+)\.jpg$/i.exec(n),mr=/^(r[0-9a-z]+)\.json$/i.exec(n);
    if(mr&&!colMsgs.has(mr[1]))colMsgs.set(mr[1],m);                              /* raccolta: il messaggio più recente vince */
    if(mc&&!covs.has(mc[1]))covs.set(mc[1],m.id);                                /* il più recente vince */
    const ma=/^a(b[0-9a-z]+)_(\d{3})\.mp3$/i.exec(n);
    if(ma){const o=auds.get(ma[1])||{};if(!o[+ma[2]-1])o[+ma[2]-1]=m.id;auds.set(ma[1],o)}   /* audio narrato: capitolo = numero nel nome */
    const mt=/^t(k[0-9a-z]+)_(\d{3})\.[a-z0-9]+$/i.exec(n);
    if(mt){const o=auds.get(mt[1])||{};if(!o[+mt[2]-1])o[+mt[2]-1]=m.id;auds.set(mt[1],o)}   /* audiolibro: partizione = numero nel nome */
  }
  for(const m of ms){
    const name=fname(m);if(!/^[bk][0-9a-z]+\.json$/i.test(name))continue;
    const id=name.slice(0,-5);if(idx.has(id))continue;   /* se per un attimo ci sono due schede, vale la più recente */
    const e=parseCap(m.message);
    out.push({id,kind:id[0]==='k'?'ab':'book',title:e.title||id,author:e.author,added:(m.date||0)*1000,msg:m.id,cover:covs.get(id)||0,audio:auds.get(id)||null,genres:e.genres,minutes:e.minutes,synopsis:e.synopsis,lang:e.lang,size:e.size,nch:e.nch,nparts:e.nparts});
    idx.set(id,m.id);if(covs.get(id))covIdx.set(id,covs.get(id));if(auds.get(id))audIdx.set(id,auds.get(id));
  }
  const ml=metaLocalGet();
  for(const e of out){                                    /* scheda salvata qui ma non (ancora) nella didascalia su Telegram */
    const l=ml[e.id];if(!l)continue;
    if(!(e.genres&&e.genres.length)&&l.genres&&l.genres.length)e.genres=l.genres;
    if(!e.minutes&&l.minutes)e.minutes=l.minutes;
    if(l.synopsis&&(!e.synopsis||(!isItalian(e.synopsis)&&isItalian(l.synopsis))))e.synopsis=l.synopsis;
  }
  saveCache(out);annuncia(out);
  try{await syncCols(client,colMsgs)}catch(e){console.warn('Raccolte:',(e&&e.message)||e)}
  queueMicrotask(()=>{heal(out);sweep(out)});return out;
}
const healed=new Set();
/* riscrive nella didascalia le schede che esistono solo sul dispositivo (una prova per libro a ogni avvio) */
async function heal(list){
  const ml=metaLocalGet(),todo=list.slice(0,40).filter(e=>ml[e.id]&&!healed.has(e.id));
  if(!todo.length)return;
  todo.forEach(e=>healed.add(e.id));
  try{
    const ms=await run(c=>c.client.getMessages(c.ent,{ids:todo.map(e=>e.msg)}));   /* una sola richiesta per tutti i libri */
    for(const m of ms){
      const e=m&&todo.find(x=>x.msg===m.id);if(!e)continue;
      const l=ml[e.id],c=parseCap(m.message);
      if((l.synopsis&&c.synopsis!==e.synopsis)||(e.genres.length&&!c.genres.length)||(e.minutes&&!c.minutes))await editCaption(e.id,e);
    }
  }catch(err){}
}
async function list(){
  for(;;){
    if(!navigator.onLine)return cached();            /* offline: catalogo salvato, senza finestre di errore */
    try{return await run(_list)}
    catch(e){
      const m=(e&&e.message)||'';
      if(m==='NO_CONFIG')throw e;
      if(m==='NO_LOGIN')return cached();      /* "Più tardi": si vede il catalogo salvato, pallino grigio */
      console.error(e);lastErr=tgErrText(e);ledUpdate();
      const r=await avviso('Telegram non raggiungibile',tgErrText(e),dettagli(e),'Riprova',true);
      if(r==='close')throw new Error(tgErrText(e));
    }
  }
}
async function getRemote(id,onProgress){
  return run(async c=>{
    if(!idx.has(id))await _list(c);
    const mid=idx.get(id);if(!mid)throw new Error('Libro non trovato nel gruppo');
    const [m]=await c.client.getMessages(c.ent,{ids:[mid]});
    if(!m)throw new Error('Libro non trovato nel gruppo');
    const buf=await withTimeout(c.client.downloadMedia(m,{progressCallback:onProgress&&((d,t)=>{const x=Number(d)/Number(t);if(isFinite(x))onProgress(Math.min(1,x))})}),300000,'TIMEOUT_DOWNLOAD');
    return JSON.parse(new TextDecoder().decode(buf));
  });
}
const OFFLINE_MSG='Sei offline: scarica il libro per ascoltarlo senza internet';
/* un libro scaricato si apre dal dispositivo, senza Telegram e senza internet */
async function get(id,onProgress){
  const hit=await idbGet('book:'+id);if(hit)return hit;
  if(!navigator.onLine)throw new Error(OFFLINE_MSG);
  return getRemote(id,onProgress);
}
const one=s=>String(s||'').replace(/\s+/g,' ').trim();
async function put(b,onProgress){
  return run(async({client,tg,ent})=>{
    const body=JSON.stringify({title:b.title,author:b.author,chapters:b.chapters});
    const file=new File([body],b.id+'.json',{type:'application/json'});
    if(file.size>1.9e9)throw new Error('Libro troppo grande');
    const caption=buildCap(b);
    const msg=await tgSendFile(tg,client,ent,file,p=>{if(onProgress)onProgress(typeof p==='number'?p:0)},caption);
    idx.set(b.id,msg.id);
    const l=readCache().filter(x=>x.id!==b.id);l.push({id:b.id,kind:'book',title:b.title,author:b.author||'',added:b.added,msg:msg.id,cover:0,audio:null,genres:b.genres||[],minutes:b.minutes||0,synopsis:b.synopsis||'',lang:b.lang||''});saveCache(l);
  });
}
async function del(id){
  return run(async c=>{
    if(!idx.has(id))await _list(c);
    const ids=[idx.get(id),covIdx.get(id),...Object.values(audIdx.get(id)||{})].filter(Boolean);
    if(ids.length)await c.client.deleteMessages(c.ent,ids,{revoke:true});
    idx.delete(id);covIdx.delete(id);saveCache(readCache().filter(x=>x.id!==id));
    idbDel(id);if(urls[id]){URL.revokeObjectURL(urls[id]);delete urls[id]}
    idbDel('book:'+id);{const d=dlGet();delete d[id];dlSet(d)}
    await idbDelPrefix('aud:'+id+':');audIdx.delete(id);
    colsWithout(id);
  });
}
async function logout(){
  try{const {client,tg}=await withTimeout(tgClient(),15000,'TIMEOUT');await withTimeout(client.invoke(new tg.Api.auth.LogOut()),10000,'TIMEOUT')}catch(e){}
  clearSession();try{localStorage.removeItem('sb_cat');localStorage.removeItem(COLS);localStorage.removeItem(DIRTY);localStorage.removeItem(DELS);localStorage.removeItem('sb_cov_try');indexedDB.deleteDatabase('sb_cov')}catch(e){}
  tgReset();location.reload();
}

/* ---------- audio narrato ----------
   File MP3 prodotti sul PC dal «Narratore Libri» (uno per capitolo, numerati 001, 002…), caricati nel gruppo
   come a<id libro>_<NNN>.mp3 e abbinati al capitolo dal numero. Dopo il primo ascolto restano nel browser. */
const pad3=n=>String(n).padStart(3,'0');
const audioOf=id=>audIdx.get(id)||{};
const setAudioCache=(id,o)=>{const l=readCache().map(x=>x.id===id?{...x,audio:Object.keys(o).length?o:null}:x);saveCache(l);annuncia(l)};
async function putAudio(id,n,file,onProgress,title){
  return run(async({client,tg,ent})=>{
    if(!idx.has(id))await _list({client,ent});
    if(!idx.has(id))throw new Error('Libro non trovato nel gruppo');
    const f=new File([file],'a'+id+'_'+pad3(n+1)+'.mp3',{type:'audio/mpeg'});
    const msg=await tgSendFile(tg,client,ent,f,p=>{if(onProgress)onProgress(typeof p==='number'?p:0)},'Audio · '+one(title).slice(0,120)+' · cap. '+(n+1));
    const o={...audioOf(id)},old=o[n];o[n]=msg.id;audIdx.set(id,o);
    if(old)try{await client.deleteMessages(ent,[old],{revoke:true})}catch(e){}     /* sostituisce un audio già presente */
    await idbSet('aud:'+id+':'+n,f);
    setAudioCache(id,o);
  });
}
/* Ogni file audio si salva nel browser a segmenti da ~8 MB (con un indice finale): un'interruzione non lascia file
   a metà e un audiolibro da 300 MB non passa mai tutto dalla memoria. Chi legge riassembla i segmenti. */
const MB=1048576,audKey=(id,n)=>'aud:'+id+':'+n;
async function audioBlob(id,n){
  const m=await idbGet(audKey(id,n));
  if(!m)return null;
  if(m instanceof Blob)return m;                       /* formato vecchio: un solo file */
  if(m&&m.segs){const parts=[];for(let i=0;i<m.segs;i++){const x=await idbGet(audKey(id,n)+'#'+i);if(!x)return null;parts.push(x)}return new Blob(parts,{type:m.type||'audio/mpeg'})}
  return null;
}
const delAudioLocal=async(id,n)=>{await idbDel(audKey(id,n));await idbDelPrefix(audKey(id,n)+'#')};
async function getAudio(id,n,onProgress,signal){
  const hit=await audioBlob(id,n);
  if(hit)return hit;
  if(!navigator.onLine)throw new Error(OFFLINE_MSG);
  return run(async c=>{
    let mid=audioOf(id)[n];
    if(!mid){await _list(c);mid=audioOf(id)[n]}
    if(!mid)throw new Error('Audio non trovato');
    const [m]=await c.client.getMessages(c.ent,{ids:[mid]});
    if(!m)throw new Error('Audio non trovato');
    const mime=(m.file&&m.file.mimeType)||'audio/mpeg',total=Number((m.file&&m.file.size)||0),key=audKey(id,n);
    await delAudioLocal(id,n);                           /* parte rimasta a metà da un tentativo precedente */
    let buf=[],bl=0,k=0,got=0;
    const flush=async()=>{if(bl){await idbPut(key+'#'+k++,new Blob(buf,{type:mime}));buf=[];bl=0}};
    try{
      const it=c.client.iterDownload({file:m.media,requestSize:512*1024})[Symbol.asyncIterator]();
      for(;;){
        if(signal&&signal.aborted)throw new Error('Annullato');
        const r=await withTimeout(it.next(),90000,'TIMEOUT_DOWNLOAD');
        if(r.done)break;
        const u=new Uint8Array(r.value);buf.push(u);bl+=u.length;got+=u.length;
        if(onProgress&&total)onProgress(Math.min(1,got/total));
        if(bl>=8*MB)await flush();
      }
      await flush();
      if(!got)throw new Error('Audio vuoto');
    }catch(e){
      await idbDelPrefix(key+'#');
      if(got===0&&!(signal&&signal.aborted)&&!/TIMEOUT|Annullato|Quota|Spazio/i.test((e&&e.message)||'')){   /* ripiego: scaricamento in un colpo solo */
        const all=await withTimeout(c.client.downloadMedia(m,{progressCallback:onProgress&&((d,t)=>{const x=Number(d)/Number(t);if(isFinite(x))onProgress(Math.min(1,x))})}),900000,'TIMEOUT_DOWNLOAD');
        await idbPut(key+'#0',new Blob([all],{type:mime}));k=1;got=all.length;
      }else throw e;
    }
    await idbPut(key,{v:2,segs:k,size:got,type:mime});
    return audioBlob(id,n);
  });
}
async function hasAudioLocal(id,n){return !!(await idbGet(audKey(id,n)))}
async function delAudio(id){
  return run(async c=>{
    if(!idx.has(id))await _list(c);
    const o=audioOf(id),ids=Object.values(o);
    if(ids.length)await c.client.deleteMessages(c.ent,ids,{revoke:true});
    await idbDelPrefix('aud:'+id+':');
    audIdx.delete(id);setAudioCache(id,{});
  });
}

/* ---------- audiolibri ----------
   Un audiolibro (id «k…») = una scheda <id>.json (titolo, capitoli, partizioni) + uno o più file audio t<id>_<NNN>.<ext>,
   uno per partizione. I file audio si caricano per primi e la scheda per ultima: un caricamento interrotto non compare in libreria. */
async function putTrack(id,n,file,onProgress,caption){
  return run(async({client,tg,ent})=>{
    const msg=await tgSendFile(tg,client,ent,file,p=>{if(onProgress)onProgress(typeof p==='number'?p:0)},caption);
    const o={...audioOf(id)};o[n]=msg.id;audIdx.set(id,o);
    return msg.id;
  });
}
async function putManifest(ab){
  return run(async({client,tg,ent})=>{
    const file=new File([JSON.stringify(ab.manifest)],ab.id+'.json',{type:'application/json'});
    const msg=await tgSendFile(tg,client,ent,file,()=>{},buildCap(ab));
    idx.set(ab.id,msg.id);
    const o=audioOf(ab.id),l=readCache().filter(x=>x.id!==ab.id);
    l.push({id:ab.id,kind:'ab',title:ab.title,author:ab.author||'',added:ab.added,msg:msg.id,cover:0,audio:Object.keys(o).length?o:null,genres:ab.genres||[],minutes:ab.minutes||0,synopsis:'',lang:ab.lang||'',size:ab.size||0,nch:ab.nch||0,nparts:ab.nparts||0});
    saveCache(l);
    await idbSet('book:'+ab.id,ab.manifest);              /* chi l'ha caricato ha già la scheda sul dispositivo */
    return msg.id;
  });
}
async function abortTracks(id,from=0){   /* toglie i file audio caricati (da «from» in poi: per annullare solo un'aggiunta) */
  return run(async c=>{
    const o=audioOf(id),mine=Object.keys(o).filter(k=>+k>=from),ids=mine.map(k=>o[k]);
    if(ids.length)try{await c.client.deleteMessages(c.ent,ids,{revoke:true})}catch(e){}
    if(from>0){const rest={...o};mine.forEach(k=>delete rest[k]);audIdx.set(id,rest)}else audIdx.delete(id);
  });
}
/* aggiunta di file a un audiolibro: la scheda nuova sostituisce la vecchia */
async function updateManifest(ab){
  return run(async({client,tg,ent})=>{
    const old=idx.get(ab.id),prev=readCache().find(x=>x.id===ab.id)||{};
    const e={...prev,minutes:ab.minutes,size:ab.size,nch:ab.nch,nparts:ab.nparts};
    const file=new File([JSON.stringify(ab.manifest)],ab.id+'.json',{type:'application/json'});
    const msg=await tgSendFile(tg,client,ent,file,()=>{},buildCap(e));
    idx.set(ab.id,msg.id);
    const o=audioOf(ab.id);
    saveCache(readCache().map(x=>x.id===ab.id?{...x,msg:msg.id,minutes:ab.minutes,size:ab.size,nch:ab.nch,nparts:ab.nparts,audio:Object.keys(o).length?o:null}:x));
    await idbSet('book:'+ab.id,ab.manifest);
    if(old)try{await client.deleteMessages(ent,[old],{revoke:true})}catch(x){}
    return msg.id;
  });
}
/* le partizioni scaricate solo per ascoltarle (non con «Scarica») restano in memoria solo se servono: la corrente e la prossima */
async function trimAudioCache(id,keep){
  const reg=new Set(localAudio(id));
  for(const k of Object.keys(audioOf(id)).map(Number))
    if(!reg.has(k)&&!keep.includes(k)&&await idbGet(audKey(id,k)))await delAudioLocal(id,k);
}

/* ---------- download per l'uso offline ----------
   «Scarica» salva nel dispositivo (IndexedDB) il testo del libro e, se ci sono, i capitoli audio narrati.
   Un libro scaricato si apre e si ascolta senza internet; l'icona sulla copertina lo indica. */
const dlGet=()=>{try{return JSON.parse(localStorage.getItem('sb_dl')||'{}')}catch(e){return{}}};
const dlSet=o=>{try{localStorage.setItem('sb_dl',JSON.stringify(o))}catch(e){}};
const isDownloaded=id=>!!dlGet()[id];
const downloadInfo=id=>dlGet()[id]||null;
const localAudio=id=>{const d=dlGet()[id];return d&&Array.isArray(d.audio)?d.audio:[]};
/* 'none' = niente sul dispositivo, 'part' = solo una parte dei capitoli/partizioni, 'full' = tutto */
function dlState(id){
  const d=dlGet()[id];if(!d)return 'none';
  const avail=Object.keys(audioOf(id)).length,have=Array.isArray(d.audio)?d.audio.length:(+d.audio||0);
  return have>=avail&&(avail>0||id[0]!=='k')?'full':'part';
}
/* opts.audio: 'all' (default) oppure elenco degli indici (capitoli per i libri, partizioni per gli audiolibri) da scaricare.
   Il testo del libro (o la scheda dell'audiolibro) si scarica sempre: pesa poco. */
async function download(id,onProgress,opts={}){
  if(!navigator.onLine)throw new Error('Sei offline: serve internet per scaricare il libro');
  const avail=Object.keys(audioOf(id)).map(Number).sort((a,b)=>a-b);
  const want=opts.audio==null||opts.audio==='all'?avail:avail.filter(n=>opts.audio.includes(n));
  const todo=[];for(const n of want)if(!(await hasAudioLocal(id,n)))todo.push(n);
  const total=1+todo.length;let done=0;
  const rep=f=>{if(onProgress)onProgress(Math.min(1,(done+f)/total))};
  rep(0);if(opts.onStep)opts.onStep(0,todo.length);
  let bk=await idbGet('book:'+id);
  if(!bk){bk=await getRemote(id,rep);await idbSet('book:'+id,bk)}
  done=1;rep(0);
  for(const n of todo){
    if(opts.onStep)opts.onStep(done-1,todo.length,n);
    await getAudio(id,n,rep,opts.signal);done++;rep(0);
    const d=dlGet(),have=new Set(Array.isArray(d[id]&&d[id].audio)?d[id].audio:[]);have.add(n);   /* si registra a ogni pezzo: un'interruzione non perde il lavoro fatto */
    d[id]={at:Date.now(),bytes:(d[id]&&d[id].bytes)||0,audio:[...have].sort((a,b)=>a-b),total:avail.length};dlSet(d);
  }
  const d=dlGet(),old=d[id],have=new Set(Array.isArray(old&&old.audio)?old.audio:(old&&+old.audio?avail:[]));
  want.forEach(n=>have.add(n));
  let bytes=JSON.stringify(bk).length;
  for(const n of have){const m=await idbGet(audKey(id,n));bytes+=m instanceof Blob?m.size:((m&&m.size)||0)}
  d[id]={at:Date.now(),bytes,audio:[...have].sort((a,b)=>a-b),total:avail.length};dlSet(d);
  annuncia(readCache());
  return {bytes,got:todo.length};
}
async function removeDownload(id){
  await idbDel('book:'+id);
  await idbDelPrefix('aud:'+id+':');
  const d=dlGet();delete d[id];dlSet(d);annuncia(readCache());
}
/* se il browser ha liberato lo spazio, l'icona di «scaricato» non deve restare */
async function checkDownloads(){
  const d=dlGet();let ch=false;
  for(const id of Object.keys(d)){
    if(!(await idbGet('book:'+id))){delete d[id];ch=true;continue}
    if(Array.isArray(d[id].audio)){
      const ok=[];for(const n of d[id].audio)if(await idbGet(audKey(id,n)))ok.push(n);
      if(ok.length!==d[id].audio.length){d[id].audio=ok;ch=true;if(id[0]==='k'&&!ok.length)delete d[id]}
    }
  }
  if(ch){dlSet(d);annuncia(readCache())}
}

/* ---------- copertine ----------
   Per ogni libro: si cerca online (Google Books, poi Open Library), altrimenti si usa quella dentro l'EPUB.
   L'immagine viene ridimensionata, salvata nel gruppo come documento c<id>.jpg (abbinata al libro dall'id)
   e tenuta anche nel browser (IndexedDB) per non riscaricarla. */
const urls={};            /* id libro → indirizzo locale dell'immagine, per <img> */
const idb=()=>new Promise((res,rej)=>{const r=indexedDB.open('sb_cov',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error)});
const idbGet=async k=>{try{const d=await idb();return await new Promise((res,rej)=>{const q=d.transaction('kv').objectStore('kv').get(k);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error)})}catch(e){return undefined}};
const idbSet=async(k,v)=>{try{const d=await idb();await new Promise((res,rej)=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=res;t.onerror=()=>rej(t.error)})}catch(e){}};
const idbPut=async(k,v)=>{const d=await idb();await new Promise((res,rej)=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').put(v,k);t.oncomplete=res;t.onerror=()=>rej(t.error||new Error('Salvataggio non riuscito'));t.onabort=()=>rej(new Error(t.error&&t.error.name==='QuotaExceededError'?'Spazio insufficiente sul dispositivo':((t.error&&t.error.message)||'Salvataggio non riuscito')))})};
const idbDelPrefix=async p=>{try{const d=await idb();await new Promise(res=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').delete(IDBKeyRange.bound(p,p+'\uffff'));t.oncomplete=res;t.onerror=res;t.onabort=res})}catch(e){}};
const idbDel=async k=>{try{const d=await idb();await new Promise(res=>{const t=d.transaction('kv','readwrite');t.objectStore('kv').delete(k);t.oncomplete=res;t.onerror=res})}catch(e){}};
const sig=ms=>{try{return AbortSignal.timeout(ms)}catch(e){const c=new AbortController();setTimeout(()=>c.abort(),ms);return c.signal}};
const getJSON=async u=>{const r=await fetch(u,{signal:sig(12000)});if(!r.ok)throw new Error('HTTP '+r.status);return r.json()};
const getImg=async u=>{const r=await fetch(u,{signal:sig(20000)});if(!r.ok)throw new Error('HTTP '+r.status);const b=await r.blob();if(!/^image\//.test(b.type)||b.size<1500)throw new Error('non è una copertina');return b};
const toks=s=>String(s||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').split(/[^a-z0-9]+/).filter(w=>w.length>2);
const simil=(a,b)=>{const A=toks(a),B=new Set(toks(b));return A.length?A.filter(w=>B.has(w)).length/A.length:0};   /* quanto il titolo trovato somiglia a quello cercato */
const enc=encodeURIComponent;

async function daGoogleBooks(title,author,lang){
  for(const v of (await googleCandidates(title,author,lang)).filter(x=>x.imageLinks).slice(0,3)){
    const l=v.imageLinks,u=(l.thumbnail||l.smallThumbnail||'').replace(/^http:/,'https:').replace(/&edge=curl/,'');if(!u)continue;
    try{return await getImg(u.replace(/zoom=\d/,'zoom=0'))}catch(e){}
    try{return await getImg(u)}catch(e){}
  }
  return null;
}
async function daOpenLibrary(title,author){
  for(const p of [author?`title=${enc(title)}&author=${enc(author)}`:'',`title=${enc(title)}`].filter(Boolean)){
    const j=await getJSON('https://openlibrary.org/search.json?limit=8&fields=title,cover_i&'+p);
    for(const d of j.docs||[]){
      if(!d.cover_i||simil(title,d.title)<.6)continue;
      return await getImg(`https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg?default=false`);
    }
  }
  return null;
}
/* ---------- scheda del libro: genere, trama (durata: calcolata dal testo) ---------- */
/*META-START*/
const GEN=[[/science fiction|sci-fi|fantascienza/i,'Fantascienza'],[/thriller|suspense/i,'Thriller'],[/mystery|detective|crime|giallo|noir/i,'Giallo'],[/romance|love stor/i,'Romance'],[/fantasy/i,'Fantasy'],[/horror/i,'Horror'],
 [/biograph|memoir|autobiograph/i,'Biografia'],[/histor|storia|storic/i,'Storia'],[/psycholog/i,'Psicologia'],[/philosoph|filosofia/i,'Filosofia'],[/self-help|self help|personal growth|personal development/i,'Crescita personale'],
 [/business|econom|financ|management/i,'Economia'],[/religio|spiritual|christian|bible/i,'Spiritualità'],[/poetry|poem|poesia/i,'Poesia'],[/drama|theat|\bplays?\b/i,'Teatro'],[/juvenile|young adult|children|ragazzi/i,'Ragazzi'],
 [/cook|food|cucina/i,'Cucina'],[/science|nature|mathemat/i,'Scienza'],[/health|fitness|medical/i,'Salute'],[/travel|viaggi/i,'Viaggi'],[/\bart\b|design|photograph/i,'Arte'],[/humor|comedy|umorismo/i,'Umorismo'],
 [/comic|graphic novel|fumetti/i,'Fumetti'],[/classic/i,'Classici'],[/literary|literature|essays|saggi/i,'Letteratura'],[/adventure|avventura/i,'Avventura'],[/\bwar\b|military/i,'Guerra'],
 [/politic|social science|sociolog/i,'Società e politica'],[/education|teaching/i,'Istruzione'],[/fiction|novel|stories|narrativa|romanzo|racconto/i,'Narrativa']];
/* "Fiction / Thrillers / Suspense" → ['Thriller','Narrativa']; onlyKnown scarta le etichette che non conosciamo */
function itGenres(raw,onlyKnown){
  const out=[];
  for(const r of raw||[])for(const part of String(r).split(/\s*\/\s*|\s*,\s*/)){
    const p=part.trim();if(!p||/^(general|large type|accessible|protected|in library|lending|open library|reading level)/i.test(p))continue;
    const hit=GEN.find(([re])=>re.test(p));
    const label=hit?hit[1]:(!onlyKnown&&p.length<=24?p[0].toUpperCase()+p.slice(1):'');
    if(label&&!out.includes(label))out.push(label);
  }
  out.sort((a,b)=>(a==='Narrativa')-(b==='Narrativa'));   /* «Narrativa» è generico: in coda */
  return out.slice(0,4);
}
function pulisciTrama(h){
  return String(h||'').replace(/<br\s*\/?>|<\/p>|<\/li>/gi,' ').replace(/<[^>]+>/g,' ')
    .replace(/&nbsp;/g,' ').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&[a-z#0-9]+;/gi,' ')
    .replace(/\s+/g,' ').trim();
}
function cutTrama(t,max){   /* taglia a fine frase */
  t=String(t||'').trim();if(t.length<=max)return t;
  const c=t.slice(0,max),k=Math.max(c.lastIndexOf('. '),c.lastIndexOf('! '),c.lastIndexOf('? '));
  return (k>max*.55?c.slice(0,k+1):c.replace(/\s+\S*$/,'').replace(/[,;:]+$/,'')+'…');
}
/*META-END*/
const gbCache=new Map();
/* volumi di Google Books che somigliano al titolo, i migliori per primi: lingua preferita, autore giusto, con trama, con copertina */
async function googleCandidates(title,author,lang){
  const key=title+'|'+author+'|'+lang;if(gbCache.has(key))return gbCache.get(key);
  let out=[];
  for(const q of [author?`intitle:${title} inauthor:${author}`:'',`intitle:${title}`].filter(Boolean)){
    const j=await getJSON('https://www.googleapis.com/books/v1/volumes?printType=books&maxResults=10&fields=items(volumeInfo(title,authors,categories,description,pageCount,language,imageLinks))&q='+enc(q));
    out=(j.items||[]).map(i=>i.volumeInfo||{}).filter(v=>simil(title,v.title)>=.6);
    if(out.length)break;
  }
  const at=new Set(toks(author));
  const pt=v=>(lang&&v.language===lang?4:0)+((v.authors||[]).some(a=>toks(a).some(w=>at.has(w)))?3:0)+(v.description?2:0)+(v.imageLinks?1:0);
  out.sort((a,b)=>pt(b)-pt(a));
  gbCache.set(key,out);return out;
}
async function metaOpenLibrary(title,author){
  const out={genres:[],synopsis:''};
  const j=await getJSON('https://openlibrary.org/search.json?limit=6&fields=key,title,subject&'+(author?`title=${enc(title)}&author=${enc(author)}`:`title=${enc(title)}`));
  const d=(j.docs||[]).find(x=>simil(title,x.title)>=.6);if(!d)return out;
  out.genres=itGenres((d.subject||[]).slice(0,15),true);
  if(d.key){const w=await getJSON('https://openlibrary.org'+d.key+'.json'),t=typeof w.description==='string'?w.description:w.description&&w.description.value;if(t)out.synopsis=pulisciTrama(t)}
  return out;
}
/*IT-START*/
/* il testo è italiano? (parole funzionali italiane contro inglesi) */
function isItalian(t){
  t=String(t||'').toLowerCase();
  const it=(t.match(/\b(il|lo|la|gli|le|di|del|della|dei|che|non|per|con|una|un|sono|era|nel|nella|più|anche|come|alla|dal|ha|si)\b/g)||[]).length;
  const en=(t.match(/\b(the|and|of|to|was|that|with|for|his|her|is|are|in|on|as|by|an|from|who|which)\b/g)||[]).length;
  return it>en&&it>=3;
}
/* Wikipedia in italiano: prima la sezione «Trama», altrimenti l'introduzione. Controlli per non prendere una pagina sbagliata. */
async function wikiIt(title,author){
  const api='https://it.wikipedia.org/w/api.php?format=json&origin=*&';
  const clean=t=>String(t).replace(/\s*\(.*?\)\s*/g,' ').trim();
  const sur=toks(author).slice(-1)[0];
  const j=await getJSON(api+'action=query&list=search&srlimit=4&srsearch='+enc((title+' '+author).trim()));
  for(const h of (j.query&&j.query.search)||[]){
    if(simil(title,clean(h.title))<.6)continue;
    const p=await getJSON(api+'action=query&prop=extracts&exintro=1&explaintext=1&redirects=1&titles='+enc(h.title));
    const pg=Object.values((p.query&&p.query.pages)||{})[0],intro=pulisciTrama((pg&&pg.extract)||'');
    if(intro.length<120||/può riferirsi|può significare|pagina di disambiguazione/i.test(intro))continue;
    if(!/\b(romanzo|libro|saggio|opera|racconto|raccolta|poema|trattato|autobiograf\w*|memorie|fiaba|testo|trilogia)\b/i.test(intro))continue;
    if(sur&&!toks(intro).includes(sur))continue;                 /* l'autore deve comparire nell'introduzione */
    let plot='';
    try{
      const sec=await getJSON(api+'action=parse&prop=sections&page='+enc(h.title)+'&redirects=1');
      const sx=((sec.parse&&sec.parse.sections)||[]).find(x=>/^(trama|sinossi|riassunto|argomento)$/i.test(String(x.line).replace(/<[^>]+>/g,'').trim()));
      if(sx){
        const sp=await getJSON(api+'action=parse&prop=text&section='+sx.index+'&page='+enc(h.title)+'&redirects=1');
        plot=pulisciTrama(((sp.parse&&sp.parse.text&&sp.parse.text['*'])||'').replace(/<sup[^>]*>.*?<\/sup>/g,'').replace(/<style[^>]*>.*?<\/style>/g,'')).replace(/\[\s*modifica[^\]]*\]/gi,'').replace(/\[\d+\]/g,'').trim();
      }
    }catch(e){}
    const first=intro.split(/(?<=\.)\s/)[0]||'';
    const gm=first.match(/\b(?:è|fu)\s+(?:un|una|il|la|l')\s*([^,.;]{3,70})/i);
    return {synopsis:plot.length>=120?plot:intro,genres:gm?itGenres([gm[1]],true):[]};
  }
  return null;
}
/* traduzione automatica in italiano (MyMemory, gratuito, a pezzi da ~450 caratteri): ultimo ripiego */
async function traduci(text,from){
  const parts=[];let cur='';
  for(const f of String(text).split(/(?<=[.!?])\s+/)){if(cur&&(cur+' '+f).length>450){parts.push(cur);cur=''}cur=cur?cur+' '+f:f}
  if(cur)parts.push(cur);
  const out=[];
  for(const p of parts.slice(0,4)){
    const j=await getJSON('https://api.mymemory.translated.net/get?langpair='+enc((from||'en')+'|it')+'&q='+enc(p));
    const t=j&&j.responseData&&j.responseData.translatedText;
    if(!t||/MYMEMORY WARNING|INVALID|QUERY LENGTH/i.test(t))throw new Error('traduzione non disponibile');
    out.push(t);
  }
  return out.join(' ');
}
/*IT-END*/
/* → {genres, synopsis, err}. La trama è sempre in italiano (a meno che il libro sia in inglese):
   1) Google Books in italiano  2) Wikipedia in italiano  3) altra lingua, tradotta */
async function cercaMeta(title,author,lang){
  const want=lang==='en'?'en':'it',m={genres:[],synopsis:'',err:false};
  const warn=(n,e)=>{m.err=true;console.warn('Scheda '+n+': '+((e&&e.message)||e))};
  const okLang=t=>want==='en'||isItalian(t);
  let cand=[];
  try{cand=await googleCandidates(one(title),one(author),want)}catch(e){warn('Google Books',e)}
  for(const v of cand)if(!m.genres.length&&v.categories)m.genres=itGenres(v.categories);
  const descs=cand.filter(v=>v.description).map(v=>({t:pulisciTrama(v.description),l:v.language||'en'})).filter(d=>d.t.length>=60);
  let syn=(descs.find(d=>okLang(d.t))||{}).t||'',foreign=descs.find(d=>!okLang(d.t));
  if(!syn&&want==='it'){
    try{const w=await wikiIt(one(title),one(author));if(w){syn=w.synopsis;if(!m.genres.length)m.genres=w.genres}}catch(e){warn('Wikipedia',e)}
  }
  if(!syn||!m.genres.length){
    try{
      const o=await metaOpenLibrary(one(title),one(author));
      if(!m.genres.length)m.genres=o.genres;
      if(!syn&&o.synopsis){if(okLang(o.synopsis))syn=o.synopsis;else if(!foreign)foreign={t:o.synopsis,l:'en'}}
    }catch(e){warn('Open Library',e)}
  }
  if(!syn&&foreign&&want==='it'){
    try{syn=await traduci(cutTrama(foreign.t,500),foreign.l)}catch(e){warn('traduzione',e)}
    if(syn&&!isItalian(syn))syn='';                                /* se non è venuta italiana, meglio nulla che inglese */
  }
  m.synopsis=cutTrama(syn,560);
  return m;
}
/* ---- salvataggio: catalogo locale, archivio locale delle schede e didascalia su Telegram ---- */
let metaErr='';
const metaLocalGet=()=>{try{return JSON.parse(localStorage.getItem('sb_meta')||'{}')}catch(e){return{}}};
function metaLocalSet(id,e){const o=metaLocalGet();o[id]={genres:e.genres||[],minutes:e.minutes||0,synopsis:e.synopsis||''};try{localStorage.setItem('sb_meta',JSON.stringify(o))}catch(x){}}
async function editCaption(id,e){
  const mid=idx.get(id)||e.msg;
  if(!mid||!hasSession()||!tgConfigured())return;
  try{await run(async({client,ent})=>{await client.editMessage(ent,{message:mid,text:buildCap(e)})});metaErr=''}
  catch(err){metaErr=(tgErrText(err)||'').slice(0,160);console.warn('Scheda non salvata su Telegram: '+((err&&err.message)||err))}
}
async function setMeta(id,p){
  const cur=readCache().find(x=>x.id===id);if(!cur)return;
  const e={...cur,...p},l=readCache().map(x=>x.id===id?e:x);
  saveCache(l);metaLocalSet(id,e);annuncia(l);
  await editCaption(id,e);
}
const triedMeta=()=>{try{return JSON.parse(localStorage.getItem('sb_meta_try')||'{}')}catch(e){return{}}};
/* cerca genere e trama se mancano (o se la trama non è in italiano); con force lo fa anche se già provato di recente */
async function applicaMeta(b,force){
  const e=readCache().find(x=>x.id===b.id)||b,want=b.lang==='en'?'en':'it';
  const synOk=!!e.synopsis&&(want==='en'||isItalian(e.synopsis));
  if(!force&&(e.genres&&e.genres.length)&&synOk)return false;
  const tr=triedMeta(),now=Date.now();
  if(!force&&tr[b.id]&&now-tr[b.id]<3*864e5)return false;
  const m=await cercaMeta(b.title,b.author,want),p={};
  if(!(e.genres&&e.genres.length)&&m.genres.length)p.genres=m.genres;
  if(m.synopsis&&!synOk)p.synopsis=m.synopsis;
  tr[b.id]=(m.err&&!Object.keys(p).length)?now-3*864e5+36e5:now;   /* errore di rete: riprova tra 1 ora; altrimenti tra 3 giorni */
  try{localStorage.setItem('sb_meta_try',JSON.stringify(tr))}catch(x){}
  if(!Object.keys(p).length)return false;
  await setMeta(b.id,p);return true;
}
async function cercaOnline(title,author,lang){
  for(const [nome,f] of [['Google Books',daGoogleBooks],['Open Library',daOpenLibrary]]){
    try{const bl=await f(one(title),one(author),lang);if(bl)return {blob:bl,src:nome}}
    catch(e){console.warn('Copertina '+nome+': '+((e&&e.message)||e))}
  }
  return null;
}
/* ridimensiona (lato massimo 700 px) e converte in JPEG; rifiuta immagini minuscole o non valide */
async function preparaImmagine(blob){
  const u=URL.createObjectURL(blob);
  try{
    const img=await new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=()=>rej(new Error('immagine non valida'));i.src=u});
    const w=img.naturalWidth,h=img.naturalHeight;if(Math.min(w,h)<80)throw new Error('immagine troppo piccola');
    const k=Math.min(1,700/Math.max(w,h)),c=document.createElement('canvas');c.width=Math.round(w*k);c.height=Math.round(h*k);
    const g=c.getContext('2d');g.fillStyle='#fff';g.fillRect(0,0,c.width,c.height);g.drawImage(img,0,0,c.width,c.height);
    return await new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error('conversione non riuscita')),'image/jpeg',.86));
  }finally{URL.revokeObjectURL(u)}
}
function mostra(id,blob){
  if(urls[id])URL.revokeObjectURL(urls[id]);
  urls[id]=URL.createObjectURL(blob);
  window.dispatchEvent(new CustomEvent('sbtg-cover',{detail:{id,url:urls[id]}}));
}
/* invia la copertina al gruppo e la abbina al libro (nome file c<id>.jpg) */
async function salvaCopertina(b,jpg){
  await run(async({client,tg,ent})=>{
    const file=new File([jpg],'c'+b.id+'.jpg',{type:'image/jpeg'});
    const msg=await tgSendFile(tg,client,ent,file,()=>{},'Copertina: '+one(b.title).slice(0,150));
    covIdx.set(b.id,msg.id);
    saveCache(readCache().map(x=>x.id===b.id?{...x,cover:msg.id}:x));
  });
  await idbSet(b.id,jpg);mostra(b.id,jpg);
}
const lavoro=new Set();   /* libri per cui è già in corso la ricerca */
/* b = {id,title,author}; embedded = copertina contenuta nell'EPUB (Blob), usata se online non si trova nulla.
   Restituisce 'Google Books', 'Open Library', 'epub' oppure null se non è stato possibile trovarne una. */
async function cover(b,embedded){
  if(lavoro.has(b.id))return {src:null,meta:false};
  lavoro.add(b.id);
  try{
    let meta=false;try{meta=await applicaMeta(b)}catch(e){console.warn('Scheda «'+b.title+'»: '+((e&&e.message)||e))}
    const online=await cercaOnline(b.title,b.author,b.lang||'it');
    const cand=[online&&[online.blob,online.src],embedded&&[embedded,'epub']].filter(Boolean);
    for(const [blob,src] of cand){
      let jpg;try{jpg=await preparaImmagine(blob)}catch(e){console.warn('Copertina scartata ('+src+'): '+e.message);continue}
      await salvaCopertina(b,jpg);return {src,meta};
    }
    return {src:null,meta};
  }finally{lavoro.delete(b.id)}
}
/* all'avvio e a ogni aggiornamento del catalogo: mostra le copertine già salvate e cerca quelle che mancano */
let sweeping=false,again=null;
const triedGet=()=>{try{return JSON.parse(localStorage.getItem('sb_cov_try')||'{}')}catch(e){return{}}};
async function sweep(list){
  if(sweeping){again=list;return}
  sweeping=true;
  try{
    const need=[];
    for(const b of list){
      if(!b.cover||urls[b.id])continue;
      const bl=await idbGet(b.id);
      if(bl)mostra(b.id,bl);else need.push(b);
    }
    if(!hasSession()||!tgConfigured())return;
    if(need.length)try{
      await run(async c=>{
        const ms=await c.client.getMessages(c.ent,{ids:need.map(b=>b.cover)});
        for(const m of ms){
          const b=m&&need.find(x=>x.cover===m.id);if(!b)continue;
          try{const buf=await withTimeout(c.client.downloadMedia(m,{}),60000,'TIMEOUT_DOWNLOAD');const bl=new Blob([buf],{type:'image/jpeg'});await idbSet(b.id,bl);mostra(b.id,bl)}
          catch(e){console.warn('Copertina '+b.id+': '+e.message)}
        }
      });
    }catch(e){console.warn('Copertine: '+((e&&e.message)||e))}
    const tr=triedGet(),now=Date.now();
    for(const b of list){
      if(b.cover||lavoro.has(b.id)||(tr[b.id]&&now-tr[b.id]<3*864e5))continue;   /* se non si trova, riprova dopo 3 giorni */
      tr[b.id]=now;try{localStorage.setItem('sb_cov_try',JSON.stringify(tr))}catch(e){}
      try{await cover(b,null)}catch(e){console.warn('Copertina «'+b.title+'»: '+((e&&e.message)||e));break}
    }
    for(const b of list){                                  /* libri con copertina ma senza genere/trama */
      if(lavoro.has(b.id)||((b.genres&&b.genres.length)&&b.synopsis))continue;
      lavoro.add(b.id);
      try{await applicaMeta(b)}catch(e){console.warn('Scheda «'+b.title+'»: '+((e&&e.message)||e))}
      finally{lavoro.delete(b.id)}
    }
  }finally{sweeping=false;if(again){const l=again;again=null;sweep(l)}}
}
function cercaMancanti(){try{localStorage.removeItem('sb_cov_try');localStorage.removeItem('sb_meta_try')}catch(e){}sweep(readCache())}

/* ---------- tocco sul pallino ---------- */
const listW=wrap(list);
async function menu(){
  const s=ledState();
  if(s==='net'){
    show();notaEl=null;
    card.append(el('h2','Sei offline','margin:0 0 8px;font-size:20px'),el('p','Puoi ascoltare i libri scaricati. Il resto della libreria tornerà disponibile quando sei di nuovo online.','margin:0 0 12px;font-size:14px;line-height:1.45'));
    const k=el('button','Chiudi',BTN);k.onclick=()=>ov.remove();card.appendChild(k);return;
  }
  if(s==='off'){if(await login()){try{await listW()}catch(e){}}return}
  show();notaEl=null;
  const nome=accountLabel();
  card.append(el('h2','Telegram','margin:0 0 8px;font-size:20px'),
    el('p',(s==='err'?LED.err[1]+'.':LED[s][1]+'.')+(nome?' Account: '+nome+'.':'')+' Gruppo: «'+TG_CHANNEL+'».','margin:0 0 12px;font-size:14px;line-height:1.45'));
  if(metaErr)card.appendChild(el('p','Scheda dei libri non salvata su Telegram: '+metaErr,'margin:0 0 12px;font-size:12px;color:var(--mut,#6b6b6b)'));
  if(s==='err')card.appendChild(el('pre',lastErr,'font-size:12px;white-space:pre-wrap;color:var(--mut,#6b6b6b);margin:0 0 12px;max-height:160px;overflow:auto'));
  const b=el('button',s==='err'?'Riprova ora':'Aggiorna catalogo',BTN);
  b.onclick=async()=>{ov.remove();try{await listW()}catch(e){}};
  const cm=el('button','Cerca copertine, trame e generi mancanti',LINK);cm.onclick=()=>{ov.remove();cercaMancanti()};
  const x=el('button','Esci da Telegram',LINK);
  x.onclick=()=>{if(confirm('Scollegare Telegram da questo dispositivo?'))logout()};
  const k=el('button','Chiudi',LINK);k.onclick=()=>ov.remove();
  card.append(b,cm,x,k);
}

window.SBTG={cached,collections,saveCollection,deleteCollection,syncCollections:pushCols,fillMissing:cercaMancanti,list:listW,get:wrap(get),put:wrap(put),del:wrap(del),cover:wrap(cover),setMeta:wrap(setMeta),enrich:wrap(b=>applicaMeta(b,true)),isItalian,download:wrap(download),removeDownload,isDownloaded,downloadInfo,dlState,localAudio,putAudio:wrap(putAudio),getAudio:wrap(getAudio),hasAudioLocal,delAudio:wrap(delAudio),audioOf,
  putTrack:wrap(putTrack),putManifest:wrap(putManifest),updateManifest:wrap(updateManifest),abortTracks,trimAudioCache,logout,menu};
ledUpdate();
addEventListener('offline',ledUpdate);
addEventListener('online',()=>{ledUpdate();if(hasSession())listW().catch(()=>{})});
checkDownloads();
window.dispatchEvent(new Event('sbtg-load'));
