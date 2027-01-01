/* eslint-disable i18nhelper/no-jp-string */
import {
  builtinFormat,
  formatCellNumber,
  formatGeneral,
} from '../../../lambda/utils/excelNumberFormat';

// What Excel (Japanese, Microsoft 365) shows for each value and format: TEXT(value, format),
// read from Excel itself on 2026-12-01. Padding (_x) is compared without its spaces.
const EXCEL: [number, string, string][] = [
  // Numbers
  [1968409364, '#,##0_ ', '1,968,409,364'],
  [230759.21710526315, '#,##0_ ', '230,759'],
  [4967777005774, '0_);[Red]\\(0\\)', '4967777005774'],
  [1234567.891, '#,##0', '1,234,568'],
  [1.005, '#,##0.00', '1.01'],
  [1049563.4, '#,##0.00', '1,049,563.40'],
  [11664, '0.00', '11664.00'],
  [12.5, '0.0#', '12.5'],
  [12.5, '000000', '000013'],
  [67.9529411764706, '#,##0_);[Red](#,##0)', '68'],
  [128.3, '#,##0.00_);[Red]\\(#,##0.00\\)', '128.30'],
  [-98765.4321, '#,##0;(#,##0)', '(98,765)'],
  [-1234.5, '#,##0.0;[Red]\\-#,##0.0', '-1,234.5'],
  [0, '#,##0;-#,##0;"-"', '-'],
  // Percent, scaling, scientific
  [0.32934, '0.00%', '32.93%'],
  [0.123456, '0.0%', '12.3%'],
  [-0.5, '0.00%', '-50.00%'],
  [0.4, '0%', '40%'],
  [1234567.891, '#,##0,', '1,235'],
  [1234567.891, '#,##0,"千円"', '1,235千円'],
  [1234567.891, '#,##0,,"百万"', '1百万'],
  [1234567.891, '0.00E+00', '1.23E+06'],
  [-1.705302566e-13, '0.00E+00', '-1.71E-13'],
  // Literal text and currency
  [12.5, '0"個"', '13個'],
  [0.123456, '"約"0.0"kg"', '約0.1kg'],
  [46000, '[$¥-411]#,##0', '¥46,000'],
  [-98765.4321, '@', '-98765.4321'],
  // Dates and times
  [46000, 'yyyy/m/d', '2025/12/9'],
  [45658.5, 'yyyy"年"m"月"d"日"', '2025年1月1日'],
  [45658.5, 'yyyy/mm/dd hh:mm', '2025/01/01 12:00'],
  [0.123456, 'h:mm:ss', '2:57:47'],
  [0.75, 'h:mm AM/PM', '6:00 PM'],
  [1.005, '[h]:mm', '24:07'],
  [0.75, 'yyyy/m/d', '1900/1/0'],
  [46000, 'ggge"年"m"月"d"日"', '令和7年12月9日'],
  [46000, 'ge.m.d', 'R7.12.9'],
  [46000, 'yyyy/m/d(aaa)', '2025/12/9(火)'],
  [46000, 'aaaa', '火曜日'],
  [46000, 'mmm-yy', 'Dec-25'],
  [46000, 'd-mmm-yy', '9-Dec-25'],
  [12.5, 'dddd', 'Thursday'],
];

const EXCEL_TEXT_BETWEEN_DIGITS: [number, string, string][] = [
  [1000001, '000\\-0000', '100-0001'],
  [123456789, '000-00-0000', '123-45-6789'],
  [20251209, '0000"年"00"月"00"日"', '2025年12月09日'],
  [1234567, '#,##0', '1,234,567'],
  [5, '"No."000', 'No.005'],
  [9012345678, '000-0000-0000', '090-1234-5678'],
  [5, '000\\-0000', '000-0005'],
  [-1000001, '000\\-0000', '-100-0001'],
  [12345678901, '000\\-0000', '1234567-8901'],
  [5, '###-####', '-5'],
  [1234.5, '00-00.00', '12-34.50'],
];

describe('formatCellNumber', () => {
  it.each(EXCEL)(
    '%p with %p shows as Excel does: %p',
    (value, format, shown) => {
      expect(formatCellNumber(value, format).replace(/\s+/g, ' ').trim()).toBe(
        shown
      );
    }
  );

  it.each(EXCEL_TEXT_BETWEEN_DIGITS)(
    '%p with %p fills the digits around the text: %p',
    (value, format, shown) => {
      expect(formatCellNumber(value, format)).toBe(shown);
    }
  );

  it('keeps rounding, signs, percent and scaling right around the text', () => {
    expect(formatCellNumber(9999.5, '00-00')).toBe('100-00');
    expect(formatCellNumber(-0.4, '000-0000')).toBe('000-0000');
    expect(formatCellNumber(0, '000-0000')).toBe('000-0000');
    expect(formatCellNumber(-1000001, '0;(000-0000)')).toBe('(100-0001)');
    expect(formatCellNumber(0.1234, '0"-"0.0%')).toBe('1-2.3%');
    expect(formatCellNumber(1234567, '0-000,"千円"')).toBe('1-235千円');
    expect(formatCellNumber(1.25, '0.0" "0#')).toBe('1.2 5');
    expect(formatCellNumber(1234.5, '#,##0" pt".00')).toBe('1,234 pt.50');
    expect(formatCellNumber(1e21, '0-000')).toBe('1000000000000000000-000');
  });

  it('shows General without the binary rounding noise, in at most 11 characters', () => {
    expect(formatGeneral(78.400000000000006)).toBe('78.4');
    expect(formatGeneral(715.2941176470589)).toBe('715.2941176');
    expect(formatGeneral(-0.1)).toBe('-0.1');
    expect(formatCellNumber(3.8, 'G/標準')).toBe('3.8');
    expect(formatCellNumber(3.8, undefined)).toBe('3.8');
  });

  it('keeps every digit of a whole number in General, such as a JAN code', () => {
    expect(formatGeneral(4967777005774)).toBe('4967777005774');
  });

  it('reads dates of a workbook that counts from 1904', () => {
    expect(formatCellNumber(44538, 'yyyy/m/d', true)).toBe('2025/12/9');
  });

  it('falls back to General for a format it does not read', () => {
    expect(formatCellNumber(1.5, '[<1]0.00;0')).toBe('1.5');
    expect(formatCellNumber(1000001, '[<=999]000;000\\-0000')).toBe('1000001');
    expect(formatCellNumber(13409.871428571429, '# ??/??')).toBe('13409.87143');
  });

  it('knows the formats Excel refers to by number', () => {
    expect(builtinFormat(10)).toBe('0.00%');
    expect(builtinFormat(14)).toBe('yyyy/m/d');
    expect(builtinFormat(176)).toBeUndefined();
  });
});
