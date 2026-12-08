/// <reference lib="webworker" />
const maxExpanded = 48 * 1024 * 1024;

// Check the central directory before decompressing a Word container.
function checkWordZip(bytes: Uint8Array) {
  const d = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) {
    if (d.getUint32(i, true) === 0x06054b50 && i + 22 + d.getUint16(i + 20, true) === bytes.length) { end = i; break; }
  }
  if (end < 0 || d.getUint32(end + 4, true)) throw new Error('ساختار فایل Word معتبر نیست.');
  const n = d.getUint16(end + 10, true);
  let at = d.getUint32(end + 16, true), size = 0, document = false;
  if (!n || n > 2000 || d.getUint16(end + 8, true) !== n || at + d.getUint32(end + 12, true) !== end) throw new Error('بستهٔ Word معتبر نیست.');
  for (let i = 0; i < n; i++) {
    if (at + 46 > end || d.getUint32(at, true) !== 0x02014b50 || (d.getUint16(at + 8, true) & 1)) throw new Error('فایل Word رمزدار یا آسیب‌دیده است.');
    const name = d.getUint16(at + 28, true);
    const next = at + 46 + name + d.getUint16(at + 30, true) + d.getUint16(at + 32, true);
    if (next > end) throw new Error('فایل Word آسیب دیده است.');
    size += d.getUint32(at + 24, true);
    if (size > maxExpanded) throw new Error('محتوای بازشدهٔ فایل Word بیش از ۴۸ مگابایت است.');
    if (new TextDecoder().decode(bytes.subarray(at + 46, at + 46 + name)) === 'word/document.xml') document = true;
    at = next;
  }
  if (!document || at !== end) throw new Error('متن اصلی Word در فایل پیدا نشد.');
}


self.onmessage = async (event: MessageEvent<{data:ArrayBuffer}>) => {
  try {
    const {data}=event.data;
    checkWordZip(new Uint8Array(data));
    const {default:mammoth} = await import('mammoth');
    const result = await mammoth.extractRawText({arrayBuffer:data});
    const text = result.value.trim();
    if (!text) throw new Error('متن خوانایی در فایل Word پیدا نشد.');
    if (text.length > 160000) throw new Error('متن فایل بیش از ۱۶۰٬۰۰۰ نویسه است؛ آن را بخش‌بندی کنید.');
    const warningsFa=result.messages.length?['برخی اجزای Word به متن ساده تبدیل نشدند؛ متن واردشده را بازبینی کنید.']:[];
    self.postMessage({text,warningsFa});
  } catch (err) {
    const e=err instanceof Error?err:null;
    self.postMessage({error:e&&/[\u0600-\u06ff]/.test(e.message)?e.message:'خواندن این فایل ممکن نشد. سالم بودن فایل و نوع آن را بررسی کنید.'});
  }
};
