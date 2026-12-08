import {integratedMonoLufs} from './monoLoudness';
import type {AudioArtifact,AudioEditOperations,DictionaryEntry,DialogueTurn,ExportOptions,HistoryItem,JobChunk,RealVoiceId,SpeechControlsConfig,StudioProject,SynthesisJob,VoiceTemplate} from '../types/studio';
import {DEFAULT_DICTIONARY_ENTRIES,DEFAULT_SPEECH_CONTROLS,REAL_PREBUILT_VOICES,SPEAKING_STYLES,VOICE_PERSONAS} from '../data/catalog';
import {applyPronunciationDictionary,normalizePersianText,splitTextIntoChunks} from '../utils/persianText';
import {weatherSpeechText} from '../utils/weatherSpeech';
import {convertRate,editPcm,fitLength,flac,joinPcm,maxSamples,peaks,rate,wav} from './localAudio';

export const LOCAL = import.meta.env.VITE_AVA_FULL_LOCAL==='1';
export const MODEL='metstat-tiny-ava-v2';
const root='/online/ava-studio-v20261208/voice-engine/worker.js';
const voiceKey=(id:RealVoiceId)=>id==='Mana'?'mana':id==='Parisa'?'parisa':null;
const model={id:MODEL,displayName:'Tiny-Ava v2 · فارسی روی دستگاه',family:'tts',availableInEnv:true,verifiedByListApi:false,supportsAudioOutput:true,supportsMultiSpeaker:true,supportsVoiceDesign:false,supportsStreamingPcm:false,qualityTierFa:'دو گویندهٔ فارسی',latencyEstimateFa:'وابسته به دستگاه',relativeCostEstimateFa:'بدون هزینهٔ درخواست',notesFa:'متن به بیرون ارسال نمی‌شود. لحن توصیفی و شبیه‌سازی صدا در این موتور فعال نیست.'};
const now=()=>new Date().toISOString(), uid=()=>crypto.randomUUID();
const statePrefix='metstat-ava-local-v2.';
function read<T>(key:string,def:T):T{try{return JSON.parse(localStorage.getItem(statePrefix+key)??'null')??def;}catch{return def;}}
function save<T>(key:string,value:T){try{localStorage.setItem(statePrefix+key,JSON.stringify(value));}catch{throw Error('فضای ذخیرهٔ این مرورگر کافی نیست.');}return value;}
function setRow<T extends {id:string}>(key:string,value:T){return save(key,[value,...read<T[]>(key,[]).filter(v=>v.id!==value.id)].slice(0,60));}
const lookup=(id:string)=>decodeURIComponent(id);
const dictionary=()=>read<DictionaryEntry[]>('dictionary',DEFAULT_DICTIONARY_ENTRIES);
const clean=(s:string)=>normalizePersianText(s,{normalizeArabicChars:true,normalizeWhitespace:true,fixPunctuationSpacing:true,normalizeZwnj:true});
let db:Promise<IDBDatabase>|undefined;
function openDb(){return db ||= new Promise((resolve,reject)=>{
 const r=indexedDB.open('metstat-ava-local-v2',1);
 r.onupgradeneeded=()=>r.result.createObjectStore('audio',{keyPath:'meta.id'});
 r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);
});}
type Clip={meta:AudioArtifact; samples:Float32Array;};
async function access<T>(action:(o:IDBObjectStore)=>IDBRequest<T>,mode:IDBTransactionMode='readonly'):Promise<T>{
 const d=await openDb();
 return new Promise<T>((resolve,reject)=>{
  const t=d.transaction('audio',mode),rq=action(t.objectStore('audio'));
  t.oncomplete=()=>resolve(rq.result);t.onerror=()=>reject(t.error);t.onabort=()=>reject(t.error);
 });
}
async function clip(id:string){const data=await access<Clip|undefined>(s=>s.get(id));if(!data)throw Error('این فایل صوتی در مرورگر پیدا نشد.');return data;}
const urls=new Map<string,string>();
export async function audioBlobUrl(id:string){
 const old=urls.get(id);if(old)return old;
 const value=URL.createObjectURL(wav((await clip(id)).samples));urls.set(id,value);
 if(urls.size>14){const first=urls.keys().next().value!;URL.revokeObjectURL(urls.get(first)!);urls.delete(first);}
 return value;
}
function logHistory(meta:AudioArtifact){setRow<HistoryItem>('history',{id:meta.id,audioId:meta.id,projectTitle:meta.title,modelUsed:MODEL,voiceId:meta.voiceId,personaNameFa:meta.personaNameFa,styleNameFa:meta.styleNameFa,durationSec:meta.durationSec,charCount:meta.textPreview.length,textSnippet:meta.textPreview,estimatedCostUsd:0,createdAt:meta.createdAt});}
async function storeClip(pcm:Float32Array,title:string,voice:RealVoiceId,text='',p?:{
 styleId?:string; markers?:AudioArtifact['segmentMarkers']; parentId?:string; edited?:boolean; history?:boolean; measuredLufs?:number; imported?:boolean;
}){
 if(pcm.length<rate*.08||pcm.length>maxSamples||!voiceKey(voice))throw Error('خروجی واقعی صدا معتبر نیست.');
 const meta:AudioArtifact={id:uid(),parentId:p?.parentId,title:title.trim().slice(0,140)||'آوا استودیو',modelUsed:p?.imported?'imported-audio':MODEL,
 voiceId:voice,personaNameFa:p?.imported?'فایل صوتی واردشده':(REAL_PREBUILT_VOICES.find(x=>x.id===voice)?.labelFa??voice),
 styleNameFa:SPEAKING_STYLES.find(x=>x.id===p?.styleId)?.nameFa??'ساخت محلی',durationSec:pcm.length/rate,sampleRate:rate,channels:1,sizeBytes:pcm.length*2+44,createdAt:now(),textPreview:text.slice(0,160),waveformPeaks:peaks(pcm),segmentMarkers:p?.markers,isEdited:p?.edited,localIntegratedLufs:p?.measuredLufs};
 const previous=read<AudioArtifact[]>('audio-list',[]);
 if(previous.length>=50 || previous.reduce((a,b)=>a+b.sizeBytes,0)+meta.sizeBytes>100*1024*1024)throw Error('کتابخانهٔ محلی به سقف ذخیره رسیده است؛ یک فایل قدیمی را پاک کنید.');
 await access(s=>s.put({meta,samples:pcm}),'readwrite');
 setRow('audio-list',meta);if(p?.history!==false&&!p?.imported)logHistory(meta);return meta;
}
export async function importLocalAudio(file:File){
 const decoder=await import('./localAudioImport');
 const samples=await decoder.decodeLocalAudio(file);
 return storeClip(samples,file.name.replace(/\.[^.]+$/,''),'Parisa','',{imported:true,measuredLufs:integratedMonoLufs(samples,rate)??undefined});
}
let worker:Worker|null=null,seq=0,tail=Promise.resolve();
function speak(s:string,voice:RealVoiceId,speed:number,signal?:AbortSignal):Promise<Float32Array>{
 const id=voiceKey(voice);
 if(!id)return Promise.reject(Error('فقط گویندگان فارسیِ فعال این موتور قابل استفاده‌اند.'));
 const call=()=>new Promise<Float32Array>((resolve,reject)=>{
  if(signal?.aborted){reject(new DOMException('Cancelled','AbortError'));return;}
  if(!window.isSecureContext||!window.Worker||!window.WebAssembly||!crypto.subtle){reject(Error('موتور محلی به مرورگر به‌روز و HTTPS نیاز دارد.'));return;}
  const text=weatherSpeechText(clean(s.replace(/<breath>|<break>|\|yeah\|/gi,'،')));
  if(!text||text.length>1800||/[\p{N}a-z]/iu.test(text)){reject(Error('متن این قطعه باید فارسی باشد و اعداد یا واژه‌های لاتینِ باقی‌مانده به حروف نوشته شوند.'));return;}
  const job=++seq;let done=false,timeout=0;
  const teardown=(bad:boolean)=>{if(done)return false;done=true;clearTimeout(timeout);signal?.removeEventListener('abort',cancel);if(worker){worker.onmessage=null;worker.onerror=null;if(bad){worker.terminate();worker=null;}}return true;};
  const error=(cause:unknown)=>{if(teardown(true))reject(cause);};
  const cancel=()=>error(new DOMException('Cancelled','AbortError'));
  try{
   worker??=new Worker(root,{name:'metstat-local-ava-v2'});
   const w=worker;w.onerror=()=>error(Error('بارگیری موتور روی دستگاه انجام نشد.'));
   w.onmessage=(event)=>{const m=event.data;if(m.id!==job)return;
    if(m.type==='error'){error(Error('ساخت صدا در موتور محلی انجام نشد.'));return;}
    if(m.type==='done'){if(m.sampleRate!==rate||!(m.audio instanceof Float32Array)||m.audio.length>maxSamples||!m.audio.every(Number.isFinite)){error(Error('خروجی موتور نامعتبر است.'));return;}
     if(teardown(false))resolve(m.audio);}
   };
   timeout=window.setTimeout(()=>error(Error('زمان بارگیری موتور بیشتر از حد شد.')),180000);
   signal?.addEventListener('abort',cancel,{once:true});
   w.postMessage({type:'speak',id:job,text,voice:id,speed:Math.min(1.3,Math.max(.75,speed||1))});
  }catch(e){error(e);}
 });
 const out=tail.then(call);tail=out.then(()=>undefined,()=>undefined);return out;
}
export function suggestDiacritics(text:string,entries:DictionaryEntry[]){
 const rules=entries.filter(x=>x.enabled&&x.original&&/^[\p{Script=Arabic}\s\u200C]+$/u.test(x.original)).sort((a,b)=>b.priority-a.priority);
 const items=[];let index=0;
 for(const x of rules){
  const key=x.original.trim().replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
  if(!key||!x.spokenForm.trim()||x.spokenForm===x.original)continue;
  const re=new RegExp('(?<![\\p{L}\\p{M}\\u200C])'+key+'(?![\\p{L}\\p{M}\\u200C])','gu');
  for(const m of text.matchAll(re))items.push({id:'local-word-'+(++index),index:m.index,original:m[0],suggested:x.spokenForm,reasonFa:'از واژه‌نامهٔ همین مرورگر',confidence:'high',changed:true,status:'pending',finalText:x.spokenForm});
 }
 let end=0; const filtered=items.sort((a,b)=>a.index-b.index||b.original.length-a.original.length).filter(x=>{if(x.index<end)return false;end=x.index+x.original.length;return true;});
 let out=text;for(const x of [...filtered].reverse())out=out.slice(0,x.index)+x.suggested+out.slice(x.index+x.original.length);
 return {diacritizedText:out,items:filtered,modelUsed:'واژه‌نامهٔ محلی'};
}
function paragraphChunks(text:string,max=1480){
 const parsed:{text:string;paragraph:boolean}[]=[];
 for(const paragraph of text.split(/\n\s*\n/)){
  const parts=paragraph.trim().split(/(?<=[.؟!؛])\s+|\n/).flatMap(x=>splitTextIntoChunks(x,max));
  for(let i=0;i<parts.length;i++)if(parts[i].trim())parsed.push({text:parts[i],paragraph:i===parts.length-1});
 }return parsed;
}
const gap=(c:SpeechControlsConfig,p:boolean)=>Math.min(3000,Math.max(0,(p?c.paragraphPauseMs:c.sentencePauseMs)||0));
function roughMarkers(texts:string[],parts:Float32Array[],gaps:number[],factor=1){
 let l=0;return parts.map((p,i)=>{const m={label:texts[i],startSec:l*factor,endSec:(l+p.length/rate)*factor};l+=p.length/rate+(gaps[i]||0)/1000;return m;});
}
async function generate(input:{title:string;text:string;controls:SpeechControlsConfig;applyDictionary?:boolean},signal?:AbortSignal){
 const {title,text,controls:c}=input;
 if(c.modelId!==MODEL||!voiceKey(c.voiceId))throw Error('موتور عمومی فقط از دو گویندهٔ محلی پشتیبانی می‌کند.');
 if(!text.trim()||text.length>10000)throw Error('حداکثر متن برای یک کار ۱۰٬۰۰۰ نویسه است.');
 const processed=input.applyDictionary===false?{speechReadyText:text,appliedRules:[]}:applyPronunciationDictionary(text,dictionary());
 const seq=paragraphChunks(processed.speechReadyText);
 if(seq.length>36)throw Error('این متن قطعات زیادی دارد؛ آن را در چند پروژه تقسیم کنید.');
 const wave:Float32Array[]=[];
 for(const part of seq)wave.push(await speak(part.text,c.voiceId,c.speedMultiplier,signal));
 const gaps=seq.map(p=>gap(c,p.paragraph));let pcm:Float32Array=joinPcm(wave,gaps);
 pcm=editPcm(pcm,{volumeDb:c.outputGainDb,peakLimitDb:-.5,normalizeLufs:c.normalizeLoudness?c.targetLufs:null});
 return {artifact:await storeClip(pcm,title,c.voiceId,text,{styleId:c.styleId,markers:roughMarkers(seq.map(p=>p.text),wave,gaps)}),...processed};
}
const liveJobs=new Map<string,{abort:AbortController,texts:string[],controls:SpeechControlsConfig,pieces:Map<number,Float32Array>}>();
const jobs=()=>read<SynthesisJob[]>('jobs',[]);
function putJob(j:SynthesisJob){j.updatedAt=now();setRow('jobs',structuredClone(j));return j;}
async function runJob(job:SynthesisJob,work:{abort:AbortController;texts:string[],controls:SpeechControlsConfig,pieces:Map<number,Float32Array>}){
 let j=job;j.status='running';putJob(j);
 try{
  for(let i=0;i<j.chunks.length;i++){
   if(work.pieces.has(i))continue;
   const c=j.chunks[i];c.status='processing';c.attempts++;putJob(j);
   const audio=await speak(work.texts[i],j.voiceId,work.controls.speedMultiplier,work.abort.signal);
   work.pieces.set(i,audio);c.status='completed';c.durationSec=audio.length/rate;j.completedChunks=work.pieces.size;putJob(j);
  }
  const wave=[...j.chunks.map((_,i)=>work.pieces.get(i)!)],gaps=wave.map(()=>j.pauseBetweenChunksMs);
  let pcm:Float32Array=joinPcm(wave,gaps),factor=1;
  if(j.targetDurationSec&&j.autoTimeStretch){const old=pcm.length;try{pcm=fitLength(pcm,Math.round(j.targetDurationSec*rate));factor=pcm.length/old;}
   catch{j.feasibilityWarningFa='مدت هدف خارج از بازهٔ امن بود؛ خروجی با مدت واقعی نگه داشته شد.';}}
  const a=await storeClip(editPcm(pcm,{volumeDb:work.controls.outputGainDb,peakLimitDb:-.5,normalizeLufs:work.controls.normalizeLoudness?work.controls.targetLufs:null}),j.title,j.voiceId,work.texts.join(' '),{markers:roughMarkers(work.texts,wave,gaps,factor),styleId:work.controls.styleId});
  j.status='completed';j.finalAudioId=a.id;j.finalDurationSec=a.durationSec;j.appliedSpeedFactor=1/factor;putJob(j);liveJobs.delete(j.id);
 }catch(err){j.status=work.abort.signal.aborted?'cancelled':'failed';const c=j.chunks.find(x=>x.status==='processing');if(c)c.status=work.abort.signal.aborted?'cancelled':'failed';j.errorFa=work.abort.signal.aborted?'کار متوقف شد.':(err instanceof Error?err.message:'ساخت ناموفق بود.');putJob(j);}
}
type DocumentResult={filename:string;format:string;text:string;warningsFa:string[];pageCount?:number;isLikelyScannedPdf?:boolean;srtCues?:{index:number;start:string;end:string;text:string}[]};
export async function localDocumentFile(file:File):Promise<DocumentResult>{
 const filename=file.name, format=filename.split('.').pop()?.toLowerCase()??'';
 const binary=['docx','pdf'].includes(format);
 if(!['txt','md','srt','docx','pdf'].includes(format))throw Error('فرمت فایل باید TXT، MD، SRT، DOCX یا PDF باشد.');
 if(!file.size || file.size>(binary?12*1024*1024:160000))throw Error(binary?'حجم فایل باید بین صفر و ۱۲ مگابایت باشد.':'فایل متنی باید غیرخالی و حداکثر ۱۶۰ کیلوبایت باشد.');
 if(format==='pdf')return {filename,format,...await (await import('./localPdf')).readLocalPdf(await file.arrayBuffer())};
 if(format==='docx'){
   const data=await file.arrayBuffer();
   return await new Promise<DocumentResult>((resolve,reject)=>{
     const w=new Worker(new URL('./localDocument.worker.ts',import.meta.url),{type:'module',name:'ava-document-reader'});
     const finish=()=>{clearTimeout(timeout);w.terminate();};
     const timeout=window.setTimeout(()=>{finish();reject(Error('خواندن فایل بیش از حد طول کشید؛ سند کوچک‌تری را وارد کنید.'));},35000);
     w.onerror=()=>{finish();reject(Error('خواندن فایل در مرورگر انجام نشد.'));};
     w.onmessage=e=>{finish();const r=e.data;if(r.error)reject(Error(r.error));else resolve({filename,format,...r});};
     w.postMessage({format,data},[data]);
   });
 }
 const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()).replace(/^\uFEFF/,'').replace(/\r/g,'');
 if(!text.trim()||text.includes('\0'))throw Error('فایل متنی معتبر نیست.');
 if(!/\.srt$/i.test(file.name))return {filename:file.name,format,text,warningsFa:[]};
 const cues=[...text.matchAll(/^\s*(\d+)\n(\d\d:\d\d:\d\d,\d{3})\s*-->\s*(\d\d:\d\d:\d\d,\d{3})[^\n]*\n([\s\S]*?)(?=\n[ \t]*\n|(?![\s\S]))/gm)].map(m=>({index:Number(m[1]),start:m[2],end:m[3],text:m[4].trim()}));
 if(!cues.length)throw Error('زمان‌بندی معتبر SRT پیدا نشد.');
 return {filename:file.name,format:'srt',text:cues.map(c=>c.text).join('\n'),srtCues:cues,warningsFa:[]};
}
export async function localDownload(id:string,o:ExportOptions){
 const samples=convertRate((await clip(id)).samples,o.sampleRate);
 const blob=o.format==='flac'?flac(samples,o.sampleRate,o.channels):o.format==='wav'?wav(samples,o.sampleRate,o.channels):await (await import('./localCompressedAudio')).compressedAudio(samples,o);
 const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=(o.filename||'ava-studio').replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_')+'.'+o.format;
 document.body.append(a);a.click();a.remove();window.setTimeout(()=>URL.revokeObjectURL(url),60000);
}
export async function localRequest(url:string,init?:RequestInit):Promise<unknown>{
 const path=url.split('?')[0],method=init?.method??'GET',b=typeof init?.body==='string'?JSON.parse(init.body):{};
 if(path==='/api/health')return {ok:true,apiKeyConfigured:false,ffmpegAvailable:false,timestamp:now()};
 if(path==='/api/models')return {apiConfigured:false,discoverySource:'verified-fallback',discoveredAt:now(),models:[model],realVoices:REAL_PREBUILT_VOICES,customVoiceCloningSupported:false,customVoiceNoteFa:'دو صدای واقعی روی دستگاه. طراحی صدای تازه با توصیف، نیازمند موتور سازگار است.'};
 if(path==='/api/linguistic/diacritize')return suggestDiacritics(String(b.text??''),dictionary());
 if(path==='/api/linguistic/pause-suggestions')return {modelUsed:'نشانه‌گذاری محلی',suggestions:[...String(b.text??'').matchAll(/[^،؛؟.!\n]{45,150}(?=،|؛|\n)/g)].slice(0,8).map((m,i)=>({id:'p'+i,targetPhrase:m[0],suggestedText:m[0]+'،',reasonFa:'مکث پیشنهادی بر پایهٔ نشانه‌گذاری؛ بصورت خودکار اعمال نمی‌شود.',applied:false}))};
 if(path==='/api/tts/generate')return generate(b);
 if(path==='/api/tts/preview-voice'){
  const text=String(b.sampleText??'در استان فارس باران تا پایان شب ادامه دارد.');
  const p=applyPronunciationDictionary(text,dictionary()).speechReadyText;const samples=await speak(p,b.voiceId,1);
  const audioUrl=URL.createObjectURL(wav(samples));window.setTimeout(()=>URL.revokeObjectURL(audioUrl),180000);
  return {audioUrl,voiceId:b.voiceId,durationSec:samples.length/rate,waveformPeaks:peaks(samples),cached:false};
 }
 if(path==='/api/tts/multi-speaker'){
  if(b.mode==='native')throw Error('این موتور دیالوگ را نوبت‌به‌نوبت می‌سازد، نه در یک درخواست بومی.');
  const turns=(b.turns as DialogueTurn[]).filter(x=>x.text.trim());if(turns.length<2||turns.length>16)throw Error('از ۲ تا ۱۶ نوبت معتبر وارد کنید.');
  const wave:Float32Array[]=[];for(const t of turns)wave.push(await speak(applyPronunciationDictionary(t.text,dictionary()).speechReadyText,t.voiceId,1));
  const gaps=turns.map(t=>t.pauseAfterMs);const joined=joinPcm(wave,gaps);const af=await storeClip(b.normalizeLoudness?editPcm(joined,{peakLimitDb:-1,normalizeLufs:-16}):joined,b.title,turns[0].voiceId,turns.map(x=>x.text).join(' '),{markers:roughMarkers(turns.map(x=>x.speakerLabel+': '+x.text),wave,gaps)});
  return {artifact:af,synthesisModeUsed:'segmented-stitch'};
 }
 if(path==='/api/jobs'&&method==='GET')return {jobs:jobs().map(j=>!liveJobs.has(j.id)&&['running','queued'].includes(j.status)?{...j,status:'partial',errorFa:'مرورگر هنگام پردازش بسته شده؛ برای شروع دوباره ادامه را بزنید.'}:j)};
 if(path==='/api/jobs'&&method==='POST'){
  const c=b.controls as SpeechControlsConfig;if(c.modelId!==MODEL||!voiceKey(c.voiceId))throw Error('گویندهٔ محلی را انتخاب کنید.');
  if(liveJobs.size>=3)throw Error('در هر لحظه حداکثر سه کار محلی قابل اجراست.');
  const text=applyPronunciationDictionary(String(b.text??''),dictionary()).speechReadyText;if(text.length>10000)throw Error('حداکثر متن برای یک کار ۱۰٬۰۰۰ نویسه است.');
  const max=Math.min(1400,Math.max(250,Number(b.maxCharsPerChunk)||950)), texts=paragraphChunks(text,max).map(p=>p.text);if(!texts.length||texts.length>36)throw Error('تعداد قطعات این کار معتبر نیست.');
  const j:SynthesisJob={id:uid(),title:String(b.title),status:'queued',totalChunks:texts.length,completedChunks:0,chunks:texts.map((text,index):JobChunk=>({index,text,status:'pending',attempts:0})),modelId:MODEL,voiceId:c.voiceId,stylePrompt:'',pauseBetweenChunksMs:gap(c,false),crossfadeMs:0,targetDurationSec:b.targetDurationSec,tolerancePercent:b.tolerancePercent,autoTimeStretch:b.autoTimeStretch,createdAt:now(),updatedAt:now()};
  const work={abort:new AbortController(),texts,controls:c,pieces:new Map<number,Float32Array>()};liveJobs.set(j.id,work);putJob(j);void runJob(j,work);return {job:structuredClone(j)};
 }
 const jr=path.match(/^\/api\/jobs\/([^/]+)(?:\/(cancel|resume))?$/);
 if(jr){
  const j=jobs().find(x=>x.id===lookup(jr[1]));if(!j)throw Error('کار پیدا نشد.');
  if(jr[2]==='cancel'){liveJobs.get(j.id)?.abort.abort();return {job:j};}
  if(jr[2]==='resume'){
   if(j.status==='completed')return {job:j};if(['running','queued'].includes(j.status)&&liveJobs.get(j.id)&&!liveJobs.get(j.id)?.abort.signal.aborted)return {job:j};
   const prev=liveJobs.get(j.id);const work={abort:new AbortController(),texts:j.chunks.map(c=>c.text),controls:prev?.controls??{...DEFAULT_SPEECH_CONTROLS,voiceId:j.voiceId},pieces:prev?.pieces??new Map<number,Float32Array>()};
   liveJobs.set(j.id,work);j.errorFa=undefined;void runJob(j,work);return {job:j};
  }
  return {job:j,artifact:j.finalAudioId?read<AudioArtifact[]>('audio-list',[]).find(a=>a.id===j.finalAudioId):undefined};
 }
 if(path==='/api/artifacts')return {artifacts:read<AudioArtifact[]>('audio-list',[])};
 const ap=path.match(/^\/api\/audio\/([^/]+)\/process$/);
 if(ap){const sound=await clip(lookup(ap[1]));const result=editPcm(sound.samples,b.operations as AudioEditOperations);
  return {artifact:await storeClip(result,sound.meta.title+' · ویرایش',sound.meta.voiceId,'',{parentId:sound.meta.id,edited:true,imported:sound.meta.modelUsed==='imported-audio',measuredLufs:integratedMonoLufs(result,rate)??undefined})};}
 if(path==='/api/audio/merge'){
  const cs=await Promise.all((b.audioIds as string[]).slice(0,12).map(clip));if(cs.length<2)throw Error('حداقل دو فایل صوتی لازم است.');
  return {artifact:await storeClip(joinPcm(cs.map(x=>x.samples),cs.map(()=>Number(b.pauseMs)||0)),b.title,cs[0].meta.voiceId,'',{edited:true,imported:cs.some(x=>x.meta.modelUsed==='imported-audio')})};
 }
 if(path==='/api/projects')return {projects:method==='POST'?setRow<StudioProject>('projects',b):read<StudioProject[]>('projects',[]),project:b};
 if(path.startsWith('/api/projects/')&&method==='DELETE')return {projects:save('projects',read<StudioProject[]>('projects',[]).filter(x=>x.id!==lookup(path.slice(14))))};
 if(path==='/api/templates')return {templates:method==='POST'?setRow<VoiceTemplate>('templates',b):read<VoiceTemplate[]>('templates',[])};
 if(path.startsWith('/api/templates/')&&method==='DELETE')return {templates:save('templates',read<VoiceTemplate[]>('templates',[]).filter(x=>x.id!==lookup(path.slice(15))))};
 if(path==='/api/dictionary')return {entries:method==='PUT'?save('dictionary',(b.entries as DictionaryEntry[]).slice(0,1000)):dictionary()};
 if(path==='/api/history')return {history:read<HistoryItem[]>('history',[])};
 throw Error('این قابلیت در این نسخه روی دستگاه پشتیبانی نمی‌شود.');
}
