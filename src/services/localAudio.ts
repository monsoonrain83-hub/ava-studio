import {integratedMonoLufs} from './monoLoudness';
/** Browser-only PCM editing and lossless WAV/FLAC export. */
import type {AudioEditOperations} from '../types/studio';
export const rate = 24000;
export const maxSamples = rate * 600;
const safe = (n:number, lo:number, hi:number) => Math.max(lo, Math.min(hi, Number.isFinite(n)?n:lo));
export function fitLength(src: Float32Array, count: number) {
  if (!src.length || count<1 || count>maxSamples) throw Error('مدت صدا معتبر نیست.');
  if (src.length===count) return src;
  // Hann overlap-add in the bounded voice range. Keep local pitch; duration is exact.
  const g=960, hop=480, factor=count/src.length, out=new Float32Array(count), weight=new Float32Array(count);
  if (src.length<g || factor<.65 || factor>1.55) throw Error('تغییر این مقدار از مدت، با حفظ کیفیت ممکن نیست.');
  for(let center=0;center<count+hop;center+=hop){
    const base=Math.round(center/factor)-g/2;
    for(let k=0;k<g;k++){
      const p=center-g/2+k,i=base+k;if(p<0||p>=count||i<0||i>=src.length)continue;
      const w=.5-.5*Math.cos(2*Math.PI*k/(g-1));out[p]+=src[i]*w;weight[p]+=w;
    }
  }
  for(let i=0;i<count;i++)if(weight[i]>1e-5)out[i]/=weight[i];
  return out;
}
export function convertRate(src:Float32Array, hz:number){
 const ratio=rate/hz;
 if(hz===rate)return src;
 const dst=new Float32Array(Math.round(src.length/ratio));
 for(let i=0;i<dst.length;i++){
   const x=i*ratio,a=Math.floor(x),b=Math.min(src.length-1,a+1);
   dst[i]=src[a]*(1-(x-a))+src[b]*(x-a);
 } return dst;
}
export function joinPcm(parts:Float32Array[], pauses:number[]) {
 const n=parts.reduce((a,p,i)=>a+p.length+(i<parts.length-1?Math.round(rate*safe(pauses[i]||0,0,6000)/1000):0),0);
 if(n<1||n>maxSamples)throw Error('حداکثر مدت صدای محلی ۱۰ دقیقه است.');
 const out=new Float32Array(n);let at=0;
 for(let i=0;i<parts.length;i++){out.set(parts[i],at);at+=parts[i].length+Math.round(rate*safe(pauses[i]||0,0,6000)/1000);}
 return out;
}
export function editPcm(src:Float32Array,o:AudioEditOperations){
 let a=Math.round(safe(o.trimStartSec??0,0,src.length/rate)*rate),b=Math.round(safe(o.trimEndSec??src.length/rate,0,src.length/rate)*rate);
 if(b-a<rate*.05)throw Error('پایان برش باید بعد از آغاز باشد.');
 let out:Float32Array=src.slice(a,b);
 if(o.noiseReduce) throw Error('این نویزگیر طیفی به پردازش سرور نیاز دارد.');
 if(o.removeLongSilences){const runs:Float32Array[]=[];let start=0,s=0;for(let i=0;i<=out.length;i++){
   if(i<out.length&&Math.abs(out[i])<.002){s++;continue;}
   if(s>rate*.9){runs.push(out.slice(start,i-s+Math.round(rate*.16)));start=i-Math.round(rate*.16);}
   s=0;
 }runs.push(out.slice(start));out=joinPcm(runs,[]);}
 if(o.speed&&Math.abs(o.speed-1)>.01)out=fitLength(out,Math.round(out.length/safe(o.speed,.67,1.5)));
 if(o.insertSilenceDurationSec&&o.insertSilenceDurationSec>0){const i=Math.round(safe(o.insertSilenceAtSec??0,0,out.length/rate)*rate);out=joinPcm([out.slice(0,i),out.slice(i)],[o.insertSilenceDurationSec*1000]);}
 const gain=Math.pow(10,safe(o.volumeDb??0,-30,24)/20);
 const peak=Math.pow(10,safe(o.peakLimitDb??0,-30,0)/20), fi=Math.round(safe(o.fadeInSec??0,0,20)*rate),fo=Math.round(safe(o.fadeOutSec??0,0,20)*rate);
 let actual=0;
 for(let i=0;i<out.length;i++){out[i]*=(fi?Math.min(1,i/fi):1)*(fo?Math.min(1,(out.length-1-i)/fo):1);actual=Math.max(actual,Math.abs(out[i]));}
 let factor=gain;
 if(o.normalizeLufs!=null){
   const measured=integratedMonoLufs(out,rate);
   if(measured===null)throw Error('برای نرمال‌سازی LUFS، صدای قابل‌شنیدن به مدت دست‌کم ۰٫۴ ثانیه لازم است.');
   const requested=safe(o.normalizeLufs,-30,-10);
   // Honor the sample-peak ceiling by reducing gain, not hard-clipping the voice.
   factor=Math.min(gain*10**(safe(requested-measured,-40,24)/20),peak/Math.max(1e-12,actual));
 }
 for(let i=0;i<out.length;i++)out[i]=safe(out[i]*factor,-peak,peak);
 return out;
}
const toS16=(x:number)=>{const v=safe(x,-1,1);return Math.round(v*(v<0?32768:32767));};
export function wav(src:Float32Array,hz=rate,ch=1){
 const n=src.length*2*ch,d=new DataView(new ArrayBuffer(44+n)); const tag=(p:number,s:string)=>{for(let i=0;i<s.length;i++)d.setUint8(p+i,s.charCodeAt(i));};
 tag(0,'RIFF');d.setUint32(4,36+n,true);tag(8,'WAVE');tag(12,'fmt ');d.setUint32(16,16,true);d.setUint16(20,1,true);
 d.setUint16(22,ch,true);d.setUint32(24,hz,true);d.setUint32(28,hz*2*ch,true);d.setUint16(32,2*ch,true);d.setUint16(34,16,true);tag(36,'data');d.setUint32(40,n,true);
 for(let i=0,j=44;i<src.length;i++)for(let k=0;k<ch;k++,j+=2)d.setInt16(j,toS16(src[i]),true);
 return new Blob([d.buffer],{type:'audio/wav'});
}
function crc(bytes:Uint8Array,n:number,bits:number,poly:number){let r=0, hi=1<<(bits-1),mask=(1<<bits)-1;for(let i=0;i<n;i++){
 r^=bytes[i]<<(bits-8);
 for(let k=0;k<8;k++)r=((r<<1)^((r&hi)?poly:0))&mask;
 }return r;}
function frameNumber(n:number){
 if(n<0x80)return[n];
 if(n<0x800)return[0xc0|(n>>6),0x80|(n&63)];
 if(n<0x10000)return[0xe0|(n>>12),0x80|((n>>6)&63),0x80|(n&63)];
 return[0xf0|(n>>18),0x80|((n>>12)&63),0x80|((n>>6)&63),0x80|(n&63)];
}
/** FLAC independent PCM verbatim subframes and integrity checks, no lossy step. */
export function flac(src:Float32Array,hz=rate,ch=1){
 const block=4096, meta=new Uint8Array(42), dv=new DataView(meta.buffer);
 meta.set([102,76,97,67,128,0,0,34]);dv.setUint16(8,block);dv.setUint16(10,block);
 const fields=(BigInt(hz)<<44n)|(BigInt(ch-1)<<41n)|(15n<<36n)|BigInt(src.length);dv.setBigUint64(18,fields);
 const out:BlobPart[]=[meta.buffer];
 for(let p=0,num=0;p<src.length;p+=block,num++){
  const n=Math.min(block,src.length-p),header=Uint8Array.from([255,248,0x70,((ch-1)<<4)|8,...frameNumber(num),(n-1)>>8,(n-1)&255]);
  const frame=new Uint8Array(header.length+1+ch*(1+n*2)+2);
  frame.set(header);frame[header.length]=crc(header,header.length,8,7);let at=header.length+1;
  for(let channel=0;channel<ch;channel++){
    frame[at++]=2;
    for(let i=0;i<n;i++){const v=toS16(src[p+i]);frame[at++]=v>>8;frame[at++]=v&255;}
  }
  const sum=crc(frame,at,16,0x8005);frame[at++]=sum>>8;frame[at]=sum&255;out.push(frame.buffer);
 }return new Blob(out,{type:'audio/flac'});
}
export function peaks(samples:Float32Array,n=96){
 const data:number[]=[];for(let i=0;i<n;i++){let x=0;for(let j=Math.floor(i*samples.length/n);j<Math.floor((i+1)*samples.length/n);j++)x=Math.max(x,Math.abs(samples[j]));data.push(x);}
 return data;
}
