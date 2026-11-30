/* Strumenti audio di Storybooks: riconoscimento del formato, durata, tag (titolo, autore, copertina), capitoli e
   divisione in partizioni.
   Regola delle partizioni: se l'audiolibro supera 200 MB viene diviso; ogni partizione termina a fine capitolo e non supera
   mai 300 MB. Un capitolo più grande di 300 MB (o un file senza capitoli) si taglia ogni 300 MB circa, senza ricodificare.
   Si possono dividere MP3, WAV e MP4/M4A/M4B (i più comuni per i libri). Gli altri formati (FLAC, OGG, Opus, AAC grezzo)
   si caricano interi: Telegram accetta fino a 2 GB per file. */
const MB=1048576;
export const LIMITS={threshold:200*MB,max:300*MB};
const MIME={mp3:'audio/mpeg',m4a:'audio/mp4',m4b:'audio/mp4',mp4:'audio/mp4',aac:'audio/aac',wav:'audio/wav',flac:'audio/flac',ogg:'audio/ogg',oga:'audio/ogg',opus:'audio/ogg',webm:'audio/webm',weba:'audio/webm'};
export const extOf=n=>((/\.([a-z0-9]+)$/i.exec(n)||[])[1]||'').toLowerCase();
export const isAudioName=n=>!!MIME[extOf(n)];
export const mimeOf=e=>MIME[e]||'application/octet-stream';
export const natCmp=(a,b)=>a.localeCompare(b,'it',{numeric:true,sensitivity:'base'});
const rd=async(f,a,b)=>new Uint8Array(await f.slice(a,Math.min(b,f.size)).arrayBuffer());
const str=(u,o,n)=>{let s='';for(let i=0;i<n;i++)s+=String.fromCharCode(u[o+i]);return s};
const dec=(enc,u)=>{
  if(enc===1||enc===2){let le=true,s=0;
    if(u[0]===0xFF&&u[1]===0xFE){s=2}else if(u[0]===0xFE&&u[1]===0xFF){le=false;s=2}else if(enc===2)le=false;
    return new TextDecoder(le?'utf-16le':'utf-16be').decode(u.subarray(s))}
  return new TextDecoder(enc===3?'utf-8':'iso-8859-1').decode(u);
};
const nice=s=>String(s||'').replace(/\0+$/,'').replace(/\0[\s\S]*$/,'').replace(/\s+/g,' ').trim();

/* ---------- durata (con il lettore del browser) ---------- */
export function probeDuration(file,ms=30000){
  return new Promise((res,rej)=>{
    const a=new Audio(),u=URL.createObjectURL(file);let done=false;
    const end=(f,v)=>{if(done)return;done=true;clearTimeout(t);a.onloadedmetadata=a.onerror=null;a.removeAttribute('src');try{a.load()}catch(e){}URL.revokeObjectURL(u);f(v)};
    const t=setTimeout(()=>end(rej,new Error('il file non risponde')),ms);
    a.preload='metadata';
    a.onloadedmetadata=()=>isFinite(a.duration)&&a.duration>0?end(res,a.duration):end(rej,new Error('durata non leggibile'));
    a.onerror=()=>end(rej,new Error('formato non riproducibile da questo browser'));
    a.src=u;
  });
}

/* ---------- tag ID3 (MP3) ---------- */
async function id3(file){
  const h=await rd(file,0,10);
  if(str(h,0,3)!=='ID3')return {};
  const ver=h[3],size=((h[6]&127)<<21)|((h[7]&127)<<14)|((h[8]&127)<<7)|(h[9]&127);
  const u=await rd(file,10,10+Math.min(size,16*MB)),v22=ver===2,hl=v22?6:10,out={};
  const term=(d,p,enc)=>{if(enc===1||enc===2){while(p+1<d.length&&!(d[p]===0&&d[p+1]===0))p+=2;return p+2}while(p<d.length&&d[p]!==0)p++;return p+1};
  let p=0;
  while(p+hl<=u.length){
    const id=str(u,p,v22?3:4);if(!/^[A-Z0-9]{3,4}$/.test(id))break;
    let sz;
    if(v22)sz=(u[p+3]<<16)|(u[p+4]<<8)|u[p+5];
    else if(ver===4)sz=((u[p+4]&127)<<21)|((u[p+5]&127)<<14)|((u[p+6]&127)<<7)|(u[p+7]&127);
    else sz=u[p+4]*16777216+((u[p+5]<<16)|(u[p+6]<<8)|u[p+7]);
    const d=u.subarray(p+hl,p+hl+sz);p+=hl+sz;if(!d.length)continue;
    if(id==='TIT2'||id==='TT2')out.title=nice(dec(d[0],d.subarray(1)));
    else if(id==='TPE1'||id==='TP1')out.artist=nice(dec(d[0],d.subarray(1)));
    else if(id==='TALB'||id==='TAL')out.album=nice(dec(d[0],d.subarray(1)));
    else if(id==='TRCK'||id==='TRK')out.track=parseInt(nice(dec(d[0],d.subarray(1))),10)||0;   /* «3/20» → 3 */
    else if(id==='TPOS'||id==='TPA')out.disc=parseInt(nice(dec(d[0],d.subarray(1))),10)||0;
    else if((id==='APIC'||id==='PIC')&&!out.cover&&sz>200){
      const enc=d[0];let q=1,mime='image/jpeg';
      if(v22){mime=/png/i.test(str(d,1,3))?'image/png':'image/jpeg';q=4}
      else{const e=d.indexOf(0,1);mime=str(d,1,e-1)||'image/jpeg';q=e+1}
      q++;q=term(d,q,enc);
      out.cover=new Blob([d.slice(q)],{type:/png/i.test(mime)?'image/png':'image/jpeg'});
    }
  }
  return out;
}

/* ---------- MP3: lettura dei fotogrammi, durata esatta e punti di taglio ---------- */
const BR1=[0,32,40,48,56,64,80,96,112,128,160,192,224,256,320,0],BR2=[0,8,16,24,32,40,48,56,64,80,96,112,128,144,160,0];
const SR={3:[44100,48000,32000],2:[22050,24000,16000],0:[11025,12000,8000]};
function frameAt(u,i){   /* → {len,spf,sr} oppure null (solo Layer III) */
  if(u[i]!==0xFF||(u[i+1]&0xE0)!==0xE0)return null;
  const ver=(u[i+1]>>3)&3,layer=(u[i+1]>>1)&3;if(ver===1||layer!==1)return null;
  const bi=u[i+2]>>4,si=(u[i+2]>>2)&3;if(bi===0||bi===15||si===3)return null;
  const br=(ver===3?BR1:BR2)[bi]*1000,sr=SR[ver][si],pad=(u[i+2]>>1)&1,spf=ver===3?1152:576;
  return {len:Math.floor((ver===3?144:72)*br/sr)+pad,spf,sr};
}
async function mp3Scan(file){
  const head=await rd(file,0,10);let start=0;
  if(str(head,0,3)==='ID3')start=10+(((head[6]&127)<<21)|((head[7]&127)<<14)|((head[8]&127)<<7)|(head[9]&127));
  let end=file.size;
  if(end>128){const t=await rd(file,end-128,end-125);if(str(t,0,3)==='TAG')end-=128}
  let offs=new Float64Array(1<<16),n=0,abs=start,buf=await rd(file,abs,abs+4*MB),i=0,spf=0,sr=0;
  while(abs+i<end){
    if(i+4>buf.length||buf.length-i<2048&&abs+buf.length<end){   /* si rilegge a partire dal punto corrente */
      abs+=i;i=0;buf=await rd(file,abs,abs+4*MB);if(buf.length<4)break;
    }
    const f=frameAt(buf,i);
    if(!f){i++;continue}
    if(!spf){spf=f.spf;sr=f.sr}
    if(n===offs.length){const b=new Float64Array(n*2);b.set(offs);offs=b}
    offs[n++]=abs+i;i+=f.len;
  }
  if(!n)throw new Error('MP3 non riconosciuto');
  offs=offs.subarray(0,n);
  /* il primo fotogramma può essere un'intestazione «Xing/Info/VBRI» con la durata dell'INTERO file: nelle parti va tolta */
  const f0=await rd(file,offs[0],offs[0]+80),hasXing=/Xing|Info|VBRI/.test(str(f0,0,80));
  if(hasXing&&n>1){offs=offs.subarray(1);n--}
  return {offs,n,start,end,spf,sr,sec:spf/sr,tagEnd:start};
}
/* tagli dell'MP3 in k parti di dimensione simile, sempre all'inizio di un fotogramma */
async function mp3Pieces(it,k){
  const sc=await mp3Scan(it.file),cuts=[0],frames=[0];
  for(let j=1;j<k;j++){
    const target=sc.offs[0]+(sc.end-sc.offs[0])*j/k;let lo=0,hi=sc.n-1;
    while(lo<hi){const m=(lo+hi)>>1;sc.offs[m]<target?lo=m+1:hi=m}
    frames.push(lo);cuts.push(sc.offs[lo]);
  }
  frames.push(sc.n);cuts.push(it.file.size);
  return {cuts,frames,sc};
}

/* ---------- WAV ---------- */
async function wavInfo(file){
  const u=await rd(file,0,4096),dv=new DataView(u.buffer);
  if(str(u,0,4)!=='RIFF'||str(u,8,4)!=='WAVE')throw new Error('WAV non valido');
  let p=12,fmt=null,data=null;
  while(p+8<=u.length){
    const id=str(u,p,4);let sz=dv.getUint32(p+4,true);
    if(id==='fmt '){fmt={code:dv.getUint16(p+8,true),ch:dv.getUint16(p+10,true),rate:dv.getUint32(p+12,true),byteRate:dv.getUint32(p+16,true),align:dv.getUint16(p+20,true),bits:dv.getUint16(p+22,true)}}
    else if(id==='data'){if(!sz||sz===0xFFFFFFFF||p+8+sz>file.size)sz=file.size-(p+8);data={off:p+8,size:sz};break}
    p+=8+sz+(sz&1);
  }
  if(!fmt||!data)throw new Error('WAV non valido');
  return {...fmt,...data,pcm:fmt.code===1||fmt.code===0xFFFE,dur:data.size/fmt.byteRate};
}
function wavHeader(w,len){
  const b=new Uint8Array(44),dv=new DataView(b.buffer),w4=(o,s)=>[...s].forEach((c,i)=>b[o+i]=c.charCodeAt(0));
  w4(0,'RIFF');dv.setUint32(4,36+len,true);w4(8,'WAVE');w4(12,'fmt ');dv.setUint32(16,16,true);
  dv.setUint16(20,1,true);dv.setUint16(22,w.ch,true);dv.setUint32(24,w.rate,true);dv.setUint32(28,w.byteRate,true);dv.setUint16(32,w.align,true);dv.setUint16(34,w.bits,true);
  w4(36,'data');dv.setUint32(40,len,true);return b;
}

/* ---------- MP4 / M4A / M4B ---------- */
const s4=(dv,o)=>String.fromCharCode(dv.getUint8(o),dv.getUint8(o+1),dv.getUint8(o+2),dv.getUint8(o+3));
function* kids(dv,s,e){
  let p=s;
  while(p+8<=e){
    let size=dv.getUint32(p),hdr=8;const type=s4(dv,p+4);
    if(size===1){if(p+16>e)break;size=Number(dv.getBigUint64(p+8));hdr=16}else if(size===0)size=e-p;
    if(size<hdr||p+size>e)break;
    yield {type,start:p,hdr,body:p+hdr,end:p+size};p+=size;
  }
}
function parseTrak(dv,u8,s,e){
  const t={id:0,type:'',ts:1000,stts:[],stsc:[],sizes:null,fixed:0,count:0,chunks:null,stsd:null,chap:null};
  for(const b of kids(dv,s,e)){
    if(b.type==='tkhd'){t.id=dv.getUint32(b.body+(dv.getUint8(b.body)===1?20:12))}
    else if(b.type==='tref'){for(const c of kids(dv,b.body,b.end))if(c.type==='chap'){t.chap=[];for(let p=c.body;p+4<=c.end;p+=4)t.chap.push(dv.getUint32(p))}}
    else if(b.type==='mdia')for(const m of kids(dv,b.body,b.end)){
      if(m.type==='mdhd')t.ts=dv.getUint8(m.body)===1?dv.getUint32(m.body+20):dv.getUint32(m.body+12);
      else if(m.type==='hdlr')t.type=s4(dv,m.body+8);
      else if(m.type==='minf')for(const x of kids(dv,m.body,m.end))if(x.type==='stbl')for(const y of kids(dv,x.body,x.end)){
        const o=y.body;
        if(y.type==='stsd')t.stsd=u8.slice(y.start,y.end);
        else if(y.type==='stts'){const n=dv.getUint32(o+4);for(let i=0;i<n;i++)t.stts.push([dv.getUint32(o+8+i*8),dv.getUint32(o+12+i*8)])}
        else if(y.type==='stsc'){const n=dv.getUint32(o+4);for(let i=0;i<n;i++)t.stsc.push([dv.getUint32(o+8+i*12),dv.getUint32(o+12+i*12)])}
        else if(y.type==='stsz'){t.fixed=dv.getUint32(o+4);t.count=dv.getUint32(o+8);if(!t.fixed){t.sizes=new Uint32Array(t.count);for(let i=0;i<t.count;i++)t.sizes[i]=dv.getUint32(o+12+i*4)}}
        else if(y.type==='stco'){const n=dv.getUint32(o+4);t.chunks=new Float64Array(n);for(let i=0;i<n;i++)t.chunks[i]=dv.getUint32(o+8+i*4)}
        else if(y.type==='co64'){const n=dv.getUint32(o+4);t.chunks=new Float64Array(n);for(let i=0;i<n;i++)t.chunks[i]=Number(dv.getBigUint64(o+8+i*8))}
      }
    }
  }
  return t;
}
function parseChpl(dv,u8,s,e){
  try{
    let p=s+4;if(dv.getUint8(s)===1)p+=4;
    const n=dv.getUint8(p++),out=[];
    for(let i=0;i<n&&p+9<=e;i++){
      const start=Number(dv.getBigUint64(p))/1e7;p+=8;const l=dv.getUint8(p++);
      out.push({t:nice(new TextDecoder().decode(u8.subarray(p,p+l))),start});p+=l;
    }
    return out;
  }catch(e){return null}
}
function parseMeta(dv,u8,box,out){
  let p=box.body;
  if(p+12>box.end)return;
  if(s4(dv,p+4)!=='hdlr'&&s4(dv,p+8)==='hdlr')p+=4;   /* «meta» con o senza intestazione di versione */
  for(const k of kids(dv,p,box.end))if(k.type==='ilst')for(const it of kids(dv,k.body,k.end)){
    for(const d of kids(dv,it.body,it.end))if(d.type==='data'){
      const flags=dv.getUint32(d.body)&0xFFFFFF,v=u8.subarray(d.body+8,d.end);
      if(it.type==='\u00A9nam')out.title=nice(new TextDecoder().decode(v));
      else if(it.type==='\u00A9ART'||(it.type==='aART'&&!out.artist))out.artist=nice(new TextDecoder().decode(v));
      else if(it.type==='\u00A9alb')out.album=nice(new TextDecoder().decode(v));
      else if(it.type==='trkn'&&v.length>=4)out.track=(v[2]<<8)|v[3];
      else if(it.type==='disk'&&v.length>=4)out.disc=(v[2]<<8)|v[3];
      else if(it.type==='covr'&&!out.cover&&v.length>200)out.cover=new Blob([v.slice()],{type:flags===14?'image/png':'image/jpeg'});
    }
  }
}
function table(t){
  const n=t.count,sizes=t.sizes||new Uint32Array(n).fill(t.fixed),offs=new Float64Array(n),nch=t.chunks.length;
  let si=0;
  for(let r=0;r<t.stsc.length&&si<n;r++){
    const first=t.stsc[r][0]-1,spc=t.stsc[r][1],last=r+1<t.stsc.length?t.stsc[r+1][0]-1:nch;
    for(let c=first;c<last&&si<n;c++){let o=t.chunks[c];for(let k=0;k<spc&&si<n;k++){offs[si]=o;o+=sizes[si];si++}}
  }
  const dts=new Float64Array(n+1);let i=0,acc=0;
  for(const [cnt,delta] of t.stts)for(let k=0;k<cnt&&i<n;k++){dts[i++]=acc;acc+=delta}
  while(i<n)dts[i++]=acc;
  dts[n]=acc;return {sizes,offs,dts};
}
async function chapterTrack(file,t){
  const tb=table(t),out=[];
  for(let a=0;a<t.count;a+=40){
    const rows=await Promise.all(Array.from({length:Math.min(40,t.count-a)},(_,k)=>rd(file,tb.offs[a+k],tb.offs[a+k]+tb.sizes[a+k])));
    rows.forEach((b,k)=>{
      const len=(b[0]<<8)|b[1],raw=b.subarray(2,2+len);
      const txt=raw[0]===0xFE&&raw[1]===0xFF?new TextDecoder('utf-16be').decode(raw.subarray(2)):new TextDecoder().decode(raw);
      out.push({t:nice(txt),start:tb.dts[a+k]/t.ts});
    });
  }
  return out;
}
export async function mp4Open(file){
  let pos=0,moov=null,ftyp=null,moof=false;const size=file.size;
  while(pos+8<=size){
    const h=await rd(file,pos,pos+16),dv=new DataView(h.buffer);
    let sz=dv.getUint32(0),hdr=8;const type=str(h,4,4);
    if(sz===1){if(h.length<16)break;sz=Number(dv.getBigUint64(8));hdr=16}else if(sz===0)sz=size-pos;
    if(sz<hdr)break;
    if(type==='ftyp'&&sz<4096)ftyp=await rd(file,pos,pos+sz);
    if(type==='moov')moov={body:pos+hdr,end:Math.min(size,pos+sz)};
    if(type==='moof')moof=true;
    pos+=sz;
  }
  if(!moov)throw new Error('MP4 senza indice');
  const buf=await file.slice(moov.body,moov.end).arrayBuffer(),dv=new DataView(buf),u8=new Uint8Array(buf);
  const tracks=[],out={title:'',artist:'',album:'',cover:null};let chpl=null;
  for(const b of kids(dv,0,buf.byteLength)){
    if(b.type==='trak')tracks.push(parseTrak(dv,u8,b.body,b.end));
    else if(b.type==='udta')for(const c of kids(dv,b.body,b.end)){if(c.type==='chpl')chpl=parseChpl(dv,u8,c.body,c.end);else if(c.type==='meta')parseMeta(dv,u8,c,out)}
    else if(b.type==='meta')parseMeta(dv,u8,b,out);
  }
  const au=tracks.find(t=>t.type==='soun');
  if(!au||!au.chunks||!au.count||!au.stsd)throw new Error('MP4 non standard');
  const tb=table(au);
  let chapters=chpl&&chpl.length?chpl:null;
  if(!chapters&&au.chap){const ct=tracks.find(t=>t.id===au.chap[0]);if(ct&&ct.chunks&&ct.count){try{chapters=await chapterTrack(file,ct)}catch(e){}}}
  if(chapters){chapters=chapters.filter(c=>c.t||c.start>=0).sort((a,b)=>a.start-b.start);if(chapters.length&&chapters[0].start>1)chapters.unshift({t:'Introduzione',start:0});if(chapters.length)chapters[0].start=0}
  return {file,ftyp,au,n:au.count,sizes:tb.sizes,offs:tb.offs,dts:tb.dts,ts:au.ts,duration:tb.dts[au.count]/au.ts,
    tags:out,cover:out.cover,chapters:chapters&&chapters.length?chapters:null,splittable:!moof};
}
const sampleAt=(m,sec)=>{const x=sec*m.ts;let lo=0,hi=m.n;while(lo<hi){const k=(lo+hi)>>1;m.dts[k]<x?lo=k+1:hi=k}return lo};
/* indici dei campioni da cui inizia ogni capitolo (più la fine) */
const chapterSamples=m=>{const a=m.chapters.map(c=>sampleAt(m,c.start));a.push(m.n);for(let i=1;i<a.length;i++)if(a[i]<a[i-1])a[i]=a[i-1];return a};
const U32=(...v)=>{const o=new Uint8Array(v.length*4),dv=new DataView(o.buffer);v.forEach((x,i)=>dv.setUint32(i*4,x>>>0));return o};
const B4=s=>Uint8Array.from([...s].map(c=>c.charCodeAt(0)));
function box(type,...p){const len=p.reduce((a,x)=>a+x.length,0),o=new Uint8Array(8+len);new DataView(o.buffer).setUint32(0,8+len);o.set(B4(type),4);let q=8;for(const x of p){o.set(x,q);q+=x.length}return o}
const fbox=(type,ver,flags,...p)=>box(type,U32((ver<<24)|flags),...p);
const MATRIX=U32(0x10000,0,0,0,0x10000,0,0,0,0x40000000);
/* campioni [a,b) → nuovo file MP4 autonomo (indice davanti ai dati, senza ricodifica) */
export function mp4Cut(m,a,b,name){
  const au=m.au,N=b-a;
  const slices=[];let dataLen=0;
  for(let i=a;i<b;){let j=i,len=m.sizes[i];while(j+1<b&&m.offs[j+1]===m.offs[j]+m.sizes[j]){j++;len+=m.sizes[j]}slices.push(m.file.slice(m.offs[i],m.offs[i]+len));dataLen+=len;i=j+1}
  const runs=[];for(let i=a;i<b;i++){const d=m.dts[i+1]-m.dts[i];const l=runs[runs.length-1];if(l&&l[1]===d)l[0]++;else runs.push([1,d])}
  const dur=Math.min(0xFFFFFFFF,m.dts[b]-m.dts[a]);
  const szb=new Uint8Array(N*4),sdv=new DataView(szb.buffer);for(let i=0;i<N;i++)sdv.setUint32(i*4,m.sizes[a+i]);
  const stts=fbox('stts',0,0,U32(runs.length,...runs.flat())),stsc=fbox('stsc',0,0,U32(1,1,N,1)),stsz=fbox('stsz',0,0,U32(0,N),szb);
  const ftyp=m.ftyp||box('ftyp',B4('M4A '),U32(0),B4('M4A '),B4('mp42'),B4('isom'));
  const moovFor=off=>{
    const stbl=box('stbl',au.stsd,stts,stsc,stsz,fbox('stco',0,0,U32(1,off)));
    const dinf=box('dinf',fbox('dref',0,0,U32(1),fbox('url ',0,1)));
    const minf=box('minf',fbox('smhd',0,0,U32(0)),dinf,stbl);
    const hdlr=fbox('hdlr',0,0,U32(0),B4('soun'),U32(0,0,0),B4('Sound\0'));
    const mdhd=fbox('mdhd',0,0,U32(0,0,au.ts,dur),Uint8Array.from([0x55,0xC4,0,0]));
    const tkhd=fbox('tkhd',0,3,U32(0,0,1,0,dur),U32(0,0),Uint8Array.from([0,0,0,0,1,0,0,0]),MATRIX,U32(0,0));
    const mvhd=fbox('mvhd',0,0,U32(0,0,au.ts,dur),U32(0x10000),Uint8Array.from([1,0,0,0]),U32(0,0),MATRIX,U32(0,0,0,0,0,0),U32(2));
    return box('moov',mvhd,box('trak',tkhd,box('mdia',mdhd,hdlr,minf)));
  };
  const moov0=moovFor(0),moov=moovFor(ftyp.length+moov0.length+8);
  if(dataLen+8>0xFFFFFFFF)throw new Error('partizione troppo grande');
  const blob=new File([ftyp,moov,U32(8+dataLen),B4('mdat'),...slices],name||'parte.m4b',{type:'audio/mp4'});
  return {blob,dur:dur/au.ts,size:blob.size,dataLen,N};
}

/* ---------- tag e capitoli dai nomi dei file ---------- */
const cleanName=n=>String(n||'').replace(/\.[a-z0-9]+$/i,'').replace(/[_]+/g,' ').replace(/^\s*(?:cap(?:itolo)?\.?|chapter|track|traccia|parte|part)?\s*\d{1,4}\s*[-–.)_:]*\s*/i,'').replace(/\s+/g,' ').trim();
const commonPrefix=a=>{if(!a.length)return'';let p=a[0];for(const s of a)while(!s.startsWith(p))p=p.slice(0,-1);return p.replace(/[\s\-–_.,:;(\[]*(?:cap(?:itolo)?\.?|chapter|track|traccia|parte|part|disc[o]?|cd)?\s*\d*$/i,'').replace(/[\s\-–_.,:;]+$/,'').trim()};

/* ---------- analisi dei file scelti ---------- */
async function analyzeOne(f){
  const ext=extOf(f.name),it={file:f,name:f.name,ext,mime:mimeOf(ext),size:f.size,kind:'other',dur:0,title:'',tags:{},chapters:null,mp4:null,path:f.webkitRelativePath||f.name,track:0,disc:0};
  if(ext==='mp3'){it.kind='mp3';try{it.tags=await id3(f)}catch(e){}}
  else if(ext==='m4a'||ext==='m4b'||ext==='mp4'){
    try{const m=await mp4Open(f);it.mp4=m;it.dur=m.duration;it.tags=m.tags;it.chapters=m.chapters;it.kind=m.splittable?'mp4':'other'}catch(e){console.warn('MP4 «'+f.name+'»: '+e.message)}
  }else if(ext==='wav'){try{it.wav=await wavInfo(f);it.dur=it.wav.dur;it.kind=it.wav.pcm?'wav':'other'}catch(e){}}
  if(!(it.dur>0))it.dur=await probeDuration(f);
  it.title=cleanName(f.name)||f.name.replace(/\.[a-z0-9]+$/i,'').replace(/_/g,' ');it.track=it.tags.track||0;it.disc=it.tags.disc||0;   /* «Capitolo 3.mp3» → titolo = nome, non vuoto */
  return it;
}
export async function analyze(files,onProgress){
  files=[...files].filter(f=>isAudioName(f.name)).sort((a,b)=>natCmp(a.webkitRelativePath||a.name,b.webkitRelativePath||b.name));   /* ordine naturale: 2 prima di 10, CD1 prima di CD2 */
  const items=[],issues=[];
  for(let i=0;i<files.length;i++){
    onProgress&&onProgress(i/files.length,files[i].name);
    try{items.push(await analyzeOne(files[i]))}catch(e){issues.push({name:files[i].name,msg:(e&&e.message)||String(e)})}
  }
  const hasTags=tagOrderOk(items);
  if(hasTags)items.sort(tagCmp);                      /* se tutti i file hanno numero di traccia (e disco) si fidano quelli */
  if(items.length>1){   /* titoli dei capitoli: i tag se sono tutti diversi, altrimenti i nomi dei file */
    const tt=items.map(i=>i.tags.title||'');
    if(tt.every(Boolean)&&new Set(tt).size===tt.length)items.forEach((i,k)=>i.title=tt[k]);
  }
  const first=items[0]||{tags:{}},base=n=>n.replace(/\.[a-z0-9]+$/i,'').replace(/_/g,' ').trim();
  let title=first.tags.album||'';
  const root=(first.path||'').includes('/')?first.path.split('/')[0]:'';
  if(!title&&root&&items.every(i=>(i.path||'').split('/')[0]===root))title=root;   /* cartella scelta → titolo */
  if(!title&&items.length>1)title=commonPrefix(items.map(i=>base(i.name)));
  if(!title&&items.length)title=items.length===1?(first.tags.title||base(first.name)):'';
  title=(title||'Audiolibro').trim();
  const cover=(items.find(i=>i.tags.cover)||{tags:{}}).tags.cover||null;
  return {items,issues,title,author:first.tags.artist||'',cover,hasTags,mode:hasTags?'tag':'name',
    size:items.reduce((a,i)=>a+i.size,0),dur:items.reduce((a,i)=>a+i.dur,0)};
}

/* ---------- ordine di lettura ---------- */
const tagOrderOk=items=>items.length>1&&items.every(i=>i.track>0)&&new Set(items.map(i=>(i.disc||0)+':'+i.track)).size===items.length;
const tagCmp=(x,y)=>((x.disc||0)-(y.disc||0))||(x.track-y.track)||natCmp(x.path,y.path);
export function sortItems(items,mode){return [...items].sort(mode==='tag'?tagCmp:(x,y)=>natCmp(x.path,y.path))}

/* ---------- piano delle partizioni ---------- */
/* capitoli consecutivi (dimensioni in byte) → numero di partizione di ciascuno. Sotto soglia: una sola. */
export function planGroups(sizes,th=LIMITS.threshold,max=LIMITS.max){
  if(sizes.reduce((a,b)=>a+b,0)<=th)return sizes.map(()=>1);
  const out=[];let g=1,cur=0;
  sizes.forEach(s=>{if(cur>0&&cur+s>max){g++;cur=0}out.push(g);cur+=s;if(cur>=th){g++;cur=0}});
  return out;
}
/* come sopra, ma per un unico file con capitoli: restituisce le partizioni come intervalli di capitoli
   ({i0,i1}) oppure come tagli di un capitolo troppo grande ({i0,i1:i0,piece,pieces}) */
export function planSplit(sizes,th=LIMITS.threshold,max=LIMITS.max){
  if(sizes.reduce((a,b)=>a+b,0)<=th)return [{i0:0,i1:sizes.length-1}];
  const segs=[];let i0=-1,cur=0;
  const flush=i1=>{if(i0>=0&&i1>=i0)segs.push({i0,i1});i0=-1;cur=0};
  for(let i=0;i<sizes.length;i++){
    const s=sizes[i];
    if(s>max){flush(i-1);const k=Math.ceil(s/(max*.98));for(let j=0;j<k;j++)segs.push({i0:i,i1:i,piece:j,pieces:k});continue}
    if(i0>=0&&cur+s>max)flush(i-1);
    if(i0<0)i0=i;cur+=s;
    if(cur>=th)flush(i);
  }
  flush(sizes.length-1);return segs;
}
/* Restituisce {parts, groups, summary}. Ogni parte: {est, ext, mime, build():Promise<{data:Blob,dur,chapters:[{t,s,e}]}>} */
export function makePlan(items,opt={}){
  const th=opt.th??LIMITS.threshold,max=opt.max??LIMITS.max,noSplit=!!opt.noSplit,parts=[],notes=[];
  const whole=(it,chs)=>({est:it.size,ext:it.ext,mime:it.mime,build:async()=>({data:it.file,dur:it.dur,chapters:chs||[{t:it.title,s:0,e:it.dur}]})});
  const single=items.length===1;let ownGroups=false;
  for(const it of items){
    const big=it.size>max;
    if(it.kind==='mp4'&&it.mp4&&!noSplit&&(big||(single&&it.chapters&&it.chapters.length>1&&it.size>th))){
      const m=it.mp4,hasCh=single&&m.chapters&&m.chapters.length>1;
      let cs,sizes;
      if(hasCh){cs=chapterSamples(m);sizes=m.chapters.map((c,i)=>{let s=0;for(let k=cs[i];k<cs[i+1];k++)s+=m.sizes[k];return s})}
      else{cs=[0,m.n];sizes=[m.sizes.reduce((a,b)=>a+b,0)]}
      const segs=hasCh?planSplit(sizes,th,max):planSplit(sizes,0,max);   /* senza capitoli: si taglia solo oltre il massimo */
      ownGroups=true;
      for(const sg of segs){
        let a=cs[sg.i0],b=cs[sg.i1+1],est=0;
        for(let k=a;k<b;k++)est+=m.sizes[k];
        if(sg.pieces){   /* pezzo di un capitolo troppo grande: si taglia ogni (dimensione/pezzi) byte, sempre tra due campioni */
          const per=est/sg.pieces,a0=a,b0=b;
          const bound=j=>{if(j<=0)return a0;if(j>=sg.pieces)return b0;let t=0,k=a0;while(k<b0&&t<per*j)t+=m.sizes[k++];return k};
          a=bound(sg.piece);b=bound(sg.piece+1);est=per;
        }
        const title=hasCh?m.chapters[sg.i0].t:it.title;
        parts.push({est,ext:it.ext,mime:'audio/mp4',build:async()=>{
          const cut=mp4Cut(m,a,b,'p.'+it.ext);
          const chapters=[];
          if(hasCh&&!sg.pieces){for(let c=sg.i0;c<=sg.i1;c++){const ca=Math.max(a,cs[c]),cb=Math.min(b,cs[c+1]);chapters.push({t:m.chapters[c].t||('Capitolo '+(c+1)),s:(m.dts[ca]-m.dts[a])/m.ts,e:(m.dts[cb]-m.dts[a])/m.ts})}}
          else chapters.push({t:sg.pieces?title+' ('+(sg.piece+1)+'/'+sg.pieces+')':title,s:0,e:cut.dur});
          const chk=await mp4Open(cut.blob);   /* controllo: il file prodotto deve rileggersi e avere gli stessi campioni */
          if(chk.n!==cut.N||Math.abs(chk.duration-cut.dur)>.5)throw new Error('divisione del file M4B non riuscita');
          return {data:cut.blob,dur:cut.dur,chapters};
        }});
      }
      continue;
    }
    if(it.kind==='mp3'&&big&&!noSplit){
      const k=Math.ceil(it.size/(max*.98));let pc=null;
      for(let j=0;j<k;j++)parts.push({est:it.size/k,ext:'mp3',mime:'audio/mpeg',build:async()=>{
        pc=pc||await mp3Pieces(it,k);
        const from=j===0?pc.sc.offs[0]:pc.cuts[j],head=j===0&&pc.sc.tagEnd>0?[it.file.slice(0,pc.sc.tagEnd)]:[];   /* la prima parte tiene i tag ID3 */
        const data=new Blob([...head,it.file.slice(from,pc.cuts[j+1])],{type:'audio/mpeg'}),dur=(pc.frames[j+1]-pc.frames[j])*pc.sc.sec;
        return {data,dur,chapters:[{t:it.title+' ('+(j+1)+'/'+k+')',s:0,e:dur}]};
      }});
      continue;
    }
    if(it.kind==='wav'&&big&&!noSplit){
      const w=it.wav,k=Math.ceil(it.size/(max*.98)),per=Math.floor(w.size/k/w.align)*w.align;
      for(let j=0;j<k;j++)parts.push({est:it.size/k,ext:'wav',mime:'audio/wav',build:async()=>{
        const a=j*per,b=j===k-1?w.size:(j+1)*per,len=b-a;
        const data=new Blob([wavHeader(w,len),it.file.slice(w.off+a,w.off+b)],{type:'audio/wav'}),dur=len/w.byteRate;
        return {data,dur,chapters:[{t:it.title+' ('+(j+1)+'/'+k+')',s:0,e:dur}]};
      }});
      continue;
    }
    if(big)notes.push('«'+it.name+'» ('+Math.round(it.size/MB)+' MB) è in un formato che non si può dividere: si carica intero.');
    /* file singolo con capitoli ma sotto soglia, oppure file intero */
    parts.push(single&&it.chapters&&it.chapters.length>1&&it.mp4?whole(it,it.chapters.map((c,i,a)=>({t:c.t||('Capitolo '+(i+1)),s:c.start,e:i+1<a.length?a[i+1].start:it.dur}))):whole(it));
  }
  const groups=ownGroups?parts.map((_,i)=>i+1):planGroups(parts.map(p=>p.est),th,max);
  const total=parts.reduce((a,p)=>a+p.est,0);
  return {parts,groups,notes,total,summary:{files:items.length,parts:parts.length,groups:Math.max(0,...groups),split:parts.length>items.length||ownGroups&&parts.length>1,
    overLimit:items.some(i=>i.size>1.9e9&&!(i.kind==='mp3'||i.kind==='wav'||i.kind==='mp4'))}};
}
window.SBAUDIO={LIMITS,analyze,sortItems,makePlan,planGroups,planSplit,probeDuration,extOf,isAudioName,mimeOf,mp4Open,mp4Cut};
window.dispatchEvent(new Event('sbaudio-load'));
