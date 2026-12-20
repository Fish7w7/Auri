#pragma once

#include <windows.h>

#include <string>

namespace auri {

struct Options {
    std::wstring path;
    std::wstring previousVersion;
    std::wstring version;
    bool installed = false;
    bool desktopShortcut = true;
    bool portuguese = true;
    bool preview = false;
    int pathLimit = 1023;
};

struct Selection {
    std::wstring path;
    bool desktopShortcut = true;
};

enum class Outcome { Closed, Open };

// The engine thread owns this object and serializes calls to it. The UI thread
// owns the window. The native window performs no installation operations.
class Wizard {
public:
    Wizard() = default;
    Wizard(const Wizard&) = delete;
    Wizard& operator=(const Wizard&) = delete;
    ~Wizard();

    bool Open(HINSTANCE module, Options options);
    bool WaitForSelection(Selection& selection);
    bool BeginMutation();
    bool Integrating();
    bool Fail(const std::wstring& detail, bool canRetry);
    bool Succeed();
    Outcome WaitForClose();
    void Stop();

private:
    struct Session;
    Session* session_ = nullptr;
};

} // namespace auri
