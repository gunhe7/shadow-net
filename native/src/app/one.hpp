// 이 앱은 하나만 켜진다. 또 켜면 켜져 있는 것의 창을 앞으로 부른다
#pragma once
#include <functional>

namespace One {
struct Names { const wchar_t *mutex, *kind, *title; }; // 하나임을 알리는 이름, 창의 갈래와 제목
/** 내가 첫째인지. 아니면 켜져 있는 창에 show 를 보내고(turn = 몇째 게임의 쪽으로 열지) false 를 준다. 그러면 이 프로그램은 바로 끝나야 한다
 *  one = 첫째라는 표. quiet = 창을 띄우지 않고 켜질 때. fresh = 기다리는 사이 첫째가 끝났을 때 프로그램을 새로 켠다 */
bool take(void *&one, const Names &names, unsigned show, int turn, bool quiet, const std::function<bool()> &fresh);
/** 관리자 권한으로 켜졌어도 보통 권한으로 켠 것이 보내는 말을 받는다 */
void hear(void *window, unsigned show);
} // namespace One
