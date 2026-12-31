const units = [
  "zero",
  "um",
  "dois",
  "três",
  "quatro",
  "cinco",
  "seis",
  "sete",
  "oito",
  "nove",
];
const teens = [
  "dez",
  "onze",
  "doze",
  "treze",
  "quatorze",
  "quinze",
  "dezesseis",
  "dezessete",
  "dezoito",
  "dezenove",
];
const tens = [
  "",
  "",
  "vinte",
  "trinta",
  "quarenta",
  "cinquenta",
  "sessenta",
  "setenta",
  "oitenta",
  "noventa",
];
const hundreds = [
  "",
  "cento",
  "duzentos",
  "trezentos",
  "quatrocentos",
  "quinhentos",
  "seiscentos",
  "setecentos",
  "oitocentos",
  "novecentos",
];

function underThousand(value: number): string {
  if (value < 10) return units[value];
  if (value < 20) return teens[value - 10];
  if (value < 100) {
    const remainder = value % 10;
    return `${tens[Math.floor(value / 10)]}${remainder ? ` e ${units[remainder]}` : ""}`;
  }
  if (value === 100) return "cem";
  const remainder = value % 100;
  return `${hundreds[Math.floor(value / 100)]}${remainder ? ` e ${underThousand(remainder)}` : ""}`;
}

export function integerToPortuguese(value: number): string {
  if (!Number.isSafeInteger(value) || value < 0 || value > 999_999_999)
    throw new RangeError("Valor fora do limite suportado.");
  if (value < 1_000) return underThousand(value);

  const millions = Math.floor(value / 1_000_000);
  const thousands = Math.floor((value % 1_000_000) / 1_000);
  const remainder = value % 1_000;
  const parts: string[] = [];
  if (millions)
    parts.push(
      `${underThousand(millions)} ${millions === 1 ? "milhão" : "milhões"}`
    );
  if (thousands)
    parts.push(
      `${thousands === 1 ? "mil" : `${underThousand(thousands)} mil`}`
    );
  if (remainder) parts.push(underThousand(remainder));
  if (parts.length === 1) return parts[0];
  if (parts.length === 2) return `${parts[0]} e ${parts[1]}`;
  return `${parts[0]}, ${parts[1]} e ${parts[2]}`;
}

export function salaryAmountInWords(amountCents: number): string {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0)
    throw new RangeError("O valor deve ser positivo e expresso em centavos.");
  const reais = Math.floor(amountCents / 100);
  const centavos = amountCents % 100;
  const parts: string[] = [];
  if (reais > 0) {
    const millionAmount = reais >= 1_000_000 && reais % 1_000_000 === 0;
    const currencyWord = reais === 1 ? "real" : "reais";
    parts.push(
      `${integerToPortuguese(reais)}${millionAmount ? " de" : ""} ${currencyWord}`
    );
  }
  if (centavos > 0)
    parts.push(
      `${integerToPortuguese(centavos)} ${centavos === 1 ? "centavo" : "centavos"}`
    );
  if (!parts.length) return "zero real";
  return parts.join(" e ");
}

export const MAX_SALARY_RECEIPT_AMOUNT_CENTS = 2_147_483_647;

export type SalaryReceiptAmounts = {
  baseAmountCents: number;
  commissionCents: number;
  deductionsCents: number;
  amountCents: number;
};

export function calculateSalaryReceiptAmounts(
  baseAmountCents: number,
  commissionCents: number,
  deductionsCents: number
): SalaryReceiptAmounts {
  const components = [baseAmountCents, commissionCents, deductionsCents];
  if (
    components.some(
      amount =>
        !Number.isSafeInteger(amount) ||
        amount < 0 ||
        amount > MAX_SALARY_RECEIPT_AMOUNT_CENTS
    ) ||
    baseAmountCents === 0
  )
    throw new RangeError(
      "Informe valores válidos para salário, comissão e descontos."
    );

  const amountCents = baseAmountCents + commissionCents - deductionsCents;
  if (
    !Number.isSafeInteger(amountCents) ||
    amountCents <= 0 ||
    amountCents > MAX_SALARY_RECEIPT_AMOUNT_CENTS
  )
    throw new RangeError(
      "O valor líquido precisa ser maior que zero e válido."
    );

  return {
    baseAmountCents,
    commissionCents,
    deductionsCents,
    amountCents,
  };
}
