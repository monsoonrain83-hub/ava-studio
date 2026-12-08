import {maxSamples,rate} from './localAudio';
// Check media length before decoding so a small long compressed file cannot occupy unbounded PCM memory.
async function checkDuration(file:File){
 const element=new Audio();const url=URL.createObjectURL(file);
 try{
  const duration=await new Promise<number>((resolve,reject)=>{
    const clear=()=>clearTimeout(timer);
    const timer=setTimeout(()=>{clear();reject(Error('خواندن اطلاعات فایل صوتی بیش از حد طول کشید.'));},15000);
    element.onloadedmetadata=()=>{clear();resolve(element.duration);};
    element.onerror=()=>{clear();reject(Error('این فایل صوتی در مرورگر خوانده نشد.'));};
    element.preload='metadata';element.src=url;
  });
  if(!Number.isFinite(duration)||duration<.08||duration>600)throw Error('مدت فایل صوتی باید کمتر از ۱۰ دقیقه و بیشتر از ۰٫۰۸ ثانیه باشد.');
 }finally{
  element.onloadedmetadata=null;element.onerror=null;element.removeAttribute('src');element.load();URL.revokeObjectURL(url);
 }
}
export async function decodeLocalAudio(file:File) {
 if(!/\.(mp3|wav|m4a|ogg|opus|flac|aac|webm)$/i.test(file.name)||!file.size||file.size>24*1024*1024)throw Error('یک فایل صوتی معتبر یا WebM با حداکثر حجم ۲۴ مگابایت انتخاب کنید.');
 await checkDuration(file);
 const ctx=new OfflineAudioContext(1,1,rate);
 let audio:AudioBuffer;
 try{audio=await ctx.decodeAudioData(await file.arrayBuffer());}
 catch{throw Error('مرورگر نتوانست صدای این فایل را رمزگشایی کند. WAV یا MP3 را امتحان کنید.');}
 if(audio.length<rate*.08||audio.length>maxSamples||audio.numberOfChannels>8)throw Error('طول یا تعداد کانال‌های فایل صوتی پشتیبانی نمی‌شود.');
 const pcm=new Float32Array(audio.length),n=audio.numberOfChannels;
 for(let i=0;i<n;i++){
   const channel=audio.getChannelData(i);
   for(let j=0;j<pcm.length;j++)pcm[j]+=channel[j]/n;
 }
 if(!pcm.every(Number.isFinite))throw Error('دادهٔ صوتی نامعتبر است.');
 return pcm;
}
