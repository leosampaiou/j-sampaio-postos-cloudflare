import { describe, expect, it } from "vitest";
import {
  calculateSalaryReceiptAmounts,
  integerToPortuguese,
  salaryAmountInWords,
} from "./salaryReceipt";

describe("salaryAmountInWords", () => {
  it.each([
    [1, "um centavo"],
    [100, "um real"],
    [101, "um real e um centavo"],
    [1050, "dez reais e cinquenta centavos"],
    [10000, "cem reais"],
    [
      123456,
      "mil e duzentos e trinta e quatro reais e cinquenta e seis centavos",
    ],
    [100000000, "um milhão de reais"],
  ])("converte %i centavos", (amount, expected) => {
    expect(salaryAmountInWords(amount)).toBe(expected);
  });

  it("converte grupos de milhares e centenas", () => {
    expect(integerToPortuguese(100)).toBe("cem");
    expect(integerToPortuguese(1_201)).toBe("mil e duzentos e um");
    expect(integerToPortuguese(1_234_567)).toBe(
      "um milhão, duzentos e trinta e quatro mil e quinhentos e sessenta e sete"
    );
  });

  it("rejeita valores inválidos", () => {
    expect(() => salaryAmountInWords(0)).toThrow();
    expect(() => salaryAmountInWords(-10)).toThrow();
    expect(() => integerToPortuguese(1_000_000_000)).toThrow();
  });
});

describe("calculateSalaryReceiptAmounts", () => {
  it("calcula o valor líquido com comissão e descontos", () => {
    expect(calculateSalaryReceiptAmounts(300_000, 25_500, 10_500)).toEqual({
      baseAmountCents: 300_000,
      commissionCents: 25_500,
      deductionsCents: 10_500,
      amountCents: 315_000,
    });
  });

  it.each([
    [0, 0, 0],
    [100_000, -1, 0],
    [100_000, 0, -1],
    [100_000, 0, 100_000],
    [2_147_483_648, 0, 0],
  ])("rejeita uma composição inválida: %i / %i / %i", (...values) => {
    expect(() =>
      calculateSalaryReceiptAmounts(
        values[0] as number,
        values[1] as number,
        values[2] as number
      )
    ).toThrow();
  });
});
