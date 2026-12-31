import { FUEL_TYPES, type FuelType } from "./fuel";

const UFS: Record<string, { code: string; name: string }> = {
  "11": { code: "RO", name: "Rondônia" },
  "12": { code: "AC", name: "Acre" },
  "13": { code: "AM", name: "Amazonas" },
  "14": { code: "RR", name: "Roraima" },
  "15": { code: "PA", name: "Pará" },
  "16": { code: "AP", name: "Amapá" },
  "17": { code: "TO", name: "Tocantins" },
  "21": { code: "MA", name: "Maranhão" },
  "22": { code: "PI", name: "Piauí" },
  "23": { code: "CE", name: "Ceará" },
  "24": { code: "RN", name: "Rio Grande do Norte" },
  "25": { code: "PB", name: "Paraíba" },
  "26": { code: "PE", name: "Pernambuco" },
  "27": { code: "AL", name: "Alagoas" },
  "28": { code: "SE", name: "Sergipe" },
  "29": { code: "BA", name: "Bahia" },
  "31": { code: "MG", name: "Minas Gerais" },
  "32": { code: "ES", name: "Espírito Santo" },
  "33": { code: "RJ", name: "Rio de Janeiro" },
  "35": { code: "SP", name: "São Paulo" },
  "41": { code: "PR", name: "Paraná" },
  "42": { code: "SC", name: "Santa Catarina" },
  "43": { code: "RS", name: "Rio Grande do Sul" },
  "50": { code: "MS", name: "Mato Grosso do Sul" },
  "51": { code: "MT", name: "Mato Grosso" },
  "52": { code: "GO", name: "Goiás" },
  "53": { code: "DF", name: "Distrito Federal" },
};

const EMISSION_TYPES: Record<string, string> = {
  "1": "Normal",
  "2": "FS-DA",
  "3": "Regime especial",
  "4": "EPEC",
  "5": "Devolução",
  "6": "Desconhecimento",
  "7": "Desconhecido",
  "8": "FS-DA",
  "9": "Off-line",
};

export type NfeKeyInfo = {
  key: string;
  uf: string;
  ufName: string;
  issuedYear: number;
  issuedMonth: number;
  issuerCnpj: string;
  model: "55" | "65" | string;
  series: string;
  number: string;
  emissionType: string;
  checkDigit: string;
  valid: boolean;
};

export function normalizeAccessKey(input: string): string | null {
  if (typeof input !== "string") return null;
  const text = input.trim();
  if (!text) return null;

  // QR-code p= contains additional query-like fields separated by pipes.
  // Decode before parsing so an encoded key is accepted as well.
  const decoded = (value: string) => {
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  };
  const urlCandidates = [text, decoded(text)];
  for (const candidate of urlCandidates) {
    try {
      const url = new URL(candidate);
      for (const name of ["p", "chave"]) {
        const value = url.searchParams.get(name);
        const key = value?.split("|")[0]?.match(/^\d{44}$/)?.[0];
        if (key) return key;
      }
    } catch {
      // Barcode labels and URNs without a URL parser are handled below.
    }
  }

  for (const candidate of urlCandidates) {
    const query = candidate.match(/[?&](?:p|chave)=([^&\s]+)/i)?.[1];
    const key =
      query &&
      decoded(query)
        .split("|")[0]
        ?.match(/^\d{44}$/)?.[0];
    if (key) return key;
  }

  // DANFE labels normally print eleven four-digit groups, possibly with CR/LF.
  // Check the grouped form first to avoid combining an unrelated URN prefix.
  const grouped = text.match(/(?:^|\s)(\d{4}(?:[ \t\r\n]+\d{4}){10})(?=$|\s)/);
  if (grouped) return grouped[1].replace(/\s/g, "");

  const compact = text.match(/(?:^|\D)(\d{44})(?!\d)/);
  if (compact) return compact[1];

  const digits = text.replace(/\D/g, "");
  return digits.length === 44 ? digits : null;
}

export function isValidAccessKey(key: string): boolean {
  if (!/^\d{44}$/.test(key)) return false;
  const weights = [2, 3, 4, 5, 6, 7, 8, 9];
  let sum = 0;
  for (let index = 0; index < 43; index++) {
    sum += Number(key[42 - index]) * weights[index % weights.length];
  }
  const remainder = sum % 11;
  const digit = remainder < 2 ? 0 : 11 - remainder;
  return digit === Number(key[43]);
}

export function parseAccessKey(key: string): NfeKeyInfo | null {
  if (!/^\d{44}$/.test(key)) return null;
  const ufCode = key.slice(0, 2);
  const uf = UFS[ufCode];
  const model = key.slice(20, 22);
  return {
    key,
    uf: uf?.code ?? "",
    ufName: uf?.name ?? "",
    issuedYear: 2000 + Number(key.slice(2, 4)),
    issuedMonth: Number(key.slice(4, 6)),
    issuerCnpj: key.slice(6, 20),
    model,
    series: String(Number(key.slice(22, 25))),
    number: String(Number(key.slice(25, 34))),
    emissionType: EMISSION_TYPES[key[34]] ?? key[34],
    checkDigit: key[43],
    valid: isValidAccessKey(key),
  };
}

export function formatInvoiceLabel(
  k: Pick<NfeKeyInfo, "model" | "series" | "number">
): string {
  const model =
    k.model === "65" ? "NFC-e" : k.model === "55" ? "NF-e" : `NF ${k.model}`;
  return `${model} ${k.number} · série ${k.series}`;
}

export type NfeItem = {
  code: string | null;
  description: string;
  ncm: string | null;
  cfop: string | null;
  unit: string | null;
  quantity: number;
  unitValueCents: number;
  totalCents: number;
  suggestedFuelType: FuelType | null;
};

export type ParsedNfe = {
  accessKey: string | null;
  keyInfo: NfeKeyInfo | null;
  number: string;
  series: string;
  model: string;
  issuedAt: string | null;
  issuer: {
    cnpj: string | null;
    name: string | null;
    tradeName: string | null;
    uf: string | null;
  };
  recipientCnpj: string | null;
  totalCents: number;
  items: NfeItem[];
  warnings: string[];
};

export function suggestFuelType(item: {
  description?: string | null;
  ncm?: string | null;
  unit?: string | null;
}): FuelType | null {
  const ncm = item.ncm?.replace(/\D/g, "") ?? "";
  if (!/^2710(?:12|19|20)/.test(ncm)) return null;
  const unit = item.unit
    ?.normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toUpperCase();
  if (!unit || !["L", "LT", "LITRO", "LITROS", "LTR", "LTS"].includes(unit)) {
    return null;
  }
  const description = (item.description ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  if (!description) return null;
  // Do not infer a type for higher-grade gasoline, ethanol or Arla.
  if (/aditivad|premium|podium|\betanol\b|\barla\b/.test(description)) {
    return null;
  }
  const type: FuelType | null =
    /\bgasolina\b.*\bcomum\b/.test(description) ||
    /\bgasolina\s+c(?:\s|$)/.test(description)
      ? "gasolina_comum"
      : /\b(?:diesel|ol)\b.*\b(?:s|bs)10\b/.test(description)
        ? "diesel_s10"
        : null;
  return type && FUEL_TYPES.includes(type) ? type : null;
}
