#include "wizard.h"
#include "flow.h"
#include "resource.h"

#include <commctrl.h>
#include <dwmapi.h>
#include <process.h>
#include <shobjidl.h>
#include <wincodec.h>
#include <windowsx.h>

#include <algorithm>
#include <array>
#include <atomic>
#include <iterator>
#include <memory>
#include <utility>

namespace auri {
namespace {

enum Control { Heading = 100, Description, Previous, PathLabel, Path, Browse, Helper, Shortcut,
               Status, Progress, Launch, Primary, Back, Close };
enum class Request { Selection, Mutating, Integrating, Retry, Review, Failed, Success, Stop };
constexpr UINT EngineMessage = WM_APP + 1;
constexpr int initialWidth = 780;
constexpr int initialHeight = 526;

constexpr COLORREF navy = RGB(13, 20, 32);
constexpr COLORREF sidebar = RGB(16, 23, 37);
constexpr COLORREF surface = RGB(19, 27, 42);
constexpr COLORREF input = RGB(16, 24, 39);
constexpr COLORREF border = RGB(64, 83, 109);
constexpr COLORREF ivory = RGB(247, 240, 218);
constexpr COLORREF muted = RGB(190, 197, 207);
constexpr COLORREF gold = RGB(214, 192, 138);
constexpr COLORREF green = RGB(127, 201, 155);

int DpiFor(HWND window) {
    using Query = UINT (WINAPI*)(HWND);
    const auto function = reinterpret_cast<Query>(GetProcAddress(GetModuleHandleW(L"user32.dll"), "GetDpiForWindow"));
    if (function) return static_cast<int>(function(window));
    const auto dc = GetDC(window);
    if (!dc) return 96;
    const auto dpi = GetDeviceCaps(dc, LOGPIXELSX);
    ReleaseDC(window, dc);
    return dpi;
}

template<class T> struct ReleaseCom {
    void operator()(T* value) const { if (value) value->Release(); }
};
template<class T> using ComPtr = std::unique_ptr<T, ReleaseCom<T>>;

void Rounded(HDC dc, const RECT& rect, int radius, COLORREF fill, COLORREF line) {
    const auto brush = CreateSolidBrush(fill);
    const auto pen = CreatePen(PS_SOLID, 1, line);
    const auto oldBrush = SelectObject(dc, brush);
    const auto oldPen = SelectObject(dc, pen);
    RoundRect(dc, rect.left, rect.top, rect.right, rect.bottom, radius, radius);
    SelectObject(dc, oldBrush);
    SelectObject(dc, oldPen);
    DeleteObject(brush);
    DeleteObject(pen);
}

void Fill(HDC dc, const RECT& rect, COLORREF color) {
    const auto brush = CreateSolidBrush(color);
    FillRect(dc, &rect, brush);
    DeleteObject(brush);
}

HBITMAP LoadLogo(HINSTANCE module) {
    const auto resource = FindResourceW(module, MAKEINTRESOURCEW(IDR_AURI_PNG), RT_RCDATA);
    if (!resource) return nullptr;
    const auto bytes = LoadResource(module, resource);
    auto* data = static_cast<BYTE*>(LockResource(bytes));
    if (!data) return nullptr;

    IWICImagingFactory* factoryValue = nullptr;
    if (FAILED(CoCreateInstance(CLSID_WICImagingFactory, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&factoryValue)))) return nullptr;
    ComPtr<IWICImagingFactory> factory(factoryValue);
    IWICStream* streamValue = nullptr;
    if (FAILED(factory->CreateStream(&streamValue))) return nullptr;
    ComPtr<IWICStream> stream(streamValue);
    if (FAILED(stream->InitializeFromMemory(data, SizeofResource(module, resource)))) return nullptr;
    IWICBitmapDecoder* decoderValue = nullptr;
    if (FAILED(factory->CreateDecoderFromStream(stream.get(), nullptr, WICDecodeMetadataCacheOnLoad, &decoderValue))) return nullptr;
    ComPtr<IWICBitmapDecoder> decoder(decoderValue);
    IWICBitmapFrameDecode* frameValue = nullptr;
    if (FAILED(decoder->GetFrame(0, &frameValue))) return nullptr;
    ComPtr<IWICBitmapFrameDecode> frame(frameValue);
    IWICFormatConverter* converterValue = nullptr;
    if (FAILED(factory->CreateFormatConverter(&converterValue))) return nullptr;
    ComPtr<IWICFormatConverter> converter(converterValue);
    if (FAILED(converter->Initialize(frame.get(), GUID_WICPixelFormat32bppPBGRA, WICBitmapDitherTypeNone,
                                     nullptr, 0, WICBitmapPaletteTypeCustom))) return nullptr;

    UINT width = 0, height = 0;
    if (FAILED(converter->GetSize(&width, &height)) || !width || !height || width > 2048 || height > 2048) return nullptr;
    BITMAPINFO info{};
    info.bmiHeader.biSize = sizeof(info.bmiHeader);
    info.bmiHeader.biWidth = static_cast<LONG>(width);
    info.bmiHeader.biHeight = -static_cast<LONG>(height);
    info.bmiHeader.biPlanes = 1;
    info.bmiHeader.biBitCount = 32;
    info.bmiHeader.biCompression = BI_RGB;
    void* pixels = nullptr;
    const auto bitmap = CreateDIBSection(nullptr, &info, DIB_RGB_COLORS, &pixels, nullptr, 0);
    if (!bitmap) return nullptr;
    if (FAILED(converter->CopyPixels(nullptr, width * 4, width * height * 4, static_cast<BYTE*>(pixels)))) {
        DeleteObject(bitmap);
        return nullptr;
    }
    return bitmap;
}

} // namespace

struct Wizard::Session {
    HINSTANCE module = nullptr;
    Options options;
    HANDLE thread = nullptr;
    HANDLE ready = nullptr;
    HANDLE submitted = nullptr;
    HWND window = nullptr;
    std::atomic_bool initialized{false};
    HBITMAP logo = nullptr;
    HBRUSH background = nullptr;
    HBRUSH editBackground = nullptr;
    HBRUSH noticeBackground = nullptr;
    HBRUSH progressBackground = nullptr;
    HFONT normal = nullptr;
    HFONT bold = nullptr;
    HFONT title = nullptr;
    std::array<HWND, Close - Heading + 1> controls{};
    Flow flow;
    std::wstring error;
    int dpi = 96;
    bool highContrast = false;
    bool openAuri = false;

    const wchar_t* Text(const wchar_t* pt, const wchar_t* en) const { return options.portuguese ? pt : en; }
    int Px(int value) const { return MulDiv(value, dpi, 96); }
    int Dip(int value) const { return MulDiv(value, 96, dpi); }
    HWND ControlWindow(Control control) const { return controls[control - Heading]; }

    ~Session() {
        for (auto handle : {ready, submitted, thread}) if (handle) CloseHandle(handle);
    }

    static unsigned __stdcall Run(void* raw) noexcept {
        auto* session = static_cast<Session*>(raw);
        try {
            session->RunWindow();
        } catch (...) {
            if (session->window && IsWindow(session->window)) DestroyWindow(session->window);
            if (session->logo) DeleteObject(session->logo);
            session->ReleaseStyle();
        }
        return 0;
    }

    void RunWindow() {
        using SetDpi = DPI_AWARENESS_CONTEXT (WINAPI*)(DPI_AWARENESS_CONTEXT);
        const auto setDpi = reinterpret_cast<SetDpi>(GetProcAddress(GetModuleHandleW(L"user32.dll"), "SetThreadDpiAwarenessContext"));
        const auto previousDpi = setDpi ? setDpi(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2) : nullptr;
        const auto com = CoInitializeEx(nullptr, COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE);
        ACTCTXW context{sizeof(context)};
        context.dwFlags = ACTCTX_FLAG_HMODULE_VALID | ACTCTX_FLAG_RESOURCE_NAME_VALID;
        context.hModule = module;
        context.lpResourceName = MAKEINTRESOURCEW(2);
        const auto activation = CreateActCtxW(&context);
        ULONG_PTR cookie = 0;
        const bool activated = activation != INVALID_HANDLE_VALUE && ActivateActCtx(activation, &cookie);
        INITCOMMONCONTROLSEX common{sizeof(common), ICC_PROGRESS_CLASS | ICC_STANDARD_CLASSES};
        InitCommonControlsEx(&common);
        logo = LoadLogo(module);

        struct alignas(DWORD) { DLGTEMPLATE header; WORD menu, windowClass, caption; } dialog{};
        dialog.header.style = WS_POPUP | WS_CAPTION | WS_SYSMENU | WS_THICKFRAME | DS_CENTER;
        dialog.header.dwExtendedStyle = WS_EX_APPWINDOW | WS_EX_CONTROLPARENT;
        dialog.header.cx = 390;
        dialog.header.cy = 230;
        const auto created = CreateDialogIndirectParamW(module, &dialog.header, nullptr, DialogProc, reinterpret_cast<LPARAM>(this));
        if (initialized && created && IsWindow(created)) {
            ShowWindow(created, SW_SHOW);
            SetForegroundWindow(created);
        }
        SetEvent(ready);
        MSG message{};
        while (initialized && created && IsWindow(created) && GetMessageW(&message, nullptr, 0, 0) > 0) {
            if (!IsDialogMessageW(created, &message)) {
                TranslateMessage(&message);
                DispatchMessageW(&message);
            }
        }
        if (created && IsWindow(created)) DestroyWindow(created);
        if (logo) DeleteObject(logo);
        ReleaseStyle();
        if (activated) DeactivateActCtx(0, cookie);
        if (activation != INVALID_HANDLE_VALUE) ReleaseActCtx(activation);
        if (SUCCEEDED(com)) CoUninitialize();
        if (previousDpi) setDpi(previousDpi);
    }

    void ReleaseStyle() {
        for (auto font : {normal, bold, title}) if (font) DeleteObject(font);
        for (auto brush : {background, editBackground, noticeBackground, progressBackground}) if (brush) DeleteObject(brush);
    }

    static INT_PTR CALLBACK DialogProc(HWND hwnd, UINT message, WPARAM wParam, LPARAM lParam) noexcept {
        Session* self = nullptr;
        try {
            if (message == WM_INITDIALOG) {
                self = reinterpret_cast<Session*>(lParam);
                self->window = hwnd;
                SetWindowLongPtrW(hwnd, DWLP_USER, reinterpret_cast<LONG_PTR>(self));
                self->initialized = self->Initialize();
                return FALSE;
            }
            self = reinterpret_cast<Session*>(GetWindowLongPtrW(hwnd, DWLP_USER));
            return self ? self->Handle(message, wParam, lParam) : FALSE;
        } catch (...) {
            if (self) {
                self->initialized = false;
                PostMessageW(hwnd, WM_CLOSE, 0, 0);
            }
            return FALSE;
        }
    }

    bool Initialize() {
        SetWindowTextW(window, Text(L"Instalação do Auri", L"Auri Setup"));
        auto icon = LoadIconW(module, MAKEINTRESOURCEW(IDI_AURI));
        SendMessageW(window, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(icon));
        SendMessageW(window, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(icon));
        if (const auto measured = DpiFor(window)) dpi = measured;

        for (auto id : {Heading, Description, Previous, PathLabel, Helper, Status}) Create(id, L"STATIC", SS_LEFT | SS_NOPREFIX);
        Create(Path, L"EDIT", ES_LEFT | ES_AUTOHSCROLL | WS_TABSTOP);
        Create(Browse, L"BUTTON", BS_OWNERDRAW | WS_TABSTOP);
        Create(Shortcut, L"BUTTON", BS_AUTOCHECKBOX | WS_TABSTOP);
        Create(Progress, PROGRESS_CLASSW, PBS_MARQUEE);
        Create(Launch, L"BUTTON", BS_AUTOCHECKBOX | WS_TABSTOP);
        for (auto id : {Back, Close, Primary}) Create(id, L"BUTTON", BS_OWNERDRAW | WS_TABSTOP);
        if (std::any_of(controls.begin(), controls.end(), [](HWND control) { return !control; })) return false;
        for (auto id : {Shortcut, Launch}) {
            if (!SetWindowSubclass(ControlWindow(id), CheckBoxProc, 1, reinterpret_cast<DWORD_PTR>(this))) return false;
        }

        SendMessageW(ControlWindow(Path), EM_SETLIMITTEXT, options.pathLimit, 0);
        SendMessageW(ControlWindow(Path), EM_SETREADONLY, options.installed, 0);
        SendMessageW(ControlWindow(Path), EM_SETMARGINS, EC_LEFTMARGIN | EC_RIGHTMARGIN, MAKELPARAM(Px(9), Px(9)));
        SetText(PathLabel, Text(L"&Pasta de instalação", L"Installation &folder"));
        SetWindowLongPtrW(ControlWindow(PathLabel), GWL_STYLE,
                           GetWindowLongPtrW(ControlWindow(PathLabel), GWL_STYLE) & ~SS_NOPREFIX);
        SetText(Path, options.path.c_str());
        SetText(Browse, Text(L"Procurar…", L"Browse…"));
        SetText(Shortcut, Text(L"Criar atalho na Área de Trabalho", L"Create a desktop shortcut"));
        SetText(Launch, Text(L"Abrir o Auri ao concluir", L"Open Auri when finished"));
        CheckDlgButton(window, Shortcut, options.desktopShortcut ? BST_CHECKED : BST_UNCHECKED);
        CheckDlgButton(window, Launch, BST_CHECKED);
        ApplyStyle();
        SizeInitialWindow();
        Refresh();
        return true;
    }

    void Create(Control id, const wchar_t* type, DWORD style) {
        controls[id - Heading] = CreateWindowExW(0, type, L"", WS_CHILD | style, 0, 0, 1, 1, window,
                                                 reinterpret_cast<HMENU>(static_cast<INT_PTR>(id)), module, nullptr);
    }

    void SizeInitialWindow() {
        RECT frame{0, 0, Px(initialWidth), Px(initialHeight)};
        constexpr DWORD style = WS_POPUP | WS_CAPTION | WS_SYSMENU | WS_THICKFRAME;
        using Adjust = BOOL (WINAPI*)(LPRECT, DWORD, BOOL, DWORD, UINT);
        const auto adjust = reinterpret_cast<Adjust>(GetProcAddress(GetModuleHandleW(L"user32.dll"), "AdjustWindowRectExForDpi"));
        if (adjust) adjust(&frame, style, FALSE, WS_EX_APPWINDOW, dpi);
        else AdjustWindowRectEx(&frame, style, FALSE, WS_EX_APPWINDOW);
        MONITORINFO monitor{sizeof(monitor)};
        GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &monitor);
        const auto work = monitor.rcWork;
        const auto width = std::min(frame.right - frame.left, work.right - work.left);
        const auto height = std::min(frame.bottom - frame.top, work.bottom - work.top);
        SetWindowPos(window, nullptr, work.left + (work.right - work.left - width) / 2,
                     work.top + (work.bottom - work.top - height) / 2, width, height, SWP_NOZORDER | SWP_NOACTIVATE);
    }

    void ApplyStyle() {
        const auto oldNormal = normal;
        const auto oldBold = bold;
        const auto oldTitle = title;
        HIGHCONTRASTW contrast{sizeof(contrast)};
        highContrast = SystemParametersInfoW(SPI_GETHIGHCONTRAST, sizeof(contrast), &contrast, 0) &&
                       (contrast.dwFlags & HCF_HIGHCONTRASTON);
        if (background) DeleteObject(background);
        if (editBackground) DeleteObject(editBackground);
        if (noticeBackground) DeleteObject(noticeBackground);
        if (progressBackground) DeleteObject(progressBackground);
        background = CreateSolidBrush(Background());
        editBackground = CreateSolidBrush(Input());
        noticeBackground = CreateSolidBrush(highContrast ? Background() : RGB(26, 30, 40));
        progressBackground = CreateSolidBrush(highContrast ? Background() : surface);
        normal = CreateFontW(-Px(15), 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
        bold = CreateFontW(-Px(15), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
        title = CreateFontW(-Px(32), 0, 0, 0, FW_SEMIBOLD, FALSE, FALSE, FALSE, DEFAULT_CHARSET, 0, 0, CLEARTYPE_QUALITY, 0, L"Segoe UI");
        for (const auto control : controls) if (control) SendMessageW(control, WM_SETFONT, reinterpret_cast<WPARAM>(normal), FALSE);
        SendMessageW(ControlWindow(Heading), WM_SETFONT, reinterpret_cast<WPARAM>(title), FALSE);
        SendMessageW(ControlWindow(PathLabel), WM_SETFONT, reinterpret_cast<WPARAM>(bold), FALSE);
        for (auto font : {oldNormal, oldBold, oldTitle}) if (font) DeleteObject(font);

        constexpr DWORD immersiveDarkMode = 20;
        BOOL dark = highContrast ? FALSE : TRUE;
        DwmSetWindowAttribute(window, immersiveDarkMode, &dark, sizeof(dark));
        SendMessageW(ControlWindow(Progress), PBM_SETBKCOLOR, 0, highContrast ? GetSysColor(COLOR_WINDOW) : border);
        SendMessageW(ControlWindow(Progress), PBM_SETBARCOLOR, 0, Accent());
    }

    COLORREF Background() const { return highContrast ? GetSysColor(COLOR_WINDOW) : navy; }
    COLORREF Foreground() const { return highContrast ? GetSysColor(COLOR_WINDOWTEXT) : ivory; }
    COLORREF Secondary() const { return highContrast ? Foreground() : muted; }
    COLORREF Accent() const { return highContrast ? GetSysColor(COLOR_HIGHLIGHT) : gold; }
    COLORREF Input() const { return highContrast ? Background() : input; }

    void SetText(Control id, const wchar_t* value) const { SetWindowTextW(ControlWindow(id), value); }
    void Visible(Control id, bool visible) const { ShowWindow(ControlWindow(id), visible ? SW_SHOWNA : SW_HIDE); }

    void Refresh(bool changeFocus = true) {
        const auto page = flow.page;
        const bool optionsPage = page == Page::Options;
        const bool installing = page == Page::Installing;
        const bool failed = page == Page::Error;
        const bool done = page == Page::Complete;
        const bool errorOptions = failed && flow.recovery != Recovery::None;
        for (auto id : {PathLabel, Path, Shortcut}) Visible(id, optionsPage);
        Visible(Browse, optionsPage && !options.installed);
        Visible(Previous, optionsPage && options.installed);
        Visible(Helper, (optionsPage && !options.installed) || (installing && flow.mutating));
        Visible(Status, installing);
        Visible(Progress, installing);
        Visible(Launch, done);
        Visible(Back, optionsPage || (failed && flow.recovery == Recovery::Retry));
        Visible(Close, page == Page::Welcome || (installing && flow.CanClose()) ||
                       (errorOptions && flow.recovery == Recovery::Options));
        Visible(Primary, !installing);

        switch (page) {
        case Page::Welcome:
            SetText(Heading, Text(L"Bem-vindo ao Auri", L"Welcome to Auri"));
            SetText(Description, Text(L"Sua biblioteca de obras seriadas, guardada neste dispositivo.",
                                      L"Your library for serialized stories, stored on this device."));
            SetText(Primary, Text(L"Continuar", L"Continue"));
            break;
        case Page::Options: {
            SetText(Heading, Text(L"Opções de instalação", L"Installation options"));
            SetText(Description, options.installed ? Text(L"Confira as opções antes de atualizar.", L"Review the options before updating.")
                                                  : Text(L"Escolha a pasta e o atalho do Auri.", L"Choose the Auri folder and shortcut."));
            const auto previous = options.previousVersion.empty()
                ? std::wstring(Text(L"Instalação do Auri encontrada", L"Existing Auri installation found"))
                : std::wstring(L"Auri ") + options.previousVersion + Text(L" encontrado", L" found");
            const auto notice = previous + Text(L"\nA pasta está bloqueada para atualizar a instalação existente. Sua biblioteca e suas preferências serão preservadas.",
                                               L"\nThis folder is locked for the existing installation. Your library and preferences will be kept.");
            SetText(Previous, notice.c_str());
            SetText(Helper, Text(L"Use uma pasta vazia em uma unidade local.", L"Use an empty folder on a local drive."));
            SetText(Primary, options.installed ? Text(L"Atualizar", L"Update") : Text(L"Instalar", L"Install"));
            SetText(Back, Text(L"Voltar", L"Back"));
            break;
        }
        case Page::Installing:
            SetText(Heading, Text(L"Instalando o Auri", L"Installing Auri"));
            SetText(Description, Text(L"Acompanhe as etapas da instalação.", L"Follow the installation steps."));
            SetText(Status, PhaseText(flow.phase));
            SetText(Helper, Text(L"O cancelamento fica indisponível durante alterações nos arquivos.",
                                 L"Cancellation is unavailable while installation files are being changed."));
            break;
        case Page::Complete:
            SetText(Heading, options.installed ? Text(L"Auri atualizado", L"Auri updated") : Text(L"Auri instalado", L"Auri installed"));
            SetText(Description, options.installed ? Text(L"Sua biblioteca e suas preferências continuam disponíveis.",
                                                         L"Your library and preferences are still available.")
                                                   : Text(L"Tudo pronto para começar sua biblioteca.", L"Your library is ready to get started."));
            SetText(Primary, Text(L"Concluir", L"Finish"));
            break;
        case Page::Error:
            SetText(Heading, Text(L"Não foi possível instalar o Auri", L"Auri could not be installed"));
            SetText(Description, error.c_str());
            SetText(Back, Text(L"Rever opções", L"Review options"));
            SetText(Primary, flow.recovery == Recovery::Retry ? Text(L"Tentar novamente", L"Try again")
                : flow.recovery == Recovery::Options ? Text(L"Rever opções", L"Review options") : Text(L"Fechar", L"Close"));
            NotifyWinEvent(EVENT_OBJECT_NAMECHANGE, ControlWindow(Description), OBJID_CLIENT, CHILDID_SELF);
            break;
        case Page::Closed: return;
        }
        SetText(Close, failed ? Text(L"Fechar", L"Close") : Text(L"Cancelar", L"Cancel"));
        const auto caption = std::wstring(Text(L"Instalação do Auri", L"Auri Setup")) + L" — " +
            (page == Page::Welcome ? Text(L"Boas-vindas", L"Welcome") :
             optionsPage ? Text(L"Configurações", L"Options") :
             installing ? Text(L"Instalando", L"Installing") :
             done ? Text(L"Concluído", L"Complete") : Text(L"Falha na instalação", L"Installation failed"));
        SetWindowTextW(window, (options.preview ? caption + Text(L" · Prévia", L" · Preview") : caption).c_str());
        EnableMenuItem(GetSystemMenu(window, FALSE), SC_CLOSE, MF_BYCOMMAND | (flow.CanClose() ? MF_ENABLED : MF_GRAYED));
        SendMessageW(ControlWindow(Progress), PBM_SETMARQUEE, installing ? TRUE : FALSE, 0);
        if (installing) NotifyWinEvent(EVENT_OBJECT_NAMECHANGE, ControlWindow(Status), OBJID_CLIENT, CHILDID_SELF);
        SendMessageW(window, DM_SETDEFID, installing ? (flow.CanClose() ? Close : 0) : Primary, 0);
        Layout();
        RedrawWindow(window, nullptr, nullptr, RDW_INVALIDATE | RDW_ALLCHILDREN);
        if (changeFocus) {
            if (installing) SetFocus(flow.CanClose() ? ControlWindow(Close) : window);
            else if (optionsPage) SetFocus(ControlWindow(Path));
            else SetFocus(ControlWindow(Primary));
        }
    }

    const wchar_t* PhaseText(Phase phase) const {
        switch (phase) {
        case Phase::Prepare: return Text(L"Preparando a instalação…", L"Preparing the installation…");
        case Phase::Copy: return options.installed ? Text(L"Atualizando os arquivos do Auri…", L"Replacing Auri files…")
                                                   : Text(L"Copiando os arquivos do Auri…", L"Copying Auri files…");
        case Phase::Integrate: return Text(L"Configurando a integração com o Windows…", L"Setting up Windows integration…");
        }
        return L"";
    }

    struct Grid { int width, height, side, rail, x, content, top, footer; bool compact; };

    Grid Measure() const {
        RECT client{};
        GetClientRect(window, &client);
        const auto width = Dip(client.right);
        const auto height = Dip(client.bottom);
        const bool compact = width < 610;
        const int side = compact ? 0 : 214;
        const int rail = compact ? 78 : 0;
        const int margin = compact ? 22 : 38;
        const int footer = std::max(rail, height - 68);
        int block = 200;
        if (flow.page == Page::Options) block = options.installed ? 294 : 235;
        if (flow.page == Page::Installing) block = 272;
        if (flow.page == Page::Error) block = 212;
        return {width, height, side, rail, side + margin, std::max(0, width - side - margin * 2),
                std::max(rail + 14, (rail + footer - block) / 2), footer, compact};
    }

    void Move(Control id, int x, int y, int width, int height) const {
        MoveWindow(ControlWindow(id), Px(x), Px(y), Px(std::max(0, width)), Px(height), FALSE);
    }

    void Layout() {
        if (!ControlWindow(Primary)) return;
        const auto g = Measure();
        const bool welcome = flow.page == Page::Welcome;
        const bool done = flow.page == Page::Complete;
        const bool errorPage = flow.page == Page::Error;
        const bool narrow = g.content < 445;
        const int heading = g.top + (welcome ? 107 : done ? 69 : 0);
        const int titleHeight = errorPage && narrow ? 86 : 47;
        Move(Heading, g.x, heading, g.content, titleHeight);
        Move(Description, g.x, heading + titleHeight, g.content, errorPage ? 118 : 48);
        const int pathY = g.top + (options.installed ? 172 : 111);
        Move(Previous, g.x + 12, g.top + 82, g.content - 24, 68);
        Move(PathLabel, g.x, pathY - 24, g.content, 22);
        const int editWidth = g.content - (options.installed ? 0 : 112);
        Move(Path, g.x + 1, pathY + 10, editWidth - 2, 24);
        Move(Browse, g.x + editWidth + 8, pathY, 104, 41);
        Move(Shortcut, g.x, pathY + (options.installed ? 51 : 72), g.content, 34);
        Move(Helper, g.x, flow.page == Page::Installing ? g.top + 216 : pathY + 44, g.content, 42);
        Move(Status, g.x + 14, g.top + 88, g.content - 28, 24);
        Move(Progress, g.x + 14, g.top + 118, g.content - 28, 8);
        Move(Launch, g.x, heading + 100, g.content, 34);

        const int primaryWidth = errorPage ? 164 : 126;
        const int right = g.width - 18;
        const int actionY = g.footer + 13;
        Move(Primary, right - primaryWidth, actionY, primaryWidth, 41);
        Move(Back, right - primaryWidth - 136, actionY, 128, 41);
        const bool installing = flow.page == Page::Installing;
        const int closeX = installing ? right - 104 : right - primaryWidth - 112;
        Move(Close, closeX, actionY, 104, 41);
    }

    void DrawTextAt(HDC dc, RECT rect, const wchar_t* text, COLORREF color, HFONT font, UINT flags) const {
        const auto old = SelectObject(dc, font);
        SetBkMode(dc, TRANSPARENT);
        SetTextColor(dc, color);
        DrawTextW(dc, text, -1, &rect, flags | DT_NOPREFIX);
        SelectObject(dc, old);
    }

    RECT Rect(int left, int top, int right, int bottom) const { return {Px(left), Px(top), Px(right), Px(bottom)}; }

    void Paint() {
        PAINTSTRUCT paint{};
        const auto dc = BeginPaint(window, &paint);
        const auto g = Measure();
        const auto panel = highContrast ? Background() : sidebar;
        Fill(dc, Rect(0, 0, g.width, g.height), Background());
        Fill(dc, g.compact ? Rect(0, 0, g.width, g.rail) : Rect(0, 0, g.side, g.footer), panel);
        Fill(dc, Rect(0, g.footer, g.width, g.height), panel);
        Fill(dc, Rect(0, g.footer, g.width, g.footer + 1), highContrast ? Foreground() : border);
        const int reserved = flow.page == Page::Error ? 320 : 282;
        const int versionRight = std::min(g.width / 2, g.width - reserved);
        DrawTextAt(dc, Rect(18, g.footer, versionRight, g.height), (L"Auri Desktop " + options.version).c_str(),
                   Secondary(), normal, DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS);
        DrawSteps(dc, g);
        if (flow.page == Page::Welcome) PaintLogo(dc, g.x, g.top);
        if (flow.page == Page::Complete) {
            Rounded(dc, Rect(g.x, g.top, g.x + 53, g.top + 53), Px(53), highContrast ? Background() : RGB(19, 41, 31),
                    highContrast ? Foreground() : green);
            DrawTextAt(dc, Rect(g.x, g.top, g.x + 53, g.top + 53), L"✓", highContrast ? Foreground() : green, title,
                       DT_SINGLELINE | DT_CENTER | DT_VCENTER);
        }
        if (flow.page == Page::Options) {
            const int pathY = g.top + (options.installed ? 172 : 111);
            const int editWidth = g.content - (options.installed ? 0 : 112);
            Rounded(dc, Rect(g.x, pathY, g.x + editWidth, pathY + 41), Px(10), Input(),
                    GetFocus() == ControlWindow(Path) ? Accent() : highContrast ? Foreground() : border);
            if (options.installed) Rounded(dc, Rect(g.x, g.top + 72, g.x + g.content, g.top + 153),
                Px(12), highContrast ? Background() : RGB(26, 30, 40), highContrast ? Foreground() : RGB(97, 85, 62));
        }
        if (flow.page == Page::Installing) DrawProgress(dc, g);
        EndPaint(window, &paint);
    }

    void PaintLogo(HDC dc, int x, int y) const {
        if (!logo) {
            DrawIconEx(dc, Px(x), Px(y), LoadIconW(module, MAKEINTRESOURCEW(IDI_AURI)), Px(88), Px(88), 0, nullptr, DI_NORMAL);
            return;
        }
        BITMAP source{};
        GetObjectW(logo, sizeof(source), &source);
        const auto image = CreateCompatibleDC(dc);
        const auto old = SelectObject(image, logo);
        BLENDFUNCTION blend{AC_SRC_OVER, 0, 255, AC_SRC_ALPHA};
        AlphaBlend(dc, Px(x), Px(y), Px(88), Px(88), image, 0, 0, source.bmWidth, source.bmHeight, blend);
        SelectObject(image, old);
        DeleteDC(image);
    }

    void DrawSteps(HDC dc, const Grid& g) const {
        const wchar_t* names[] = {Text(L"Boas-vindas", L"Welcome"), Text(L"Configurações", L"Options"),
                                  Text(L"Instalando", L"Installing"), Text(L"Concluído", L"Complete")};
        const int current = flow.page == Page::Error ? 2 : static_cast<int>(flow.page);
        for (int index = 0; index < 4; ++index) {
            const int width = g.compact ? (g.width - 36) / 2 : g.side - 36;
            const int x = g.compact ? 18 + (index % 2) * (width + 2) : 18;
            const int y = g.compact ? 7 + (index / 2) * 33 : 28 + index * 43;
            const bool selected = index == current;
            const auto fill = selected ? (highContrast ? Accent() : RGB(34, 46, 67)) : (highContrast ? Background() : sidebar);
            if (selected) Rounded(dc, Rect(x, y, x + width, y + 33), Px(11), fill, fill);
            Rounded(dc, Rect(x + 10, y + 12, x + 19, y + 21), Px(9),
                    index <= current ? (highContrast && selected ? GetSysColor(COLOR_HIGHLIGHTTEXT) : Accent()) : fill,
                    selected && highContrast ? GetSysColor(COLOR_HIGHLIGHTTEXT) : Secondary());
            DrawTextAt(dc, Rect(x + 29, y, x + width - 5, y + 33), names[index],
                       highContrast && selected ? GetSysColor(COLOR_HIGHLIGHTTEXT) : selected ? Foreground() : Secondary(),
                       selected ? bold : normal, DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS);
        }
    }

    void DrawProgress(HDC dc, const Grid& g) const {
        Rounded(dc, Rect(g.x, g.top + 78, g.x + g.content, g.top + 204), Px(14),
                highContrast ? Background() : surface, highContrast ? Foreground() : border);
        const wchar_t* names[] = {Text(L"Preparar instalação", L"Prepare installation"), Text(L"Copiar arquivos do Auri", L"Copy Auri files"),
                                  Text(L"Configurar atalhos e integração", L"Configure shortcuts and integration")};
        const int current = static_cast<int>(flow.phase);
        for (int index = 0; index < 3; ++index) {
            const int y = g.top + 136 + index * 20;
            const wchar_t* state = index < current ? Text(L"Concluída", L"Complete") : index == current
                ? Text(L"Em andamento", L"In progress") : Text(L"Aguardando", L"Waiting");
            DrawTextAt(dc, Rect(g.x + 14, y, g.x + g.content - 122, y + 20), names[index],
                       Secondary(), normal, DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS);
            DrawTextAt(dc, Rect(g.x + g.content - 122, y, g.x + g.content - 14, y + 20), state,
                       index == current ? (highContrast ? Foreground() : gold) : Secondary(),
                       normal, DT_SINGLELINE | DT_VCENTER | DT_RIGHT);
        }
    }

    void DrawButton(const DRAWITEMSTRUCT& item) const {
        const bool primary = item.CtlID == Primary;
        const bool pressed = (item.itemState & ODS_SELECTED) != 0;
        const auto fill = highContrast ? GetSysColor(primary ? COLOR_HIGHLIGHT : COLOR_BTNFACE)
            : primary ? (pressed ? RGB(192, 166, 101) : gold) : (pressed ? RGB(30, 42, 64) : surface);
        const auto color = highContrast ? GetSysColor(primary ? COLOR_HIGHLIGHTTEXT : COLOR_BTNTEXT)
            : primary ? RGB(9, 13, 21) : ivory;
        Fill(item.hDC, item.rcItem, highContrast ? Background() : item.CtlID == Browse ? navy : sidebar);
        Rounded(item.hDC, item.rcItem, Px(13), fill, primary ? fill : highContrast ? Foreground() : border);
        wchar_t label[96]{};
        GetWindowTextW(item.hwndItem, label, static_cast<int>(std::size(label)));
        DrawTextAt(item.hDC, item.rcItem, label, color, bold, DT_SINGLELINE | DT_CENTER | DT_VCENTER);
        if (item.itemState & ODS_FOCUS) {
            auto focus = item.rcItem;
            InflateRect(&focus, -Px(4), -Px(4));
            DrawFocusRect(item.hDC, &focus);
        }
    }

    static LRESULT CALLBACK CheckBoxProc(HWND control, UINT message, WPARAM wParam, LPARAM lParam,
                                         UINT_PTR id, DWORD_PTR data) {
        const auto self = reinterpret_cast<Session*>(data);
        if (message == WM_PAINT) {
            PAINTSTRUCT paint{};
            const auto dc = BeginPaint(control, &paint);
            self->DrawCheckBox(control, dc);
            EndPaint(control, &paint);
            return 0;
        }
        if (message == WM_PRINTCLIENT) {
            self->DrawCheckBox(control, reinterpret_cast<HDC>(wParam));
            return 0;
        }
        if (message == WM_NCDESTROY) RemoveWindowSubclass(control, CheckBoxProc, id);
        const auto result = DefSubclassProc(control, message, wParam, lParam);
        if (message == BM_SETCHECK || message == WM_SETFOCUS || message == WM_KILLFOCUS) {
            InvalidateRect(control, nullptr, FALSE);
        }
        return result;
    }

    void DrawCheckBox(HWND control, HDC dc) const {
        RECT box{};
        GetClientRect(control, &box);
        Fill(dc, box, Background());
        const int y = (Dip(box.bottom) - 19) / 2;
        const bool checked = SendMessageW(control, BM_GETCHECK, 0, 0) == BST_CHECKED;
        const auto mark = Rect(2, y, 21, y + 19);
        Rounded(dc, mark, Px(7), checked ? Accent() : Input(), checked ? Accent() : Secondary());
        if (checked) DrawTextAt(dc, mark, L"✓", highContrast ? GetSysColor(COLOR_HIGHLIGHTTEXT) : navy, bold,
                               DT_SINGLELINE | DT_CENTER | DT_VCENTER);
        wchar_t label[128]{};
        GetWindowTextW(control, label, static_cast<int>(std::size(label)));
        const auto labelArea = Rect(30, 0, Dip(box.right), Dip(box.bottom));
        DrawTextAt(dc, labelArea, label, Foreground(), normal, DT_SINGLELINE | DT_VCENTER | DT_END_ELLIPSIS);
        if (GetFocus() == control) {
            RECT focus{0, Px(y - 2), box.right, Px(y + 21)};
            DrawFocusRect(dc, &focus);
        }
    }

    void BrowseFolder() {
        IFileOpenDialog* value = nullptr;
        if (FAILED(CoCreateInstance(CLSID_FileOpenDialog, nullptr, CLSCTX_INPROC_SERVER, IID_PPV_ARGS(&value)))) {
            MessageBoxW(window, Text(L"O seletor de pasta não abriu. Digite o caminho no campo de instalação.",
                                    L"The folder picker could not open. Enter the path in the installation field."),
                        Text(L"Pasta de instalação", L"Installation folder"), MB_OK | MB_ICONINFORMATION);
            return;
        }
        ComPtr<IFileOpenDialog> picker(value);
        FILEOPENDIALOGOPTIONS flags{};
        if (FAILED(picker->GetOptions(&flags)) || FAILED(picker->SetOptions(flags | FOS_PICKFOLDERS | FOS_FORCEFILESYSTEM | FOS_PATHMUSTEXIST)) ||
            FAILED(picker->Show(window))) return;
        IShellItem* itemValue = nullptr;
        if (FAILED(picker->GetResult(&itemValue))) return;
        ComPtr<IShellItem> item(itemValue);
        PWSTR result = nullptr;
        if (FAILED(item->GetDisplayName(SIGDN_FILESYSPATH, &result))) return;
        if (lstrlenW(result) <= options.pathLimit) SetText(Path, result);
        else MessageBoxW(window, Text(L"Escolha uma pasta com um caminho mais curto.", L"Choose a folder with a shorter path."),
                         Text(L"Pasta de instalação", L"Installation folder"), MB_OK | MB_ICONINFORMATION);
        CoTaskMemFree(result);
        SetFocus(ControlWindow(Path));
    }

    void CloseWindow() {
        if (!flow.CanClose()) return;
        if ((flow.page == Page::Welcome || flow.page == Page::Options) &&
            MessageBoxW(window, Text(L"O assistente será fechado.", L"Setup will close."),
                        Text(L"Cancelar a instalação?", L"Cancel installation?"),
                        MB_YESNO | MB_DEFBUTTON2 | MB_ICONQUESTION) != IDYES) return;
        flow.Close();
        DestroyWindow(window);
    }

    void ActivatePrimary() {
        switch (flow.page) {
        case Page::Welcome: flow.Continue(); Refresh(); break;
        case Page::Options:
        case Page::Error:
            if (flow.page == Page::Error && flow.recovery == Recovery::None) { CloseWindow(); break; }
            if (flow.page == Page::Error && flow.recovery == Recovery::Options) { flow.Back(); Refresh(); break; }
            if (flow.Submit()) {
                Refresh();
                SetEvent(submitted);
            }
            break;
        case Page::Complete:
            openAuri = IsDlgButtonChecked(window, Launch) == BST_CHECKED;
            CloseWindow();
            break;
        default: break;
        }
    }

    INT_PTR OnEngine(Request request, LPARAM data) {
        switch (request) {
        case Request::Selection: {
            if (flow.page != Page::Installing || flow.mutating) return FALSE;
            auto& selection = *reinterpret_cast<Selection*>(data);
            if (options.installed) selection.path = options.path;
            else {
                const auto edit = ControlWindow(Path);
                selection.path.resize(static_cast<size_t>(GetWindowTextLengthW(edit)) + 1);
                const auto size = GetWindowTextW(edit, selection.path.data(), static_cast<int>(selection.path.size()));
                selection.path.resize(static_cast<size_t>(size));
            }
            selection.desktopShortcut = IsDlgButtonChecked(window, Shortcut) == BST_CHECKED;
            return TRUE;
        }
        case Request::Mutating:
            if (!flow.BeginMutation()) return FALSE;
            Refresh();
            return TRUE;
        case Request::Integrating:
            if (!flow.Integrating()) return FALSE;
            Refresh(false);
            return TRUE;
        case Request::Retry:
        case Request::Review:
        case Request::Failed:
            if (!flow.Fail(request == Request::Retry ? Recovery::Retry : request == Request::Review ? Recovery::Options : Recovery::None)) return FALSE;
            error = reinterpret_cast<const wchar_t*>(data);
            Refresh();
            return TRUE;
        case Request::Success:
            if (!flow.Succeed()) return FALSE;
            Refresh();
            return TRUE;
        case Request::Stop:
            DestroyWindow(window);
            return TRUE;
        }
        return FALSE;
    }

    INT_PTR Handle(UINT message, WPARAM wParam, LPARAM lParam) {
        switch (message) {
        case WM_COMMAND:
            if (LOWORD(wParam) == Path && (HIWORD(wParam) == EN_SETFOCUS || HIWORD(wParam) == EN_KILLFOCUS)) {
                InvalidateRect(window, nullptr, FALSE);
                return TRUE;
            }
            if (HIWORD(wParam) != BN_CLICKED) return FALSE;
            switch (LOWORD(wParam)) {
            case IDOK: case Primary: ActivatePrimary(); return TRUE;
            case IDCANCEL: case Close: CloseWindow(); return TRUE;
            case Back: flow.Back(); Refresh(); return TRUE;
            case Browse: BrowseFolder(); return TRUE;
            }
            return FALSE;
        case WM_CLOSE: if (!initialized) DestroyWindow(window); else CloseWindow(); return TRUE;
        case WM_PAINT: Paint(); return TRUE;
        case WM_ERASEBKGND: return TRUE;
        case WM_SIZE: Layout(); InvalidateRect(window, nullptr, FALSE); return TRUE;
        case WM_GETMINMAXINFO: {
            const auto info = reinterpret_cast<MINMAXINFO*>(lParam);
            MONITORINFO monitor{sizeof(monitor)};
            GetMonitorInfoW(MonitorFromWindow(window, MONITOR_DEFAULTTONEAREST), &monitor);
            info->ptMinTrackSize.x = std::min<LONG>(Px(510), monitor.rcWork.right - monitor.rcWork.left);
            info->ptMinTrackSize.y = std::min<LONG>(Px(565), monitor.rcWork.bottom - monitor.rcWork.top);
            return TRUE;
        }
        case WM_DPICHANGED: {
            dpi = HIWORD(wParam);
            const auto position = reinterpret_cast<RECT*>(lParam);
            ApplyStyle();
            SendMessageW(ControlWindow(Path), EM_SETMARGINS, EC_LEFTMARGIN | EC_RIGHTMARGIN, MAKELPARAM(Px(9), Px(9)));
            SetWindowPos(window, nullptr, position->left, position->top, position->right - position->left,
                         position->bottom - position->top, SWP_NOZORDER | SWP_NOACTIVATE);
            return TRUE;
        }
        case WM_SETTINGCHANGE: case WM_SYSCOLORCHANGE:
            if (ControlWindow(Primary)) { ApplyStyle(); Refresh(false); }
            return TRUE;
        case WM_DRAWITEM:
            DrawButton(*reinterpret_cast<const DRAWITEMSTRUCT*>(lParam));
            return TRUE;
        case WM_CTLCOLORSTATIC: case WM_CTLCOLOREDIT: case WM_CTLCOLORBTN: {
            const auto dc = reinterpret_cast<HDC>(wParam);
            const auto id = GetDlgCtrlID(reinterpret_cast<HWND>(lParam));
            const bool edit = id == Path;
            const bool status = id == Status;
            const bool notice = id == Previous;
            const bool subdued = id == Description || id == Helper || id == Previous;
            SetTextColor(dc, status && !highContrast ? gold : subdued ? Secondary() : Foreground());
            SetBkColor(dc, edit ? Input() : notice && !highContrast ? RGB(26, 30, 40)
                : status && !highContrast ? surface : Background());
            return reinterpret_cast<INT_PTR>(edit ? editBackground : notice ? noticeBackground
                : status ? progressBackground : background);
        }
        case EngineMessage: {
            const auto request = static_cast<Request>(wParam);
            const auto result = OnEngine(request, lParam);
            if (request != Request::Stop) SetWindowLongPtrW(window, DWLP_MSGRESULT, result);
            return TRUE;
        }
        }
        return FALSE;
    }
};

Wizard::~Wizard() { Stop(); }

bool Wizard::Open(HINSTANCE module, Options options) {
    if (session_) return false;
    auto session = std::make_unique<Session>();
    session->module = module;
    session->options = std::move(options);
    session->ready = CreateEventW(nullptr, TRUE, FALSE, nullptr);
    session->submitted = CreateEventW(nullptr, FALSE, FALSE, nullptr);
    if (!session->ready || !session->submitted) return false;
    session->thread = reinterpret_cast<HANDLE>(_beginthreadex(nullptr, 0, Session::Run, session.get(), 0, nullptr));
    if (!session->thread) return false;
    const HANDLE wait[] = {session->thread, session->ready};
    const auto state = WaitForMultipleObjects(2, wait, FALSE, INFINITE);
    session_ = session.release();
    if (state == WAIT_OBJECT_0 + 1 && session_->initialized && IsWindow(session_->window)) return true;
    Stop();
    return false;
}

bool Wizard::WaitForSelection(Selection& selection) {
    if (!session_) return false;
    const HANDLE wait[] = {session_->thread, session_->submitted};
    return WaitForMultipleObjects(2, wait, FALSE, INFINITE) == WAIT_OBJECT_0 + 1 &&
           SendMessageW(session_->window, EngineMessage, static_cast<WPARAM>(Request::Selection), reinterpret_cast<LPARAM>(&selection));
}

bool Wizard::BeginMutation() {
    return session_ && SendMessageW(session_->window, EngineMessage, static_cast<WPARAM>(Request::Mutating), 0);
}

bool Wizard::Integrating() {
    return session_ && SendMessageW(session_->window, EngineMessage, static_cast<WPARAM>(Request::Integrating), 0);
}

bool Wizard::Fail(const std::wstring& detail, bool canRetry) {
    return session_ && SendMessageW(session_->window, EngineMessage, static_cast<WPARAM>(canRetry ? Request::Retry : Request::Review),
                                   reinterpret_cast<LPARAM>(detail.c_str()));
}

bool Wizard::Succeed() {
    return session_ && SendMessageW(session_->window, EngineMessage, static_cast<WPARAM>(Request::Success), 0);
}

Outcome Wizard::WaitForClose() {
    if (!session_ || WaitForSingleObject(session_->thread, INFINITE) != WAIT_OBJECT_0) return Outcome::Closed;
    return session_->openAuri ? Outcome::Open : Outcome::Closed;
}

void Wizard::Stop() {
    if (!session_) return;
    if (WaitForSingleObject(session_->thread, 0) == WAIT_TIMEOUT && IsWindow(session_->window))
        SendMessageW(session_->window, EngineMessage, static_cast<WPARAM>(Request::Stop), 0);
    WaitForSingleObject(session_->thread, INFINITE);
    delete std::exchange(session_, nullptr);
}

} // namespace auri
