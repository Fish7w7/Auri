#include "wizard.h"

#include <cwchar>

// Exercises the same compiled window with fictional data. The preview contains
// no install engine, writes no files or registry values and never opens Auri.
int WINAPI wWinMain(HINSTANCE module, HINSTANCE, PWSTR arguments, int) {
    const bool existing = std::wcsstr(arguments, L"--existing") != nullptr;
    const bool failure = std::wcsstr(arguments, L"--failure") != nullptr;
    const bool portuguese = std::wcsstr(arguments, L"--en") == nullptr;
    auri::Options options;
    options.path = existing ? L"D:\\Aplicativos\\Auri"
                            : L"C:\\Users\\Leitor\\AppData\\Local\\Programs\\auri-desktop";
    if (existing) options.previousVersion = L"1.15.1";
    options.version = L"1.16.0";
    options.installed = existing;
    options.portuguese = portuguese;
    options.preview = true;
    auri::Wizard window;
    if (!window.Open(module, options)) return 2;

    auri::Selection selection;
    while (window.WaitForSelection(selection)) {
        if (failure && (selection.path.empty() || selection.path == options.path)) {
            if (!window.Fail(portuguese ? L"O acesso à pasta foi negado. Selecione outra pasta e tente novamente."
                                       : L"Access to the folder was denied. Choose another folder and try again.", true)) break;
            continue;
        }
        if (!window.BeginMutation() || !window.Integrating() || !window.Succeed()) return 2;
        window.WaitForClose();
        break;
    }
    return 0;
}
