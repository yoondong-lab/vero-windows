# 베로 키우기 (Windows · Mac)

- `windows/` : Windows 앱 소스 (Vero.cs, 그림, 설치 안내문)
- `mac/` : Mac 앱 (Vero.app, 필독 안내문)
- 파일을 바꿔 커밋하면 GitHub Actions가 자동으로 새 릴리스(Vero.Windows.zip, Vero.Mac.zip, version.json)를 만든다.
- 새 버전을 낼 때: Windows는 `Vero.cs`의 `AppVersion`, Mac은 `Info.plist`의 `CFBundleVersion` 숫자를 1 올린다. 숫자가 올라가야 사용자 PC가 자동 업데이트한다.
