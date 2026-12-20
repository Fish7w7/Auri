#include "wizard.h"

#include <cstddef>
#include <cstdlib>
#include <cwchar>
#include <cwctype>
#include <string_view>
#include <tlhelp32.h>
#include <utility>

namespace {

// Unicode x86 NSIS 3.04 plugin ABI. Only the callback table and stack are used.
struct Entry { Entry* next; wchar_t text[1]; };
using PluginCallback = UINT_PTR (__cdecl*)(int);
struct ExtraParameters {
    void* flags;
    int (WINAPI* executeCodeSegment)(int, HWND);
    void (WINAPI* validateFilename)(wchar_t*);
    int (WINAPI* registerCallback)(HMODULE, PluginCallback);
};
static_assert(sizeof(void*) == 4 && offsetof(Entry, text) == 4 && offsetof(ExtraParameters, registerCallback) == 12);

struct Stack {
    int capacity;
    Entry** top;

    std::wstring Pop() const {
        if (!top || !*top) return {};
        const auto entry = *top;
        std::wstring value(entry->text, wcsnlen_s(entry->text, capacity));
        *top = entry->next;
        GlobalFree(reinterpret_cast<HGLOBAL>(entry));
        return value;
    }
    bool Push(std::wstring_view value) const {
        if (!top || capacity <= 0 || value.size() >= static_cast<size_t>(capacity)) return false;
        const auto entry = reinterpret_cast<Entry*>(GlobalAlloc(GPTR, offsetof(Entry, text) + capacity * sizeof(wchar_t)));
        if (!entry) return false;
        value.copy(entry->text, value.size());
        entry->next = *top;
        *top = entry;
        return true;
    }
    void Reply(std::wstring_view value) const {
        if (!Push(value)) TerminateProcess(GetCurrentProcess(), ERROR_NOT_ENOUGH_MEMORY);
    }
};

HMODULE module = nullptr;
// Explicit shutdown in the NSIS callbacks, outside the Windows loader lock.
auri::Wizard* wizard = nullptr;
std::wstring engineFailure;

bool IsLocalFolder(const std::wstring& path) {
    if (path.size() < 4 || !std::iswalpha(path[0]) || path[1] != L':' || path[2] != L'\\' ||
        path.find_first_of(L"<>:\"/|?*", 2) != std::wstring::npos) return false;
    const std::wstring root = path.substr(0, 3);
    if (GetDriveTypeW(root.c_str()) != DRIVE_FIXED) return false;
    for (size_t end = 3; end < path.size();) {
        end = path.find(L'\\', end);
        const auto prefix = path.substr(0, end);
        const auto attributes = GetFileAttributesW(prefix.c_str());
        if (attributes == INVALID_FILE_ATTRIBUTES) {
            const auto reason = GetLastError();
            if (reason != ERROR_FILE_NOT_FOUND && reason != ERROR_PATH_NOT_FOUND) return false;
        } else if ((attributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT)) != FILE_ATTRIBUTE_DIRECTORY) {
            return false;
        }
        if (end == std::wstring::npos) break;
        ++end;
    }
    return true;
}

const wchar_t* CheckApplication(const std::wstring& expected) {
    DWORD ownSession = 0;
    if (!ProcessIdToSessionId(GetCurrentProcessId(), &ownSession)) return L"error";
    const auto snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snapshot == INVALID_HANDLE_VALUE) return L"error";
    PROCESSENTRY32W process{sizeof(process)};
    const wchar_t* status = L"ok";
    if (!Process32FirstW(snapshot, &process)) status = L"error";
    else do {
        if (CompareStringOrdinal(process.szExeFile, -1, L"Auri.exe", -1, TRUE) != CSTR_EQUAL) continue;
        DWORD session = 0;
        if (!ProcessIdToSessionId(process.th32ProcessID, &session) || session != ownSession) continue;
        const auto handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, process.th32ProcessID);
        if (!handle) {
            if (GetLastError() == ERROR_INVALID_PARAMETER) continue;
            status = L"busy";
            break;
        }
        wchar_t path[32768];
        DWORD length = static_cast<DWORD>(sizeof(path) / sizeof(path[0]));
        const bool found = QueryFullProcessImageNameW(handle, 0, path, &length);
        const auto queryError = GetLastError();
        CloseHandle(handle);
        if (!found && queryError == ERROR_INVALID_PARAMETER) continue;
        if (!found || CompareStringOrdinal(path, static_cast<int>(length), expected.c_str(),
                                          static_cast<int>(expected.size()), TRUE) == CSTR_EQUAL) {
            status = L"busy";
            break;
        }
    } while (Process32NextW(snapshot, &process));
    CloseHandle(snapshot);
    return status;
}

UINT_PTR __cdecl Shutdown(int) {
    // Upstream Quit branches can bypass .onInstFailed. Only a live Installing
    // page can change here, and this callback cannot restart the engine.
    if (wizard && !engineFailure.empty() && wizard->Fail(engineFailure, false)) wizard->WaitForClose();
    delete std::exchange(wizard, nullptr);
    return 0;
}

template<class Function>
void WithStack(int size, Entry** entries, Function function) noexcept {
    const Stack stack{size, entries};
    try {
        function(stack);
    } catch (...) {
        stack.Reply(L"error");
    }
}

} // namespace

BOOL WINAPI DllMain(HINSTANCE instance, DWORD reason, LPVOID) {
    if (reason == DLL_PROCESS_ATTACH) module = instance;
    return TRUE;
}

extern "C" void __cdecl Start(HWND, int size, wchar_t*, Entry** entries, ExtraParameters* extra) {
    WithStack(size, entries, [&](const Stack& stack) {
        auri::Options options;
        options.path = stack.Pop();
        options.previousVersion = stack.Pop();
        options.version = stack.Pop();
        options.installed = stack.Pop() == L"1";
        options.desktopShortcut = stack.Pop() == L"1";
        options.portuguese = stack.Pop() == L"1046";
        const auto failureText = stack.Pop();
        options.pathLimit = size - 1;
        if (wizard || size < 64 || !extra || !extra->registerCallback || extra->registerCallback(module, Shutdown) < 0) {
            stack.Reply(L"error");
            return;
        }
        engineFailure = failureText;
        wizard = new auri::Wizard();
        stack.Reply(wizard->Open(module, std::move(options)) ? L"ok" : L"error");
    });
}

extern "C" void __cdecl Select(HWND, int size, wchar_t*, Entry** entries, ExtraParameters*) {
    WithStack(size, entries, [](const Stack& stack) {
        auri::Selection selection;
        if (!wizard || !wizard->WaitForSelection(selection)) { stack.Reply(L"cancel"); return; }
        stack.Reply(selection.path);
        stack.Reply(selection.desktopShortcut ? L"1" : L"0");
        stack.Reply(L"ok");
    });
}

extern "C" void __cdecl Begin(HWND, int size, wchar_t*, Entry** entries, ExtraParameters*) {
    WithStack(size, entries, [](const Stack& stack) { stack.Reply(wizard && wizard->BeginMutation() ? L"ok" : L"cancel"); });
}

extern "C" void __cdecl CheckRunning(HWND, int size, wchar_t*, Entry** entries, ExtraParameters*) {
    WithStack(size, entries, [](const Stack& stack) {
        const auto path = stack.Pop();
        stack.Reply(path.empty() ? L"error" : CheckApplication(path));
    });
}

extern "C" void __cdecl CheckFolder(HWND, int size, wchar_t*, Entry** entries, ExtraParameters*) {
    WithStack(size, entries, [](const Stack& stack) { stack.Reply(IsLocalFolder(stack.Pop()) ? L"ok" : L"error"); });
}

extern "C" void __cdecl Integrate(HWND, int size, wchar_t*, Entry** entries, ExtraParameters*) {
    WithStack(size, entries, [](const Stack& stack) { stack.Reply(wizard && wizard->Integrating() ? L"ok" : L"error"); });
}

extern "C" void __cdecl Fail(HWND, int size, wchar_t*, Entry** entries, ExtraParameters*) {
    WithStack(size, entries, [](const Stack& stack) {
        const auto reason = stack.Pop();
        const bool canRetry = stack.Pop() == L"1";
        stack.Reply(wizard && wizard->Fail(reason, canRetry) ? L"ok" : L"error");
    });
}

extern "C" void __cdecl Finish(HWND, int size, wchar_t*, Entry** entries, ExtraParameters*) {
    WithStack(size, entries, [](const Stack& stack) {
        if (!wizard || !wizard->Succeed()) { stack.Reply(L"error"); return; }
        stack.Reply(wizard->WaitForClose() == auri::Outcome::Open ? L"open" : L"close");
    });
}

extern "C" void __cdecl Wait(HWND, int size, wchar_t*, Entry** entries, ExtraParameters*) {
    WithStack(size, entries, [](const Stack& stack) {
        if (wizard) wizard->WaitForClose();
        stack.Reply(L"ok");
    });
}

extern "C" void __cdecl Stop(HWND, int size, wchar_t*, Entry** entries, ExtraParameters*) {
    WithStack(size, entries, [](const Stack& stack) {
        Shutdown(0);
        stack.Reply(L"ok");
    });
}
