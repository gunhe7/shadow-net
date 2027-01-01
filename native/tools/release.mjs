// 내보낼 것을 만든다: node native/tools/release.mjs [--quick]   (--quick: 꾸러미를 다시 굽지 않는다)
// 결과는 <결과 폴더>/release 에: SHADOW.net.exe, shadow.pak, 둘을 이어 붙인 SHADOW.net-Setup.exe, 켜져 있는 앱이 새 버전을 알아보는 목록 app.json
// 버전은 native/src/net/care.cpp 의 VERSION 을, 바뀐 점은 native/tools/app/news.txt 를 따른다. 여기서는 만들기만 하고 올리지 않는다
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { OUT, ZIG, build } from './build.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url)), APP = path.join(HERE, 'app'), to = path.join(OUT, 'release'), at = (f) => path.join(to, f);
const sha = (b) => createHash('sha256').update(b).digest('hex'), fail = (s) => { console.error(s); process.exit(1); };
const version = /VERSION = "([\d.]+)"/.exec(fs.readFileSync(path.join(HERE, '../src/net/care.cpp'), 'utf8'))?.[1];
const [first, ...notes] = fs.readFileSync(path.join(APP, 'news.txt'), 'utf8').split(/\r?\n/).filter((l) => l.trim());
if (!version || first !== version) fail(`news.txt 의 첫 줄이 ${version}이 아닙니다. 바뀐 점을 새로 적으세요`);
fs.mkdirSync(to, { recursive: true });

// 아이콘, 이름, 버전
const nums = version.replace(/\./g, ',') + ',0', value = (k, v) => `   VALUE "${k}", "${v}"\n`;
fs.writeFileSync(path.join(OUT, 'app.rc'), `1 ICON "icon.ico"\n1 24 "app.manifest"\n1 VERSIONINFO\nFILEVERSION ${nums}\nPRODUCTVERSION ${nums}\nFILEOS 0x40004\nFILETYPE 1\n{\n BLOCK "StringFileInfo"\n {\n  BLOCK "041204B0"\n  {\n${value('FileDescription', 'SHADOW.net')}${value('ProductName', 'SHADOW.net')}${value('CompanyName', 'SHADOW')}${value('FileVersion', version)}${value('ProductVersion', version)}  }\n }\n BLOCK "VarFileInfo" { VALUE "Translation", 0x412, 0x4B0 }\n}\n`);
for (const f of ['icon.ico', 'app.manifest']) fs.copyFileSync(path.join(APP, f), path.join(OUT, f));
const rc = spawnSync(ZIG, ['rc', 'app.rc', 'app.res'], { cwd: OUT, encoding: 'utf8', env: { ...process.env, ZIG_GLOBAL_CACHE_DIR: path.join(OUT, 'zig'), ZIG_LOCAL_CACHE_DIR: path.join(OUT, 'zig') } });
if (rc.status) fail(rc.stderr || '아이콘과 버전을 만들지 못했습니다');

// 꾸러미와 그 지문, 프로그램
if (!process.argv.includes('--quick') && spawnSync(process.execPath, [path.join(HERE, 'pack.mjs')], { stdio: 'inherit' }).status) fail('꾸러미를 굽지 못했습니다');
const pak = fs.readFileSync(path.join(OUT, 'shadow.pak')), seal = path.join(OUT, 'seal.hpp'), line = `#define SEAL_PAK "${sha(pak)}"\n`;
if (!fs.existsSync(seal) || fs.readFileSync(seal, 'utf8') !== line) fs.writeFileSync(seal, line);
if (!(await build(['app']))) fail('컴파일하지 못했습니다');
const exe = fs.readFileSync(path.join(OUT, 'SHADOW.net.exe'));
if (!exe.includes(sha(pak))) fail('꾸러미의 지문이 프로그램에 들어 있지 않습니다');

// 설치 파일: 프로그램 + 꾸러미 + 둘의 크기와 지문 (native/src/app/setup.cpp 가 읽는다)
const tail = Buffer.alloc(88);
tail.writeBigUInt64LE(BigInt(exe.length), 0), tail.writeBigUInt64LE(BigInt(pak.length), 8), tail.write(sha(Buffer.concat([exe, pak])), 16), tail.write('SNSETUP1', 80);
const setup = Buffer.concat([exe, pak, tail]), from = `https://github.com/gunhe7/shadow-net/releases/download/v${version}/`;
fs.writeFileSync(at('SHADOW.net.exe'), exe), fs.writeFileSync(at('shadow.pak'), pak), fs.writeFileSync(at('SHADOW.net-Setup.exe'), setup);
fs.writeFileSync(at('app.json'), JSON.stringify({ version, setup: setup.length, notes, files: [['SHADOW.net.exe', exe], ['shadow.pak', pak]].map(([name, b]) => ({ name, url: from + name, size: b.length, sha256: sha(b) })) }, null, 2) + '\n');
console.log(`${at('SHADOW.net-Setup.exe')}  ${(setup.length / 1e6).toFixed(1)}MB  ${sha(setup)}`);
