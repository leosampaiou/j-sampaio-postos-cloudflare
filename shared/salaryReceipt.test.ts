import { describe, expect, it } from "vitest";
import { integerToPortuguese, salaryAmountInWords } from "./salaryReceipt";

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
