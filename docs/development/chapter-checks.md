# Verificação de capítulos

O Auri informa quantos capítulos cada obra tem para ler. **Verificar capítulos**, na Home e na Biblioteca, consulta as fontes compatíveis; **Verificar esta obra**, nos detalhes, consulta uma só. Depois disso, contagens, totais, filtros, ordenação e **Ler do N** usam somente o resultado salvo: navegar, trocar a visualização ou filtrar não envia consultas.

## Fontes

Cada site tem um adaptador em [`chapter-tracking`](../../src/main/services/chapter-tracking). O adaptador reconhece o endereço da obra ou de um capítulo e, quando o site permite, lista os capítulos publicados.

| Fonte | Situação | Evidência de 20/12/2026 |
| --- | --- | --- |
| ToonLivre | Verificação pelo processo principal, com o navegador fechado | `GET /api/manga-by-slug/{slug}`, a resposta pública que monta a página da obra, devolve todos os capítulos e `totalChapters` |
| LycanToons | Endereço reconhecido; nenhuma consulta é enviada | Páginas respondem 403 com desafio do Cloudflare. `robots.txt` e `llms.txt` declaram que aplicativos e extensões de terceiros não são autorizados |

Algumas obras do ToonLivre só mostram a lista para contas cadastradas: a API responde 403 com `requiresAuth: true`. Só esse tipo de evidência (ou HTTP 401) vira **a fonte só mostra a lista desta obra para contas cadastradas**; um 403 sem ela é tratado como bloqueio. Quando a resposta traz `requiresAdmin: true`, a falha é `restricted`: vale só para aquela obra e não interrompe a verificação das outras.

O `robots.txt` do ToonLivre pede que robôs de indexação não percorram `/api/`. O Auri consulta esse caminho para as obras da própria biblioteca, com uma consulta por obra: quando a pessoa clica em **Verificar capítulos** ou em **Buscar dados** (Configurações › Biblioteca e Home) e na verificação automática, que pode ser desligada. Reavalie essa decisão se o site mudar a orientação.

O adaptador do ToonLivre aceita a lista apenas quando a quantidade recebida é igual a `totalChapters`. Se não for, ele percorre `/api/mangas/{id}/chapters-paginated` e confere `totalItems`. Listas vazias, incompletas, redirecionamentos, HTML e JSON de outro formato são falhas, nunca leitura em dia.

Para incluir um site, crie um `ChapterSite`, registre-o no `ChapterTrackingService` e cubra respostas completas, parciais e inválidas em [`chapter-sites.test.ts`](../../tests/main/chapter-sites.test.ts). Confirme antes a política do site e o acesso real com o navegador fechado.

## Destino de “Continuar lendo”

“Continuar lendo”, “Continuar”, “Abrir obra” e a retomada pela busca rápida abrem a **página da obra** na fonte escolhida, onde fica a lista de capítulos. Só **Ler do N** abre um capítulo, e apenas um capítulo confirmado pela última verificação. O capítulo mais recente enviado pela extensão continua registrado em `last_read_url`, mas não decide o destino.

`SeriesPageService` é a regra única, usada pela Home, Biblioteca, detalhes, menus, busca rápida e pela visão Fontes:

1. Parte do endereço cadastrado (`series_url`, ou `last_read_url` quando não há outro). Esse endereço nunca é alterado.
2. Se o reconhecimento do site (`ChapterSite.seriesUrl`) diz que ele já é a página da obra, usa-o direto.
3. Se é um capítulo, lê a página do capítulo uma vez e confere o JSON-LD `isPartOf`. No ToonLivre ele precisa apontar para o mesmo slug. Sites que não autorizam outros aplicativos (LycanToons) usam só o formato do endereço, sem consulta.
4. Evidência que aponta para outra obra ou outro site torna o destino **não identificado**. Nesse caso o Auri não abre o capítulo antigo nem a página inicial: os detalhes mostram **Corrigir endereço** para aquela fonte.

O resultado fica em `source_series_pages` (migração 5), uma linha por fonte, junto com o endereço que o originou. A atualização roda ao abrir o app e depois de cadastros, edições e importações. Ela é idempotente: fonte já resolvida para o mesmo endereço não é consultada de novo, e uma falha de rede só é tentada de novo na próxima abertura. Enquanto um capítulo do ToonLivre não foi conferido, o destino usa o formato do site; quem clica em “Continuar lendo” antes disso dispara a conferência daquela fonte na hora.

Abrir a página da obra e verificar capítulos são independentes: uma fonte pode abrir normalmente mesmo quando a verificação automática está indisponível.

## Qual fonte é usada

- A fonte preferida ativa sempre decide. Se ela não puder ser verificada, o cartão informa o motivo e indica uma alternativa compatível, sem trocar de site.
- Sem fonte preferida, vale a fonte compatível usada por último.
- Resultados são salvos por fonte e nunca somados.

## Uma regra para todas as telas

`ChapterTrackingService.overview()` é a única fonte das contagens exibidas. Ela considera as obras fora da Lixeira com status Lendo, Esperando, Pausado ou Quero ler, inclusive as ocultas da Home, e devolve:

- `tracking`: a situação de cada obra, usada por cartões da Home, grade e lista da Biblioteca, Favoritos, Coleções, status, detalhes e busca rápida;
- `accumulated`: quantas obras distintas têm cinco ou mais capítulos confirmados, o número de **Ver N obras com 5+ capítulos**;
- `failures` e `notPermitted`: obras cuja última tentativa falhou e obras em fontes que não autorizam consultas.

A Biblioteca filtra com a mesma regra (`selectWorks`), por isso o total da Home e o resultado de `/library/chapters/5` são sempre iguais. O filtro **Capítulos pra ler** (Qualquer quantidade, 1 ou mais, 5 ou mais) combina com pesquisa, status, favoritos e coleções. A ordenação **Mais capítulos pra ler** põe contagens desconhecidas no fim e mantém a ordem padrão nos empates.

No renderer, `ChapterTrackingProvider` carrega a visão geral uma vez, recarrega quando um dado muda (inclusive progresso vindo da extensão) e acompanha a verificação em andamento em qualquer tela.

## Contagem

`countPendingChapters` conta as entradas distintas da lista com número maior que o progresso salvo. Duplicatas e zeros à esquerda são unificados, e decimais contam como capítulos. Entradas sem número não entram na contagem; quando existem, o cartão informa **Pelo menos N**. Sem progresso, o cartão mostra apenas o total disponível.

O destaque começa em cinco (`ACCUMULATED_CHAPTERS`). Registrar progresso no Desktop ou pela extensão recalcula a contagem a partir da lista salva, sem rede: uma obra que cai de 5 para 4 sai do filtro 5+ e do total.

Os estados nunca se confundem: **em dia** só aparece com lista confirmada; **não verificado** quando nunca houve resultado; **falhou** quando a última tentativa falhou sem resultado anterior; e o marcador **!** quando a contagem exibida é de uma verificação anterior à falha. Fontes incompatíveis não mostram contagem.

## Lote

- Participam as mesmas obras da visão geral, com fonte compatível.
- Só existe um lote por vez. Um novo clique acompanha o lote em andamento.
- Cada site recebe no máximo duas consultas simultâneas, com intervalo de 300 ms entre os inícios e limite de 15 segundos por resposta.
- Falta de conexão, bloqueio e limite de consultas interrompem o site. Três falhas seguidas por demora ou erro do site também.
- As consultas não enviam cookies nem usam sessão do navegador.

## Verificação automática e capítulos novos

`ChapterAutoCheckService` verifica todas as obras em segundo plano, como **Verificar capítulos**. Ele começa 90 segundos depois de o app abrir e confere a cada 15 minutos se a rodada do período já venceu. O intervalo é escolhido em Configurações › Capítulos: 6 horas, 12 horas ou uma vez por dia (padrão). A opção vem ligada.

- Uma verificação manual de todas as obras conta como a rodada do período; verificar uma obra só não conta.
- Sem conexão, a rodada é adiada sem ser gasta. Duas rodadas nunca rodam juntas.
- Smokes e execuções automatizadas não iniciam o agendador. Em desenvolvimento, `AURI_CHAPTER_AUTO_CHECK_DELAY_MS` antecipa a primeira rodada; o app empacotado ignora essa variável.

**Capítulos novos** são os capítulos pra ler acima do maior capítulo que a pessoa já tinha visto naquela fonte. O registro fica em `data/chapter-alerts.json`, junto com a hora da última rodada automática, fora do banco para não exigir migração. Na primeira lista de uma fonte, o que já estava salvo conta como visto: atualizar o Auri não marca a biblioteca inteira como nova. Abrir os detalhes da obra, **Continuar** e **Ler do N** marcam os capítulos atuais como vistos. Avançar o progresso também reduz a contagem, porque um capítulo lido deixa de ser novo.

Quando uma rodada automática encontra obras com mais capítulos novos do que antes, o Auri mostra um aviso do Windows com até três obras pelo nome. Com uma obra só, o clique abre os detalhes dela. Com várias, abre a Biblioteca só com as obras daquele aviso (rota `#/library/aviso/<id>`, chip **Obras do aviso (N)**). Os IDs são fixados no momento do aviso: a lista continua a mesma depois que os selos são vistos, ao voltar de uma obra ou ao recarregar a janela, e limpar o chip volta à Biblioteca inteira. O aviso pode ser desligado sem desligar a verificação. Os selos aparecem na capa dos cartões da Home e da grade e ao lado da contagem na lista.

## Obras que voltaram a ter capítulo

A seção **Voltaram a ter capítulo** da Home reúne as obras com status Esperando e pelo menos um capítulo confirmado para ler, das que têm mais para as que têm menos. Ela usa `selectWorks`, sem consulta própria, e some quando está vazia. **Voltar a ler** passa a obra para Lendo e pode ser desfeito.

## Gêneros e sinopses

`WorkEnrichmentService` aproveita a mesma resposta da fonte para completar gêneros, sinopse, títulos alternativos e créditos. A identidade vem do endereço cadastrado, nunca de uma busca por título. Só campos vazios e não editados entram na proposta, e nada é gravado antes de a pessoa revisar. As consultas são sequenciais, com 300 ms de intervalo, e param quando o site bloqueia ou limita.

## Lista enviada pela extensão

Na página de uma obra da ToonLivre, a extensão 0.5.0 mostra **Enviar capítulos ao Auri** quando o Desktop anuncia a capability `chapters.report`. No clique, ela relê na própria aba a resposta `/api/manga-by-slug/<obra>` que a página já carrega (e a paginação, se a lista vier parcial), com a sessão de quem está no site. Por isso cobre obras exibidas só para contas cadastradas, que a verificação do Desktop recebe como `login_required`. Sem login, a extensão avisa que é preciso entrar no site.

A mensagem leva apenas `workId`, o endereço da página e até 2.000 rótulos de capítulo. `ChapterTrackingService.reportFromPage` só aceita sites com `chapterFromPage` (hoje, só a ToonLivre) e a página da fonte que o Auri acompanha naquela obra (`SOURCE_NOT_FOUND` caso contrário). Os endereços dos capítulos são montados a partir da fonte, nunca copiados da página. A lista é salva como uma verificação bem-sucedida: entra na mesma contagem, nos selos de capítulos novos e na Biblioteca, que se atualiza na hora. Uma verificação automática posterior que receba `login_required` mantém essa lista e mostra a falha ao lado dela.

A LycanToons não tem `chapterFromPage`, então o envio é recusado também pelo Desktop, além de o botão não aparecer.

## Persistência

A migração 4 cria `source_chapter_checks`, com uma linha por fonte: endereço consultado, última lista confirmada e sua data, última tentativa e falha. Uma falha preserva a lista e a data anteriores. Se o endereço da fonte muda, o resultado deixa de ser exibido. A tabela faz parte do backup e é removida junto com a fonte.

## Retorno à Home e à Biblioteca

O botão lateral do mouse usa o histórico do Chromium e não passa por `navigateFromWork`. `handleRouteChange` distingue esse caminho das rotas abertas pelo Auri e recupera o mesmo contexto. Não há tratamento de `app-command`, que causaria navegação dupla.

Ao sair, a Home guarda ordem e posição do cartão de origem. Ao voltar, alinha o mesmo cartão. Se ele saiu da lista, usa o vizinho mais próximo. Abrir a Home pela barra lateral começa do topo e com a ordem atualizada. A Biblioteca guarda filtros, pesquisa, ordenação e rolagem da rota de origem, inclusive em `/library/chapters/5`.
