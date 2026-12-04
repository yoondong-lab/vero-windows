using System;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using Forms = System.Windows.Forms;

sealed class Care
{
    public double Hunger = 100;
    public double Happy = 100;
    public bool Sleeping;
    public DateTime Updated = DateTime.UtcNow;

    public void Advance(DateTime now)
    {
        if (now <= Updated) return;
        double hours = (now - Updated).TotalHours;
        Hunger = Math.Max(0, Hunger - hours * 7);
        Happy = Math.Max(0, Happy - hours * 5);
        Updated = now;
    }

    public void Feed() { Hunger = Math.Min(100, Hunger + 25); }
    public void Play() { Happy = Math.Min(100, Happy + 22); }

    public static Care Load(string path)
    {
        try
        {
            string[] data = File.ReadAllLines(path);
            var culture = CultureInfo.InvariantCulture;
            double hunger, happy;
            DateTime updated;
            bool sleeping;
            if (data.Length == 4 &&
                double.TryParse(data[0], NumberStyles.Float, culture, out hunger) &&
                double.TryParse(data[1], NumberStyles.Float, culture, out happy) &&
                !double.IsNaN(hunger) && !double.IsNaN(happy) &&
                bool.TryParse(data[2], out sleeping) &&
                DateTime.TryParseExact(data[3], "O", culture, DateTimeStyles.RoundtripKind, out updated))
                return new Care {
                    Hunger = Math.Min(100, Math.Max(0, hunger)),
                    Happy = Math.Min(100, Math.Max(0, happy)),
                    Sleeping = sleeping, Updated = updated.ToUniversalTime()
                };
        }
        catch (IOException) {}
        catch (UnauthorizedAccessException) {}
        return new Care();
    }

    public void Save(string path)
    {
        var culture = CultureInfo.InvariantCulture;
        Directory.CreateDirectory(Path.GetDirectoryName(path));
        string pending = path + ".tmp";
        File.WriteAllLines(pending, new[] { Hunger.ToString("R",culture), Happy.ToString("R",culture),
            Sleeping.ToString(), Updated.ToString("O",culture) });
        if (File.Exists(path)) File.Replace(pending,path,null);
        else File.Move(pending,path);
    }
}

sealed class VeroWindow : Window
{
    readonly Care care;
    readonly string savePath;
    readonly Image cat = new Image();
    readonly ContextMenu menu = new ContextMenu { MinWidth = 208 };
    readonly TextBlock hungerLabel = new TextBlock();
    readonly TextBlock happyLabel = new TextBlock();
    readonly ProgressBar hunger = new ProgressBar { Maximum=100, Height=7, Width=154 };
    readonly ProgressBar happy = new ProgressBar { Maximum=100, Height=7, Width=154 };
    readonly MenuItem toggleSleep = new MenuItem();
    static bool smoke;
    static readonly int[] IdleFrames = { 0,0,0,0,0,0,0,0,0,0,2,3,4,5,5,5 };
    readonly Random random = new Random();
    // 말풍선: 켤 때 인사, 15~25분마다 기분, 츄르·놀기 직후 반응, 평일 오후 6시 이후 퇴근 격려. 메뉴에서 끌 수 있다(bubble.off 표시 파일).
    BubbleWindow bubble;
    MenuItem bubbleItem;
    bool bubbleOn = true, greetPending = true;
    DateTime nextBubble = DateTime.MaxValue;
    string eveningDay = "";
    string BubbleOffPath { get { return Path.Combine(Path.GetDirectoryName(savePath), "bubble.off"); } }
    readonly DispatcherTimer timer = new DispatcherTimer();
    readonly Forms.NotifyIcon tray;
    readonly System.Collections.Generic.Dictionary<string, BitmapImage[]> art =
        new System.Collections.Generic.Dictionary<string, BitmapImage[]>();
    DateTime nextMove, walkUntil, actionUntil, nextSave;
    int direction, frame;
    string animation = "";
    string action = "";
    bool dragging;
    Point press;
    [DllImport("user32.dll")] static extern bool SetProcessDPIAware();

    // TO-DO: 슬랙 베로 앱 홈의 TO-DO와 같은 내 할 일 창을 기본 브라우저로 연다.
    // 모두 같은 주소를 열고, 할 일 창이 브라우저에 로그인된 회사 구글 계정(= 슬랙 계정 이메일)으로 누구인지 알아본다.
    // 그래서 이 앱에는 개인 정보나 열쇠가 들어 있지 않다. 할 일 창 주소가 바뀌면 아래 값을 바꾸고 다시 빌드한다.
    const string TodoUrl = "https://script.google.com/macros/s/AKfycbxdedl_qtP6AQD8_qCttzhU776F-JFWJZfuKfr8QNTGszai1I_SPVnFceReQwV4j4qWtw/exec?me=1&pop=1";

    // 자동 업데이트: 켜지고 1분 뒤, 그리고 켜져 있는 동안 6시간마다 베로 봇(?veroUpdate=win)에 최신 버전을 물어본다.
    // 베로 봇은 설정 탭 "베로 최신버전" 숫자와 받을 주소(깃허브 최신 릴리스의 Vero.Windows.zip)를 알려 준다.
    // 그 숫자가 이 앱의 AppVersion보다 크면 압축을 받아 새 Vero.exe를 꺼내고, 새 파일이 스스로 점검(--self-test)과
    // 버전 확인(--version)을 통과할 때만 바꿔 끼운 뒤 새 버전으로 다시 켠다. 중간에 하나라도 실패하면 지금 버전을 그대로 쓴다.
    // 새 버전을 배포할 때: AppVersion을 1 올려 빌드 → 깃허브 새 릴리스(Latest)에 Vero.Windows.zip(+Vero.Mac.zip) 첨부 → 설정 탭 "베로 최신버전"을 같은 숫자로.
    const int AppVersion = 6;
    const string UpdateUrl = "https://script.google.com/macros/s/AKfycbzTAXtrVX6DOxbfx6oDfblYVtyL8BPrq1sACjCVw74UDNL-KYnlc11pXfqRY4eWQGJx/exec";
    static readonly TimeSpan UpdateEvery = TimeSpan.FromHours(6);
    static bool justUpdated;

    [STAThread]
    static int Main(string[] args)
    {
        if (args.Length == 1 && args[0] == "--self-test") return SelfTest();
        if (args.Length == 1 && args[0] == "--version") return AppVersion;   // 업데이트할 때 새 파일의 버전을 확인하는 데 쓴다
        justUpdated = args.Length == 1 && args[0] == "--updated";
        SetProcessDPIAware();
        smoke = args.Length == 1 && args[0] == "--smoke-ui";
        bool first;
        var instance = new Mutex(true, @"Local\Verish.VeroCare", out first);
        for (int i = 0; justUpdated && !first && i < 40; i++)   // 업데이트 직후: 이전 베로가 꺼질 때까지 최대 20초 기다린다
        {
            instance.Dispose();
            Thread.Sleep(500);
            instance = new Mutex(true, @"Local\Verish.VeroCare", out first);
        }
        using (instance)
        {
            if (!first && !smoke)
            {
                MessageBox.Show("베로가 이미 실행 중이에요. 화면 위의 베로나 알림 영역 아이콘을 찾아보세요.",
                    "베로 키우기");
                return 0;
            }
            var app = new Application();
            try
            {
                var window = new VeroWindow();
                if (smoke)
                {
                    var deadline = new DispatcherTimer { Interval = TimeSpan.FromSeconds(2) };
                    deadline.Tick += (sender,e) =>
                    {
                        deadline.Stop();
                        bool verified = window.VerifyControls();
                        app.Shutdown(verified ? 0 : 11);
                    };
                    deadline.Start();
                }
                return app.Run(window);
            }
            catch (Exception error)
            {
                string diagnostic = Path.Combine(Path.GetTempPath(), "Vero-startup.log");
                File.WriteAllText(diagnostic, error.ToString());
                if (!smoke) MessageBox.Show("베로를 시작하지 못했어요. " + error.Message, "베로 키우기");
                return 10;
            }
        }
    }

    public VeroWindow()
    {
        Title = "베로 키우기";
        Width = 166;
        Height = 180;
        WindowStyle = WindowStyle.None;
        ResizeMode = ResizeMode.NoResize;
        AllowsTransparency = true;
        Background = Brushes.Transparent;
        Topmost = true;
        ShowInTaskbar = false;
        ShowActivated = false;
        Content = cat;
        cat.SnapsToDevicePixels = true;
        savePath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            "Verish", "VeroCare", "care.txt");
        care = smoke ? new Care() : Care.Load(savePath);
        care.Advance(DateTime.UtcNow);
        foreach (var state in new[] { "idle", "running-right", "running-left", "feed", "sleep", "play" })
            art[state] = LoadFrames(state);
        BuildMenu();
        var work = SystemParameters.WorkArea;
        Left = work.Right - Width - 30;
        Top = work.Bottom - Height - 14;
        nextMove = DateTime.UtcNow.AddSeconds(9);
        nextSave = DateTime.UtcNow.AddSeconds(20);
        Draw(care.Sleeping ? "sleep" : "idle");
        bubbleOn = !File.Exists(BubbleOffPath);
        nextBubble = DateTime.UtcNow.AddSeconds(3);   // 켜지고 3초 뒤 인사
        cat.MouseLeftButtonDown += (sender, e) =>
        {
            press = e.GetPosition(this);
            dragging = false;
            cat.CaptureMouse();
        };
        cat.MouseMove += (sender, e) =>
        {
            if (!cat.IsMouseCaptured || e.LeftButton != MouseButtonState.Pressed) return;
            Point current = e.GetPosition(this);
            if (Math.Abs(current.X-press.X) + Math.Abs(current.Y-press.Y) < 5 && !dragging) return;
            dragging = true;
            Left += current.X - press.X;
            Top += current.Y - press.Y;
        };
        cat.MouseLeftButtonUp += (sender, e) =>
        {
            cat.ReleaseMouseCapture();
            if (!dragging) OpenMenu();
            else
            {
                KeepOnScreen();
                dragging = false;
                nextMove = DateTime.UtcNow.AddSeconds(7);
                walkUntil = DateTime.MinValue;
            }
        };
        cat.LostMouseCapture += (sender, e) => { if (Mouse.LeftButton == MouseButtonState.Pressed) dragging = false; };
        cat.MouseRightButtonUp += (sender,e) => { OpenMenu(); e.Handled=true; };
        timer.Interval = TimeSpan.FromMilliseconds(125);
        timer.Tick += (sender,e) => Tick();
        timer.Start();

        tray = new Forms.NotifyIcon { Text = "베로 키우기", Visible = true };
        using (var icon = Assembly.GetExecutingAssembly().GetManifestResourceStream("vero.ico"))
            if (icon != null) using (var original = new System.Drawing.Icon(icon))
                tray.Icon = (System.Drawing.Icon)original.Clone();
        var trayMenu = new Forms.ContextMenuStrip();
        trayMenu.Items.Add("베로 돌보기", null, (sender,e) => Dispatcher.Invoke(OpenMenu));
        trayMenu.Items.Add("게임 종료", null, (sender,e) => Dispatcher.Invoke(Close));
        tray.ContextMenuStrip = trayMenu;
        tray.DoubleClick += (sender,e) => Dispatcher.Invoke(OpenMenu);
        if (!smoke) StartUpdater();
        if (!smoke) AutoStartEnsure();   // 컴퓨터 켤 때 자동 실행 (기본으로 켬)
        if (justUpdated && !smoke) tray.ShowBalloonTip(4000, "베로 키우기", "베로가 새 버전으로 업데이트됐어요!", Forms.ToolTipIcon.Info);
        Closed += (sender,e) =>
        {
            timer.Stop();
            if (updateTimer != null) updateTimer.Dispose();
            if (chat != null) chat.Close();
            if (bubble != null) bubble.Close();   // 말풍선 창도 함께 닫아야 프로그램이 끝난다
            Save();
            tray.Visible = false;
            trayMenu.Dispose();
            if (tray.Icon != null) tray.Icon.Dispose();
            tray.Dispose();
        };
    }

    void BuildMenu()
    {
        menu.Items.Add(Meter(hungerLabel,hunger));
        menu.Items.Add(Meter(happyLabel,happy));
        menu.Items.Add(new Separator());
        AddAction("츄르 주기", () =>
        {
            Wake();
            care.Feed();
            React("feed", 950);
            Say(Pick(new[] { "맛있어요!", "기뻐요!", "츄르 최고예요!", "배불러요~ 고마워요!" }), 4);
        });
        AddAction("놀아주기", () =>
        {
            Wake();
            care.Play();
            React("play", 950);
            Say(Pick(new[] { "신나요!", "사랑해요 ♥", "재밌어요!", "또 놀아주세요!" }), 4);
        });
        toggleSleep.Click += (sender,e) =>
        {
            if (care.Sleeping) Wake();
            else { care.Sleeping = true; walkUntil = DateTime.MinValue; action = ""; }
            Save();
        };
        menu.Items.Add(toggleSleep);
        menu.Items.Add(new Separator());
        var todoItem = new MenuItem { Header = "TO-DO" };
        todoItem.Click += (sender,e) => OpenTodo();
        menu.Items.Add(todoItem);
        var talkItem = new MenuItem { Header = "베로에게 말하기" };
        talkItem.Click += (sender,e) => OpenChat();
        menu.Items.Add(talkItem);
        menu.Items.Add(new Separator());
        bubbleItem = new MenuItem { Header = "말풍선 보기", IsCheckable = true, IsChecked = bubbleOn };
        bubbleItem.Click += (sender,e) =>
        {
            bubbleOn = bubbleItem.IsChecked;
            try { if (bubbleOn) { if (File.Exists(BubbleOffPath)) File.Delete(BubbleOffPath); } else File.WriteAllText(BubbleOffPath, "1"); } catch (Exception) { }
            if (!bubbleOn && bubble != null) bubble.Hide();
        };
        menu.Items.Add(bubbleItem);
        autoItem = new MenuItem { Header = "컴퓨터 켤 때 자동 실행", IsCheckable = true, IsChecked = AutoStartOn() };
        autoItem.Click += (sender,e) => { AutoStartSet(autoItem.IsChecked); autoItem.IsChecked = AutoStartOn(); };
        menu.Items.Add(autoItem);
        menu.Items.Add(new Separator());
        AddAction("게임 종료", Close);
    }

    // 컴퓨터 켤 때 자동 실행: 내 계정의 시작 프로그램(HKCU\...\Run)에 설치된 Vero.exe를 등록한다. 관리자 권한은 필요 없다.
    // 메뉴에서 끄면 autostart.off 표시 파일을 남겨, 켤 때마다 다시 등록하지 않는다.
    MenuItem autoItem;
    const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    const string RunName = "VeroCare";
    static string InstallDir { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Verish", "Vero"); } }
    static string AutoOffFlag { get { return Path.Combine(InstallDir, "autostart.off"); } }
    static string RunCommand()
    {
        string installed = Path.Combine(InstallDir, "Vero.exe");
        string exe = File.Exists(installed) ? installed : Process.GetCurrentProcess().MainModule.FileName;
        return "\"" + exe + "\"";
    }
    static bool AutoStartOn()
    {
        try { using (var k = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(RunKey)) return k != null && k.GetValue(RunName) != null; }
        catch (Exception) { return false; }
    }
    static void AutoStartEnsure()
    {
        try
        {
            if (File.Exists(AutoOffFlag)) return;   // 사용자가 끈 경우
            using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(RunKey))
                if (k != null && !string.Equals(k.GetValue(RunName) as string, RunCommand(), StringComparison.OrdinalIgnoreCase)) k.SetValue(RunName, RunCommand());
        }
        catch (Exception) { }
    }
    static void AutoStartSet(bool on)
    {
        try
        {
            Directory.CreateDirectory(InstallDir);
            using (var k = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(RunKey))
            {
                if (on) { k.SetValue(RunName, RunCommand()); if (File.Exists(AutoOffFlag)) File.Delete(AutoOffFlag); }
                else { k.DeleteValue(RunName, false); File.WriteAllText(AutoOffFlag, "1"); }
            }
        }
        catch (Exception) { MessageBox.Show("자동 실행 설정을 바꾸지 못했어요. 회사 보안 프로그램이 막고 있는지 확인해 주세요.", "베로 키우기"); }
    }

    // 베로에게 말하기: 베로 옆에 작은 대화창을 띄운다 (이미 떠 있으면 앞으로 가져온다)
    ChatWindow chat;
    void OpenChat()
    {
        if (chat == null || !chat.IsLoaded)
        {
            chat = new ChatWindow(this, UpdateUrl, TodoUrl.Split('?')[0]);
            chat.Closed += (sender,e) => chat = null;
            chat.Show();
        }
        else chat.Activate();
    }

    // 내 할 일 창을 기본 브라우저로 연다 (처음 한 번은 작은 창을 띄울지 묻는 화면이 나올 수 있다)
    void OpenTodo()
    {
        try { Process.Start(new ProcessStartInfo(TodoUrl) { UseShellExecute = true }); }
        catch (Exception) { MessageBox.Show("할 일 창을 열지 못했어요. 기본 브라우저가 설정되어 있는지 확인해 주세요.", "베로 키우기"); }
    }

    static MenuItem Meter(TextBlock label, ProgressBar bar)
    {
        var stack = new StackPanel { Margin = new Thickness(2,3,2,3) };
        label.Margin = new Thickness(0,0,0,4);
        stack.Children.Add(label);
        stack.Children.Add(bar);
        return new MenuItem { Header=stack, Focusable=false, StaysOpenOnClick=true };
    }

    void AddAction(string label, Action run)
    {
        var item = new MenuItem { Header=label };
        item.Click += (sender,e) => { care.Advance(DateTime.UtcNow); run(); };
        menu.Items.Add(item);
    }

    void OpenMenu()
    {
        care.Advance(DateTime.UtcNow);
        RefreshMenu();
        if (autoItem != null) autoItem.IsChecked = AutoStartOn();   // 메뉴를 열 때마다 실제 자동 실행 상태를 보여 준다
        menu.PlacementTarget = cat;
        menu.Placement = System.Windows.Controls.Primitives.PlacementMode.MousePoint;
        menu.IsOpen = true;
    }

    void RefreshMenu()
    {
        hunger.Value = care.Hunger;
        happy.Value = care.Happy;
        hungerLabel.Text = string.Format("배고픔   {0:0}/100",care.Hunger);
        happyLabel.Text = string.Format("행복   {0:0}/100",care.Happy);
        toggleSleep.Header = care.Sleeping ? "깨우기" : "재우기";
    }

    void Wake()
    {
        care.Sleeping = false;
        nextMove = DateTime.UtcNow.AddSeconds(6);
    }

    string Pick(string[] lines) { return lines[random.Next(lines.Length)]; }
    void Say(string message, int seconds)
    {
        if (smoke || !bubbleOn) return;
        if (bubble == null) bubble = new BubbleWindow();
        bubble.Say(message, seconds);
        PlaceBubble();
    }
    void PlaceBubble()
    {
        if (bubble == null || !bubble.IsVisible) return;
        var area = WorkArea();
        bubble.Left = Math.Max(area.Left + 2, Math.Min(area.Right - bubble.ActualWidth - 2, Left + Width / 2 - bubble.ActualWidth / 2));
        bubble.Top = Math.Max(area.Top + 2, Top - bubble.ActualHeight + 24);
    }
    static bool Workday(DateTime t) { return t.DayOfWeek != DayOfWeek.Saturday && t.DayOfWeek != DayOfWeek.Sunday; }
    string[] EveningLines(DateTime t)
    {
        if (t.DayOfWeek == DayOfWeek.Friday) return new[] { "한 주 동안 수고했어요! 주말 잘 보내요!", "오늘도 수고했어요! 베로가 응원해요!", "불금이에요! 조심히 퇴근해요!" };
        return new[] { "오늘도 수고했어요!", "베로가 응원해요!", "오늘 하루도 고생 많았어요", "조심히 퇴근해요!", "내일도 같이 힘내요!" };
    }
    string[] GreetLines(DateTime t)
    {
        if (Workday(t) && t.Hour >= 18) return EveningLines(t);
        if (t.Hour < 11)
        {
            if (t.DayOfWeek == DayOfWeek.Monday) return new[] { "좋은 아침이에요! 월요일도 힘내요!", "월요일이에요! 이번 주도 같이 힘내요!" };
            if (t.DayOfWeek == DayOfWeek.Friday) return new[] { "좋은 아침이에요! 오늘은 금요일이에요!", "금요일이에요! 조금만 더 힘내요!" };
            return new[] { "좋은 아침이에요! ☀", "오늘도 반가워요!", "베로 기다렸어요!", "오늘도 같이 힘내요!" };
        }
        return new[] { "오늘도 반가워요!", "베로 기다렸어요!", "왔어요? 보고 싶었어요!", "오늘도 같이 힘내요!" };
    }
    string[] MoodLines(DateTime t)
    {
        if (care.Hunger < 35) return new[] { "배고파요…", "츄르 먹고 싶어요", "배에서 꼬르륵 소리 나요" };
        if (care.Happy < 35) return new[] { "심심해요", "놀아주세요!", "베로랑 놀아요!" };
        if (t.Hour >= 22 || t.Hour < 6) return new[] { "졸려요…", "하암~ 졸려요" };
        if (Workday(t) && t.Hour >= 18) return EveningLines(t);
        if (care.Hunger < 60) return new[] { "출출해요~", "기분 좋아요!", "오늘도 힘내요!" };
        return new[] { "기분 좋아요!", "오늘도 힘내요!", "냥냥!", "베로는 여기 있어요!", "사랑해요 ♥", "기뻐요!" };
    }
    void BubbleTick(DateTime now)
    {
        if (smoke) return;
        if (bubble != null && bubble.IsVisible)
        {
            if (now >= bubble.HideAt || menu.IsOpen) bubble.Hide(); else PlaceBubble();
        }
        if (!bubbleOn || menu.IsOpen || cat.IsMouseCaptured || now < nextBubble && !EveningDue()) return;
        DateTime local = DateTime.Now;
        string today = local.ToString("yyyy-MM-dd");
        if (greetPending)   // 켜질 때 인사
        {
            greetPending = false;
            if (Workday(local) && local.Hour >= 18) eveningDay = today;
            Say(Pick(GreetLines(local)), 6);
        }
        else if (EveningDue())   // 평일 오후 6시 이후 첫 격려 (하루 한 번은 꼭)
        {
            eveningDay = today;
            Say(Pick(EveningLines(local)), 6);
        }
        else if (!care.Sleeping) Say(Pick(MoodLines(local)), 5);
        nextBubble = now.AddMinutes(random.Next(15, 26));
    }
    bool EveningDue()
    {
        DateTime local = DateTime.Now;
        return !greetPending && !care.Sleeping && Workday(local) && local.Hour >= 18 && local.Hour < 23 && eveningDay != local.ToString("yyyy-MM-dd");
    }

    void React(string state, int ms)
    {
        action = state;
        actionUntil = DateTime.UtcNow.AddMilliseconds(ms);
        walkUntil = DateTime.MinValue;
        nextMove = actionUntil.AddSeconds(5);
        Save();
    }

    bool VerifyControls()
    {
        care.Hunger = 10;
        care.Happy = 20;
        toggleSleep.RaiseEvent(new RoutedEventArgs(MenuItem.ClickEvent));
        if (!care.Sleeping) return false;
        Draw("sleep");
        if (cat.Source != art["sleep"][0]) return false;
        ((MenuItem)menu.Items[3]).RaiseEvent(new RoutedEventArgs(MenuItem.ClickEvent));
        if (care.Sleeping || Math.Abs(care.Hunger - 35) > 0.01 || action != "feed") return false;
        ((MenuItem)menu.Items[4]).RaiseEvent(new RoutedEventArgs(MenuItem.ClickEvent));
        if (Math.Abs(care.Happy - 42) > 0.01 || action != "play") return false;
        Left = SystemParameters.WorkArea.Left + 25;
        direction = 1;
        walkUntil = DateTime.UtcNow.AddSeconds(2);
        action = "";
        double initial = Left;
        Tick();
        return Topmost && AllowsTransparency && Left > initial && animation == "running-right";
    }

    Rect WorkArea()
    {
        var source = PresentationSource.FromVisual(this);
        if (source == null || source.CompositionTarget == null) return SystemParameters.WorkArea;
        var toDevice = source.CompositionTarget.TransformToDevice;
        var fromDevice = source.CompositionTarget.TransformFromDevice;
        var center = toDevice.Transform(new Point(Left+Width/2, Top+Height/2));
        var area = Forms.Screen.FromPoint(new System.Drawing.Point((int)center.X,(int)center.Y)).WorkingArea;
        var topLeft = fromDevice.Transform(new Point(area.Left,area.Top));
        var bottomRight = fromDevice.Transform(new Point(area.Right,area.Bottom));
        return new Rect(topLeft,bottomRight);
    }

    void KeepOnScreen()
    {
        var area = WorkArea();
        Left = Math.Max(area.Left, Math.Min(area.Right-Width, Left));
        Top = Math.Max(area.Top, Math.Min(area.Bottom-Height, Top));
    }

    void Tick()
    {
        DateTime now = DateTime.UtcNow;
        care.Advance(now);
        BubbleTick(now);
        if (now >= nextSave) { Save(); nextSave = now.AddSeconds(20); }
        if (menu.IsOpen) RefreshMenu();
        if (care.Sleeping) { Draw("sleep"); return; }
        if (menu.IsOpen || cat.IsMouseCaptured) { Draw("idle"); return; }
        if (action != "" && now < actionUntil) { Draw(action); return; }
        if (now >= nextMove)
        {
            direction = random.Next(2) == 0 ? -1 : 1;
            walkUntil = now.AddSeconds(random.Next(2,5));
            nextMove = walkUntil.AddSeconds(random.Next(5,12));
        }
        if (now < walkUntil)
        {
            Rect area = WorkArea();
            if (Left + 8*direction < area.Left || Left + 8*direction > area.Right-Width)
                direction = -direction;
            Left += 8*direction;
            KeepOnScreen();
            Draw(direction > 0 ? "running-right" : "running-left");
        }
        else Draw("idle");
    }

    void Draw(string state)
    {
        if (state != animation) { animation = state; frame = 0; }
        int index = state == "idle" ? IdleFrames[frame % IdleFrames.Length] :
            state == "sleep" ? (frame / 4) % art[state].Length :
            state == "feed" || state == "play" ? Math.Min(frame / 2,art[state].Length-1) : frame % art[state].Length;
        cat.Source = art[state][index];
        frame = (frame+1) % 480;
    }

    void Save()
    {
        if (smoke) return;
        try { care.Save(savePath); }
        catch (IOException) {}
        catch (UnauthorizedAccessException) {}
    }

    static BitmapImage[] LoadFrames(string state)
    {
        var items = new System.Collections.Generic.List<BitmapImage>();
        for (int i=0; ; i++)
        {
            using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream(
                state + "-" + i.ToString("00") + ".png"))
            {
                if (stream == null) break;
                var bitmap = new BitmapImage();
                bitmap.BeginInit();
                bitmap.CacheOption = BitmapCacheOption.OnLoad;
                bitmap.StreamSource = stream;
                bitmap.EndInit();
                bitmap.Freeze();
                items.Add(bitmap);
            }
        }
        if (items.Count == 0) throw new InvalidDataException(state);
        return items.ToArray();
    }

    /* ---------- 자동 업데이트 ---------- */
    System.Threading.Timer updateTimer;
    int updating;
    void StartUpdater()
    {
        var first = justUpdated ? UpdateEvery : TimeSpan.FromMinutes(1);   // 방금 업데이트했으면 6시간 뒤부터 확인
        updateTimer = new System.Threading.Timer(_ => CheckUpdate(), null, first, UpdateEvery);
        ThreadPool.QueueUserWorkItem(_ => { Thread.Sleep(30000); CleanupOld(); });   // 지난 업데이트에서 남은 이전 파일(Vero.exe.old)을 지운다
    }
    static string ExePath() { return Process.GetCurrentProcess().MainModule.FileName; }
    static void CleanupOld()
    {
        try { string old = ExePath() + ".old"; if (File.Exists(old)) File.Delete(old); } catch (Exception) {}
    }
    // 베로 봇의 답 {"ver":2,"url":"https://..."}에서 숫자와 주소만 꺼낸다 (따로 라이브러리를 쓰지 않는다)
    static bool ParseUpdate(string json, out int ver, out string url)
    {
        ver = 0; url = "";
        var v = System.Text.RegularExpressions.Regex.Match(json ?? "", "\"ver\"\\s*:\\s*\"?(\\d+)");
        var u = System.Text.RegularExpressions.Regex.Match(json ?? "", "\"url\"\\s*:\\s*\"([^\"]+)\"");
        if (!v.Success || !u.Success) return false;
        ver = int.Parse(v.Groups[1].Value, CultureInfo.InvariantCulture);
        url = u.Groups[1].Value.Replace("\\/", "/");   // JSON에서 \/ 로 온 슬래시도 되돌린다
        return url.StartsWith("https://");
    }
    static int RunExe(string path, string arg)
    {
        var p = Process.Start(new ProcessStartInfo(path, arg) { UseShellExecute = false, CreateNoWindow = true });
        if (!p.WaitForExit(30000)) { try { p.Kill(); } catch (Exception) {} return -1; }
        return p.ExitCode;
    }
    // 인터넷에서 받은 파일 표시(Zone.Identifier)를 지운다. 이게 남아 있으면 윈도우·회사 보안 프로그램이 실행과 자동 실행을 막는다.
    static void TryUnblock(string path)
    {
        try { File.Delete(path + ":Zone.Identifier"); } catch (Exception) {}
    }

    void CheckUpdate()
    {
        if (Interlocked.Exchange(ref updating, 1) == 1) return;
        string work = null;
        try
        {
            System.Net.ServicePointManager.SecurityProtocol |= System.Net.SecurityProtocolType.Tls12;
            string json;
            using (var web = new System.Net.WebClient { Encoding = System.Text.Encoding.UTF8 })
                json = web.DownloadString(UpdateUrl + "?veroUpdate=win");
            int latest; string url;
            if (!ParseUpdate(json, out latest, out url) || latest <= AppVersion) return;
            string exe = ExePath(), dir = Path.GetDirectoryName(exe);
            work = Path.Combine(Path.GetTempPath(), "VeroUpdate-" + Guid.NewGuid().ToString("N"));
            Directory.CreateDirectory(work);
            string zip = Path.Combine(work, "vero.zip"), fresh = Path.Combine(work, "Vero.exe");
            using (var web = new System.Net.WebClient()) web.DownloadFile(url, zip);
            using (var archive = System.IO.Compression.ZipFile.OpenRead(zip))
            {
                System.IO.Compression.ZipArchiveEntry entry = null;
                foreach (var e in archive.Entries) if (e.Name.Equals("Vero.exe", StringComparison.OrdinalIgnoreCase)) { entry = e; break; }
                if (entry == null) return;
                using (var input = entry.Open()) using (var output = File.Create(fresh)) input.CopyTo(output);
            }
            TryUnblock(fresh);                                       // 받은 새 파일의 인터넷 차단 표시를 지운다
            if (RunExe(fresh, "--self-test") != 0) return;          // 새 파일이 정상인지 점검
            if (RunExe(fresh, "--version") <= AppVersion) return;    // 정말 더 새로운 버전인지 확인
            string old = exe + ".old";
            try { if (File.Exists(old)) File.Delete(old); } catch (Exception) {}
            File.Move(exe, old);                                      // 실행 중인 파일은 지울 수 없지만 이름은 바꿀 수 있다
            try { File.Copy(fresh, exe); }
            catch (Exception) { File.Move(old, exe); return; }        // 바꿔 끼우다 실패하면 원래대로 되돌린다
            TryUnblock(exe);                                          // 바꿔 끼운 실행 파일의 인터넷 차단 표시를 지운다 → 실행·자동 실행이 막히지 않는다
            Dispatcher.Invoke(() =>
            {
                Save();
                Process.Start(new ProcessStartInfo(exe, "--updated") { UseShellExecute = false, WorkingDirectory = dir });
                Close();                                              // 새 버전이 켜지면 이 베로는 끈다 (새 버전이 꺼질 때까지 기다린다)
            });
        }
        catch (Exception error)
        {
            try { File.WriteAllText(Path.Combine(Path.GetTempPath(), "Vero-update.log"), DateTime.Now.ToString("s") + " " + error); } catch (Exception) {}
        }
        finally
        {
            if (work != null) try { Directory.Delete(work, true); } catch (Exception) {}
            Interlocked.Exchange(ref updating, 0);
        }
    }

    static int SelfTest()
    {
        foreach (var state in new[] { "idle", "running-right", "running-left", "feed", "sleep", "play" })
            if (LoadFrames(state)[0].PixelWidth != 192) return 1;
        string directory = Path.Combine(Path.GetTempPath(),"VeroTest-" + Guid.NewGuid().ToString("N"));
        string path = Path.Combine(directory,"care.txt");
        try
        {
            var sample = new Care { Sleeping=true };
            sample.Advance(sample.Updated.AddHours(2));
            if (sample.Hunger != 86 || sample.Happy != 90) return 2;
            sample.Save(path);
            sample.Save(path);
            var loaded = Care.Load(path);
            if (!loaded.Sleeping || loaded.Hunger != 86 || loaded.Happy != 90) return 3;
            loaded.Advance(loaded.Updated.AddDays(7));
            if (loaded.Hunger != 0 || loaded.Happy != 0) return 4;
            loaded.Feed();
            loaded.Play();
            if (loaded.Hunger != 25 || loaded.Happy != 22) return 5;
            if (!TodoUrl.StartsWith("https://script.google.com/macros/s/") || !TodoUrl.EndsWith("/exec?me=1&pop=1")) return 6;
            if (!UpdateUrl.StartsWith("https://script.google.com/macros/s/") || !UpdateUrl.EndsWith("/exec")) return 7;
            if (!TodoUrl.Split('?')[0].EndsWith("/exec") || ChatWindow.NewPairCode().Length != 32) return 9;
            if (ChatWindow.ParseReplies("{\"ok\":true,\"replies\":[\"안녕\",\"냥\"]}").Length != 2) return 10;
            int v; string u;
            if (!ParseUpdate("{\"ver\":3,\"url\":\"https:\\/\\/github.com\\/a.zip\"}", out v, out u) || v != 3 || u != "https://github.com/a.zip") return 8;
            return 0;
        }
        finally
        {
            if (File.Exists(path)) File.Delete(path);
            if (Directory.Exists(directory)) Directory.Delete(directory);
        }
    }
}

// 베로에게 말하기 창: 베로 옆에 떠서, 적은 말을 베로 봇에 보내고 베로의 답을 말풍선으로 보여 준다.
// 처음 한 번은 회사 구글 계정으로 연결한다: 임의의 연결 번호로 할 일 창(?me=1&pair=번호)을 브라우저에 열고,
// 사람이 확인되면 베로 봇에서 그 사람의 열쇠를 받아 이 PC에만 암호화해 저장한다(Windows 사용자 계정으로만 풀 수 있다).
// 버튼이 필요한 답(예약 카드·다시 뽑기 등)은 베로 봇이 슬랙 베로 DM에도 보내 준다.
// 베로 머리 위에 뜨는 말풍선 (몇 초 뒤 사라지고, 누르면 바로 닫힌다)
sealed class BubbleWindow : Window
{
    readonly TextBlock text = new TextBlock { FontSize = 13, FontWeight = FontWeights.SemiBold, TextWrapping = TextWrapping.Wrap, MaxWidth = 220,
        Foreground = new SolidColorBrush(Color.FromRgb(0x22,0x22,0x22)) };
    public DateTime HideAt = DateTime.MinValue;
    public BubbleWindow()
    {
        WindowStyle = WindowStyle.None; ResizeMode = ResizeMode.NoResize; AllowsTransparency = true; Background = Brushes.Transparent;
        Topmost = true; ShowInTaskbar = false; ShowActivated = false; Focusable = false; SizeToContent = SizeToContent.WidthAndHeight;
        var box = new Border { Background = Brushes.White, CornerRadius = new CornerRadius(12), Padding = new Thickness(12,7,12,7),
            BorderBrush = new SolidColorBrush(Color.FromRgb(0xD8,0xD8,0xD8)), BorderThickness = new Thickness(1), Child = text };
        var tail = new System.Windows.Shapes.Polygon { Fill = Brushes.White, HorizontalAlignment = HorizontalAlignment.Center, Margin = new Thickness(0,-1,0,0),
            Points = new PointCollection { new Point(0,0), new Point(14,0), new Point(7,8) } };
        var stack = new StackPanel(); stack.Children.Add(box); stack.Children.Add(tail);
        Content = stack;
        MouseLeftButtonDown += (s,e) => Hide();
    }
    public void Say(string message, int seconds)
    {
        text.Text = message;
        HideAt = DateTime.UtcNow.AddSeconds(seconds);
        if (!IsVisible) Show();
        UpdateLayout();
    }
}

sealed class ChatWindow : Window
{
    readonly Window pet;
    readonly string botUrl, pageUrl, keyPath;
    readonly StackPanel list = new StackPanel();
    readonly ScrollViewer scroll = new ScrollViewer { MaxHeight = 300, VerticalScrollBarVisibility = ScrollBarVisibility.Auto };
    readonly TextBox input = new TextBox { Width = 214, Height = 30, VerticalContentAlignment = VerticalAlignment.Center, Padding = new Thickness(6,0,6,0), MaxLength = 300 };
    readonly Button send = new Button { Content = "보내기", Width = 56, Height = 30, Margin = new Thickness(6,0,0,0) };
    string token = "";
    bool busy;

    public ChatWindow(Window pet, string botUrl, string pageUrl)
    {
        this.pet = pet; this.botUrl = botUrl; this.pageUrl = pageUrl;
        keyPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Verish", "VeroCare", "chat.key");
        Title = "베로에게 말하기";
        WindowStyle = WindowStyle.None; AllowsTransparency = true; Background = Brushes.Transparent;
        Topmost = true; ShowInTaskbar = false; ResizeMode = ResizeMode.NoResize; SizeToContent = SizeToContent.WidthAndHeight;
        var close = new Button { Content = "×", Width = 24, Height = 22, Padding = new Thickness(0), BorderThickness = new Thickness(0), Background = Brushes.Transparent, HorizontalAlignment = HorizontalAlignment.Right, ToolTip = "닫기" };
        close.Click += (s,e) => Close();
        var head = new DockPanel { Margin = new Thickness(0,0,0,6) };
        DockPanel.SetDock(close, Dock.Right);
        head.Children.Add(close);
        head.Children.Add(new TextBlock { Text = "🐈‍⬛ 베로에게 말하기", FontWeight = FontWeights.SemiBold, VerticalAlignment = VerticalAlignment.Center });
        scroll.Content = list;
        var row = new StackPanel { Orientation = Orientation.Horizontal, Margin = new Thickness(0,8,0,0) };
        row.Children.Add(input); row.Children.Add(send);
        var stack = new StackPanel { Width = 276 };
        stack.Children.Add(head); stack.Children.Add(scroll); stack.Children.Add(row);
        Content = new Border { Background = Brushes.White, BorderBrush = new SolidColorBrush(Color.FromRgb(0xDD,0xDD,0xDD)), BorderThickness = new Thickness(1),
            CornerRadius = new CornerRadius(12), Padding = new Thickness(10), Child = stack };
        MouseLeftButtonDown += (s,e) => { if (e.OriginalSource is Border || e.OriginalSource is TextBlock) try { DragMove(); } catch (InvalidOperationException) {} };
        input.KeyDown += (s,e) => { if (e.Key == Key.Enter) { e.Handled = true; Send(); } else if (e.Key == Key.Escape) Close(); };
        send.Click += (s,e) => Send();
        Loaded += (s,e) => { Place(); input.Focus(); };
        token = LoadKey();
        if (token.Length == 64) Say(false, "무슨 일이에요? 베로에게 편하게 말해 주세요! 🐈‍⬛\n예) 점심 뭐 먹지?  ·  내일 3시 회의 잡아줘");
        else AskLink();
    }

    // 베로 옆(위쪽)에 놓는다. 위에 자리가 없으면 아래에 놓는다.
    void Place()
    {
        var work = SystemParameters.WorkArea;
        Left = Math.Max(work.Left + 4, Math.Min(pet.Left + pet.Width - ActualWidth, work.Right - ActualWidth - 4));
        Top = pet.Top - ActualHeight + 18;
        if (Top < work.Top + 4) Top = Math.Min(pet.Top + pet.Height - 10, work.Bottom - ActualHeight - 4);
    }

    void Say(bool me, string text, Button extra = null)
    {
        var bubble = new Border { CornerRadius = new CornerRadius(10), Padding = new Thickness(9,6,9,6), Margin = new Thickness(me ? 40 : 0, 3, me ? 0 : 30, 3),
            HorizontalAlignment = me ? HorizontalAlignment.Right : HorizontalAlignment.Left,
            Background = new SolidColorBrush(me ? Color.FromRgb(0xDF,0xEC,0xFF) : Color.FromRgb(0xF2,0xF1,0xEC)) };
        var inner = new StackPanel();
        inner.Children.Add(new TextBlock { Text = text, TextWrapping = TextWrapping.Wrap, FontSize = 13 });
        if (extra != null) { extra.Margin = new Thickness(0,6,0,0); extra.HorizontalAlignment = HorizontalAlignment.Left; inner.Children.Add(extra); }
        bubble.Child = inner;
        list.Children.Add(bubble);
        while (list.Children.Count > 40) list.Children.RemoveAt(0);
        scroll.ScrollToEnd();
    }

    void SetBusy(bool on) { busy = on; input.IsEnabled = !on; send.IsEnabled = !on; if (!on) input.Focus(); }

    void Send()
    {
        string text = (input.Text ?? "").Trim();
        if (busy || text.Length == 0) return;
        if (token.Length != 64) { AskLink(); return; }
        input.Text = "";
        Say(true, text);
        Say(false, "베로가 생각 중이에요… 🐾");
        var thinking = list.Children[list.Children.Count - 1];
        SetBusy(true);
        string key = token;
        ThreadPool.QueueUserWorkItem(_ =>
        {
            string[] replies; string error = "";
            try
            {
                var ser = new System.Web.Script.Serialization.JavaScriptSerializer();
                var body = ser.Serialize(new System.Collections.Generic.Dictionary<string, object> { { "veroChat", 1 }, { "t", key }, { "text", text } });
                string json;
                using (var web = NewWeb()) { web.Headers[System.Net.HttpRequestHeader.ContentType] = "text/plain; charset=utf-8"; json = web.UploadString(botUrl, "POST", body); }
                if (json.Contains("\"error\":\"link\"")) { error = "link"; replies = new string[0]; }
                else replies = ParseReplies(json);
            }
            catch (Exception) { error = "net"; replies = new string[0]; }
            Dispatcher.Invoke(() =>
            {
                list.Children.Remove(thinking);
                if (error == "link") { DeleteKey(); token = ""; Say(false, "연결이 끊어졌어요. 다시 한 번만 연결해 주세요."); AskLink(); }
                else if (error == "net" || replies.Length == 0) Say(false, "베로가 잠깐 연결이 안 됐어요. 조금 뒤 다시 말해 주세요. 😿");
                else foreach (var r in replies) Say(false, r);
                SetBusy(false);
            });
        });
    }

    /* --- 처음 한 번 연결 --- */
    void AskLink()
    {
        var go = new Button { Content = "연결하기", Padding = new Thickness(10,3,10,3) };
        go.Click += (s,e) => { go.IsEnabled = false; StartLink(); };
        Say(false, "처음 한 번만 회사 구글 계정으로 연결할게요.\n[연결하기]를 누르면 브라우저가 열려요.", go);
        SetBusy(true);
    }
    public static string NewPairCode() { return Guid.NewGuid().ToString("N"); }
    void StartLink()
    {
        string code = NewPairCode();
        try { Process.Start(new ProcessStartInfo(pageUrl + "?me=1&pair=" + code) { UseShellExecute = true }); }
        catch (Exception) { Say(false, "브라우저를 열지 못했어요. 기본 브라우저가 설정되어 있는지 확인해 주세요."); AskLink(); return; }
        Say(false, "브라우저에서 회사 계정 확인이 끝나면 자동으로 연결돼요. 잠시만요… 🐾");
        ThreadPool.QueueUserWorkItem(_ =>
        {
            string got = "";
            for (int i = 0; i < 90 && got.Length == 0; i++)   // 최대 3분 기다린다
            {
                Thread.Sleep(2000);
                try
                {
                    string json;
                    using (var web = NewWeb()) json = web.DownloadString(botUrl + "?veroPair=" + code);
                    var m = System.Text.RegularExpressions.Regex.Match(json, "\"t\"\\s*:\\s*\"([a-f0-9]{64})\"");
                    if (m.Success) got = m.Groups[1].Value;
                }
                catch (Exception) {}
            }
            Dispatcher.Invoke(() =>
            {
                if (got.Length == 64) { token = got; SaveKey(got); Say(false, "연결됐어요! 이제 하고 싶은 말을 적어 주세요. 🐈‍⬛"); SetBusy(false); }
                else { Say(false, "아직 연결되지 않았어요. 브라우저에서 회사 계정으로 확인했는지 보고 다시 눌러 주세요."); AskLink(); }
            });
        });
    }

    static System.Net.WebClient NewWeb()
    {
        System.Net.ServicePointManager.SecurityProtocol |= System.Net.SecurityProtocolType.Tls12;
        return new System.Net.WebClient { Encoding = System.Text.Encoding.UTF8 };
    }
    public static string[] ParseReplies(string json)
    {
        try
        {
            var ser = new System.Web.Script.Serialization.JavaScriptSerializer();
            var d = ser.Deserialize<System.Collections.Generic.Dictionary<string, object>>(json);
            object v;
            if (d == null || !d.TryGetValue("replies", out v) || !(v is System.Collections.ArrayList)) return new string[0];
            var a = (System.Collections.ArrayList)v;
            var outList = new System.Collections.Generic.List<string>();
            foreach (var x in a) if (x != null && x.ToString().Trim().Length > 0) outList.Add(x.ToString());
            return outList.ToArray();
        }
        catch (Exception) { return new string[0]; }
    }

    // 열쇠는 이 PC의 Windows 사용자 계정으로만 풀 수 있게 암호화해 저장한다
    string LoadKey()
    {
        try
        {
            if (!File.Exists(keyPath)) return "";
            var raw = System.Security.Cryptography.ProtectedData.Unprotect(File.ReadAllBytes(keyPath), null, System.Security.Cryptography.DataProtectionScope.CurrentUser);
            string t = System.Text.Encoding.UTF8.GetString(raw);
            return t.Length == 64 ? t : "";
        }
        catch (Exception) { return ""; }
    }
    void SaveKey(string t)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(keyPath));
            File.WriteAllBytes(keyPath, System.Security.Cryptography.ProtectedData.Protect(System.Text.Encoding.UTF8.GetBytes(t), null, System.Security.Cryptography.DataProtectionScope.CurrentUser));
        }
        catch (Exception) {}
    }
    void DeleteKey() { try { if (File.Exists(keyPath)) File.Delete(keyPath); } catch (Exception) {} }
}
