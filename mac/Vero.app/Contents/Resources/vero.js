// TO-DO: 슬랙 베로 앱 홈의 TO-DO와 같은 내 할 일 창을 기본 브라우저로 연다.
// 모두 같은 주소를 열고, 할 일 창이 브라우저에 로그인된 회사 구글 계정(= 슬랙 계정 이메일)으로 누구인지 알아본다.
// 그래서 이 앱에는 개인 정보나 열쇠가 들어 있지 않다. 할 일 창 주소가 바뀌면 아래 값을 바꾼다.
const TODO_URL = "https://script.google.com/macros/s/AKfycbxdedl_qtP6AQD8_qCttzhU776F-JFWJZfuKfr8QNTGszai1I_SPVnFceReQwV4j4qWtw/exec?me=1&pop=1";
// 베로에게 말하기: 베로 봇 웹앱 주소(대화·연결)와 할 일 창 주소(처음 한 번 회사 구글 계정 연결)
const BOT_URL = "https://script.google.com/macros/s/AKfycbzTAXtrVX6DOxbfx6oDfblYVtyL8BPrq1sACjCVw74UDNL-KYnlc11pXfqRY4eWQGJx/exec";
const PAGE_URL = TODO_URL.split("?")[0];

function restoreState(raw, now) {
    const fresh = { hunger: 100, happiness: 100, sleeping: false, updated: now };
    try {
        const data = JSON.parse(raw);
        if (typeof data.sleeping !== "boolean" || !Number.isFinite(data.hunger) ||
            !Number.isFinite(data.happiness) || !Number.isFinite(data.updated)) return fresh;
        return {
            hunger: Math.max(0, Math.min(100, data.hunger)),
            happiness: Math.max(0, Math.min(100, data.happiness)),
            sleeping: data.sleeping,
            updated: data.updated
        };
    } catch (_) {
        return fresh;
    }
}

function advance(state, now) {
    if (now <= state.updated) return;
    const hours = (now - state.updated) / 3600000;
    state.hunger = Math.max(0, state.hunger - hours * 7);
    state.happiness = Math.max(0, state.happiness - hours * 5);
    state.updated = now;
}

function applyCare(state, action, now) {
    advance(state, now);
    if (action === "feed") {
        state.hunger = Math.min(100, state.hunger + 25);
        state.sleeping = false;
    } else if (action === "play") {
        state.happiness = Math.min(100, state.happiness + 22);
        state.sleeping = false;
    } else if (action === "sleep") {
        state.sleeping = !state.sleeping;
    }
}

// v14 진단용: 화면에 안 보이는 문제가 계속돼서, 베로_로그.txt(셸이 stderr를 받아 적는 파일)에
// 이미지가 제대로 실렸는지·화면이 몇 개인지·창이 진짜 보이는 상태인지를 바로 남긴다.
function flog(msg) {
    try {
        const line = new Date().toTimeString().slice(0, 8) + " [vero.js] " + msg + "\n";
        const data = $.NSString.alloc.initWithUTF8String(line).dataUsingEncoding($.NSUTF8StringEncoding);
        $.NSFileHandle.fileHandleWithStandardError.writeData(data);
    } catch (_) {}
}
function main(argv) {
    ObjC.import("AppKit");
    ObjC.import("Foundation");
    const resources = argv[0];
    const savePath = argv[1];
    // 컴퓨터 켤 때 자동 실행: 로그인 항목(LaunchAgent)으로 등록한다. 끄면 autostart.off 표시 파일을 남겨, 다시 켜지 않게 한다.
    const baseDir = savePath.replace(/\/[^\/]*$/, "");
    const autoOffPath = baseDir + "/autostart.off";
    const agentPath = ObjC.unwrap($.NSHomeDirectory()) + "/Library/LaunchAgents/com.verish.verocare.plist";
    const appPath = resources.replace(/\/Contents\/Resources\/?$/, "");
    function autoOn() { return !$.NSFileManager.defaultManager.fileExistsAtPath($(autoOffPath)); }
    function agentXml() {
        return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n' +
            '<plist version="1.0"><dict><key>Label</key><string>com.verish.verocare.autostart</string><key>ProgramArguments</key><array><string>/usr/bin/open</string><string>-a</string><string>' +
            appPath.replace(/&/g, "&amp;").replace(/</g, "&lt;") + '</string></array><key>RunAtLoad</key><true/></dict></plist>\n';
    }
    function toggleAuto() {
        const fm = $.NSFileManager.defaultManager;
        if (autoOn()) { writeText(autoOffPath, "1"); fm.removeItemAtPathError($(agentPath), null); }
        else {
            fm.removeItemAtPathError($(autoOffPath), null);
            fm.createDirectoryAtPathWithIntermediateDirectoriesAttributesError($(agentPath.replace(/\/[^\/]*$/, "")), true, $(), null);
            writeText(agentPath, agentXml());
        }
    }
    const stored = $.NSString.stringWithContentsOfFileEncodingError($(savePath), $.NSUTF8StringEncoding, null);
    let raw = "";
    try { raw = ObjC.unwrap(stored); } catch (_) {}
    const state = restoreState(raw, Date.now());
    let nextSave = Date.now() + 20000;
    let nextMove = Date.now() + 9000;
    let moveUntil = 0;
    let action = "";
    let actionUntil = 0;
    let direction = 1;
    let frame = 0;
    let animation = "";
    let start = null;
    let moved = false;
    const width = 166;
    const height = 180;
    const art = {};
    const counts = { idle: 6, "running-left": 8, "running-right": 8, feed: 4, play: 4, sleep: 4 };
    let missingImages = 0;
    flog("리소스 폴더: " + resources);
    Object.keys(counts).forEach(name => {
        const images = [];
        for (let index = 0; index < counts[name]; index++) {
            const file = resources + "/assets/" + name + "-0" + index + ".png";
            const img = $.NSImage.alloc.initWithContentsOfFile($(file));
            if (!img || !img.isValid) { missingImages++; flog("이미지 못 읽음: " + file); }
            images.push(img);
        }
        art[name] = images;
    });
    flog(missingImages ? ("이미지 " + missingImages + "개 못 읽음 — 창이 투명해서 안 보일 수 있음") : "이미지 전부 정상 로드됨");
    function save() {
        advance(state, Date.now());
        $(JSON.stringify(state)).writeToFileAtomicallyEncodingError($(savePath), true, $.NSUTF8StringEncoding, null);
        nextSave = Date.now() + 20000;
    }

    const app = $.NSApplication.sharedApplication;
    app.setActivationPolicy($.NSApplicationActivationPolicyAccessory);
    let window, view, task, statusItem;
    function screenArea(point) {
        const screens = $.NSScreen.screens;
        for (let index = 0; index < Number(screens.count); index++) {
            const region = screens.objectAtIndex(index).frame;
            if (point.x >= region.origin.x && point.x < region.origin.x + region.size.width &&
                point.y >= region.origin.y && point.y < region.origin.y + region.size.height) {
                return screens.objectAtIndex(index).visibleFrame;
            }
        }
        return $.NSScreen.mainScreen.visibleFrame;
    }
    function clamp(point, area) {
        return $.NSMakePoint(
            Math.max(area.origin.x, Math.min(point.x, area.origin.x + area.size.width - width)),
            Math.max(area.origin.y, Math.min(point.y, area.origin.y + area.size.height - height))
        );
    }
    function draw(name) {
        if (name !== animation) { animation = name; frame = 0; }
        const idle = [0,0,0,0,0,0,0,0,0,0,2,3,4,5,5,5];
        const frames = art[name];
        let index = frame % frames.length;
        if (name === "idle") index = idle[frame % idle.length];
        if (name === "sleep") index = Math.floor(frame / 4) % frames.length;
        if (name === "feed" || name === "play") index = Math.min(frames.length - 1, Math.floor(frame / 2));
        view.setImage(frames[index]);
        frame = (frame + 1) % 480;
    }
    // 말풍선: 켤 때 인사, 15~25분마다 기분, 츄르·놀기 직후 반응, 평일 오후 6시 이후 퇴근 격려. 메뉴 [말풍선 보기]로 끌 수 있다(bubble.off 표시 파일).
    const bubbleOffPath = baseDir + "/bubble.off";
    let bubbleOn = !$.NSFileManager.defaultManager.fileExistsAtPath($(bubbleOffPath));
    let bubbleWin = null, bubbleBox = null, bubbleLabel = null, bubbleHideAt = 0;
    let nextBubble = Date.now() + 3000, greetPending = true, eveningDay = "";
    function pick(lines) { return lines[Math.floor(Math.random() * lines.length)]; }
    function dayKey(d) { return d.getFullYear() + "-" + (d.getMonth() + 1) + "-" + d.getDate(); }
    function workday(d) { return d.getDay() !== 0 && d.getDay() !== 6; }
    function eveningLines(d) {
        if (d.getDay() === 5) return ["한 주 동안 수고했어요! 주말 잘 보내요!", "오늘도 수고했어요! 베로가 응원해요!", "불금이에요! 조심히 퇴근해요!"];
        return ["오늘도 수고했어요!", "베로가 응원해요!", "오늘 하루도 고생 많았어요", "조심히 퇴근해요! 🐈‍⬛", "내일도 같이 힘내요!"];
    }
    function greetLines(d) {
        if (workday(d) && d.getHours() >= 18) return eveningLines(d);
        if (d.getHours() < 11) {
            if (d.getDay() === 1) return ["좋은 아침이에요! 월요일도 힘내요!", "월요일이에요! 이번 주도 같이 힘내요!"];
            if (d.getDay() === 5) return ["좋은 아침이에요! 오늘은 금요일이에요!", "금요일이에요! 조금만 더 힘내요!"];
            return ["좋은 아침이에요! ☀️", "오늘도 반가워요!", "베로 기다렸어요!", "오늘도 같이 힘내요!"];
        }
        return ["오늘도 반가워요!", "베로 기다렸어요!", "왔어요? 보고 싶었어요!", "오늘도 같이 힘내요!"];
    }
    function moodLines(d) {
        if (state.hunger < 35) return ["배고파요…", "츄르 먹고 싶어요 🥫", "배에서 꼬르륵 소리 나요"];
        if (state.happiness < 35) return ["심심해요", "놀아주세요! 🪶", "베로랑 놀아요!"];
        if (d.getHours() >= 22 || d.getHours() < 6) return ["졸려요… 💤", "하암~ 졸려요"];
        if (workday(d) && d.getHours() >= 18) return eveningLines(d);
        if (state.hunger < 60) return ["출출해요~", "기분 좋아요!", "오늘도 힘내요!"];
        return ["기분 좋아요!", "오늘도 힘내요!", "냥냥!", "베로는 여기 있어요!", "사랑해요 💕", "기뻐요!"];
    }
    function placeBubble() {
        if (!bubbleWin) return;
        const o = window.frame.origin, f = bubbleWin.frame.size;
        const area = screenArea({ x: o.x + width / 2, y: o.y + height / 2 });
        const x = Math.max(area.origin.x + 2, Math.min(area.origin.x + area.size.width - f.width - 2, o.x + width / 2 - f.width / 2));
        const y = Math.min(area.origin.y + area.size.height - f.height - 2, o.y + height - 20);
        bubbleWin.setFrameOrigin($.NSMakePoint(x, y));
    }
    function say(message, seconds) {
        if (!bubbleOn) return;
        if (!bubbleWin) {
            bubbleWin = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, 120, 34),
                Number($.NSWindowStyleMaskBorderless) | Number($.NSWindowStyleMaskNonactivatingPanel), $.NSBackingStoreBuffered, false);
            bubbleWin.setOpaque(false);
            bubbleWin.setBackgroundColor($.NSColor.clearColor);
            bubbleWin.setHasShadow(true);
            bubbleWin.setHidesOnDeactivate(false);
            bubbleWin.setIgnoresMouseEvents(true);
            bubbleWin.setLevel($.NSFloatingWindowLevel);
            bubbleWin.setCollectionBehavior(Number($.NSWindowCollectionBehaviorCanJoinAllSpaces) | Number($.NSWindowCollectionBehaviorFullScreenAuxiliary));
            bubbleBox = $.NSView.alloc.initWithFrame($.NSMakeRect(0, 0, 120, 34));
            bubbleBox.setWantsLayer(true);
            bubbleBox.layer.setBackgroundColor($.NSColor.whiteColor.CGColor);
            bubbleBox.layer.setCornerRadius(12);
            bubbleBox.layer.setBorderWidth(1);
            bubbleBox.layer.setBorderColor($.NSColor.colorWithWhiteAlpha(0.85, 1).CGColor);
            bubbleLabel = $.NSTextField.labelWithString($(""));
            bubbleLabel.setFont($.NSFont.boldSystemFontOfSize(13));
            bubbleLabel.setTextColor($.NSColor.colorWithWhiteAlpha(0.13, 1));
            bubbleBox.addSubview(bubbleLabel);
            bubbleWin.setContentView(bubbleBox);
        }
        bubbleLabel.setStringValue($(message));
        const fit = bubbleLabel.fittingSize;
        const w = Math.ceil(fit.width) + 26, h = Math.ceil(fit.height) + 14;
        bubbleLabel.setFrame($.NSMakeRect(13, 7, Math.ceil(fit.width) + 2, Math.ceil(fit.height)));
        bubbleWin.setContentSize($.NSMakeSize(w, h));
        bubbleBox.setFrame($.NSMakeRect(0, 0, w, h));
        bubbleHideAt = Date.now() + seconds * 1000;
        placeBubble();
        bubbleWin.orderFrontRegardless;
    }
    function hideBubble() { if (bubbleWin) bubbleWin.orderOut(null); bubbleHideAt = 0; }
    function eveningDue(d) { return !greetPending && !state.sleeping && workday(d) && d.getHours() >= 18 && d.getHours() < 23 && eveningDay !== dayKey(d); }
    function bubbleTick(now) {
        if (bubbleHideAt) { if (now >= bubbleHideAt || careOpen) hideBubble(); else placeBubble(); }
        const d = new Date();
        if (!bubbleOn || careOpen || start || (now < nextBubble && !eveningDue(d))) return;
        if (greetPending) {   // 켜질 때 인사
            greetPending = false;
            if (workday(d) && d.getHours() >= 18) eveningDay = dayKey(d);
            say(pick(greetLines(d)), 6);
        } else if (eveningDue(d)) {   // 평일 오후 6시 이후 첫 격려 (하루 한 번은 꼭)
            eveningDay = dayKey(d);
            say(pick(eveningLines(d)), 6);
        } else if (!state.sleeping) say(pick(moodLines(d)), 5);
        nextBubble = now + (15 + Math.floor(Math.random() * 11)) * 60000;
    }
    function toggleBubble() {
        bubbleOn = !bubbleOn;
        const fm = $.NSFileManager.defaultManager;
        if (bubbleOn) fm.removeItemAtPathError($(bubbleOffPath), null);
        else { writeText(bubbleOffPath, "1"); hideBubble(); }
    }
    function tick() {
        const now = Date.now();
        try { pollChat(now); } catch (_) {}
        advance(state, now);
        try { bubbleTick(now); } catch (_) {}
        if (now >= nextSave) save();
        if (state.sleeping) { draw("sleep"); return; }
        if (careOpen || start) { draw("idle"); return; }
        if (action && now < actionUntil) { draw(action); return; }
        const origin = window.frame.origin;
        const area = screenArea({ x: origin.x + width / 2, y: origin.y + height / 2 });
        if (now >= nextMove) {
            direction = Math.random() < 0.5 ? -1 : 1;
            moveUntil = now + 2000 + Math.floor(Math.random() * 3) * 1000;
            nextMove = moveUntil + 5000 + Math.floor(Math.random() * 7) * 1000;
        }
        if (now < moveUntil) {
            if (origin.x + 8 * direction < area.origin.x ||
                origin.x + 8 * direction > area.origin.x + area.size.width - width) direction *= -1;
            window.setFrameOrigin(clamp({ x: origin.x + 8 * direction, y: origin.y }, area));
            draw(direction > 0 ? "running-right" : "running-left");
        } else {
            window.setFrameOrigin(clamp(origin, area));
            draw("idle");
        }
    }
    function act(name) {
        const now = Date.now();
        applyCare(state, name, now);
        moveUntil = 0;
        action = name === "sleep" ? "" : name;
        actionUntil = now + (action ? 950 : 0);
        nextMove = actionUntil + (action ? 5000 : 6000);
        save();
        draw(state.sleeping ? "sleep" : action || "idle");
        try {
            if (name === "feed") say(pick(["맛있어요! 🥫", "기뻐요!", "츄르 최고예요!", "배불러요~ 고마워요!"]), 4);
            if (name === "play") say(pick(["신나요!", "사랑해요 💕", "재밌어요!", "또 놀아주세요!"]), 4);
        } catch (_) {}
    }
    // 베로 메뉴: 예전에는 NSMenu(오른쪽 클릭하면 뜨는 작은 메뉴)로 만들었는데, 최신 macOS 일부 버전에서
    // 백그라운드(Accessory) 앱이 띄우는 NSMenu 팝업 자체를 조용히 무시해 버리는 문제가 있었다(활성화를
    // 강제해도 소용없음). 그래서 메뉴 대신, 이미 멀쩡히 잘 작동하던 "베로에게 말하기" 창과 똑같은 방식
    // (평범한 NSPanel + 버튼)으로 바꿨다 — 이 방식은 드래그처럼 이미 확실히 동작이 확인된 것과 같은
    // 종류의 창이라 훨씬 안정적이다.
    let careWin = null, careOpen = false, careHunger = null, careHungerBar = null,
        careHappy = null, careHappyBar = null, careSleepBtn = null, careBubbleChk = null, careAutoChk = null;
    function careLabel(text, y, w) {
        const l = $.NSTextField.labelWithString($(text));
        l.setFrame($.NSMakeRect(14, y, w, 16));
        return l;
    }
    function careBar(y, w) {
        const g = $.NSProgressIndicator.alloc.initWithFrame($.NSMakeRect(14, y, w, 8));
        g.setIndeterminate(false);
        g.setMinValue(0);
        g.setMaxValue(100);
        return g;
    }
    function careButton(title, action, y, w) {
        const b = $.NSButton.buttonWithTitleTargetAction($(title), task, action);
        b.setFrame($.NSMakeRect(14, y, w, 26));
        return b;
    }
    function careCheckbox(title, action, y, w) {
        const b = $.NSButton.alloc.init;
        b.setButtonType($.NSButtonTypeSwitch);
        b.setTitle($(title));
        b.setTarget(task);
        b.setAction(action);
        b.setFrame($.NSMakeRect(14, y, w, 22));
        return b;
    }
    function buildCareWin() {
        const cw = 220, w = cw - 28;
        careWin = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, cw, 10),
            Number($.NSWindowStyleMaskTitled) | Number($.NSWindowStyleMaskClosable), $.NSBackingStoreBuffered, false);
        careWin.setTitle($("베로 키우기"));
        careWin.setLevel($.NSFloatingWindowLevel);
        careWin.setReleasedWhenClosed(false);
        careWin.setHidesOnDeactivate(false);
        careWin.setCollectionBehavior(Number($.NSWindowCollectionBehaviorCanJoinAllSpaces) | Number($.NSWindowCollectionBehaviorFullScreenAuxiliary));
        const content = careWin.contentView;
        let y = 14;
        const quitBtn = careButton("게임 종료", "quit:", y, w); content.addSubview(quitBtn); y += 32;
        careAutoChk = careCheckbox("컴퓨터 켤 때 자동 실행", "autostart:", y, w); content.addSubview(careAutoChk); y += 24;
        careBubbleChk = careCheckbox("말풍선 보기", "bubble:", y, w); content.addSubview(careBubbleChk); y += 30;
        content.addSubview(careButton("베로에게 말하기", "chat:", y, w)); y += 32;
        content.addSubview(careButton("TO-DO", "todo:", y, w)); y += 36;
        careSleepBtn = careButton("재우기", "sleep:", y, w); content.addSubview(careSleepBtn); y += 32;
        content.addSubview(careButton("놀아주기", "play:", y, w)); y += 32;
        content.addSubview(careButton("츄르 주기", "feed:", y, w)); y += 36;
        careHappyBar = careBar(y, w); content.addSubview(careHappyBar); y += 18;
        careHappy = careLabel("행복", y, w); content.addSubview(careHappy); y += 22;
        careHungerBar = careBar(y, w); content.addSubview(careHungerBar); y += 18;
        careHunger = careLabel("배고픔", y, w); content.addSubview(careHunger); y += 22;
        careWin.setContentSize($.NSMakeSize(cw, y + 10));
    }
    function refreshCare() {
        advance(state, Date.now());
        careHunger.setStringValue($("배고픔   " + Math.round(state.hunger) + "/100"));
        careHungerBar.setDoubleValue(state.hunger);
        careHappy.setStringValue($("행복   " + Math.round(state.happiness) + "/100"));
        careHappyBar.setDoubleValue(state.happiness);
        careSleepBtn.setTitle($(state.sleeping ? "깨우기" : "재우기"));
        careBubbleChk.setState(bubbleOn ? 1 : 0);
        careAutoChk.setState(autoOn() ? 1 : 0);
    }
    function toggleCare() {
        if (!careWin) buildCareWin();
        if (careOpen) { careWin.orderOut(null); careOpen = false; return; }
        refreshCare();
        const pet = window.frame, area = screenArea({ x: pet.origin.x + width / 2, y: pet.origin.y + height / 2 }), size = careWin.frame.size;
        const x = Math.max(area.origin.x + 4, Math.min(pet.origin.x + width - size.width, area.origin.x + area.size.width - size.width - 4));
        let y = pet.origin.y + height - 10;
        if (y + size.height > area.origin.y + area.size.height) y = Math.max(area.origin.y + 4, pet.origin.y - size.height + 10);
        careWin.setFrameOrigin($.NSMakePoint(x, y));
        try { app.activateIgnoringOtherApps(true); } catch (_) {}
        careWin.makeKeyAndOrderFront(null);
        careOpen = true;
    }
    /* ---------- 베로에게 말하기 ----------
       베로 옆에 작은 대화창을 띄운다. 적은 말은 베로 봇에 보내고, 베로의 답을 대화창에 보여 준다.
       처음 한 번은 회사 구글 계정으로 연결한다: 임의의 연결 번호로 할 일 창(?me=1&pair=번호)을 브라우저에 열고,
       사람이 확인되면 베로 봇에서 그 사람의 열쇠를 받아 이 Mac에만(나만 읽을 수 있는 파일로) 저장한다.
       통신은 curl을 따로 돌려서 하고, 0.125초마다 도는 tick에서 끝났는지 확인한다 (베로 움직임이 멈추지 않게).
       버튼이 필요한 답(예약 카드·다시 뽑기 등)은 베로 봇이 슬랙 베로 DM에도 보내 준다. */
    const dataDir = savePath.replace(/\/[^\/]*$/, "");
    const keyPath = dataDir + "/chat.key", reqPath = dataDir + "/chat-req.json", outPath = dataDir + "/chat-out.json";
    let chatWin = null, chatLog = null, chatInput = null, chatSendBtn = null, chatLinkBtn = null;
    let chatTask = null, busy = "", token = "", pairCode = "", pairUntil = 0, nextPairPoll = 0;
    function readText(path) {
        try { return ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError($(path), $.NSUTF8StringEncoding, null)) || ""; } catch (_) { return ""; }
    }
    function writeText(path, text) { $(text).writeToFileAtomicallyEncodingError($(path), true, $.NSUTF8StringEncoding, null); }
    function loadKey() { const t = readText(keyPath).trim(); return /^[a-f0-9]{64}$/.test(t) ? t : ""; }
    function saveKey(t) {
        writeText(keyPath, t);
        try { $.NSFileManager.defaultManager.setAttributesOfItemAtPathError($({ NSFilePosixPermissions: 384 }), $(keyPath), null); } catch (_) {}   // 0600: 나만 읽을 수 있게
    }
    function deleteKey() { try { $.NSFileManager.defaultManager.removeItemAtPathError($(keyPath), null); } catch (_) {} }
    function curl(args) {
        const t = $.NSTask.alloc.init;
        t.setLaunchPath($("/usr/bin/curl"));
        t.setArguments($(args));
        t.launch;
        return t;
    }
    function say(who, text) {
        if (!chatLog) return;
        const line = (ObjC.unwrap(chatLog.string) ? "\n\n" : "") + who + "\n" + text;
        chatLog.textStorage.appendAttributedString($.NSAttributedString.alloc.initWithString($(line)));
        chatLog.setFont($.NSFont.systemFontOfSize(13));
        chatLog.setTextColor($.NSColor.labelColor);
        chatLog.scrollRangeToVisible($.NSMakeRange(ObjC.unwrap(chatLog.string).length, 0));
    }
    function setLinked(linked) {
        chatInput.setHidden(!linked); chatSendBtn.setHidden(!linked); chatLinkBtn.setHidden(linked);
        if (linked) chatWin.makeFirstResponder(chatInput);
    }
    function setBusy(kind, title) {
        busy = kind;
        chatWin.setTitle($(title || "베로에게 말하기"));
        chatInput.setEnabled(!kind); chatSendBtn.setEnabled(!kind); chatLinkBtn.setEnabled(!kind);
    }
    function openChat() {
        if (!chatWin) {
            const cw = 300, ch = 360;
            chatWin = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer($.NSMakeRect(0, 0, cw, ch),
                Number($.NSWindowStyleMaskTitled) | Number($.NSWindowStyleMaskClosable), $.NSBackingStoreBuffered, false);
            chatWin.setTitle($("베로에게 말하기"));
            chatWin.setLevel($.NSFloatingWindowLevel);
            chatWin.setReleasedWhenClosed(false);
            chatWin.setHidesOnDeactivate(false);
            chatWin.setCollectionBehavior(Number($.NSWindowCollectionBehaviorCanJoinAllSpaces) | Number($.NSWindowCollectionBehaviorFullScreenAuxiliary));
            const content = chatWin.contentView;
            const scroll = $.NSScrollView.alloc.initWithFrame($.NSMakeRect(10, 52, cw - 20, ch - 62));
            scroll.setHasVerticalScroller(true);
            scroll.setBorderType($.NSBezelBorder);
            chatLog = $.NSTextView.alloc.initWithFrame($.NSMakeRect(0, 0, cw - 24, ch - 66));
            chatLog.setEditable(false);
            chatLog.setVerticallyResizable(true);
            chatLog.setHorizontallyResizable(false);
            chatLog.setAutoresizingMask($.NSViewWidthSizable);
            chatLog.textContainer.setWidthTracksTextView(true);
            chatLog.setTextContainerInset($.NSMakeSize(6, 6));
            scroll.setDocumentView(chatLog);
            content.addSubview(scroll);
            chatInput = $.NSTextField.alloc.initWithFrame($.NSMakeRect(10, 14, cw - 92, 26));
            chatInput.setPlaceholderString($("하고 싶은 말을 적고 Enter"));
            chatInput.setTarget(task);
            chatInput.setAction("chatSend:");
            content.addSubview(chatInput);
            chatSendBtn = $.NSButton.buttonWithTitleTargetAction($("보내기"), task, "chatSend:");
            chatSendBtn.setFrame($.NSMakeRect(cw - 78, 10, 68, 32));
            content.addSubview(chatSendBtn);
            chatLinkBtn = $.NSButton.buttonWithTitleTargetAction($("회사 계정으로 연결하기"), task, "chatLink:");
            chatLinkBtn.setFrame($.NSMakeRect(10, 10, cw - 20, 32));
            content.addSubview(chatLinkBtn);
            token = loadKey();
            if (token) say("🐈‍⬛ 베로", "무슨 일이에요? 베로에게 편하게 말해 주세요!\n예) 점심 뭐 먹지? · 내일 3시 회의 잡아줘");
            else say("🐈‍⬛ 베로", "처음 한 번만 회사 구글 계정으로 연결할게요.\n아래 버튼을 누르면 브라우저가 열려요.");
            setBusy("", "");
            setLinked(!!token);
        }
        // 베로 위쪽에 놓는다 (자리가 없으면 화면 안으로 맞춘다)
        const pet = window.frame, area = screenArea({ x: pet.origin.x + width / 2, y: pet.origin.y + height / 2 }), size = chatWin.frame.size;
        const x = Math.max(area.origin.x + 4, Math.min(pet.origin.x + width - size.width, area.origin.x + area.size.width - size.width - 4));
        let y = pet.origin.y + height - 10;
        if (y + size.height > area.origin.y + area.size.height) y = Math.max(area.origin.y + 4, pet.origin.y - size.height + 10);
        chatWin.setFrameOrigin($.NSMakePoint(x, y));
        app.activateIgnoringOtherApps(true);
        chatWin.makeKeyAndOrderFront(null);
        if (token) chatWin.makeFirstResponder(chatInput);
    }
    function chatSend() {
        if (busy || !chatInput) return;
        const text = String(ObjC.unwrap(chatInput.stringValue) || "").trim();
        if (!text) return;
        if (!token) { setLinked(false); return; }
        chatInput.setStringValue($(""));
        say("🙋 나", text);
        writeText(reqPath, JSON.stringify({ veroChat: 1, t: token, text: text.slice(0, 300) }));
        writeText(outPath, "");
        chatTask = curl(["-sSL", "--max-time", "60", "-H", "Content-Type: text/plain;charset=utf-8", "--data-binary", "@" + reqPath, "-o", outPath, BOT_URL]);   // --data-binary로 보내면 구글의 주소 이동(302) 뒤에는 GET으로 결과를 받는다
        setBusy("chat", "베로가 생각 중이에요… 🐾");
    }
    function startLink() {
        if (busy) return;
        pairCode = ($.NSUUID.UUID.UUIDString.js || ObjC.unwrap($.NSUUID.UUID.UUIDString)).replace(/-/g, "").toLowerCase();
        $.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString($(PAGE_URL + "?me=1&pair=" + pairCode)));
        pairUntil = Date.now() + 180000; nextPairPoll = Date.now() + 2000;
        say("🐈‍⬛ 베로", "브라우저에서 회사 계정 확인이 끝나면 자동으로 연결돼요. 잠시만요… 🐾");
        setBusy("pair", "연결을 기다리는 중…");
    }
    function pollChat(now) {
        if (chatTask) {
            if (chatTask.isRunning) return;
            chatTask = null;
            let data = null;
            try { data = JSON.parse(readText(outPath)); } catch (_) {}
            if (busy === "chat") {
                setBusy("", "");
                if (data && data.error === "link") { deleteKey(); token = ""; say("🐈‍⬛ 베로", "연결이 끊어졌어요. 다시 한 번만 연결해 주세요."); setLinked(false); }
                else if (data && data.ok && data.replies && data.replies.length) data.replies.forEach(r => say("🐈‍⬛ 베로", String(r)));
                else say("🐈‍⬛ 베로", "베로가 잠깐 연결이 안 됐어요. 조금 뒤 다시 말해 주세요. 😿");
            } else if (busy === "pair" && data && data.ok && /^[a-f0-9]{64}$/.test(String(data.t || ""))) {
                token = String(data.t); saveKey(token); pairCode = "";
                setBusy("", ""); setLinked(true);
                say("🐈‍⬛ 베로", "연결됐어요! 이제 하고 싶은 말을 적어 주세요.");
                app.activateIgnoringOtherApps(true); chatWin.makeKeyAndOrderFront(null); chatWin.makeFirstResponder(chatInput);
            }
            return;
        }
        if (busy === "pair") {
            if (now > pairUntil) { setBusy("", ""); setLinked(false); say("🐈‍⬛ 베로", "아직 연결되지 않았어요. 브라우저에서 회사 계정으로 확인했는지 보고 다시 눌러 주세요."); return; }
            if (now >= nextPairPoll) {
                nextPairPoll = now + 2000;
                writeText(outPath, "");
                chatTask = curl(["-sSL", "--max-time", "15", "-o", outPath, BOT_URL + "?veroPair=" + pairCode]);
            }
        }
    }
    flog("체크포인트 A: 클래스 등록 시작 전");
    ObjC.registerSubclass({
        name: "VeroMacActions",
        superclass: "NSObject",
        methods: {
            "tick:": { types: ["void", ["id"]], implementation: tick },
            "feed:": { types: ["void", ["id"]], implementation: () => act("feed") },
            "play:": { types: ["void", ["id"]], implementation: () => act("play") },
            "sleep:": { types: ["void", ["id"]], implementation: () => act("sleep") },
            "todo:": { types: ["void", ["id"]], implementation: () => $.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString($(TODO_URL))) },
            "chat:": { types: ["void", ["id"]], implementation: () => openChat() },
            "chatSend:": { types: ["void", ["id"]], implementation: () => chatSend() },
            "chatLink:": { types: ["void", ["id"]], implementation: () => startLink() },
            "quit:": { types: ["void", ["id"]], implementation: () => { save(); app.terminate(null); } },
            "autostart:": { types: ["void", ["id"]], implementation: () => toggleAuto() },
            "bubble:": { types: ["void", ["id"]], implementation: () => toggleBubble() },
            "showCare:": { types: ["void", ["id"]], implementation: () => toggleCare() }
        }
    });
    ObjC.registerSubclass({
        name: "VeroMacSprite",
        superclass: "NSImageView",
        methods: {
            "acceptsFirstMouse:": { types: ["BOOL", ["id"]], implementation: () => true },
            "mouseDown:": { types: ["void", ["id"]], implementation: () => {
                start = $.NSEvent.mouseLocation;
                moved = false;
            } },
            "mouseDragged:": { types: ["void", ["id"]], implementation: () => {
                if (!start) return;
                const point = $.NSEvent.mouseLocation;
                const dx = point.x - start.x;
                const dy = point.y - start.y;
                if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return;
                moved = true;
                const origin = window.frame.origin;
                window.setFrameOrigin($.NSMakePoint(origin.x + dx, origin.y + dy));
                start = point;
            } },
            "mouseUp:": { types: ["void", ["id"]], implementation: event => {
                start = null;
                if (!moved) toggleCare();
                else {
                    const origin = window.frame.origin;
                    window.setFrameOrigin(clamp(origin, screenArea($.NSEvent.mouseLocation)));
                    nextMove = Date.now() + 7000;
                    moveUntil = 0;
                }
            } },
            "rightMouseUp:": { types: ["void", ["id"]], implementation: () => toggleCare() }
        }
    });
    flog("체크포인트 B: 클래스 등록 끝");
    task = $.VeroMacActions.alloc.init;
    flog("체크포인트 C: task 생성됨");
    const screens = $.NSScreen.screens;
    for (let i = 0; i < Number(screens.count); i++) {
        const f = screens.objectAtIndex(i).frame;
        flog("화면 " + i + ": x=" + f.origin.x + " y=" + f.origin.y + " w=" + f.size.width + " h=" + f.size.height);
    }
    const area = $.NSScreen.mainScreen.visibleFrame;
    flog("mainScreen 작업영역: x=" + area.origin.x + " y=" + area.origin.y + " w=" + area.size.width + " h=" + area.size.height);
    const rect = $.NSMakeRect(area.origin.x + area.size.width - width - 30, area.origin.y + 14, width, height);
    flog("체크포인트 D: 화면 정보 확인됨, 창 만들기 시작");
    window = $.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(
        rect, Number($.NSWindowStyleMaskBorderless) | Number($.NSWindowStyleMaskNonactivatingPanel),
        $.NSBackingStoreBuffered, false
    );
    flog("체크포인트 E: NSPanel 만들어짐");
    window.setOpaque(false);
    window.setBackgroundColor($.NSColor.clearColor);
    window.setHasShadow(false);
    window.setHidesOnDeactivate(false);
    window.setLevel($.NSFloatingWindowLevel);
    window.setCollectionBehavior(Number($.NSWindowCollectionBehaviorCanJoinAllSpaces) |
        Number($.NSWindowCollectionBehaviorFullScreenAuxiliary));
    flog("체크포인트 F: 창 속성 설정됨, 스프라이트 뷰 만들기 시작");
    view = $.VeroMacSprite.alloc.initWithFrame($.NSMakeRect(0, 0, width, height));
    flog("체크포인트 G: 스프라이트 뷰 만들어짐");
    view.setImageScaling($.NSImageScaleProportionallyUpOrDown);
    window.setContentView(view);
    flog("체크포인트 H: 창에 뷰 붙임");
    advance(state, Date.now());
    draw(state.sleeping ? "sleep" : "idle");
    flog("체크포인트 I: 첫 그림 그림");
    statusItem = $.NSStatusBar.systemStatusBar.statusItemWithLength($.NSVariableStatusItemLength);
    flog("체크포인트 J: 메뉴바 아이템 만들어짐");
    statusItem.button.setTitle($("베로"));
    statusItem.button.setTarget(task);
    statusItem.button.setAction("showCare:");
    flog("체크포인트 K: 메뉴바 아이템 설정 끝, 창 띄우기 직전");
    window.orderFrontRegardless;
    flog("창 생성 위치: x=" + rect.origin.x + " y=" + rect.origin.y +
        " / isVisible=" + window.isVisible + " / alpha=" + window.alphaValue +
        " / screen=" + (window.screen ? "있음" : "없음(화면 밖으로 벗어남)"));
    const timer = $.NSTimer.scheduledTimerWithTimeIntervalTargetSelectorUserInfoRepeats(
        0.125, task, "tick:", null, true
    );
    app.run;
    timer.invalidate;
}


// 베로가 켜지다가 예상 못한 오류로 조용히 꺼지면(화면에 아무 표시도 없이), 사람이 바로 알 수 있도록
// 화면에 알림창을 띄우고 같은 폴더에 vero_error.log로도 남긴다. (macOS 버전이 바뀌며 생기는 문제 등 대비용)
function run(argv) {
    try {
        main(argv);
    } catch (e) {
        const msg = (e && (e.message || String(e))) || String(e);
        try {
            ObjC.import("AppKit");
            ObjC.import("Foundation");
            const savePath = argv && argv[1];
            if (savePath) {
                const dir = savePath.replace(/\/[^\/]*$/, "");
                const log = dir + "/vero_error.log";
                const fm = $.NSFileManager.defaultManager;
                let existing = "";
                if (fm.fileExistsAtPath($(log))) {
                    const read = $.NSString.stringWithContentsOfFileEncodingError($(log), $.NSUTF8StringEncoding, null);
                    try { existing = ObjC.unwrap(read) || ""; } catch (_) {}
                }
                const entry = new Date().toString() + "\n" + msg + "\n" + ((e && e.stack) ? e.stack + "\n" : "") + "\n";
                $(existing + entry).writeToFileAtomicallyEncodingError($(log), true, $.NSUTF8StringEncoding, null);
            }
            const a = $.NSAlert.alloc.init;
            a.messageText = "베로를 켜는 중 문제가 생겼어요";
            a.informativeText = msg + "\n\n이 창을 스크린샷으로 남겨서 전달해 주시면 빠르게 고칠게요.";
            a.addButtonWithTitle("확인");
            a.runModal;
        } catch (_) {}
    }
}
