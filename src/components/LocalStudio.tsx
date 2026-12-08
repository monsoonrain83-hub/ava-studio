import {useEffect, useRef, useState} from 'react';
import type {ChangeEvent} from 'react';
import {AudioLines, Download, FileUp, Headphones, Mic2, ShieldCheck, Square, TextCursorInput} from 'lucide-react';
import {SAMPLE_PERSIAN_SCRIPTS} from '../data/catalog';
import {normalizePersianText} from '../utils/persianText';
import {weatherSpeechText} from '../utils/weatherSpeech';

const MAX = 1800;
const WAVE_RATE = 24000;
const WAVE_LIMIT_SEC = 10 * 60;
const VOICES = [{id:'parisa',label:'پریسا',note:'گویندهٔ فارسی'}, {id:'mana',label:'مانا',note:'صدا بر پایهٔ گفتار استودیویی'}] as const;
type VoiceId = typeof VOICES[number]['id'];
type Work = {type?: string; id?:number; audio?:Float32Array; sampleRate?:number; progress?:number;text?:string};

function wav(samples: Float32Array) {
  if (!samples.length || samples.length > WAVE_LIMIT_SEC * WAVE_RATE) throw new Error('audio length');
  const size = samples.length * 2;
  const data = new DataView(new ArrayBuffer(44 + size));
  const str = (offset: number, v: string) => { for (let n=0;n<v.length;n++) data.setUint8(offset+n,v.charCodeAt(n)); };
  str(0,'RIFF');data.setUint32(4,36+size,true);str(8,'WAVE');str(12,'fmt ');
  data.setUint32(16,16,true);data.setUint16(20,1,true);data.setUint16(22,1,true);
  data.setUint32(24,WAVE_RATE,true);data.setUint32(28,WAVE_RATE*2,true);data.setUint16(32,2,true);data.setUint16(34,16,true);
  str(36,'data');data.setUint32(40,size,true);
  for(let n=0;n<samples.length;n++) {
    if(!Number.isFinite(samples[n])) throw new Error('invalid PCM');
    const v=Math.max(-1,Math.min(1,samples[n])); data.setInt16(44+n*2,Math.round(v*(v<0?32768:32767)),true);
  }
  return new Blob([data],{type:'audio/wav'});
}

const normalize = (value:string) => normalizePersianText(value,{normalizeArabicChars:true,normalizeWhitespace:true,fixPunctuationSpacing:true,normalizeZwnj:true});

export function LocalStudio(props:{openAdmin?:()=>void;cloudVoice:boolean}) {
  const [text,setText]=useState('');
  const [id,setVoice]=useState<VoiceId>('parisa');
  const [speed,setSpeed]=useState(1);
  const [busy,setBusy]=useState(false);
  const [progress,setProgress]=useState<number|null>(null);
  const [message,setMessage]=useState('متن دلخواهتان را وارد کنید.');
  const [result,setResult]=useState<{url:string;seconds:number;voice:VoiceId}|null>(null);
  const worker=useRef<Worker|null>(null);
  const clock=useRef<number|null>(null);
  const seq=useRef(0);
  const importEpoch=useRef(0);
  const objectUrl=useRef<string|null>(null);

  function clearClock(){ if(clock.current!==null){window.clearTimeout(clock.current);clock.current=null;} }
  function clearAudio(){ if(objectUrl.current){URL.revokeObjectURL(objectUrl.current);objectUrl.current=null;} setResult(null); }
  function stop(message:string){
    ++seq.current;clearClock();worker.current?.terminate();worker.current=null;
    setBusy(false);setProgress(null);setMessage(message);
  }
  useEffect(()=>()=>{seq.current++;importEpoch.current++;clearClock();worker.current?.terminate();if(objectUrl.current)URL.revokeObjectURL(objectUrl.current);},[]);

  async function importText(e:ChangeEvent<HTMLInputElement>){
    const f=e.currentTarget.files?.[0];e.currentTarget.value='';if(!f) return;
    const n=++importEpoch.current;
    try{
      if(!/\.txt$/i.test(f.name) || f.size>MAX*4)throw new Error();
      const value=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer());
      if(n!==importEpoch.current)return;
      if(!value.trim() || value.length>MAX || value.includes('\u0000'))throw new Error();
      setText(value);setMessage('متن روی دستگاه خوانده شد.');
    }catch(_){if(n===importEpoch.current)setMessage('فایل TXT باید معتبر و حداکثر ۱٬۸۰۰ نویسه باشد.');}
  }
  const speechText = weatherSpeechText(normalize(text));
  const unresolved = /[\p{N}a-z]/iu.test(speechText);
  function speak() {
    if(busy || !text.trim() || text.length>MAX)return;
    if(speechText.length>MAX || unresolved)return;
    if(!window.isSecureContext || !window.Worker || !window.WebAssembly || !window.crypto?.subtle){
      setMessage('مرورگر فعلی از این موتور پشتیبانی نمی‌کند. با مرورگر به‌روز و نشانی HTTPS امتحان کنید.');return;
    }
    clearAudio();setBusy(true);setProgress(null);setMessage('در حال آماده‌سازی فایل‌های موتور روی دستگاه…');
    const request=++seq.current;
    try{
      const root=new URL(import.meta.env.BASE_URL,window.location.href);
      worker.current ||= new Worker(new URL('voice-engine/worker.js',root),{name:'metstat-local-voice'});
      const w=worker.current;
      const fail=()=>{if(seq.current===request)stop('ساخت صدا انجام نشد. اتصال دانلود اولیه و حافظهٔ دستگاه را بررسی کنید و دوباره امتحان کنید.');};
      clock.current=window.setTimeout(fail,180000);
      w.onerror=fail;
      w.onmessage=(event:MessageEvent<Work>)=>{
        if(seq.current!==request)return;
        const m=event.data;
        if(m.type==='status'){
          if(m.text?.startsWith('Streaming')){setProgress(null);setMessage('در حال ساخت صدا روی دستگاه…');}
          else if(m.progress!==null && typeof m.progress==='number'){setProgress(m.progress);setMessage('آماده‌سازی فایل‌های موتور روی دستگاه…');}
          return;
        }
        if(m.id!==request)return;
        if(m.type==='error'){fail();return;}
        if(m.type!=='done')return;
        try {
          if(m.sampleRate!==WAVE_RATE || !(m.audio instanceof Float32Array))throw new Error();
          const blob=wav(m.audio);const url=URL.createObjectURL(blob);objectUrl.current=url;
          setResult({url,seconds:m.audio.length/WAVE_RATE,voice:id});
          clearClock();setBusy(false);setProgress(null);setMessage('فایل WAV آماده است.');
        }catch(_){fail();}
      };
      w.postMessage({type:'speak',id:request,text:speechText,voice:id,speed});
    }catch(_){stop('این مرورگر نتوانست موتور محلی را اجرا کند.');}
  }

  return <main className="ava-local" dir="rtl" lang="fa">
    <header className="ava-top">
      <div className="ava-brand" aria-label="آوا استودیو"><AudioLines aria-hidden="true" /><div><strong>آوا استودیو</strong><small>METSTAT · AVA STUDIO</small></div></div>
      <span className="ava-badge"><ShieldCheck size={17} aria-hidden="true" />پردازش روی دستگاه</span>
    </header>
    <section className="ava-intro">
      <span className="ava-overline">استودیوی صدا / تبدیل متن به گفتار</span>
      <h1>گزارش فارسی‌تان را به صدا تبدیل کنید</h1>
      <p>متن را بنویسید، گوینده را انتخاب کنید و صدای ساخته‌شده را به‌صورت WAV دریافت کنید. متن شما به هیچ سرویس گفتاری ارسال نمی‌شود.</p>
      {import.meta.env.VITE_AVA_STATIC!=='1' && props.openAdmin && <button className="ava-secondary" onClick={props.openAdmin}>استودیوی کامل مدیر{props.cloudVoice ? ' · موتور ابری فعال' : ''}</button>}
    </section>
    <div className="ava-grid">
      <section className="ava-card ava-copy">
        <h2><TextCursorInput size={20} aria-hidden="true" /> متن گزارش</h2>
        <label htmlFor="ava-narration">متن نریشن</label>
        <textarea id="ava-narration" value={text} maxLength={MAX} rows={9} placeholder="مثلاً: امروز در شمال فارس بارش پراکنده پیش‌بینی می‌شود."
          disabled={busy} onChange={e=>{importEpoch.current++;setText(e.currentTarget.value);}} />
        <p className="ava-count" aria-label="تعداد نویسه‌ها">{text.length.toLocaleString('fa-IR')} از {MAX.toLocaleString('fa-IR')} نویسه</p>
        {unresolved && <p className="ava-warning" role="status">اعداد یا واژه‌های لاتینِ باقی‌مانده را به حروف فارسی بنویسید تا در نریشن حذف نشوند.</p>}
        {speechText.length>MAX && <p className="ava-warning" role="status">متن پس از نوشتن اعداد به حروف، از ۱٬۸۰۰ نویسه بیشتر شده است.</p>}
        {speechText && speechText!==text.trim() && <details className="ava-pronunciation"><summary>متنی که برای ساخت صدا خوانده می‌شود</summary><p>{speechText}</p></details>}
        <div className="ava-utilities">
          <button className="ava-secondary" disabled={busy} onClick={()=>{importEpoch.current++;setText(SAMPLE_PERSIAN_SCRIPTS[0].text.slice(0,MAX));}}>بارگذاری نمونهٔ هواشناسی</button>
          <label className="ava-secondary ava-file"><FileUp size={16} aria-hidden="true" /> وارد کردن TXT
            <input type="file" accept=".txt,text/plain" aria-label="وارد کردن TXT" disabled={busy} onChange={importText}/></label>
        </div>
      </section>
      <section className="ava-card">
        <h2><Mic2 size={20} aria-hidden="true" /> گویندگان فارسی</h2>
        <p className="ava-hint">بدون حساب و بدون سهمیهٔ درخواست. دانلود اولیهٔ موتور حدود ۵۶ مگابایت است.</p>
        <fieldset className="ava-voices" disabled={busy}><legend className="ava-visually-hidden">انتخاب گوینده</legend>
          {VOICES.map(v=><label key={v.id} className={id===v.id?'ava-selected':''}><input type="radio" name="ava-voice" checked={id===v.id} onChange={()=>setVoice(v.id)}/><strong>{v.label}</strong><small>{v.note}</small></label>)}
        </fieldset>
        <label className="ava-speed">سرعت خواندن <output dir="ltr">{speed.toFixed(2)}×</output>
          <input type="range" min={0.75} max={1.3} step={0.05} value={speed} disabled={busy} aria-label="سرعت خواندن" onChange={e=>setSpeed(Number(e.currentTarget.value))}/></label>
        <button className="ava-primary" onClick={speak} disabled={busy || !text.trim() || speechText.length>MAX || unresolved}><Headphones size={19} aria-hidden="true"/> ساخت فایل صوتی</button>
        {busy && <button className="ava-secondary ava-cancel" onClick={()=>stop('ساخت صدا متوقف شد.')}><Square size={15} aria-hidden="true" /> توقف</button>}
      </section>
    </div>
    <section className="ava-card ava-output" aria-labelledby="ava-output-title">
      <h2 id="ava-output-title"><AudioLines size={19} aria-hidden="true" /> پیش‌شنوی و دریافت</h2>
      <p role="status" aria-live="polite">{message}</p>
      {progress!==null && <progress aria-label="پیشرفت آماده‌سازی موتور" value={progress} max={1} />}
      {result && <div className="ava-player"><audio controls src={result.url} aria-label="پیش‌شنوی نریشن"></audio>
        <a className="ava-secondary" href={result.url} download={`metstat-${result.voice}.wav`}><Download size={17} aria-hidden="true"/>دریافت WAV</a>
        <span>{result.seconds.toLocaleString('fa-IR',{maximumFractionDigits:1})} ثانیه · ۲۴ کیلوهرتز</span></div>}
    </section>
    <footer>Powered by <a href="https://github.com/mallahyari/tiny-ava" rel="noreferrer">tiny-ava (Mehdi Allahyari / OncillaAI)</a> · <a href="https://huggingface.co/mehdi-hf/tiny-ava" rel="noreferrer">CC BY 4.0</a></footer>
  </main>;
}
