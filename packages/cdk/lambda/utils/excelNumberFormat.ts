// Japanese here is what Excel writes and shows (eras, weekdays, the Japanese name of General), not text to translate
/* eslint-disable i18nhelper/no-jp-string */
/**
 * A number from an Excel cell as the sheet shows it, from the cell's number format: "1,968,409,364"
 * and "32.93%" rather than the stored 1968409364 and 0.32934. Read as text, the stored values
 * mislead: a model given 230759.21710526315 or 78.400000000000006 reads them as they are, and
 * dates come out as serial numbers.
 *
 * Covers what Office writes in practice: digits, thousands separators and scaling, decimals,
 * percent, scientific notation, sections for negative numbers and zero, literal text, dates and
 * times (with Japanese eras). Colors and padding are left out, as they are not text. A format
 * it cannot read (conditions, fractions) gives the number as General does.
 */

// Formats Excel knows by number, without writing them into styles.xml (Japanese locale)
const BUILTIN_FORMATS: Record<number, string> = {
  0: 'General',
  1: '0',
  2: '0.00',
  3: '#,##0',
  4: '#,##0.00',
  9: '0%',
  10: '0.00%',
  11: '0.00E+00',
  12: '# ?/?',
  13: '# ??/??',
  14: 'yyyy/m/d',
  15: 'd-mmm-yy',
  16: 'd-mmm',
  17: 'mmm-yy',
  18: 'h:mm AM/PM',
  19: 'h:mm:ss AM/PM',
  20: 'h:mm',
  21: 'h:mm:ss',
  22: 'yyyy/m/d h:mm',
  27: 'ge.m.d',
  28: 'ggge"年"m"月"d"日"',
  29: 'ggge"年"m"月"d"日"',
  30: 'm/d/yy',
  31: 'yyyy"年"m"月"d"日"',
  32: 'h"時"mm"分"',
  33: 'h"時"mm"分"ss"秒"',
  34: 'yyyy"年"m"月"',
  35: 'm"月"d"日"',
  36: 'ge.m.d',
  37: '#,##0 ;(#,##0)',
  38: '#,##0 ;[Red](#,##0)',
  39: '#,##0.00;(#,##0.00)',
  40: '#,##0.00;[Red](#,##0.00)',
  45: 'mm:ss',
  46: '[h]:mm:ss',
  47: 'mm:ss.0',
  48: '##0.0E+0',
  49: '@',
  50: 'ge.m.d',
  51: 'ggge"年"m"月"d"日"',
  52: 'yyyy"年"m"月"',
  53: 'm"月"d"日"',
  54: 'ggge"年"m"月"d"日"',
  55: 'yyyy"年"m"月"',
  56: 'm"月"d"日"',
  57: 'ge.m.d',
  58: 'ggge"年"m"月"d"日"',
};

export const builtinFormat = (id: number): string | undefined =>
  BUILTIN_FORMATS[id];

/**
 * As General shows it: at most 11 characters with the decimal point (715.2941176), and without
 * the binary rounding noise (78.400000000000006 → 78.4). Whole numbers keep every digit, where
 * Excel would switch to 4.96778E+12, so that codes such as JAN codes are not lost.
 */
export const formatGeneral = (value: number): string => {
  if (!Number.isFinite(value)) return String(value);
  const rounded = Number(value.toPrecision(15));
  if (Math.abs(rounded) >= 1e21) return rounded.toExponential();
  if (Number.isInteger(rounded)) return String(rounded);
  const intDigits = String(Math.trunc(Math.abs(rounded))).length;
  const decimals = Math.max(0, 10 - intDigits);
  const text = roundDecimal(Math.abs(rounded), decimals)
    .replace(/(\.\d*?)0+$/, '$1')
    .replace(/\.$/, '');
  // A small number that 11 characters cannot show as a decimal goes in scientific notation, as
  // Excel does (1.2E-12, 1.23457E-05), rather than as 0 or with digits lost
  if (Math.abs(rounded) < 1) {
    const scientific = generalScientific(Math.abs(rounded));
    if (significantDigits(scientific) > significantDigits(text)) {
      return rounded < 0 ? `-${scientific}` : scientific;
    }
  }
  return rounded < 0 && Number(text) !== 0 ? `-${text}` : text;
};

const significantDigits = (text: string) =>
  (text.split('E')[0].replace(/\D/g, '').replace(/^0+/, '') || '').length;

// Scientific notation in General's 11 characters: a two-digit exponent, as many mantissa digits
// as fit ("1.23457E-05")
const generalScientific = (value: number): string => {
  const [mantissa, exponent] = value.toExponential(5).split('e');
  const e = Number(exponent);
  const sign = e < 0 ? '-' : '+';
  const digits = String(Math.abs(e)).padStart(2, '0');
  const trimmed = mantissa.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
  return `${trimmed}E${sign}${digits}`;
};

// ---- Splitting a format into sections and tokens ----

/** The sections of a format (positive;negative;zero;text), split outside quotes and brackets */
const splitSections = (format: string): string[] => {
  const sections: string[] = [];
  let current = '';
  for (let i = 0; i < format.length; i++) {
    const c = format[i];
    if (c === '\\' && i + 1 < format.length) {
      current += c + format[++i];
    } else if (c === '"') {
      const end = format.indexOf('"', i + 1);
      const stop = end < 0 ? format.length : end;
      current += format.slice(i, stop + 1);
      i = stop;
    } else if (c === '[') {
      const end = format.indexOf(']', i + 1);
      const stop = end < 0 ? format.length : end;
      current += format.slice(i, stop + 1);
      i = stop;
    } else if (c === ';') {
      sections.push(current);
      current = '';
    } else {
      current += c;
    }
  }
  sections.push(current);
  return sections;
};

type Part = { literal: string } | { code: string };

/**
 * A section as literal text and format codes. Quoted text, \x and the currency of [$¥-411] are
 * literal; colors, locales, _x (padding) and *x (fill) are dropped.
 */
const tokenize = (section: string): Part[] => {
  const parts: Part[] = [];
  for (let i = 0; i < section.length; i++) {
    const c = section[i];
    if (c === '"') {
      const end = section.indexOf('"', i + 1);
      const stop = end < 0 ? section.length : end;
      parts.push({ literal: section.slice(i + 1, stop) });
      i = stop;
    } else if (c === '\\' && i + 1 < section.length) {
      parts.push({ literal: section[++i] });
    } else if (c === '_' || c === '*') {
      i++;
    } else if (c === '[') {
      const end = section.indexOf(']', i + 1);
      const stop = end < 0 ? section.length : end;
      const inner = section.slice(i + 1, stop);
      const currency = inner.match(/^\$([^-]*)/);
      if (currency) {
        parts.push({ literal: currency[1] });
      } else if (/^(h+|m+|s+)$/i.test(inner)) {
        parts.push({ code: `[${inner.toLowerCase()}]` });
      }
      i = stop;
    } else {
      parts.push({ code: c });
    }
  }
  return parts;
};

// Excel in Japanese writes General by its Japanese name
const GENERAL = /General|G\/標準/i;

/** Rounded half away from zero on the decimal digits, as Excel does (1750.665 → 1750.67) */
const roundDecimal = (n: number, digits: number): string => {
  const shifted = Math.round(Number(`${Number(n.toPrecision(15))}e${digits}`));
  return Number.isFinite(shifted) && Math.abs(shifted) < 1e21
    ? Number(`${shifted}e-${digits}`).toFixed(digits)
    : n.toLocaleString('en-US', {
        useGrouping: false,
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      });
};

const codesOf = (parts: Part[]) =>
  parts.map((p) => ('code' in p ? p.code : '')).join('');

// Conditions such as [<100] and fractions are not read
const unsupported = (section: string) =>
  /\[[<>=]/.test(section) || /\?\/|#\/|0\//.test(section);

const isDateSection = (parts: Part[]) =>
  /[ymdhsegaA]|\[(h+|m+|s+)\]/i.test(
    codesOf(parts)
      .replace(/E[+-]/gi, '')
      .replace(new RegExp(GENERAL.source, 'gi'), '')
  );

// ---- Numbers ----

const formatNumber = (value: number, parts: Part[]): string => {
  const codes = codesOf(parts);
  if (GENERAL.test(codes)) {
    return parts
      .map((p) =>
        'literal' in p ? p.literal : p.code === '@' ? '' : (p.code ?? '')
      )
      .join('')
      .replace(GENERAL, formatGeneral(value));
  }

  const isCode = (p: Part | undefined, code: RegExp) =>
    p !== undefined && 'code' in p && code.test(p.code);
  let last = parts.map((p) => isCode(p, /[0#?]/)).lastIndexOf(true);
  if (last < 0) {
    // No digits: only text, such as "-" for zero; @ (text) shows the number as it is
    return parts
      .map((p) =>
        'literal' in p
          ? p.literal
          : p.code === '@'
            ? formatGeneral(Math.abs(value))
            : p.code
      )
      .join('');
  }
  while (isCode(parts[last + 1], /[.,]/)) last++;
  const first = parts.findIndex((p) => isCode(p, /[0#?.]/));

  // A sign after E belongs to the exponent; one elsewhere is literal
  const inNumber = parts.map(
    (p, i) =>
      i >= first &&
      i <= last &&
      (isCode(p, /[0#?.,eE]/) ||
        (isCode(p, /[+-]/) && isCode(parts[i - 1], /[eE]/)))
  );
  const pattern = parts
    .slice(first, last + 1)
    .map((p, i) => ('code' in p && inNumber[first + i] ? p.code : ' '))
    .join('');
  const percent = (codes.match(/%/g) ?? []).length;
  let n = Math.abs(value) * 100 ** percent;

  const exponent = pattern.match(/[eE]([+-])(0+)/);
  const mantissa = pattern.replace(/[eE][+-]0+/, '');
  // Commas after the last digit divide by 1,000 each, after the decimals too ("0.0,," is millions)
  const scale = mantissa.match(/,+$/)?.[0].length ?? 0;
  const [intPattern, ...decPatterns] = mantissa.replace(/,+$/, '').split('.');
  const grouping = /^[0#?,]*,[0#?,]*$/.test(intPattern.trim());
  const integers = intPattern.replace(/[^0#?]/g, '');
  const decimals = decPatterns.join('').replace(/[^0#?]/g, '');
  const minDec = decimals.replace(/[#?]+$/, '').length;
  n /= 1000 ** scale;

  let exponentText = '';
  if (exponent) {
    let e = n === 0 ? 0 : Math.floor(Math.log10(n));
    n /= 10 ** e;
    // Rounding can carry the mantissa to 10
    if (Number(roundDecimal(n, decimals.length)) >= 10) {
      n /= 10;
      e += 1;
    }
    const sign = e < 0 ? '-' : exponent[1] === '+' ? '+' : '';
    exponentText = `E${sign}${String(Math.abs(e)).padStart(exponent[2].length, '0')}`;
  }

  const fixed = roundDecimal(n, decimals.length);
  let [intText, decText = ''] = fixed.split('.');
  decText = decText.replace(/0+$/, '').padEnd(minDec, '0');
  if (intText === '0') intText = '';

  // integer-digits
  const intDigits = [...intText.padStart(integers.length)].map((d, i, all) => {
    const digit = d === ' ' ? integers[i].replace(/[#?]/, '') : d;
    const right = all.length - 1 - i;
    return digit && grouping && right > 0 && right % 3 === 0
      ? `${digit},`
      : digit;
  });
  const extra = intDigits
    .splice(0, intDigits.length - integers.length)
    .join('');

  // fill
  const digits = [...intDigits, ...decText];
  const show = (p: Part, i: number): string => {
    if ('literal' in p) return p.literal;
    if (!inNumber[i]) return p.code;
    // Excel keeps the decimal point of the format even with no decimals to show ("#.##" → "12.")
    if (p.code === '.') return '.';
    if (/[eE]/.test(p.code)) return exponentText;
    return /[0#?]/.test(p.code) ? (digits.shift() ?? '') : '';
  };
  return parts.map((p, i) => (i === first ? extra : '') + show(p, i)).join('');
};

// ---- Dates and times ----

const ERAS: { start: number; name: string; short: string; letter: string }[] = [
  { start: Date.UTC(2019, 4, 1), name: '令和', short: '令', letter: 'R' },
  { start: Date.UTC(1989, 0, 8), name: '平成', short: '平', letter: 'H' },
  { start: Date.UTC(1926, 11, 25), name: '昭和', short: '昭', letter: 'S' },
  { start: Date.UTC(1912, 6, 30), name: '大正', short: '大', letter: 'T' },
  { start: Date.UTC(1868, 0, 25), name: '明治', short: '明', letter: 'M' },
];

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
const DAYS_EN = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
const DAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];

/** The time an Excel serial date stands for, in UTC (Excel dates have no time zone) */
export const serialToDate = (serial: number, date1904 = false): Date => {
  // 1900 dates count a 29 February 1900 that never was: serials from 61 on are one day ahead
  const days = date1904 ? serial + 1462 : serial < 61 ? serial + 1 : serial;
  return new Date(Math.round((days - 25569) * 86_400_000));
};

const formatDate = (
  value: number,
  parts: Part[],
  date1904: boolean
): string => {
  // Shown to the nearest second, as Excel does (2:57:46.6 → 2:57:47)
  const date = serialToDate(Math.round(value * 86_400) / 86_400, date1904);
  // A time alone (below 1) is day 0 of January 1900 in Excel, a Saturday: 1900/1/0
  const dayZero = value < 1 && !date1904;
  const y = dayZero ? 1900 : date.getUTCFullYear();
  const mo = dayZero ? 0 : date.getUTCMonth();
  const d = dayZero ? 0 : date.getUTCDate();
  // Before its 29 February 1900, Excel's weekdays are a day behind the calendar's
  const wd = dayZero
    ? 6
    : !date1904 && value < 60
      ? (date.getUTCDay() + 6) % 7
      : date.getUTCDay();
  const h = date.getUTCHours();
  const mi = date.getUTCMinutes();
  const s = date.getUTCSeconds();
  const era = ERAS.find((e) => date.getTime() >= e.start);
  const eraYear = era ? y - new Date(era.start).getUTCFullYear() + 1 : y;
  const ampm = /AM\/PM|A\/P/i.test(codesOf(parts));
  const pad = (n: number, width: number) => String(n).padStart(width, '0');

  // Join runs of the same letter (yyyy, mm, ...) and AM/PM into tokens
  const tokens: Part[] = [];
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if ('literal' in p) {
      tokens.push(p);
      continue;
    }
    if (/^\[/.test(p.code)) {
      tokens.push(p);
      continue;
    }
    const rest = codesOf(parts.slice(i, i + 5));
    if (/^AM\/PM/i.test(rest)) {
      tokens.push({ code: 'AM/PM' });
      i += 4;
      continue;
    }
    if (/^A\/P/i.test(rest)) {
      tokens.push({ code: 'A/P' });
      i += 2;
      continue;
    }
    const letter = p.code.toLowerCase();
    const prev = tokens[tokens.length - 1];
    if (
      /[ymdhsgea]/.test(letter) &&
      prev &&
      'code' in prev &&
      prev.code.toLowerCase()[0] === letter &&
      !/^\[/.test(prev.code)
    ) {
      prev.code += p.code;
    } else {
      tokens.push({ code: p.code });
    }
  }

  // "m" is minutes right after an hour or right before a second, months otherwise
  const isTime = (t: Part | undefined, letter: string) =>
    t !== undefined && 'code' in t && t.code.toLowerCase().includes(letter);
  const neighbor = (i: number, step: number) => {
    for (let j = i + step; j >= 0 && j < tokens.length; j += step) {
      const t = tokens[j];
      if ('code' in t && /[a-z[]/i.test(t.code)) return t;
    }
    return undefined;
  };

  return tokens
    .map((t, i) => {
      if ('literal' in t) return t.literal;
      const code = t.code;
      const lower = code.toLowerCase();
      const total = value * 24;
      if (lower === '[h]' || lower === '[hh]')
        return pad(Math.floor(total), lower.length - 2);
      if (lower === '[m]' || lower === '[mm]')
        return pad(Math.floor(value * 1440), lower.length - 2);
      if (lower === '[s]' || lower === '[ss]')
        return pad(Math.floor(value * 86400), lower.length - 2);
      if (code === 'AM/PM') return h < 12 ? 'AM' : 'PM';
      if (code === 'A/P') return h < 12 ? 'A' : 'P';
      switch (lower[0]) {
        case 'y':
          return lower.length <= 2 ? pad(y % 100, 2) : String(y);
        case 'e':
          return lower.length >= 2 ? pad(eraYear, 2) : String(eraYear);
        case 'g':
          if (!era) return '';
          return lower.length >= 3
            ? era.name
            : lower.length === 2
              ? era.short
              : era.letter;
        case 'a':
          return lower.length >= 4 ? `${DAYS_JA[wd]}曜日` : DAYS_JA[wd];
        case 'd':
          if (lower.length >= 4) return DAYS_EN[wd];
          if (lower.length === 3) return DAYS_EN[wd].slice(0, 3);
          return pad(d, lower.length);
        case 'h': {
          const hour = ampm ? h % 12 || 12 : h;
          return pad(hour, lower.length);
        }
        case 's':
          return pad(s, lower.length);
        case 'm': {
          if (isTime(neighbor(i, -1), 'h') || isTime(neighbor(i, 1), 's')) {
            return pad(mi, lower.length);
          }
          if (lower.length >= 5) return MONTHS[mo][0];
          if (lower.length === 4) return MONTHS[mo];
          if (lower.length === 3) return MONTHS[mo].slice(0, 3);
          return pad(mo + 1, lower.length);
        }
        default:
          return code === '@' ? '' : code;
      }
    })
    .join('');
};

/**
 * `value` as a cell with this number format shows it. Falls back to General for a format it
 * cannot read, so a value is never lost.
 */
export const formatCellNumber = (
  value: number,
  format: string | undefined,
  date1904 = false
): string => {
  if (
    !format ||
    /^(General|G\/標準)$/i.test(format) ||
    !Number.isFinite(value)
  ) {
    return formatGeneral(value);
  }
  try {
    const sections = splitSections(format);
    if (sections.some(unsupported)) return formatGeneral(value);
    // positive;negative;zero — with two sections the first covers zero too
    let section = sections[0];
    let negativeSection = false;
    if (value < 0 && sections.length >= 2) {
      section = sections[1];
      negativeSection = true;
    } else if (value === 0 && sections.length >= 3) {
      section = sections[2];
    }
    const parts = tokenize(section);
    if (isDateSection(parts)) {
      // Dates before 1900 are not dates in Excel: it shows ####
      return value < 0
        ? formatGeneral(value)
        : formatDate(value, parts, date1904);
    }
    const text = formatNumber(value, parts);
    // A negative number in its own section shows the section's own sign, if any; otherwise a minus
    // ...but not on a number that rounds to zero (-0.4 with "0" shows 0)
    const signed =
      value < 0 && !negativeSection && /[1-9]/.test(text) ? `-${text}` : text;
    return signed.trim() || formatGeneral(value);
  } catch {
    return formatGeneral(value);
  }
};
