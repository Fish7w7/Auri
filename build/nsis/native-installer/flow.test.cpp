#include "flow.h"

#include <cassert>

int main() {
    using namespace auri;
    Flow flow;
    assert(!flow.Submit() && !flow.BeginMutation());
    flow.Continue();
    assert(flow.page == Page::Options && flow.CanClose());
    flow.Back();
    assert(flow.page == Page::Welcome);
    flow.Continue();
    assert(flow.Submit() && flow.phase == Phase::Prepare && flow.CanClose());
    assert(flow.Fail(Recovery::Options) && !flow.Submit());
    flow.Back();
    assert(flow.page == Page::Options && flow.Submit());
    assert(flow.Fail(Recovery::Retry) && flow.Submit());
    assert(flow.BeginMutation() && !flow.CanClose());
    assert(!flow.Close() && !flow.Succeed() && !flow.BeginMutation());
    assert(flow.Integrating() && !flow.Integrating());
    assert(flow.Succeed() && flow.page == Page::Complete && flow.Close());
    assert(!flow.CanClose());

    Flow failure;
    failure.Continue();
    assert(failure.Submit() && failure.BeginMutation());
    assert(failure.Fail(Recovery::Retry) && failure.recovery == Recovery::None);
    assert(!failure.Submit());
    failure.Back();
    assert(failure.page == Page::Error && failure.Close());
}
