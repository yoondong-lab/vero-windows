# 베로 키우기 Windows 소스

Windows 배포판에 사용한 C#·WPF 소스입니다.

- Vero.cs — 화면 위 이동, 돌봄 메뉴, 게이지와 자동 저장, TO-DO(내 할 일 창 열기), 베로에게 말하기(v3), 자동 업데이트(v2)
- assets/ — 베로 애니메이션 이미지
- vero.ico — 앱 아이콘
- build.cmd — Windows에 들어 있는 .NET Framework C# 컴파일러로 Vero.exe 생성

## 실행 파일 만들기

압축을 풀고, 그 폴더의 build.cmd를 더블클릭하면 같은 폴더에 Vero.exe가 생깁니다.

## TO-DO

베로 메뉴의 TO-DO를 누르면 슬랙 베로 앱 홈의 TO-DO와 같은 내 할 일 창이 기본 브라우저로 열립니다.
모두 같은 주소(Vero.cs의 TodoUrl)를 열고, 할 일 창이 브라우저에 로그인된 회사 구글 계정으로 누구인지 알아봅니다.
앱에는 개인 정보나 열쇠가 들어 있지 않습니다. 할 일 창 주소가 바뀌면 TodoUrl 값을 바꾸고 다시 만드세요.

## 자동 업데이트 (v2부터)

- 켜지고 1분 뒤, 켜져 있는 동안 6시간마다 베로 봇(?veroUpdate=win)에 최신 버전을 물어봅니다.
- 설정 탭 "베로 최신버전" 숫자가 Vero.cs의 AppVersion보다 크면, 깃허브 최신 릴리스의 Vero.Windows.zip을 받아 바꿔 끼우고 다시 켭니다.
- 새 파일이 --self-test와 --version 확인을 통과할 때만 바꿉니다. 실패하면 %TEMP%\Vero-update.log에 이유를 남기고 지금 버전을 그대로 씁니다.

## 새 버전 배포 순서

1. Vero.cs의 AppVersion을 1 올립니다.
2. 배포파일-만들기.cmd를 더블클릭하면 Vero.Windows.zip이 만들어집니다.
3. 깃허브 새 릴리스(Latest)에 Vero.Windows.zip과 Vero.Mac.zip을 함께 올립니다.
4. 설정 탭 "베로 최신버전"을 AppVersion과 같은 숫자로 바꿉니다. (릴리스를 올린 뒤에 바꿔야 합니다)
