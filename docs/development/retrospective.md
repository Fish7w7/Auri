# Retrospectiva do ano

A retrospectiva conta o ano de leitura em cenas, a partir do histórico de progresso que já existe. Ela não grava nada no banco e não acessa a rede: capas que não estão no computador aparecem com a inicial do título.

## Quando aparece

- O ano corrente abre em 15 de dezembro. O card da Home fica até 31 de janeiro ou até a pessoa tirá-lo (`retrospectiveDismissedYear`).
- Em Estatísticas, os anos com material suficiente continuam disponíveis.
- O mínimo é de 30 capítulos lidos em três obras. Abaixo disso, `getRetrospective` devolve `null`.

## O que conta como leitura

`readSessions` ([`reading-sessions.ts`](../../src/main/services/reading-sessions.ts)) é a regra única, também usada por Estatísticas: as duas telas sempre mostram o mesmo número. Ela usa os avanços de progresso do período, no fuso do computador, sem os desfeitos, as correções e as obras na Lixeira.

- Avanços na mesma obra com menos de dois minutos entre si são uma sessão só. Clicar 39 vezes em **+** não são 39 leituras.
- Uma sessão com mais de 25 capítulos é um acerto de progresso, a não ser que tenha levado ao menos 20 segundos por capítulo, como numa maratona registrada um a um. O acerto fica fora de todas as contas e aparece só como nota, na cena dos capítulos e em Estatísticas.
- O progresso inicial de uma obra não conta.

## Cenas

`tellRetrospective` ([`retrospective.ts`](../../src/renderer/src/lib/retrospective.ts)) transforma os dados em textos e escolhe as cenas. Sem dados suficientes, a cena é pulada:

| Cena | Condição |
| --- | --- |
| Obra do ano | Três obras, e a primeira lida em mais de um dia |
| Palavra do ano | A mesma palavra em três títulos |
| Mês a mês | Leitura em mais de um mês |

A obra do ano é a que teve mais dias de leitura; capítulos desempatam. O perfil vem do horário (**Coruja** com 40% ou mais entre 23h e 3h, **Galo** entre 5h e 12h, **Gato** nos outros casos) e de quanto a obra mais lida representa no ano.

O pôster é desenhado em um canvas de 1080 × 1440. O processo principal só grava o arquivo depois de conferir que o conteúdo é um PNG.
