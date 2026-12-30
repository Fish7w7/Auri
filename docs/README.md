# Documentação do Auri

Este índice reúne os guias mantidos no repositório. A versão do Desktop é **1.20.0**, com **Auri Extension Embedded 0.7.0**, schema **6** e compatibilidade com schemas **1–6**.

As fontes dessas informações são o [package.json](../package.json), a [configuração Embedded](../build/browser-extension.config.json) e a [compatibilidade de schema](../schema-compatibility.json).

## Por onde começar

- Para conhecer e instalar o aplicativo, veja o [README principal](../README.md).
- Para executar o projeto, confira os [pré-requisitos e o fluxo de desenvolvimento](development/browser-extension.md#desenvolvimento-local).
- Para instalar a extensão pelo Desktop, veja o [guia de instalação](development/browser-extension.md#instalação-pelo-desktop).

## Arquitetura

- [Processo principal](architecture/main-process.md): bootstrap, lifecycle, janela, tray, bridge, ambientes e shutdown.
- [Desktop Bridge](architecture/desktop-bridge.md): Named Pipe autenticado, Native Host e fluxos PROD/DEV.

## Desenvolvimento

- [Updater em desenvolvimento](development/updater.md): simulação local dos estados de atualização.
- [Extensão do navegador](development/browser-extension.md): pacote oficial, instâncias existentes, navegação manual, IPC e separação PROD/DEV.
- [Verificação de capítulos](development/chapter-checks.md): fontes compatíveis, regra única de contagem, filtro da Biblioteca, lote, persistência e retorno à Home e à Biblioteca.
- [Retrospectiva do ano](development/retrospective.md): quando aparece, o que conta como leitura e quais cenas entram.
- [Build e publicação](development/release.md): preparação, empacotamento local, auditoria, limpeza de outputs e publicação.

## Releases

- [Auri 1.20.0](releases/1.20.0.md) traz a retrospectiva do ano, a página da obra com as cores da capa e as Estatísticas em capítulos lidos.
- [Auri 1.19.0](releases/1.19.0.md) reorganiza as Configurações, exclui backups em grupo, completa gêneros e sinopses, traz a introdução com as capas e novos botões na extensão.
- [Auri 1.18.0](releases/1.18.0.md) renova a janela de adicionar obra e inclui a extensão que se atualiza sozinha.
- [Auri 1.17.1](releases/1.17.1.md) limpa os títulos vindos da página e corrige a atualização de progresso pela extensão em saltos grandes.
- [Auri 1.17.0](releases/1.17.0.md) traz a verificação automática de capítulos, o aviso de capítulos novos, o selo “novo” e o envio de capítulos pela extensão.
- [Auri 1.16.0](releases/1.16.0.md) traz a verificação de capítulos no ToonLivre, o filtro 5+ e o novo destino de Continuar lendo.
- [Auri 1.15.1](releases/1.15.1.md) reúne a abertura cinematográfica, Ações Rápidas, Continuar Lendo 2.0 e Estatísticas.
- [Auri 1.15.0](releases/1.15.0.md) foi substituída pela 1.15.1.
- [Auri 1.14.0](releases/1.14.0.md): integração com navegador 2.0, contexto de leitura, reconhecimento entre fontes e mesclagem de obras.
- [Auri 1.13.0](releases/1.13.0.md): Home personalizável, coleções fixadas, Recentes e busca rápida global.
- [Auri 1.12.0](releases/1.12.0.md): extensão incluída, instalação guiada e uso da instância existente do navegador.
- [Releases no GitHub](https://github.com/Fish7w7/Auri/releases): consulte os arquivos e as notas disponibilizados em cada release.

As notas descrevem o comportamento da versão; não comprovam a publicação nem identificam um Setup por hash. A conferência de um instalador deve usar os bytes do arquivo correspondente, conforme o [guia de auditoria](development/release.md#conferência-do-artefato).
