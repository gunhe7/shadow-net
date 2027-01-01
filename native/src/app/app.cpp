// 화면의 코드에 내놓는 프로그램의 일 (globalThis.nativeApp)
#include "app.hpp"
#include "../host/host.hpp"
#include "../net/care.hpp"
#include "../net/net.hpp"
#include "../ui/window.hpp"

namespace App {
static std::optional<Care::News> news;
static std::shared_ptr<Web::Flow> flow;
/** 새 버전이 있으면 {version, notes, size, altered}, 없으면 null */
static Later<void> ask(Keep done) {
  news = co_await Care::ask(home());
  V out = nullptr;
  if (news) {
    V notes = arr();
    for (const string &s : news->notes) R(notes)->v.push_back(V(s));
    out = obj({{A_version, V(news->version)}, {A_notes, notes}, {A_size, V(news->size)}, {A_altered, V(news->altered)}});
  }
  settle(static_cast<Promise *>(done.get().c()), out), Web::flush();
}
static Later<void> take(Keep done) {
  flow = std::make_shared<Web::Flow>();
  const bool ok = news && co_await Care::take(home(), *news, flow);
  settle(static_cast<Promise *>(done.get().c()), V(ok)), Web::flush();
}
static V act(void (*f)()) { return fn([f](const A &) -> V { f(); return V(); }); }
void open(const char *trial) {
  offer("nativeApp", obj({
    {A_version, V(Care::VERSION)},
    {A_large, fn([](const A &) -> V { return large(); })},
    {A_seen, fn([](const A &) -> V { return seen(); })},
    {A_focused, fn([](const A &) -> V { return seen() && focused; })},
    {A_reveal, act(reveal)}, {A_away, act(away)}, {A_lower, act(lower)}, {A_grow, act(grow)},
    {A_quit, act(quit)}, {A_again, act(again)},
    {A_picked, fn([](const A &) -> V { return V(playing); })}, // 트레이에서 고른 게임
    {A_tell, fn([](const A &a) -> V { tell(str(a[0]), str(a[1])); return V(); })},
    {A_link, fn([](const A &a) -> V { link(str(a[0])); return V(); })},
    {A_early, fn([](const A &a) -> V { return isUndef(a[0]) ? Care::early() : Care::early(truthy(a[0])); })}, // 윈도우를 켤 때 함께 켜는지
    {A_news, fn([trial](const A &) -> V { V out; Web::promised(out); if (Web::sealed && !trial) return resolved(nullptr); ask(out); return out; })},
    {A_take, fn([](const A &) -> V { V out; Web::promised(out); take(out); return out; })},
    {A_got, fn([](const A &) -> V { return flow ? V((double)flow->got) : V(0); })}, // 지금까지 받은 바이트
    {A_halt, fn([](const A &) -> V { if (flow) flow->stop = true; return V(); })},
  }));
  openGames(), openVault();
}
} // namespace App
