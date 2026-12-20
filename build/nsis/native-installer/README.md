# Auri Installer 2.0 — interface nativa experimental

A interface usa Win32 em uma DLL x86 Unicode incorporada ao mesmo Setup. O Electron Builder continua empacotando o Auri x64 e gerando o desinstalador, os atalhos e os metadados de atualização. O caminho normal de distribuição mantém o assistente existente. A compilação experimental exige ativação explícita de **AURI_NATIVE_UI_PLUGIN_DIR** e do include **entry.nsh**.

## Fluxo manual

A UI tem janela própria em uma thread STA, com controles Win32 e sem processo auxiliar. O instalador passa opções e envia transições ao mesmo código usado pela prévia independente. A interface usa as cores e recursos oficiais, com o painel de etapas, títulos e ações do protótipo. A moldura, a confirmação e o seletor de pastas usam componentes do Windows. O campo de caminho é selecionável mesmo quando bloqueado e permite navegação horizontal pelo teclado.

1. O Electron Builder já detectou o modo e o caminho registrado. O hook lê a versão anterior e o atalho no contexto por usuário. A configuração preserva o diretório instalado e explica o bloqueio.
2. O NSIS recebe as opções, valida a pasta e verifica se o Auri está em execução. Caminho inválido permite rever opções. Um processo ativo permite tentar a pré-verificação novamente após o usuário fechar o aplicativo. O usuário pode cancelar até a autorização síncrona da fase de mutação.
3. O NSIS executa a instalação com as páginas antigas suprimidas no caminho manual nativo. Durante a substituição ou cópia e a integração, a janela recebe fases do motor e mostra barra indeterminada. A extração e a cópia incluem operações internas do plugin do NSIS. A UI não apresenta porcentagem.
4. A conclusão depende de sucesso do motor, presença dos executáveis e do manifesto e correspondência das três chaves do host. **Concluir**, com a caixa marcada, pede ao NSIS que abra o Auri. Depois de uma falha na mutação, a janela oferece fechamento. Alguns prompts de falha e recuperação permanecem a cargo do NSIS. As chamadas de falha e de descarregamento encaminham a falha à janela quando ela ainda está instalando.

No fluxo automático, **--updated** ativa o modo silencioso na entrada, inclusive quando a 1.15.1 omite **/S**. **/S** também retorna antes da extração da DLL. **--force-run** continua sob controle do Electron Builder. **/D=** é recebido pelo motor, com precedência do diretório registrado no caminho de atualização e no caminho manual nativo. **/allusers** e instalações por máquina mantêm a rota existente. A desinstalação PROD permanece gerada pelo mesmo script. A identidade app.auri.desktop, o GUID 6af4fead-2076-5c6e-b5ab-c262254e968d, Embedded 0.3.2 e o canal latest vêm do empacotamento existente.

## Verificação local sem dependências adicionais

Se os arquivos em **artifacts/installer-1.16-tools** e **node_modules** já existirem, o comando abaixo compila quatro fixtures em um diretório exclusivo. A DLL fictícia contém a tabela de exports para o makensis e nenhum código. **Não execute os executáveis das fixtures.**

~~~powershell
node build/nsis/native-installer/verify-nsis.cjs
~~~

A compilação estática cobre o assistente padrão, o include experimental e a igualdade binária dos dois desinstaladores com os mesmos dados de teste. Ela detecta erros de macros, símbolos e nomes de exports. A ABI da DLL C++ real e as transições do motor em execução exigem os testes seguintes.

## Build reproduzível com toolchain já disponível

Use um Developer PowerShell MSVC x86 com Windows SDK, em um ambiente autorizado, e os recursos oficiais em **build/assets**. O script compila com CRT estático, incorpora o ícone e o PNG existentes e inspeciona a DLL. Use um ID novo a cada tentativa. O script trabalha apenas com ferramentas locais já configuradas.

~~~powershell
.\build\nsis\native-installer\build.ps1 -BuildId revisao01
~~~

O resultado esperado é **artifacts/installer-native-revisao01** com **x86-unicode/AuriInstallerUI.dll**, **AuriInstallerPreview.exe**, **flow-test.exe** e **plugin-inspection.txt**. Confira cabeçalho x86, exports do arquivo .def e dependências. Rode **flow-test.exe** para testar as transições. A prévia abre somente a janela com dados fictícios. **--existing**, **--failure** e **--en** exercitam a pasta bloqueada, a falha recuperável e os textos em inglês. Use a prévia para produzir capturas nativas em ambiente autorizado. O HTML anterior é a referência de design.

## Empacotamento e aceitação

Com a DLL validada, faça um build NSIS x64 em saída nova. Na chamada programática ao Electron Builder, selecione **build/nsis/native-installer/entry.nsh** como include e use **effectiveOptionComputed** para acrescentar **AURI_NATIVE_UI_PLUGIN_DIR** às definições NSIS com o caminho absoluto da DLL. Retorne falso desse hook para continuar o build. Use **publish: never** e ferramentas e dependências já provisionadas. Reexecute a compilação estática ao atualizar o Electron Builder.

O Electron Builder instalado tenta executar um Setup intermediário para gerar o desinstalador. Sob as restrições atuais, o comando padrão de distribuição fica fora da validação. O método usado em candidatos anteriores extraiu o desinstalador do intermediário com **UninstallerReader**. Fixe e verifique a versão do builder antes de reutilizá-lo em ambiente autorizado.

Antes de promover um candidato, verifique GUID, hashes, assinatura, conteúdo do ASAR, blockmap e reconstrução diferencial a partir de 1.15.1. Exercite a prévia com Tab, Shift+Tab, Enter, Escape, Narrador, alto contraste, DPI diferentes e janela compacta. Em ambiente autorizado para instalação, teste instalação limpa, atualização manual sobre 1.15.1, **--updated** com e sem **/S**, ausência de extração da DLL nas duas atualizações automáticas, preservação do perfil e dos atalhos, Native Host PROD nos três navegadores e desinstalação. Injete falhas de pasta, aplicativo em execução, extração, escrita de manifesto e atualização parcial. Confirme códigos de saída e ausência de janela ou thread residual. Cubra também mudanças de caminho e processos que abram entre a pré-verificação e a mutação.

## Opção de compilação remota

Um ambiente Windows remoto autorizado, com MSVC e Windows SDK já provisionados, pode compilar DLL, prévia e testes a partir de uma cópia dos fontes. O artefato pode ser retido como resultado privado de build. No GitHub Actions do próprio projeto, seria necessário disponibilizar fontes e workflow na referência remota apropriada, o que exige autorização para mudanças externas. Um runner de repositório privado autorizado pode executar o mesmo script com os fontes fornecidos de forma privada. A proposta prevê artefatos privados de CI, sem tarefa de publicação. [Como o GitHub Actions encontra os workflows](https://docs.github.com/en/actions/concepts/workflows-and-actions/workflows#workflow-triggers)
