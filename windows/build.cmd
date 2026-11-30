@echo off
setlocal
cd /d "%~dp0"
set "FRAMEWORK=%WINDIR%\Microsoft.NET\Framework64\v4.0.30319"
set "SPRITES="
for %%F in (assets\*.png) do call set SPRITES=%%SPRITES%% /resource:assets\%%~nxF,%%~nxF
"%FRAMEWORK%\csc.exe" /nologo /target:winexe /optimize+ /out:Vero.exe /win32icon:vero.ico /r:System.Xaml.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Security.dll /r:System.Web.Extensions.dll /resource:vero.ico,vero.ico /r:"%FRAMEWORK%\WPF\WindowsBase.dll" /r:"%FRAMEWORK%\WPF\PresentationCore.dll" /r:"%FRAMEWORK%\WPF\PresentationFramework.dll" %SPRITES% Vero.cs
exit /b %ERRORLEVEL%
