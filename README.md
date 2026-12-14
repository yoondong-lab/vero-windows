# 베로 키우기 (Windows · Mac)

- `windows/` : Windows 앱 소스 (Vero.cs, 그림, 설치 안내문)
- `mac/` : Mac 앱 (Vero.app, 필독 안내문)
- 파일을 바꿔 커밋하면 GitHub Actions가 자동으로 새 릴리스(Vero.Windows.zip, Vero.Mac.zip, version.json)를 만든다.
- 새 버전을 낼 때: Windows는 `Vero.cs`의 `AppVersion`, Mac은 `Info.plist`의 `CFBundleVersion` 숫자를 1 올린다. 숫자가 올라가야 사용자 PC가 자동 업데이트한다.
- Mac 빌드는 `macos-latest` 러너에서 돌며, 압축하기 전에 `codesign --force --deep --sign -`로 애드혹 서명을 한다. 그런데 애드혹 서명만으로는 부족하다: 인터넷(슬랙 등)으로 받은 파일에는 macOS가 "다운로드됨" 표시(com.apple.quarantine)를 붙이고, 이 표시가 있으면 Apple 공식 인증(노터라이즈)이 없는 앱은 서명 여부와 상관없이 "손상되었습니다"로 막아버린다(실제 파일 손상 아님). 그래서 `mac/설치_먼저실행.command`를 압축 안에 같이 넣어 두었다 — 사용자가 이 파일을 더블클릭하면 그 표시를 지우고(`xattr -cr`) 다시 서명해서 바로 실행해 준다. `mac/` 안의 파일을 바꿀 때도 서명 단계와 이 설치 스크립트는 그대로 둔다.
