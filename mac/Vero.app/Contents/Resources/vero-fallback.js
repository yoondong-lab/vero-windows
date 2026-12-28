// v17: 베로 본체(vero.js)가 어떤 이유로든 화면에 못 뜰 때를 위한 대체 창.
// 이 파일은 macOS에서 가장 오래되고 가장 널리 호환되는 Cocoa 기능만 쓴다 —
// 투명/테두리 없는 패널, 커스텀 뷰 서브클래스, 메뉴바 아이템, 드래그 같은 건 전부 빼고,
// 평범한 제목 있는 창 + 평범한 버튼만 쓴다. 그래서 거의 어떤 macOS 버전에서도 반드시 떠야 한다.
const TODO_URL = "https://script.google.com/macros/s/AKfycbxdedl_qtP6AQD8_qCttzhU776F-JFWJZfuKfr8QNTGszai1I_SPVnFceReQwV4j4qWtw/exec?me=1&pop=1";
const BOT_URL = "https://script.google.com/macros/s/AKfycbzTAXtrVX6DOxbfx6oDfblYVtyL8BPrq1sACjCVw74UDNL-KYnlc11pXfqRY4eWQGJx/exec";

function run(argv) {
    ObjC.import("AppKit");
    ObjC.import("Foundation");
    const resources = argv[0];
    const savePath = argv[1];

    function flog(msg) {
        try {
            const line = new Date().toTimeString().slice(0, 8) + " [vero-fallback.js] " + msg + "\n";
            const data = $.NSString.alloc.initWithUTF8String(line).dataUsingEncoding($.NSUTF8StringEncoding);
            $.NSFileHandle.fileHandleWithStandardError.writeData(data);
        } catch (_) {}
    }
    flog("대체 창 시작");

    const app = $.NSApplication.sharedApplication;
    app.setActivationPolicy($.NSApplicationActivationPolicyRegular);   // 가장 흔한 방식: 일반 앱과 동일

    ObjC.registerSubclass({
        name: "VeroFallbackActions",
        superclass: "NSObject",
        methods: {
            "feed:": { types: ["void", ["id"]], implementation: () => { label.setStringValue($("츄르 줬어요! 🥫")); } },
            "play:": { types: ["void", ["id"]], implementation: () => { label.setStringValue($("같이 놀았어요! 🪶")); } },
            "todo:": { types: ["void", ["id"]], implementation: () => $.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString($(TODO_URL))) },
            "chat:": { types: ["void", ["id"]], implementation: () => $.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString($(BOT_URL))) },
            "quit:": { types: ["void", ["id"]], implementation: () => app.terminate(null) }
        }
    });
    flog("클래스 등록 끝");
    const task = $.VeroFallbackActions.alloc.init;

    const w = 230, h = 300;
    const window = $.NSWindow.alloc.initWithContentRectStyleMaskBackingDefer(
        $.NSMakeRect(0, 0, w, h),
        Number($.NSWindowStyleMaskTitled) | Number($.NSWindowStyleMaskClosable) | Number($.NSWindowStyleMaskMiniaturizable),
        $.NSBackingStoreBuffered, false
    );
    window.setTitle($("베로"));
    window.center;
    flog("평범한 창 생성됨");

    const content = window.contentView;
    const img = $.NSImageView.alloc.initWithFrame($.NSMakeRect(32, h - 170, w - 64, 140));
    const idlePath = resources + "/assets/idle-00.png";
    const picture = $.NSImage.alloc.initWithContentsOfFile($(idlePath));
    if (picture && picture.isValid) img.setImage(picture);
    img.setImageScaling($.NSImageScaleProportionallyUpOrDown);
    content.addSubview(img);

    var label = $.NSTextField.labelWithString($("베로가 (조금 단순한 모습으로) 왔어요!"));
    label.setFrame($.NSMakeRect(14, h - 190, w - 28, 18));
    label.setAlignment($.NSTextAlignmentCenter);
    content.addSubview(label);

    function addButton(title, action, y) {
        const b = $.NSButton.buttonWithTitleTargetAction($(title), task, action);
        b.setFrame($.NSMakeRect(14, y, w - 28, 28));
        content.addSubview(b);
    }
    addButton("츄르 주기", "feed:", h - 230);
    addButton("놀아주기", "play:", h - 264);
    addButton("TO-DO 열기", "todo:", h - 298 + 60);
    addButton("베로에게 말하기(브라우저)", "chat:", h - 298 + 26);
    addButton("닫기", "quit:", 14);

    flog("뷰 구성 끝, 창 띄우기 직전");
    app.activateIgnoringOtherApps(true);
    window.makeKeyAndOrderFront(null);
    flog("isVisible=" + window.isVisible);
    try {
        const marker = savePath.replace(/\/[^\/]*$/, "") + "/shown-fallback.flag";
        $(String(Date.now())).writeToFileAtomicallyEncodingError($(marker), true, $.NSUTF8StringEncoding, null);
    } catch (_) {}

    app.run;
}
