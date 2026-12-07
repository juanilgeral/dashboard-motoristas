# Dashboard de Motoristas — índice comparativo

Dashboard responsivo que lê a planilha publicada do Google Sheets e apresenta um ranking comparativo. O app calcula no navegador e não altera a planilha.

## Filtros disponíveis
- **Período:** mês atual, todo o período ou qualquer mês encontrado nos dados carregados.
- **Operação:** todas, HT, CV, TL, LS ou GR.
- **Top:** exibe 5, 10, 15 ou 20 motoristas.

## Como o índice é calculado
Cada componente é normalizado em relação ao maior valor do componente entre os motoristas no recorte selecionado. O resultado é um **índice comparativo de 0 a 100**, não um percentual de meta, produtividade absoluta ou regra de premiação.

- **Viagens ponderadas (22,5%)**: mantém a contagem por linha e os pesos existentes de reposição (0,1) e veículo (Truck 1,3; Toco 1,1; 3/4 1,0).
- **Destinos ponderados (22,5%)**: conserva a divisão de destinos separados por `/` e os mesmos pesos existentes.
- **KM ponderado (22,5%)**: mantém a quilometragem e os pesos existentes.
- **Dias +1 (22,5%)**: mantém a regra anterior de mais de uma linha no dia, desde que exista ao menos uma linha não classificada como reposição.
- **Jornada extra produtiva (10%)**: conta dias em que o período entre o primeiro `PONTO_ON_MOT.` e o último `PONTO_OFF_MOT.` ultrapassa 9 horas corridas **e** há mais de uma saída produtiva do CD. O intervalo de almoço não é subtraído novamente, pois a regra usa o tempo corrido entre os pontos.

Para o bônus, uma saída produtiva exige horário válido em `SAÍDA_VEÍCULO_CD` e destino de produção. Saídas identificadas como `RESERVA`, reposição ou deslocamento logístico (incluindo CD, GB, garagem, transferência, remanejamento, abastecimento, manutenção, oficina ou pátio) não contam como saídas produtivas. Saídas repetidas com o mesmo horário e veículo no mesmo dia são deduplicadas. **Essas exclusões valem apenas para o bônus; não removem as linhas das métricas já existentes.**

Quando o filtro de operação está ativo, a jornada e a quantidade total de saídas são conferidas no dia completo, em todas as operações; o bônus aparece para a operação selecionada se houver nela ao menos uma saída produtiva daquele dia.

## Colunas utilizadas
Além dos campos existentes (`DATA`, `MOTORISTA`, `VEICULO`, `OP`, `DESTINO` e `KM_PERCORRIDO`), o bônus consulta `PONTO_ON_MOT.`, `PONTO_OFF_MOT.` e `SAÍDA_VEÍCULO_CD`. Os cabeçalhos são tratados sem diferenciar acentos, pontos, espaços ou caixa.

## Segurança
Os nomes dos motoristas da planilha são inseridos na tabela como texto, não como HTML executável. A planilha publicada continua sendo a fonte de dados; disponibilize-a apenas com as permissões adequadas.

## Hospedagem no GitHub Pages
1. Envie `index.html` para um repositório GitHub.
2. Em **Settings → Pages**, selecione a branch principal e a pasta raiz.
3. A página publicada ficará disponível no endereço GitHub Pages do repositório.

## Atualização dos dados
A planilha publicada é carregada ao abrir o painel e atualizada automaticamente a cada 30 segundos. O botão **Atualizar** força nova leitura dos dados.
