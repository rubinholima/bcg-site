const UNITS = ['', 'um', 'dois', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove'];
const TEENS = ['dez', 'onze', 'doze', 'treze', 'quatorze', 'quinze', 'dezesseis', 'dezessete', 'dezoito', 'dezenove'];
const TENS = ['', '', 'vinte', 'trinta', 'quarenta', 'cinquenta', 'sessenta', 'setenta', 'oitenta', 'noventa'];
const HUNDREDS = ['', 'cento', 'duzentos', 'trezentos', 'quatrocentos', 'quinhentos', 'seiscentos', 'setecentos', 'oitocentos', 'novecentos'];

function underThousand(value: number): string {
  if (value === 100) return 'cem';
  const hundreds = Math.floor(value / 100);
  const rest = value % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(HUNDREDS[hundreds]);
  if (rest >= 20) {
    const tens = Math.floor(rest / 10);
    const units = rest % 10;
    parts.push(units ? `${TENS[tens]} e ${UNITS[units]}` : TENS[tens]);
  } else if (rest >= 10) {
    parts.push(TEENS[rest - 10]);
  } else if (rest > 0) {
    parts.push(UNITS[rest]);
  }
  return parts.join(' e ');
}

export function integerWordsPtBr(value: number): string {
  if (value === 0) return 'zero';
  const scales = [
    { size: 1_000_000_000, one: 'bilhão', many: 'bilhões' },
    { size: 1_000_000, one: 'milhão', many: 'milhões' },
  ];
  const parts: string[] = [];
  let rest = value;
  for (const scale of scales) {
    const count = Math.floor(rest / scale.size);
    if (!count) continue;
    rest %= scale.size;
    parts.push(`${underThousand(count)} ${count === 1 ? scale.one : scale.many}`);
  }
  const thousands = Math.floor(rest / 1000);
  if (thousands) {
    parts.push(thousands === 1 ? 'mil' : `${underThousand(thousands)} mil`);
    rest %= 1000;
  }
  if (rest) parts.push(underThousand(rest));
  if (parts.length === 1) return parts[0];
  const last = parts.pop();
  return `${parts.join(', ')} e ${last}`;
}

export function moneyDigitsPtBr(value: number): string {
  const negative = value < 0;
  const cents = Math.round(Math.abs(value) * 100);
  const whole = Math.floor(cents / 100);
  const fraction = String(cents % 100).padStart(2, '0');
  const grouped = String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${negative ? '-' : ''}${grouped},${fraction}`;
}

export function moneyWordsPtBr(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '';
  const centsTotal = Math.round(value * 100);
  const reais = Math.floor(centsTotal / 100);
  const cents = centsTotal % 100;
  const realLabel = reais === 1 ? 'real' : 'reais';
  const centLabel = cents === 1 ? 'centavo' : 'centavos';
  if (reais === 0 && cents === 0) return 'zero real';
  if (cents === 0) return `${integerWordsPtBr(reais)} ${realLabel}`;
  if (reais === 0) return `${integerWordsPtBr(cents)} ${centLabel}`;
  return `${integerWordsPtBr(reais)} ${realLabel} e ${integerWordsPtBr(cents)} ${centLabel}`;
}
