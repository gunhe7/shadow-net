// 파일과 폴더, 바로 가기, 윈도우의 등록. SHADOW.net 자신과 게임들이 함께 쓴다
#pragma once
#include <cstdint>
#include <string>
#include <vector>

namespace Disk {
using std::wstring;
bool exists(const wstring &p);
int64_t size(const wstring &p); // 없으면 -1
std::vector<wstring> files(const wstring &dir, const wchar_t *what); // dir 은 \ 로 끝난다
/** 폴더와 그 안의 것을 모두 지운다. 이어 붙인 폴더(junction)는 따라 들어가지 않는다 */
void wipe(const wstring &dir);
/** 다른 프로그램(백신 따위)이 잠깐 쥐고 있을 수 있어 조금 기다려 가며 옮긴다 */
bool put(const wstring &from, const wstring &to);
bool same(const wstring &a, const wstring &b); // 대소문자를 가리지 않는다
string version(const wstring &exe);            // 프로그램에 적힌 버전 "1.2.3"
bool start(const wstring &exe, const wstring &dir, const wstring &more = L"", bool *off = nullptr); // off: 윈도우가 묻는 창에서 아니라고 했다 (그때도 true)
/** 등록(HKCU)에 적힌 글 */
wstring value(const wstring &key, const wchar_t *name);
/** 윈도우의 '설치된 앱'에 적힌 버전이 다르면 맞춘다. 프로그램이 스스로 새 버전으로 바뀌면 옛것이 적힌 채로 있다 */
void label(const wstring &key, const string &version);
/** 시작 메뉴와 (desk 면) 바탕화면에 바로 가기를 만든다. 이름이 같은 다른 것의 바로 가기는 덮어쓰지 않는다 */
void link(const wstring &exe, const wstring &title, bool desk);
/** exe 를 여는 바로 가기만 지운다 */
void unlink(const wstring &exe, const wstring &title);
/** 윈도우의 '설치된 앱'에 적는다 */
struct Card { wstring key, title, exe, version, by, dir, site; int64_t size; };
void enlist(const Card &c);
/** 처음 보여 줄 설치 위치 (내 계정의 Programs 폴더 안), '설치된 앱'의 등록 자리 */
wstring place(const wstring &title), key(const wstring &name);
/** 이 폴더에 무엇을 놓거나 지워도 되는지. 시험이 아니면 언제나 된다 */
bool ours(const wstring &dir);
/** 시험이면 시험 폴더의 이름, 아니면 빈 글 */
wstring penName();
/** 그 폴더가 있는 디스크에 남은 공간. 모르면 -1 */
double room(wstring dir);
/** 고른 곳 안에 프로그램의 폴더를 따로 만든 이름 */
wstring inside(wstring dir, const wstring &name);
/** 윈도우의 폴더 고르기. 다른 가닥에서 불러 화면이 멈추지 않게 한다. 그만두었으면 빈 글 */
wstring pick(void *owner, const wstring &title, wstring from);
extern wstring shelf; // 시험할 때: 진짜 바탕화면과 시작 메뉴 대신 쓸 폴더
wstring wide(const string &s);
string narrow(const wstring &s);
} // namespace Disk
