export function normalizeCpf(value: string): string {
  return value.replace(/\D/g, "");
}

export function isValidCpf(value: string): boolean {
  const cpf = normalizeCpf(value);
  if (!/^\d{11}$/.test(cpf) || /^([0-9])\1{10}$/.test(cpf)) return false;

  const digits = [...cpf].map(Number);
  const checkDigit = (length: number, weight: number) => {
    const sum = digits
      .slice(0, length)
      .reduce((total, digit, index) => total + digit * (weight - index), 0);
    const remainder = (sum * 10) % 11;
    return remainder === 10 ? 0 : remainder;
  };
  return checkDigit(9, 10) === digits[9] && checkDigit(10, 11) === digits[10];
}

export function formatCpf(value: string): string {
  const cpf = normalizeCpf(value).slice(0, 11);
  return cpf
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/(\d{3})(\d{1,2})$/, "$1-$2");
}
