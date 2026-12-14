#!/bin/bash
# 베로 키우기 — 맥 설치 도우미
# 더블클릭으로 실행하면, 맥이 인터넷에서 받은 앱을 막아서 생기는
# "손상되었기 때문에 열 수 없습니다" 오류를 풀어주고 바로 베로를 실행해요.
cd "$(dirname "$0")"

echo "베로를 설치 중이에요. 잠시만 기다려 주세요..."

xattr -cr "Vero.app" 2>/dev/null
codesign --force --deep --sign - "Vero.app" 2>/dev/null

if [ -d "Vero.app" ]; then
  echo "설치가 끝났어요! 베로를 실행할게요."
  open "Vero.app"
else
  echo "Vero.app을 찾지 못했어요. 이 파일을 Vero.app과 같은 폴더에 두고 다시 실행해 주세요."
fi

sleep 2
