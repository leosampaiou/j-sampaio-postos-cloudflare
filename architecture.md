# Arquitetura e direção visual — J Sampaio Postos

## Arquitetura existente

- Frontend: React 19, TypeScript e Vite.
- Navegação: Wouter; a maioria das páginas operacionais/administrativas é composta em `client/src/pages/Home.tsx`, com telas dedicadas em `client/src/pages/`.
- Dados e operações: tRPC, React Query e componentes de domínio já existentes; não fazem parte deste redesign.
- Ícones: Lucide React. CSS global em `client/src/index.css`; overrides de layout e telas em `client/src/redesign.css`; CSS local de vendas em `client/src/pages/ProductSalesPage.css`.
- A ordem de CSS em `client/src/main.tsx` importa `index.css` antes de `redesign.css`, permitindo centralizar ajustes visuais na folha de redesign quando não for necessário alterar estrutura/estado.

## Direção visual aprovada

Interface operacional editorial, limpa e orientada por informação: mostrar primeiro a medida, estado ou tarefa que responde à pergunta principal da tela; apresentar o contexto secundário em listas legíveis e seções simples.

- Princípios: prioridade clara; pouco ruído; leitura rápida; consistência entre áreas e papéis.
- Cores: azul-marinho e amarelo da marca, fundo branco/cinza muito claro, texto escuro e cores semânticas moderadas para sucesso, atenção e erro.
- Layout: cabeçalho de página simples; destaque principal sem cartão; conteúdo restante como linhas/listas com divisores leves; formulários mantêm agrupamento funcional; navegação responsiva.
- Ícones: Lucide, traço fino consistente; sem emojis.
- Interação: manter os mesmos controles e feedbacks, removendo atalhos duplicados quando o mesmo destino/ação já está visível na própria tela.
- Movimento: transições discretas, respeitando `prefers-reduced-motion`.
- Evitar: saudações, degradês decorativos, cartões redundantes, sombras pesadas e contêineres aninhados sem função.

## Limite desta mudança

O trabalho altera a apresentação e, quando necessário, a estrutura visual do frontend. Não deve tocar em banco, schema, migrations, persistência, contratos tRPC, cálculos, autorização de ações ou registros existentes. Nenhuma publicação/deploy está autorizada; o pedido cobre apenas alterações no código, commit e push ao repositório GitHub informado.
