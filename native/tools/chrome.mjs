// 그림을 구울 때만 쓰는, 이 컴퓨터의 브라우저가 있는 곳. 앱은 브라우저를 쓰지 않는다
import fs from 'node:fs';

export const CHROME = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((f) => f && fs.existsSync(f));
