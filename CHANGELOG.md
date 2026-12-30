# Auri 1.20.0 — Seu ano em capítulos

### Novidades

- **Retrospectiva do ano.** As capas das suas leituras formam o ano, cada capítulo vira uma linha na cor da obra e você tenta adivinhar a sua obra do ano. No fim, um perfil de leitura feito com os seus horários e um pôster para salvar. Fica na Home de 15 de dezembro a 31 de janeiro e, depois, em **Estatísticas**. Usa só o histórico salvo no computador.
- **Página da obra com as cores da capa.** O topo da página ganha um fundo tirado da capa, sem prejudicar a leitura do texto.
- **Prévia do tamanho dos cards.** Em Configurações › Aparência, as suas capas mudam de tamanho quando você passa o mouse nas opções. A preferência só muda com o clique.

### Melhorias

- **Estatísticas em capítulos lidos.** A atividade mostra capítulos, obras e dias de leitura, e o ranking virou **Obras mais lidas**. Avançar mais de 25 capítulos de uma vez conta como acerto de progresso e fica fora da conta. Por isso, os números são diferentes dos da versão anterior.
- **Cliques seguidos em +1** viram um registro só no histórico, e um **Desfazer** volta todos.

### Correções

- **Continuar lendo** não sai mais da caixa de progresso em janelas menores.

Esta versão mantém o schema **6**, o Auri Protocol **0.4.0** e a Auri Extension Embedded **0.7.0**.

# Auri 1.19.0 — Tudo mais perto

### Novidades

- **Excluir vários backups de uma vez.** A lista fica direto em Configurações › Backup e dados, com caixas de seleção, seleção de intervalo com **Shift** e atalhos como **Todos menos os 5 mais recentes**. Os arquivos vão para a Lixeira do Windows.
- **Configurações reorganizadas.** O menu tem três grupos, uma busca que leva direto à opção e uma seção só para Capítulos. O visual continua o mesmo.
- **Completar gêneros e sinopses.** Em Configurações › Biblioteca e Home, o Auri busca na fonte de cada obra o que está faltando. Você revisa antes de salvar, e nada que já está preenchido muda.
- **Voltaram a ter capítulo.** Uma seção da Home reúne as obras em Esperando que já têm o que ler, com **Voltar a ler**.
- **Introdução com as suas capas.** Na primeira abertura do dia, as capas das leituras mais recentes formam um corredor, fecham-se no símbolo do Auri e ele se abre para a Home. Nas outras aberturas, uma versão curta só com o símbolo. As duas são mais rápidas que a anterior e podem ser puladas com **Esc**.
- **Extensão: desfazer e próximo capítulo.** Depois de atualizar o progresso, **Desfazer** volta ao capítulo anterior. **Salvar e ir para o N** registra e abre o seguinte. **Alt+A** abre a extensão.

### Melhorias

- As obras não verificadas aparecem agrupadas pelo motivo, com o que fazer em cada caso.
- Manutenção mostra quanto espaço backups, capas e biblioteca ocupam.
- Quando uma preferência não pode ser salva, o Auri avisa.
- Inclui a Auri Extension Embedded **0.7.0**.

### Correções

- Uma obra restrita no ToonLivre não impede mais a verificação das outras.
- O rodapé dos filtros da Biblioteca não fica mais cortado em janelas menores.

Esta versão mantém o schema **6** e usa o Auri Protocol **0.4.0**.

# Auri 1.18.0 — Adicionar com tudo à vista

### Novidades

- **Janela de adicionar obra renovada.** Pela extensão, a capa, o título, o capítulo e a fonte detectados aparecem logo na abertura. **Alterar** leva direto aos campos da fonte.
- **Extensão que se atualiza sozinha.** No Chrome e no Brave, o primeiro clique no ícone depois de uma atualização do Auri recarrega a extensão. Não é mais preciso passar pela página de extensões.

### Melhorias

- Tipo, status e capítulo ficam na mesma linha, **Mais informações** mostra o que há dentro e **Pesquisar na biblioteca** foi para o rodapé.
- As setas dos campos de seleção estão alinhadas em todo o aplicativo, e as caixas de marcação seguem o tema.
- A conferência de duplicatas não diz mais que a obra pode já existir quando nada parecido foi encontrado.
- Inclui a Auri Extension Embedded **0.6.0**.

Esta versão mantém o schema **6**.

# Auri 1.17.1 — Títulos limpos

> Na primeira abertura, o banco migra para o schema **6**, com backup automático antes. Versões anteriores não abrem a biblioteca migrada.

### Correções

- **Títulos sem capítulo nem nome do site.** Ao adicionar uma obra pela extensão, “O Conto do Erudito - Capítulo 162 | ToonLivre” vira “O Conto do Erudito”. As obras já salvas assim são corrigidas uma única vez, sem alterar progresso, fontes, histórico ou capa.
- **Atualizar progresso pela extensão.** Avançar mais de 25 capítulos de uma vez não é mais recusado com “O Auri precisa que essa alteração seja confirmada no aplicativo”. A mudança fica no histórico e pode ser desfeita. Reduzir o progresso pela extensão continua recusado.

Esta versão mantém a Auri Extension Embedded **0.5.0** e o Auri Protocol 0.3.0.

# Auri 1.17.0 — Avisos de capítulos

### Novidades

- **Verificação automática de capítulos.** O Auri confere as obras do ToonLivre em segundo plano, uma vez por dia ou no intervalo escolhido em Configurações › Biblioteca e Home › Capítulos. Uma verificação manual de todas as obras conta como a do período.
- **Aviso de capítulos novos.** Quando a verificação automática encontra capítulos novos, uma notificação do Windows mostra as obras. O clique abre a obra ou, com várias, a Biblioteca só com as obras daquele aviso, com um chip para voltar à Biblioteca inteira.
- **Selo “novo”.** Capas da Home e da grade, e a lista da Biblioteca, marcam quantos capítulos chegaram desde a última vez que você abriu a obra. Abrir os detalhes, **Continuar** ou **Ler do N** tira o selo.
- **Capítulos pela extensão.** Na página de uma obra da ToonLivre, o botão **Enviar capítulos ao Auri** da extensão manda a lista publicada para o Auri. Funciona também em obras que a ToonLivre só mostra para quem tem conta, onde a verificação automática recebe “exige login”: basta estar logado no site. O Auri só aceita a página da fonte acompanhada daquela obra.
- Inclui a Auri Extension Embedded **0.5.0** e um Native Host atualizado, com o Auri Protocol 0.3.0 (método `chapters.report`, ainda no protocolo 1).

A LycanToons continua sem verificação automática e sem o envio pela extensão. Esta versão mantém o schema **5**.

# Auri 1.16.0 — Capítulos em dia

> Faça um backup antes de atualizar: o banco migra para o schema **5**, e versões anteriores não abrem a biblioteca migrada.

### Novidades

- **Verificar capítulos**, na Home e na Biblioteca, consulta de uma vez as obras com fonte do ToonLivre e mostra quantos capítulos há depois do progresso salvo. Nos detalhes, **Verificar esta obra** consulta só aquela. O resultado fica salvo com a data da última verificação.
- A contagem acompanha a obra em todas as telas: Home, grade e lista da Biblioteca, Favoritos, Coleções, detalhes e busca rápida, sempre com o mesmo número.
- **Ver N obras com 5+ capítulos**, na Home, abre a Biblioteca já filtrada com todas essas obras. O filtro **Capítulos pra ler** e a ordenação **Mais capítulos pra ler** também estão na Biblioteca.
- **Ler do N** abre o primeiro capítulo pendente confirmado. Abrir ou verificar não altera o progresso.

### Melhorias e correções

- **Continuar lendo** abre sempre a página da obra na fonte escolhida, com a lista de capítulos, em todas as telas. Fontes cadastradas com o link de um capítulo são atualizadas automaticamente, sem alterar o endereço original nem o progresso. Quando a página da obra não pode ser identificada, os detalhes oferecem **Corrigir endereço**.
- Obras que a fonte só mostra para contas cadastradas são identificadas como tal na verificação de capítulos.
- O filtro **Capítulos pra ler** não se sobrepõe mais em painéis estreitos.
- Voltar de uma obra, pelo botão da interface ou pelo botão lateral do mouse, devolve a Home com a mesma capa na mesma posição e a mesma ordem, e a Biblioteca com os mesmos filtros, pesquisa e rolagem.
- Os cartões da Home não trocam de lugar enquanto ela está em uso.
- O instalador ganhou um assistente em português com escolha da pasta e do atalho na área de trabalho. As atualizações automáticas continuam silenciosas.

A verificação automática funciona apenas com o ToonLivre. A LycanToons continua sem verificação automática, porque o site não autoriza o acesso por outros aplicativos.

Compatibilidade com schemas **1–5**, `@auri/protocol` **0.2.1**, `PROTOCOL_VERSION = 1` e Auri Extension Embedded **0.3.2**. Disponível para **Windows x64**.

# Auri 1.15.1 — Histórias ganham vida

Esta versão substitui a 1.15.0, publicada com artefatos de uma compilação anterior.

### Novidades

- Abertura cinematográfica com opção de pular ou desativar em Aparência. A introdução respeita a preferência de movimento reduzido do sistema.
- Menu de Ações Rápidas com `Ctrl+K` para localizar obras pelo título ou nome alternativo, retomar leituras e abrir páginas e comandos pelo teclado.
- Continuar Lendo 2.0 mostra o último capítulo e a fonte usada. Abra a página salva ou escolha uma fonte alternativa.
- Estatísticas da biblioteca com filtros, gráficos por dia, semana e mês, composição por tipo e status e ranking de atividade.

### Melhorias e correções

- A ação selecionada pelo teclado permanece visível. Somente a lista de resultados rola, com a busca e os atalhos fixos.
- O ranking aproveita capas locais e em cache, carrega imagens sob demanda e mostra a inicial do título quando a capa está indisponível.
- As estatísticas ignoram alterações de progresso desfeitas.
- A extensão 0.3.2 reconhece capítulos nas URLs de leitura do ToonLivre e consulta o título da aba quando o título Open Graph traz apenas o nome da obra. A extensão confirma o progresso após reler o valor salvo no Desktop.
- O Protocol 0.2.1 usa Zod 4.6.6 e rejeita coleções acima do limite antes de validar os itens. A comunicação continua compatível com o protocolo v1.
- Atualizações de segurança e estabilidade no Electron, no processamento de imagens e na leitura dos metadados do atualizador.

Compatibilidade com schemas **1–3**, `@auri/protocol` **0.2.1**, `PROTOCOL_VERSION = 1` e Auri Extension Embedded **0.3.2**. Disponível para **Windows x64**.

# Auri 1.15.0

A publicação inicial da série 1.15 usou artefatos de uma compilação anterior. Consulte as [notas da versão 1.15.1](docs/releases/1.15.1.md).

# Auri 1.14 — Integração com navegador 2.0

### Novidades

- A Auri Extension 0.3.1 agora consulta o contexto de leitura pelo novo `work.context`, incluindo progresso, status pessoal, relação com a página e um destino seguro para continuar a leitura.
- O reconhecimento entre fontes identifica obras equivalentes com sinais fortes, sem criar vínculos de fonte automaticamente.
- Duas obras confirmadas como equivalentes podem ser mescladas com uma prévia clara, escolhas para dados conflitantes e backup obrigatório antes da alteração.

### Melhorias

- O progresso enviado pelo navegador atualiza a última URL de leitura apenas quando a página pertence comprovadamente à fonte da obra.
- A Biblioteca ganhou acesso rápido à mesclagem ao selecionar exatamente duas obras, com seleção, filtros e contexto preservados.
- Os filtros da Biblioteca aplicam alterações imediatamente, exibem critérios ativos e podem ser fechados por Esc, botão ou clique fora.
- A instalação da extensão separa Store, Embedded e DEV, validando integridade, identidade e permissões do pacote Embedded 0.3.1.

### Correções

- Títulos com sufixos SEO reconhecidos não viram aliases brutos durante a mesclagem; títulos legítimos com palavras como "Online" são preservados.
- Fontes equivalentes são unidas sem perder a URL de leitura mais recente nem criar mais de uma fonte preferida.
- IDs externos contraditórios do mesmo provedor bloqueiam a mesclagem para evitar uniões incorretas.

Esta versão mantém schema **3**, suporte a schemas **1-3**, `@auri/protocol` **0.2.0**, `PROTOCOL_VERSION = 1`, Auri Extension Embedded **0.3.1** e Native Host PROD `app.auri.native_host`.

Disponível para **Windows x64**.
