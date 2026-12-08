import {pdfReadingOrder} from '../utils/pdfReadingOrder';
import {getDocument,GlobalWorkerOptions} from 'pdfjs-dist';
import worker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
GlobalWorkerOptions.workerSrc=worker;
export async function readLocalPdf(data:ArrayBuffer){
 const bytes=new Uint8Array(data);
 if(new TextDecoder().decode(bytes.subarray(0,5))!=='%PDF-')throw Error('فایل PDF معتبر نیست.');
 const task=getDocument({data:bytes,disableFontFace:true,useSystemFonts:false,useWasm:false,useWorkerFetch:false,enableXfa:false,disableAutoFetch:true,stopAtErrors:true});
 const timeout=setTimeout(()=>void task.destroy().catch(()=>{}),35000);
 try {
  const doc=await task.promise;
  if(doc.numPages>80)throw Error('در هر بار حداکثر ۸۰ صفحهٔ PDF وارد کنید.');
  let total=0,blank=0;
  const pieces:string[]=[];
  for(let i=1;i<=doc.numPages;i++){
    const page=await doc.getPage(i);
    const content=await page.getTextContent();
    const text=pdfReadingOrder(content.items.filter(x=>'str' in x));
    page.cleanup();
    if(text){total+=text.length;pieces.push(text);}else blank++;
    if(total>160000)throw Error('متن فایل بیش از ۱۶۰٬۰۰۰ نویسه است؛ آن را بخش‌بندی کنید.');
  }
  const warningsFa:string[]=[];
  if(blank&&!pieces.length)warningsFa.push('این PDF لایهٔ متن خوانا ندارد؛ برای PDF اسکن‌شده ابتدا OCR لازم است. متن فعلی تغییر نکرد.');
  else if(blank)warningsFa.push(`متن ${blank.toLocaleString('fa-IR')} صفحه استخراج نشد؛ بازبینی کنید.`);
  return {text:pieces.join('\n\n'),warningsFa,pageCount:doc.numPages,isLikelyScannedPdf:!pieces.length};
 }catch(e){
  if(e instanceof Error&&/[\u0600-\u06ff]/.test(e.message))throw e;
  if(e instanceof Error&&e.name==='PasswordException') throw Error('این PDF رمزدار است؛ نسخهٔ بدون رمز را وارد کنید.');
  throw Error('خواندن این PDF ممکن نشد؛ سالم بودن و حجم فایل را بررسی کنید.');
 }finally{clearTimeout(timeout);await task.destroy().catch(()=>{});}
}
