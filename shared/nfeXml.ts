import { XMLParser } from "fast-xml-parser";
import {
  normalizeAccessKey,
  parseAccessKey,
  suggestFuelType,
  type NfeItem,
  type ParsedNfe,
} from "./nfe";

const MAX_XML_CHARACTERS = 2_000_000;
type XmlRecord = Record<string, unknown>;

const invalidXml = (): never => {
  throw new Error("XML não é uma NF-e válida.");
};

const isRecord = (value: unknown): value is XmlRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const record = (value: unknown): XmlRecord | null =>
  isRecord(value) ? value : null;

const asArray = (value: unknown): unknown[] =>
  value === undefined || value === null
    ? []
    : Array.isArray(value)
      ? value
      : [value];

function value(node: unknown, key: string): string | null {
  const fields = record(node);
  const found = fields?.[key];
  if (found === undefined || found === null || typeof found === "object")
    return null;
  const result = String(found).trim();
  return result || null;
}

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  removeNSPrefix: true,
  parseTagValue: false,
  trimValues: true,
});

export function xmlDecimalToCents(input: unknown): number | null {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const raw = String(input).trim();
  if (!/^\d+(?:[.,]\d+)?$/.test(raw)) return null;
  const normalized = raw.replace(",", ".");
  const [whole, fraction = ""] = normalized.split(".");
  const cents =
    Number(whole) * 100 + Number(fraction.slice(0, 2).padEnd(2, "0"));
  const rounded = cents + (Number(fraction[2] ?? "0") >= 5 ? 1 : 0);
  return Number.isSafeInteger(rounded) && rounded >= 0 ? rounded : null;
}

function xmlQuantity(input: unknown): number | null {
  const raw = value({ input }, "input");
  if (raw === null || !/^\d+(?:[.,]\d+)?$/.test(raw)) return null;
  const quantity = Number(raw.replace(",", "."));
  return Number.isFinite(quantity) &&
    quantity >= 0 &&
    Number.isSafeInteger(quantity * 1000)
    ? quantity
    : null;
}

function digits(input: unknown): string | null {
  if (typeof input !== "string" && typeof input !== "number") return null;
  const normalized = String(input).replace(/\D/g, "");
  return normalized || null;
}

function parseXmlDocument(xml: string): unknown {
  if (
    typeof xml !== "string" ||
    !xml.trim() ||
    xml.length > MAX_XML_CHARACTERS
  ) {
    invalidXml();
  }
  if (/<!\s*(?:DOCTYPE|ENTITY)\b/i.test(xml)) {
    throw new Error("XML com DTD ou entidades externas não é permitido.");
  }
  try {
    const parsed = parser.parse(xml) as unknown;
    if (!isRecord(parsed) || Object.keys(parsed).length === 0) invalidXml();
    return parsed;
  } catch {
    invalidXml();
  }
}

function nfeRoot(parsed: unknown): XmlRecord {
  const fields = record(parsed);
  const procedure = record(fields?.nfeProc);
  const candidate = procedure?.NFe ?? fields?.NFe;
  const nfe = record(Array.isArray(candidate) ? candidate[0] : candidate);
  if (!nfe) throw new Error("XML não é uma NF-e válida.");
  return nfe;
}

function issuedAt(node: XmlRecord | null, warnings: string[]): string | null {
  const dateTime = value(node, "dhEmi");
  if (dateTime) {
    const validShape =
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(
        dateTime
      );
    const date = new Date(dateTime);
    if (validShape && Number.isFinite(date.getTime()))
      return date.toISOString();
    warnings.push(
      "A data/hora de emissão da NF-e é inválida ou não possui fuso horário."
    );
    return null;
  }
  const dateOnly = value(node, "dEmi");
  if (dateOnly) {
    const validShape = /^\d{4}-\d{2}-\d{2}$/.test(dateOnly);
    const date = new Date(`${dateOnly}T12:00:00-03:00`);
    if (
      validShape &&
      Number.isFinite(date.getTime()) &&
      date.toISOString().slice(0, 10) === dateOnly
    ) {
      return date.toISOString();
    }
    warnings.push("A data de emissão da NF-e é inválida.");
  }
  return null;
}

function parseItem(node: unknown, warnings: string[], index: number): NfeItem {
  const det = record(node);
  const prod = record(det?.prod);
  if (!prod) throw new Error("XML não é uma NF-e válida.");
  const quantity = xmlQuantity(prod.qCom);
  if (quantity === null)
    warnings.push(`Quantidade inválida no item ${index + 1}.`);
  const unitValueCents = xmlDecimalToCents(prod.vUnCom);
  if (unitValueCents === null)
    warnings.push(`Valor unitário inválido no item ${index + 1}.`);
  let totalCents = xmlDecimalToCents(prod.vProd);
  if (totalCents === null) {
    warnings.push(
      `Valor total ausente no item ${index + 1}; usei quantidade × valor unitário.`
    );
    totalCents =
      unitValueCents === null || quantity === null
        ? 0
        : Math.round(unitValueCents * quantity);
    if (!Number.isSafeInteger(totalCents)) totalCents = 0;
  }
  const description = value(prod, "xProd");
  if (!description) warnings.push(`O item ${index + 1} não possui descrição.`);
  const result: NfeItem = {
    code: value(prod, "cProd"),
    description: description ?? "Item sem descrição",
    ncm: digits(value(prod, "NCM")),
    cfop: digits(value(prod, "CFOP")),
    unit: value(prod, "uCom"),
    quantity: quantity ?? 0,
    unitValueCents: unitValueCents ?? 0,
    totalCents: totalCents ?? 0,
    suggestedFuelType: null,
  };
  result.suggestedFuelType = suggestFuelType(result);
  return result;
}

export function parseNfeXml(xml: string): ParsedNfe {
  const parsed = parseXmlDocument(xml);
  const nfe = nfeRoot(parsed);
  const infNFe = record(nfe.infNFe);
  const ide = record(infNFe?.ide);
  const number = value(ide, "nNF");
  const series = value(ide, "serie");
  const model = value(ide, "mod");
  if (
    !infNFe ||
    !ide ||
    !number ||
    !series ||
    !model ||
    asArray(infNFe.det).length === 0
  ) {
    throw new Error("XML não é uma NF-e válida.");
  }
  const warnings: string[] = [];
  const accessKey = findAccessKey(parsed);
  const keyInfo = accessKey ? parseAccessKey(accessKey) : null;
  if (accessKey && !keyInfo?.valid)
    warnings.push("Dígito verificador da chave de acesso inválido.");
  if (!accessKey) warnings.push("A chave de acesso não foi encontrada no XML.");
  const emit = record(infNFe.emit);
  const dest = record(infNFe.dest);
  const recipient = value(dest, "CNPJ") ?? value(dest, "CPF");
  const issuerCnpj = digits(value(emit, "CNPJ"));
  if (emit && !issuerCnpj)
    warnings.push("O CNPJ do emitente está ausente ou inválido.");
  const items = asArray(infNFe.det).map((item, index) =>
    parseItem(item, warnings, index)
  );
  const itemsTotal = items.reduce((sum, item) => sum + item.totalCents, 0);
  const totals = record(record(infNFe.total)?.ICMSTot);
  const declaredTotal = xmlDecimalToCents(totals?.vNF);
  if (totals?.vNF !== undefined && declaredTotal === null)
    warnings.push("O valor total informado na NF-e é inválido.");
  if (declaredTotal !== null && Math.abs(declaredTotal - itemsTotal) > 1) {
    warnings.push(
      "O valor total da NF-e difere da soma dos itens; confira frete, descontos e impostos."
    );
  }
  return {
    accessKey,
    keyInfo,
    number: String(Number(number)),
    series: String(Number(series)),
    model,
    issuedAt: issuedAt(ide, warnings),
    issuer: {
      cnpj: issuerCnpj,
      name: value(emit, "xNome"),
      tradeName: value(emit, "xFant"),
      uf: value(record(emit?.enderEmit), "UF"),
    },
    recipientCnpj: digits(recipient),
    totalCents:
      declaredTotal ?? (Number.isSafeInteger(itemsTotal) ? itemsTotal : 0),
    items,
    warnings,
  };
}

function findAccessKey(parsed: unknown): string | null {
  try {
    const pending: unknown[] = [parsed];
    let visited = 0;
    while (pending.length && visited++ < 1000) {
      const node = record(pending.shift());
      if (!node) continue;
      const infNFe = record(node.infNFe);
      const identifier = infNFe?.["@_Id"];
      if (typeof identifier === "string") {
        const key = normalizeAccessKey(identifier);
        if (key) return key;
      }
      const protocol = record(node.infProt);
      const protocolKey = protocol?.chNFe;
      if (
        typeof protocolKey === "string" &&
        /^\d{44}$/.test(protocolKey.trim())
      ) {
        return protocolKey.trim();
      }
      pending.push(...Object.values(node));
    }
  } catch {
    return null;
  }
  return null;
}

export function extractAccessKeyFromXml(xml: string): string | null {
  try {
    return findAccessKey(parseXmlDocument(xml));
  } catch {
    // Key extraction is optional for prefill; parsing errors remain in parseNfeXml.
  }
  return null;
}
