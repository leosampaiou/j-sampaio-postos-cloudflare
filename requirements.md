# Requisitos de interface — J Sampaio Postos

Este documento complementa os requisitos de produto preservados em `TODO.md` e registra a solicitação de redesign de 29/12/2026.

## Escopo

Redesenhar visualmente todas as telas existentes da aplicação — entrada/autenticação, visão geral, fechamentos, histórico, vendas e produtos, estoque e tanques, divergências, relatórios, equipe, usuários, configurações e auditoria — mantendo os fluxos, permissões e informações atuais.

## Hierarquia visual solicitada

- Em cada tela, colocar no topo e em maior destaque a informação ou tarefa mais importante daquela tela, apresentada diretamente no espaço da página, sem um cartão envolvendo o destaque principal.
- Organizar as informações restantes abaixo, em listas, seções e linhas simples, na ordem de importância e com separadores discretos quando úteis.
- Não envolver indicadores de destaque em cartões decorativos; manter cartões apenas quando necessários a uma interação (por exemplo, formulário ou modal), sem transformar cada linha de informação em um card.
- Remover saudações, emojis e fundos em degradê roxo. Evitar degradês decorativos em geral.
- Remover ações repetidas na mesma tela quando a ação já estiver claramente disponível no conteúdo visível ou na navegação persistente. Não retirar fluxos ou recursos únicos.
- Usar ícones de traço fino de uma única família visual, mantendo consistência de tamanho, espessura e alinhamento.
- Manter a identidade J. Sampaio com azul-marinho, amarelo de destaque, fundos neutros e cores semânticas para estados.
- Aplicar o padrão em desktop e mobile, respeitando áreas seguras, escala de texto do aparelho, leitura, acessibilidade e navegação por teclado.

## Integridade de dados e comportamento

- Não alterar, apagar, converter, semear ou migrar dados existentes.
- Não alterar schema, banco de dados, migrations, contratos de API, regras de negócio, cálculos, filtros, exportações ou conteúdo de documentos fiscais/relatórios.
- Preservar todas as funcionalidades, ações únicas, validações, estados de carregamento/erro/vazio, papéis de acesso e fluxos de fechamento, venda, estoque, conferência e auditoria.
- A mudança é de apresentação e organização visual; qualquer simplificação deve manter acessíveis os dados e ações que já existem.

## Entrega

- Validar tipagem, build e testes existentes que forem aplicáveis.
- Fazer commit e push para `leosampaiou/j-sampaio-postos-cloudflare:main`, sem force-push e sem publicar/deployar a aplicação.
