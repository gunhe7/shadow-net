// 프로그램에만 있는 것: 창과 트레이, 새 버전, 게임 설치, 비밀번호를 지키는 계산
// 화면의 코드(src/*.js)는 globalThis.nativeApp, nativeGames, nativeVault 로 쓴다
#pragma once
#include <string>

namespace App {
extern bool focused;        // 창이 앞에 있는지
extern std::string playing; // 트레이의 메뉴에서 고른 게임, 또는 직접 켜서 이 앱으로 넘어온 게임
std::wstring home();        // 프로그램이 있는 폴더 (끝에 \)
bool large(), seen();       // 가장 크게 했는지, 화면에 보이는지
void reveal(), away(), lower(), grow(); // 앞으로, 트레이로, 작업 표시줄로, 크게 또는 원래대로
void tell(const std::string &title, const std::string &text); // 트레이의 알림
void link(const std::string &url), quit();
void again(); // 끝내고 (새 버전으로) 다시 켠다
/** 바깥에 내놓는다. trial 은 새 버전 받기를 시험할 때만 */
void open(const char *trial);
void openGames(), openVault();
} // namespace App
