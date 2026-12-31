import {
  normalizeAccessKey,
  isValidAccessKey,
  parseAccessKey,
  suggestFuelType,
  type NfeItem,
  type NfeKeyInfo,
  type ParsedNfe,
} from "../shared/nfe";
import { parseNfeXml, xmlDecimalToCents } from "../shared/nfeXml";
import { parseCurrencyCents } from "../shared/currency";

export type InvoiceLookupResult = {
  accessKey: string;
  keyInfo: NfeKeyInfo;
  issuerName: string | null;
  issuerTradeName?: string | null;
  source: "provider" | "cnpj-registry" | "key-only";
  number: string | null;
  series: string | null;
  issuedAt: string | null;
  totalCents: number | null;
  items: NfeItem[];
  providerConfigured: boolean;
  warnings: string[];
};

const DEFAULT_REGISTRY_URL = "https://brasilapi.com.br/api/cnpj/v1/{cnpj}";
type JsonRecord = Record<string, unknown>;
type ProviderInvoice = Partial<Pick<ParsedNfe, "issuedAt" | "items">> & {
  number: string | null;
  series: string | null;
  totalCents: number | null;
  issuer: ParsedNfe["issuer"];
};
const object = (input: unknown): JsonRecord | null =>
  input !== null && typeof input === "object" && !Array.isArray(input)
    ? (input as JsonRecord)
    : null;

function field(node: unknown, ...keys: string[]): unknown {
  const values = object(node);
  if (!values) return undefined;
  for (const key of keys) {
    const value = values[key];
    if (value !== undefined && value !== null && value !== "") return value;
  }
  return undefined;
}

function text(node: unknown, ...keys: string[]): string | null {
  const value = field(node, ...keys);
  if (typeof value !== "string" && typeof value !== "number") return null;
  return String(value).trim() || null;
}

function normalizeNumber(input: string | null): string | null {
  return input === null
    ? null
    : /^\d+$/.test(input)
      ? String(Number(input))
      : input;
}

function money(input: unknown): number | null {
  if (typeof input === "number") {
    return Number.isSafeInteger(input) && input >= 0
      ? input
      : Number.isFinite(input) &&
          input >= 0 &&
          input <= Number.MAX_SAFE_INTEGER / 100
        ? Math.round(input * 100)
        : null;
  }
  if (typeof input !== "string") return null;
  let normalized = input.trim().replace(/R\$/gi, "").replace(/\s/g, "");
  if (!normalized) return null;
  const groupedCents = parseCurrencyCents(normalized);
  if (groupedCents !== null) return groupedCents;
  if (normalized.includes(",") && normalized.includes(".")) {
    normalized =
      normalized.lastIndexOf(",") > normalized.lastIndexOf(".")
        ? normalized.replace(/\./g, "").replace(",", ".")
        : normalized.replace(/,/g, "");
  } else {
    normalized = normalized.replace(",", ".");
  }
  return xmlDecimalToCents(normalized);
}

function moneyField(node: unknown, ...keys: string[]): number | null {
  for (const key of keys) {
    const value = field(node, key);
    if (value !== undefined) return money(value);
  }
  return null;
}

function quantity(input: unknown): number {
  if (typeof input === "number") {
    return Number.isFinite(input) && input >= 0 ? input : 0;
  }
  if (typeof input !== "string") return 0;
  const normalized = input.trim().replace(",", ".");
  if (!/^\d+(?:\.\d+)?$/.test(normalized)) return 0;
  const result = Number(normalized);
  return Number.isFinite(result) ? result : 0;
}

function invoiceNode(input: unknown, depth = 0): JsonRecord | null {
  const node = object(input);
  if (!node || depth > 4) return null;
  for (const key of [
    "data",
    "dados",
    "nota",
    "nfe",
    "notaFiscal",
    "invoice",
    "nota_fiscal",
  ]) {
    const nested = object(node[key]);
    if (nested) return invoiceNode(nested, depth + 1) ?? nested;
  }
  return node;
}

function embeddedXml(input: unknown): string | null {
  const pending: unknown[] = [input];
  let visited = 0;
  while (pending.length && visited++ < 1000) {
    const node = object(pending.shift());
    if (!node) continue;
    for (const [key, value] of Object.entries(node)) {
      if (
        typeof value === "string" &&
        /^(?:xml|xml_nfe|nfe_xml|nfeXml|xmlNFe)$/i.test(key)
      ) {
        if (value.trimStart().startsWith("<")) return value;
      }
    }
    pending.push(...Object.values(node));
  }
  return null;
}

function providerItem(node: unknown): NfeItem {
  const code = text(node, "codigo", "cProd", "code");
  const description =
    text(node, "descricao", "xProd", "nome", "description") ??
    "Item sem descrição";
  const itemQuantity = quantity(field(node, "quantidade", "qCom", "quantity"));
  const total = moneyField(
    node,
    "totalCents",
    "valor_total_cents",
    "total_cents",
    "vProd",
    "valor_total",
    "valor",
    "total"
  );
  let unitValue = moneyField(
    node,
    "unitValueCents",
    "valor_unitario_cents",
    "valorUnitarioCents",
    "vUnCom",
    "valor_unitario",
    "valorUnitario",
    "unitValue"
  );
  if (unitValue === null && total !== null && itemQuantity > 0)
    unitValue = Math.round(total / itemQuantity);
  const item: NfeItem = {
    code,
    description,
    ncm: text(node, "ncm", "NCM"),
    cfop: text(node, "cfop", "CFOP"),
    unit: text(node, "unidade", "uCom", "unit"),
    quantity: itemQuantity,
    unitValueCents: unitValue ?? 0,
    totalCents:
      total ?? (unitValue !== null ? Math.round(unitValue * itemQuantity) : 0),
    suggestedFuelType: null,
  };
  item.suggestedFuelType = suggestFuelType(item);
  return item;
}

function providerInvoice(node: unknown): Partial<ProviderInvoice> {
  const invoice = invoiceNode(node);
  if (!invoice) return {};
  const emit = field(invoice, "emitente", "emit", "emissor", "supplier");
  const issuer: ParsedNfe["issuer"] = {
    cnpj: text(emit, "cnpj", "CNPJ"),
    name:
      text(emit, "razao_social", "nome", "xNome") ??
      text(invoice, "razao_social", "razaoSocial", "issuerName"),
    tradeName:
      text(emit, "nome_fantasia", "fantasia", "xFant") ??
      text(invoice, "nome_fantasia", "issuerTradeName"),
    uf:
      text(emit, "uf", "UF") ??
      text(field(emit, "endereco", "enderEmit"), "uf", "UF"),
  };
  const rawDate = text(
    invoice,
    "data_emissao",
    "dhEmi",
    "dataEmissao",
    "emissionDate",
    "issuedAt"
  );
  let issuedAt: string | null = null;
  if (rawDate) {
    const date = new Date(
      /^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? `${rawDate}T12:00:00-03:00`
        : rawDate
    );
    if (Number.isFinite(date.getTime())) issuedAt = date.toISOString();
  }
  const rows = field(invoice, "items", "itens", "produtos");
  const items = Array.isArray(rows) ? rows.map(providerItem) : [];
  const total =
    moneyField(
      invoice,
      "totalCents",
      "valor_total_cents",
      "total_cents",
      "vNF",
      "valor_total",
      "valorTotal",
      "total",
      "valor"
    ) ??
    (items.length
      ? items.reduce((sum, item) => sum + item.totalCents, 0)
      : null);
  return {
    number: normalizeNumber(
      text(invoice, "numero", "nNF", "number", "numero_nota")
    ),
    series: normalizeNumber(text(invoice, "serie", "sNF", "series")),
    issuedAt,
    issuer,
    totalCents: total !== null && Number.isSafeInteger(total) ? total : null,
    items,
  };
}

function parseProviderBody(
  body: string,
  contentType: string,
  warnings: string[]
): Partial<ProviderInvoice> {
  if (/xml/i.test(contentType) || body.trimStart().startsWith("<")) {
    try {
      const parsed = parseNfeXml(body);
      warnings.push(...parsed.warnings.map(warning => `Provedor: ${warning}`));
      return { ...parsed, issuer: parsed.issuer };
    } catch (error) {
      warnings.push(
        `Provedor não retornou XML de NF-e válido: ${error instanceof Error ? error.message : "conteúdo inválido"}`
      );
      return {};
    }
  }
  let data: unknown;
  try {
    data = JSON.parse(body);
  } catch {
    warnings.push("O provedor não retornou JSON nem XML válido.");
    return {};
  }
  const xml = embeddedXml(data);
  if (xml) {
    try {
      const parsed = parseNfeXml(xml);
      warnings.push(...parsed.warnings.map(warning => `Provedor: ${warning}`));
      return { ...parsed, issuer: parsed.issuer };
    } catch (error) {
      warnings.push(
        `XML retornado pelo provedor inválido: ${error instanceof Error ? error.message : "conteúdo inválido"}`
      );
    }
  }
  const result = providerInvoice(data);
  const root = object(data);
  if (root && !result.issuer?.name) {
    result.issuer = {
      cnpj: result.issuer?.cnpj ?? null,
      tradeName:
        result.issuer?.tradeName ??
        text(root, "nome_fantasia", "issuerTradeName"),
      uf: result.issuer?.uf ?? null,
      name: text(root, "razao_social", "razaoSocial", "xNome", "issuerName"),
    };
  }
  return result;
}

export async function lookupInvoiceByKey(
  accessKey: string,
  options?: {
    fetchImpl?: typeof fetch;
    providerUrl?: string | null;
    providerToken?: string | null;
    registryUrl?: string | null;
  }
): Promise<InvoiceLookupResult> {
  const key = normalizeAccessKey(accessKey);
  if (!key || !isValidAccessKey(key))
    throw new Error("Chave de acesso inválida.");
  const keyInfo = parseAccessKey(key);
  if (!keyInfo) throw new Error("Chave de acesso inválida.");
  const fetchImpl = options?.fetchImpl ?? globalThis.fetch;
  const warnings: string[] = [];
  const addWarning = (message: string) => {
    if (!warnings.includes(message)) warnings.push(message);
  };
  let provider: Partial<ProviderInvoice> = {};
  const providerUrl = options?.providerUrl?.trim() || null;
  if (providerUrl) {
    if (!providerUrl.includes("{key}")) {
      addWarning("A URL do provedor deve conter o marcador {key}.");
    } else {
      try {
        const url = providerUrl.replace("{key}", encodeURIComponent(key));
        const headers = new Headers({
          Accept: "application/json, application/xml, text/xml",
        });
        if (options?.providerToken)
          headers.set("Authorization", `Bearer ${options.providerToken}`);
        const response = await fetchImpl(url, {
          method: "GET",
          headers,
          signal: AbortSignal.timeout(6000),
        });
        if (!response.ok) {
          addWarning(
            `O provedor de notas não respondeu corretamente (HTTP ${response.status}).`
          );
        } else {
          const body = await response.text();
          provider = parseProviderBody(
            body,
            response.headers.get("content-type") ?? "",
            warnings
          );
        }
      } catch {
        addWarning("Não foi possível consultar o provedor de notas fiscais.");
      }
    }
  }
  let issuerName = provider.issuer?.name ?? null;
  let issuerTradeName = provider.issuer?.tradeName ?? null;
  const registryUrl =
    options?.registryUrl ??
    process.env.CNPJ_REGISTRY_URL ??
    DEFAULT_REGISTRY_URL;
  if (!issuerName && keyInfo.issuerCnpj && registryUrl.trim()) {
    if (!registryUrl.includes("{cnpj}")) {
      addWarning("A URL do cadastro de CNPJ deve conter o marcador {cnpj}.");
    } else {
      try {
        const response = await fetchImpl(
          registryUrl.replace("{cnpj}", encodeURIComponent(keyInfo.issuerCnpj)),
          {
            method: "GET",
            headers: { Accept: "application/json" },
            signal: AbortSignal.timeout(6000),
          }
        );
        if (!response.ok) {
          addWarning("O cadastro de CNPJ não respondeu corretamente.");
        } else {
          const data: unknown = await response.json();
          issuerName = text(
            data,
            "razao_social",
            "razaoSocial",
            "nome",
            "name"
          );
          issuerTradeName ??= text(
            data,
            "nome_fantasia",
            "nomeFantasia",
            "tradeName"
          );
        }
      } catch {
        addWarning("Não foi possível consultar a razão social do emitente.");
      }
    }
  }
  const items = Array.isArray(provider.items) ? provider.items : [];
  return {
    accessKey: key,
    keyInfo,
    issuerName,
    issuerTradeName,
    source: items.length
      ? "provider"
      : issuerName
        ? "cnpj-registry"
        : "key-only",
    number: provider.number ?? keyInfo.number,
    series: provider.series ?? keyInfo.series,
    issuedAt: provider.issuedAt ?? null,
    totalCents: provider.totalCents ?? null,
    items,
    providerConfigured: Boolean(providerUrl),
    warnings,
  };
}
