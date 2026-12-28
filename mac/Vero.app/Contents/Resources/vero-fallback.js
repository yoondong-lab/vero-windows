// 베로 본체(vero.js)가 어떤 이유로든 화면에 못 뜰 때를 위한 대체 창.
// v20: 이것도 ObjC.registerSubclass(새 클래스 등록)를 쓰지 않는다 — 그 동작 자체가
// 이 회사 맥의 보안 소프트웨어에 걸려 멈추는 것으로 보이기 때문. 버튼은 평범한 뷰 +
// 글자이고, 클릭은 NSEvent 로컬 모니터(함수 콜백)로 잡는다.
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
    flog("대체 창 시작 (새 클래스 등록 없이)");

    const app = $.NSApplication.sharedApplication;
    app.setActivationPolicy($.NSApplicationActivationPolicyRegular);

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

    const label = $.NSTextField.labelWithString($("베로가 (조금 단순한 모습으로) 왔어요!"));
    label.setFrame($.NSMakeRect(14, h - 190, w - 28, 18));
    label.setAlignment($.NSTextAlignmentCenter);
    content.addSubview(label);

    const buttons = [];
    function addButton(title, y, onClick) {
        const v = $.NSView.alloc.initWithFrame($.NSMakeRect(14, y, w - 28, 28));
        v.setWantsLayer(true);
        v.layer.setBackgroundColor($.NSColor.controlColor.CGColor);
        v.layer.setCornerRadius(6);
        const l = $.NSTextField.labelWithString($(title));
        l.setAlignment($.NSTextAlignmentCenter);
        l.setFrame($.NSMakeRect(0, 6, w - 28, 16));
        v.addSubview(l);
        content.addSubview(v);
        buttons.push({ frame: $.NSMakeRect(14, y, w - 28, 28), onClick: onClick });
    }
    addButton("츄르 주기", h - 230, () => label.setStringValue($("츄르 줬어요! 🥫")));
    addButton("놀아주기", h - 264, () => label.setStringValue($("같이 놀았어요! 🪶")));
    addButton("TO-DO 열기", h - 298 + 60, () => $.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString($(TODO_URL))));
    addButton("베로에게 말하기(브라우저)", h - 298 + 26, () => $.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString($(BOT_URL))));
    addButton("닫기", 14, () => app.terminate(null));

    flog("뷰 구성 끝, 창 띄우기 직전");
    app.activateIgnoringOtherApps(true);
    window.makeKeyAndOrderFront(null);
    flog("isVisible=" + window.isVisible);
    try {
        const marker = savePath.replace(/\/[^\/]*$/, "") + "/shown-fallback.flag";
        $(String(Date.now())).writeToFileAtomicallyEncodingError($(marker), true, $.NSUTF8StringEncoding, null);
    } catch (_) {}

    const LEFT_UP = 2;
    // v21: 블록으로 넘긴 콜백이 나중에 가비지 컬렉션돼 죽는 문제 방지 — 끝까지 붙잡아 둔다.
    const KEEP_ALIVE = [];
    function onMouseUp(event) {
        try {
            if (event.window && event.window.isEqual(window) && Number(event.type) === LEFT_UP) {
                const p = content.convertPointFromView(event.locationInWindow, null);
                for (let i = 0; i < buttons.length; i++) {
                    const f = buttons[i].frame;
                    if (p.x >= f.origin.x && p.x <= f.origin.x + f.size.width &&
                        p.y >= f.origin.y && p.y <= f.origin.y + f.size.height) { buttons[i].onClick(); break; }
                }
            }
        } catch (_) {}
        return event;
    }
    KEEP_ALIVE.push(onMouseUp);
    const monitor = $.NSEvent.addLocalMonitorForEventsMatchingMaskHandler(Number($.NSEventMaskLeftMouseUp), onMouseUp);
    KEEP_ALIVE.push(monitor, window, content, app);
    flog("이벤트 모니터 등록됨 (콜백 " + KEEP_ALIVE.length + "개 붙잡아 둠)");

    app.run;
}
