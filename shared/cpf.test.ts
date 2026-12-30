import { describe, expect, it } from "vitest";
import { formatCpf, isValidCpf, normalizeCpf } from "./cpf";

describe("CPF", () => {
  it("normaliza e formata sem perder zeros à esquerda", () => {
    expect(normalizeCpf("012.345.678-90")).toBe("01234567890");
    expect(formatCpf("01234567890")).toBe("012.345.678-90");
  });

  it("valida os dígitos verificadores e rejeita sequências repetidas", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(isValidCpf("529.982.247-24")).toBe(false);
    expect(isValidCpf("1234")).toBe(false);
  });
});
