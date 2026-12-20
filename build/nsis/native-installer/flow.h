#pragma once

namespace auri {

enum class Page { Welcome, Options, Installing, Complete, Error, Closed };
enum class Phase { Prepare, Copy, Integrate };
enum class Recovery { None, Options, Retry };

// All transitions happen on the window thread. Only the engine can cross the
// mutation boundary or report completion.
struct Flow {
    Page page = Page::Welcome;
    Phase phase = Phase::Prepare;
    Recovery recovery = Recovery::None;
    bool mutating = false;

    constexpr void Continue() {
        if (page == Page::Welcome) page = Page::Options;
    }
    constexpr void Back() {
        if (page == Page::Options) page = Page::Welcome;
        else if (page == Page::Error && recovery != Recovery::None) page = Page::Options;
    }
    constexpr bool Submit() {
        if (page != Page::Options && !(page == Page::Error && recovery == Recovery::Retry)) return false;
        phase = Phase::Prepare;
        recovery = Recovery::None;
        page = Page::Installing;
        return true;
    }
    constexpr bool BeginMutation() {
        if (page != Page::Installing || mutating) return false;
        mutating = true;
        phase = Phase::Copy;
        return true;
    }
    constexpr bool Integrating() {
        if (page != Page::Installing || !mutating || phase != Phase::Copy) return false;
        phase = Phase::Integrate;
        return true;
    }
    constexpr bool Succeed() {
        if (page != Page::Installing || !mutating || phase != Phase::Integrate) return false;
        page = Page::Complete;
        return true;
    }
    constexpr bool Fail(Recovery requested) {
        if (page != Page::Installing) return false;
        recovery = mutating ? Recovery::None : requested;
        page = Page::Error;
        return true;
    }
    constexpr bool CanClose() const { return page != Page::Closed && (page != Page::Installing || !mutating); }
    constexpr bool Close() {
        if (!CanClose()) return false;
        page = Page::Closed;
        return true;
    }
};

} // namespace auri
