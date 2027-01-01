// 이 프로그램이 설치 파일로 켜졌을 때의 일
#pragma once
#include <string>
#include "../ui/base.hpp"

namespace Setup {
constexpr unsigned LEAVE = 0x8003; // WM_APP + 3: 설치 파일이 켜져 있는 SHADOW.net 에 보내는, 끝내라는 말
/** 설치 파일인지: 뒤에 꾸러미가 이어져 있는지 */
bool here();
vector<u8> pak();
/** 창 없이 하는 일(/install, /unpack)이면 하고 true */
bool silent(const std::wstring &line, int &code);
/** 화면의 코드에 내놓는다 (globalThis.nativeSetup) */
void open();
} // namespace Setup
