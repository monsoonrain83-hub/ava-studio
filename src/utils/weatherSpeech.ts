const DIGITS = '0-9۰-۹٠-٩';
const UNITS = String.raw`میلی[ \u200c\u2011-]?متر|سانتی[ \u200c\u2011-]?متر|کیلومتر[ \t]+بر[ \t]+ساعت|متر[ \t]+بر[ \t]+ثانیه|هکتو[ \u200c\u2011-]?پاسکال|درجه(?:[ \t]+سانتی[ \u200c\u2011-]?گراد)?|درصد|گره|گِرِه|km[ \t]*\/[ \t]*h|m[ \t]*\/[ \t]*s|kmh|kph|hpa|mm|cm|kn|kt|°[ \t]*c|°|[%٪]`;
const WEATHER_QUANTITY = new RegExp(
  String.raw`(?<![\p{L}\p{N}\p{M}_./:,٫٬+\-−–])([+\-−]?[${DIGITS}]+(?:[.,٫][${DIGITS}]+)?)[ \t\u00a0]*(${UNITS})(?![\p{L}\p{N}\p{M}_\u200c])`,
  'giu',
);
const RANGE_LEFT = new RegExp(String.raw`\p{N}[ \t]*(?:(?:${UNITS})[ \t]*)?(?:[-−–—]|تا)[ \t]*$`, 'iu');
const SMALL = [
  'صفر','یک','دو','سه','چهار','پنج','شش','هفت','هشت','نه','ده','یازده','دوازده','سیزده','چهارده','پانزده','شانزده','هفده','هجده','نوزده',
];
const TENS = ['', '', 'بیست', 'سی', 'چهل', 'پنجاه', 'شصت', 'هفتاد', 'هشتاد', 'نود'];
const HUNDREDS = ['', 'صد', 'دویست', 'سیصد', 'چهارصد', 'پانصد', 'ششصد', 'هفتصد', 'هشتصد', 'نهصد'];
function integerSpeech(n: number): string {
  if (n < 20) return SMALL[n];
  if (n < 100) return [TENS[Math.floor(n / 10)], n % 10 ? SMALL[n % 10] : ''].filter(Boolean).join(' و ');
  if (n < 1_000) return [HUNDREDS[Math.floor(n / 100)], n % 100 ? integerSpeech(n % 100) : ''].filter(Boolean).join(' و ');
  if (n < 1_000_000) return [integerSpeech(Math.floor(n / 1_000)) + ' هزار', n % 1_000 ? integerSpeech(n % 1_000) : ''].filter(Boolean).join(' و ');
  return [integerSpeech(Math.floor(n / 1_000_000)) + ' میلیون', n % 1_000_000 ? integerSpeech(n % 1_000_000) : ''].filter(Boolean).join(' و ');
}
const western = (s: string) => s.replace(/[۰-۹٠-٩]/g, c => String(c.charCodeAt(0) & 15));
const weatherUnits = (unit: string): string => {
  const clean = unit.toLowerCase().replace(/[\s\u200c\u2011-]/g, '');
  if (clean === 'mm' || clean === 'میلیمتر') return 'میلی‌متر';
  if (clean === 'cm' || clean === 'سانتیمتر') return 'سانتی‌متر';
  if (['km/h','kmh','kph','کیلومتربرساعت'].includes(clean)) return 'کیلومتر بر ساعت';
  if (clean === 'm/s' || clean === 'متربرثانیه') return 'متر بر ثانیه';
  if (clean === 'hpa' || clean === 'هکتوپاسکال') return 'هکتوپاسکال';
  if (clean === '°c' || clean === 'درجهسانتیگراد') return 'درجهٔ سانتی‌گراد';
  if (clean === '°' || clean === 'درجه') return 'درجه';
  if (clean === 'kt' || clean === 'kn' || clean === 'گره' || clean === 'گِرِه') return 'گِرِه';
  return 'درصد';
};

/** Only weather quantities with explicit units. Dates, clocks, codes, ranges and grouped numbers stay literal. */
export function weatherSpeechText(text: string): string {
  return text.replace(WEATHER_QUANTITY, (whole, quantity: string, unit: string, offset: number, original: string) => {
    // Words separated by a spaced dash and Persian “تا” may be ranges. Pronounce neither endpoint in isolation.
    if (RANGE_LEFT.test(original.slice(Math.max(0, offset - 100), offset))
      || /^[ \t]*(?:[-−–—]|تا)[ \t]*[+\-−]?\p{N}/u.test(original.slice(offset + whole.length))) return whole;
    const sign = /^[+\-−]/.test(quantity) ? quantity[0] : '';
    const raw = western(sign ? quantity.slice(1) : quantity);
    // A Latin comma is ambiguous between decimal and grouping, so leave it intact.
    if (raw.includes(',')) return whole;
    const [int, fraction] = raw.split(/[.٫]/);
    if (int.length > 9 || (fraction && fraction.length > 6)) return whole;
    const prefix = sign === '+' ? 'مثبت ' : sign ? 'منفی ' : '';
    const decimal = fraction ? ' ممیز ' + [...fraction].map(d => SMALL[Number(d)]).join(' ') : '';
    return prefix + integerSpeech(Number(int)) + decimal + ' ' + weatherUnits(unit);
  });
}

export function localPersianVoice<T extends {lang: string; localService: boolean; default: boolean}>(voices: readonly T[]): T | undefined {
  const candidates = voices.filter(v => v.localService === true && /^fa(?:[-_]|$)/i.test(v.lang));
  return candidates.find(v => /^fa[-_]ir$/i.test(v.lang) && v.default)
    || candidates.find(v => /^fa[-_]ir$/i.test(v.lang))
    || candidates.find(v => v.default) || candidates[0];
}

/** Short chunks avoid browser voice timeout; split only on whitespace. */
export function localSpeechChunks(text: string, limit = 170): string[] {
  const out: string[] = [];
  let chunk = '';
  for (const word of text.trim().split(/\s+/u).filter(Boolean)) {
    if (chunk && chunk.length + 1 + word.length > limit) { out.push(chunk); chunk = ''; }
    chunk += (chunk ? ' ' : '') + word;
  }
  if (chunk) out.push(chunk);
  return out;
}
