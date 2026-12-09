# Dashboard de Motoristas — comparativo protegido de dobras

Esta versão mantém o painel do HTML atualizado e acrescenta uma área de comparativo de dobras protegida por código. A área protegida mostra **posição, motorista, dias com dobra, total de dobras e quantidade de dobras em cada data**.

## Regra de contagem

Um dia é marcado como dia com dobra por motorista e data quando as duas condições ocorrem juntas:

1. O intervalo entre o primeiro `PONTO_ON_MOT.` e o último `PONTO_OFF_MOT.` do dia ultrapassa 9 horas corridas.
2. Há mais de uma saída produtiva distinta, identificada pelo horário em `SAÍDA_VEÍCULO_CD` e pelo veículo.

As métricas são separadas: **dias com dobra** conta as datas elegíveis; **total de dobras** soma as saídas produtivas adicionais além da primeira em cada uma dessas datas. Assim, 2 saídas produtivas no dia contam como 1 dobra; 3 saídas contam como 2 dobras. A coluna “Dobras por dia” detalha a quantidade por data.

Saídas para CD, GB, garagem, transferências, remanejamentos, abastecimento, manutenção, oficina e pátio não são produtivas para esse comparativo. Reservas e registros de reposição também não contam como saída produtiva. Várias lojas listadas em um único destino/saída continuam sendo uma única saída; linhas duplicadas da mesma saída são deduplicadas. O comparativo usa todos os registros do dia, independentemente do filtro de operação, para não dividir a jornada diária.

## Publicação

A autenticação exige um servidor. **Não publique apenas como GitHub Pages/Static Site**: esse tipo de hospedagem não executa a validação no servidor. Publique este projeto como **Web Service Node no Render**, conectado ao repositório GitHub.

- Build command: `npm install`
- Start command: `npm start`
- Variáveis privadas do serviço:
  - `DOBRAS_ACCESS_CODE`: configure aqui o código de acesso que você escolheu; ele não fica gravado no HTML nem no repositório.
  - `SESSION_SECRET`: segredo aleatório forte para assinar as sessões. O arquivo `render.yaml` pede que o Render o gere automaticamente.
  - `SHEET_CSV_URL`: opcional; por padrão usa a publicação CSV da aba 2026 já configurada no app.

O acesso válido cria um cookie seguro, HttpOnly e SameSite, com sessão de 8 horas. Após publicar, abra o painel pelo endereço do serviço Render. A sessão e o endpoint protegido ficam no mesmo domínio.

## Testes

Execute `npm test` para validar os limites de 9 horas, múltiplas saídas, exclusão de deslocamentos logísticos, deduplicação, virada da meia-noite e filtro de período.

## Limite de confidencialidade

A senha protege a tela do comparativo dentro do app; **a planilha usada como fonte está publicada publicamente**. Portanto, alguém ainda pode abrir o CSV público diretamente e tentar reproduzir os cálculos. Para confidencialidade real dos dados, a planilha precisa deixar de ser pública e o serviço precisa acessá-la com credencial privada.
