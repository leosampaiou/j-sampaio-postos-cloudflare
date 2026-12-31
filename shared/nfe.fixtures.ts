export function makeNfeAccessKey(prefix: string): string {
  if (!/^\d{43}$/.test(prefix))
    throw new Error("O prefixo da chave deve ter 43 dígitos.");
  let sum = 0;
  for (let index = 0; index < 43; index++) {
    sum += Number(prefix[42 - index]) * (2 + (index % 8));
  }
  const remainder = sum % 11;
  return `${prefix}${remainder < 2 ? 0 : 11 - remainder}`;
}

export const FUEL_INVOICE_KEY = makeNfeAccessKey(
  "3526121234567800019555001000012345187654321"
);
export const NON_FUEL_INVOICE_KEY = makeNfeAccessKey(
  "3526121234567800019555002000054321112345678"
);

export const FUEL_NFE_XML = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <NFe>
    <infNFe Id="NFe${FUEL_INVOICE_KEY}" versao="4.00">
      <ide>
        <cUF>35</cUF><cNF>87654321</cNF><natOp>VENDA DE COMBUSTÍVEL</natOp>
        <mod>55</mod><serie>1</serie><nNF>12345</nNF>
        <dhEmi>2026-12-17T12:00:00-03:00</dhEmi><tpNF>1</tpNF>
        <idDest>1</idDest><cMunFG>3550308</cMunFG><tpImp>1</tpImp>
        <tpEmis>1</tpEmis><cDV>${FUEL_INVOICE_KEY[43]}</cDV><tpAmb>2</tpAmb>
        <finNFe>1</finNFe><indFinal>1</indFinal><indPres>1</indPres>
      </ide>
      <emit>
        <CNPJ>12.345.678/0001-95</CNPJ><xNome>Distribuidora de Combustíveis Paulista Ltda</xNome>
        <xFant>Distribuidora Paulista</xFant><IE>123456789012</IE>
        <enderEmit><xLgr>Rua do Posto</xLgr><nro>100</nro><xBairro>Centro</xBairro><cMun>3550308</cMun><xMun>São Paulo</xMun><UF>SP</UF><CEP>01001000</CEP></enderEmit>
      </emit>
      <dest><CNPJ>45.678.901/0001-23</CNPJ><xNome>Posto J Sampaio Ltda</xNome><indIEDest>1</indIEDest></dest>
      <det nItem="1">
        <prod><cProd>GAS001</cProd><cEAN>SEM GTIN</cEAN><xProd>GASOLINA COMUM</xProd><NCM>27101259</NCM><CFOP>5405</CFOP><uCom>L</uCom><qCom>1000.0000</qCom><vUnCom>5.7500</vUnCom><vProd>5750.00</vProd><indTot>1</indTot></prod>
        <imposto><ICMS><ICMS90><orig>0</orig><CST>90</CST><vICMS>689.00</vICMS></ICMS90></ICMS><PIS><PISAliq><vPIS>93.44</vPIS></PISAliq></PIS></imposto>
      </det>
      <det nItem="2">
        <prod><cProd>DSL010</cProd><cEAN>SEM GTIN</cEAN><xProd>ÓLEO DIESEL S10</xProd><NCM>27101932</NCM><CFOP>5405</CFOP><uCom>LTR</uCom><qCom>500.0000</qCom><vUnCom>6.1000</vUnCom><vProd>3050.00</vProd><indTot>1</indTot></prod>
        <imposto><ICMS><ICMS90><orig>0</orig><CST>90</CST><vICMS>344.65</vICMS></ICMS90></ICMS></imposto>
      </det>
      <total><ICMSTot><vBC>8800.00</vBC><vICMS>1033.65</vICMS><vProd>8800.00</vProd><vNF>8800.00</vNF></ICMSTot></total>
      <transp><modFrete>9</modFrete></transp>
      <infAdic><infCpl>Combustíveis destinados ao abastecimento interno do posto.</infCpl></infAdic>
    </infNFe>
  </NFe>
  <protNFe versao="4.00"><infProt><chNFe>${FUEL_INVOICE_KEY}</chNFe><nProt>135260000000001</nProt><cStat>100</cStat></infProt></protNFe>
</nfeProc>
`;

export const NON_FUEL_NFE_XML = `<NFe>
  <infNFe Id="NFe${NON_FUEL_INVOICE_KEY}" versao="4.00">
    <ide>
      <cUF>35</cUF><cNF>12345678</cNF><natOp>VENDA DE MERCADORIA</natOp>
      <mod>55</mod><serie>2</serie><nNF>54321</nNF><dEmi>2026-12-18</dEmi><tpEmis>1</tpEmis>
    </ide>
    <emit><CNPJ>12345678000195</CNPJ><xNome>Distribuidora de Peças e Lubrificantes Ltda</xNome><enderEmit><UF>SP</UF></enderEmit></emit>
    <dest><CPF>529.982.247-25</CPF><xNome>Consumidor final</xNome></dest>
    <det nItem="1">
      <prod><cProd>FILTRO01</cProd><xProd>FILTRO DE ÓLEO PARA MOTOR DIESEL</xProd><NCM>84212300</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>1.0000</qCom><vUnCom>123.4500</vUnCom><vProd>123.45</vProd><indTot>1</indTot></prod>
      <imposto><ICMS><ICMS00><CST>00</CST><vICMS>22.22</vICMS></ICMS00></ICMS></imposto>
    </det>
    <total><ICMSTot><vNF>123.45</vNF></ICMSTot></total>
    <transp><modFrete>9</modFrete></transp>
    <infAdic><infCpl>Nota sem destinatário para fins de imposto e DIFAL.</infCpl></infAdic>
  </infNFe>
</NFe>
`;
