// SHADOW 의 게임들: 이 컴퓨터에 있는지 보고, 받아서 놓고, 켜고, 지운다
// 게임마다 제 설치 파일이 적는 자리(등록, 바로 가기, 폴더)를 그대로 쓴다. 그래서 어느 쪽으로 설치했든 서로 알아본다
#pragma once
#include <string>
#include "../ui/base.hpp"

namespace Games {
struct Game {
  const char *id;
  const wchar_t *title, *exe, *key, *mutex; // 이름, 프로그램, 등록(Uninstall 아래), 켜져 있는 동안 쥐는 것
  const char *news, *from, *site;           // 새 버전 목록, 받는 곳의 앞부분, 홈페이지
  const char *papers;                       // 꾸러미에 든, 함께 놓을 저작권 글
  const char *store;                        // 저장한 것에서 계정이 적힌 이름
  bool texts;                               // 저장한 값이 글로 한 번 더 싸여 있는지 (웹에서 옮긴 게임)
};
struct Here { bool installed = false; std::wstring dir; string version; };
const std::vector<Game> &all();
const Game *of(const string &id);
Here look(const Game &g);
bool running(const Game &g);
} // namespace Games
