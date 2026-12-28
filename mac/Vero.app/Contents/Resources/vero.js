// TO-DO: 슬랙 베로 앱 홈의 TO-DO와 같은 내 할 일 창을 기본 브라우저로 연다.
// 모두 같은 주소를 열고, 할 일 창이 브라우저에 로그인된 회사 구글 계정(= 슬랙 계정 이메일)으로 누구인지 알아본다.
// 그래서 이 앱에는 개인 정보나 열쇠가 들어 있지 않다. 할 일 창 주소가 바뀌면 아래 값을 바꾼다.
const TODO_URL = "https://script.google.com/macros/s/AKfycbxdedl_qtP6AQD8_qCttzhU776F-JFWJZfuKfr8QNTGszai1I_SPVnFceReQwV4j4qWtw/exec?me=1&pop=1";
// 베로에게 말하기: 베로 봇 웹앱 주소(대화·연결)와 할 일 창 주소(처음 한 번 회사 구글 계정 연결)
const BOT_URL = "https://script.google.com/macros/s/AKfycbzTAXtrVX6DOxbfx6oDfblYVtyL8BPrq1sACjCVw74UDNL-KYnlc11pXfqRY4eWQGJx/exec";
const PAGE_URL = TODO_URL.split("?")[0];
// v21: 블록(함수)으로 등록한 타이머/이벤트 콜백이 약 20여 초 뒤 세그폴트(종료코드 139)로
// 죽는 현상이 확인됐다. JXA에서 블록으로 넘긴 JS 함수를 자바스크립트 엔진이 "아무도 안 쓴다"고
// 보고 정리(가비지 컬렉션)해버려서, 네이티브 쪽이 이미 사라진 함수를 부르다가 죽는 것으로 보인다.
// 그래서 콜백 함수와 타이머·모니터 객체를 전부 이 배열에 붙잡아 둬서 절대 정리되지 않게 한다.
const KEEP_ALIVE = [];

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
    let dragStart = null;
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
    let window, view;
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
        if (!bubbleOn || careOpen || dragStart || (now < nextBubble && !eveningDue(d))) return;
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
        if (careOpen || dragStart) { draw("idle"); return; }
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

    // v20: 이 회사 맥에서 "ObjC.registerSubclass"(새 클래스를 그 자리에서 만드는 동작)가
    // 20초가 지나도 끝나지 않는 현상이 확인됐다 (체크포인트 A에서 멈추고 B가 영영 안 찍힘).
    // 보안 소프트웨어가 이런 동적 클래스 생성을 "수상한 동작"으로 보고 막는 것으로 보인다.
    // 그래서 이번 버전은 ObjC.registerSubclass를 아예 쓰지 않는다 — 버튼 대신 평범한
    // 네모 모양(배경 있는 뷰 + 글자)을 만들고, 클릭은 NSEvent의 "로컬 모니터"(새 클래스가
    // 필요 없는, 콜백 함수 하나만 등록하는 방식)로 직접 잡는다. 반복 동작(tick)도 새 클래스가
    //필요 없는 "블록 기반 타이머"로 바꿨다.
    let careWin = null, careOpen = false, careHunger = null, careHungerBar = null,
        careHappy = null, careHappyBar = null, careSleepLabel = null, careBubbleLabel = null, careAutoLabel = null;
    let careButtons = [];   // [{ frame, onClick }]
    let chatButtons = [];

    function rectButtonView(content, title, y, w, onClick, list) {
        const v = $.NSView.alloc.initWithFrame($.NSMakeRect(14, y, w, 26));
        v.setWantsLayer(true);
        v.layer.setBackgroundColor($.NSColor.controlColor.CGColor);
        v.layer.setCornerRadius(6);
        const l = $.NSTextField.labelWithString($(title));
        l.setAlignment($.NSTextAlignmentCenter);
        l.setFrame($.NSMakeRect(0, 5, w, 16));
        v.addSubview(l);
        content.addSubview(v);
        list.push({ view: v, label: l, frame: $.NSMakeRect(14, y, w, 26), onClick: onClick });
        return list[list.length - 1];
    }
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
        careButtons = [];
        rectButtonView(content, "게임 종료", y, w, () => { save(); app.terminate(null); }, careButtons); y += 32;
        const autoBtn = rectButtonView(content, "", y, w, () => { toggleAuto(); refreshCare(); }, careButtons); careAutoLabel = autoBtn.label; y += 24;
        const bubbleBtn = rectButtonView(content, "", y, w, () => { toggleBubble(); refreshCare(); }, careButtons); careBubbleLabel = bubbleBtn.label; y += 30;
        rectButtonView(content, "베로에게 말하기", y, w, () => openChat(), careButtons); y += 32;
        rectButtonView(content, "TO-DO", y, w, () => $.NSWorkspace.sharedWorkspace.openURL($.NSURL.URLWithString($(TODO_URL))), careButtons); y += 36;
        const sleepBtn = rectButtonView(content, "", y, w, () => { act("sleep"); refreshCare(); }, careButtons); careSleepLabel = sleepBtn.label; y += 32;
        rectButtonView(content, "놀아주기", y, w, () => { act("play"); refreshCare(); }, careButtons); y += 32;
        rectButtonView(content, "츄르 주기", y, w, () => { act("feed"); refreshCare(); }, careButtons); y += 36;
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
        if (careSleepLabel) careSleepLabel.setStringValue($(state.sleeping ? "깨우기" : "재우기"));
        if (careBubbleLabel) careBubbleLabel.setStringValue($(bubbleOn ? "☑ 말풍선 보기" : "☐ 말풍선 보기"));
        if (careAutoLabel) careAutoLabel.setStringValue($(autoOn() ? "☑ 컴퓨터 켤 때 자동 실행" : "☐ 컴퓨터 켤 때 자동 실행"));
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
       보내기는 버튼으로만 한다 (Enter 전송은 뺐다 — 새 클래스 없이 키 입력을 안정적으로 구분하기 어려워서). */
    const dataDir = savePath.replace(/\/[^\/]*$/, "");
    const keyPath = dataDir + "/chat.key", reqPath = dataDir + "/chat-req.json", outPath = dataDir + "/chat-out.json";
    let chatWin = null, chatLog = null, chatInput = null, chatLinkView = null, chatLinkLabel = null;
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
    function say2(who, text) {
        if (!chatLog) return;
        const line = (ObjC.unwrap(chatLog.string) ? "\n\n" : "") + who + "\n" + text;
        chatLog.textStorage.appendAttributedString($.NSAttributedString.alloc.initWithString($(line)));
        chatLog.setFont($.NSFont.systemFontOfSize(13));
        chatLog.setTextColor($.NSColor.labelColor);
        chatLog.scrollRangeToVisible($.NSMakeRange(ObjC.unwrap(chatLog.string).length, 0));
    }
    function setLinked(linked) {
        chatInput.setHidden(!linked); sendBtnView.view.setHidden(!linked); chatLinkView.setHidden(linked);
        if (linked) chatWin.makeFirstResponder(chatInput);
    }
    function setBusy(kind, title) {
        busy = kind;
        chatWin.setTitle($(title || "베로에게 말하기"));
        chatInput.setEnabled(!kind);
    }
    let sendBtnView = null;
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
            chatInput.setPlaceholderString($("하고 싶은 말을 적고 [보내기]"));
            content.addSubview(chatInput);
            chatButtons = [];
            sendBtnView = rectButtonView(content, "보내기", 10, 68, () => chatSend(), chatButtons);
            sendBtnView.view.setFrame($.NSMakeRect(cw - 78, 10, 68, 32));
            sendBtnView.label.setFrame($.NSMakeRect(0, 8, 68, 16));
            sendBtnView.frame = $.NSMakeRect(cw - 78, 10, 68, 32);
            const linkBtn = rectButtonView(content, "회사 계정으로 연결하기", 10, cw - 20, () => startLink(), chatButtons);
            linkBtn.view.setFrame($.NSMakeRect(10, 10, cw - 20, 32));
            linkBtn.label.setFrame($.NSMakeRect(0, 8, cw - 20, 16));
            linkBtn.frame = $.NSMakeRect(10, 10, cw - 20, 32);
            chatLinkView = linkBtn.view;
            token = loadKey();
            if (token) say2("🐈‍⬛ 베로", "무슨 일이에요? 베로에게 편하게 말해 주세요!\n예) 점심 뭐 먹지? · 내일 3시 회의 잡아줘");
            else say2("🐈‍⬛ 베로", "처음 한 번만 회사 구글 계정으로 연결할게요.\n아래 버튼을 누르면 브라우저가 열려요.");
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
        say2("🙋 나", text);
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
        say2("🐈‍⬛ 베로", "브라우저에서 회사 계정 확인이 끝나면 자동으로 연결돼요. 잠시만요… 🐾");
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
                if (data && data.error === "link") { deleteKey(); token = ""; say2("🐈‍⬛ 베로", "연결이 끊어졌어요. 다시 한 번만 연결해 주세요."); setLinked(false); }
                else if (data && data.ok && data.replies && data.replies.length) data.replies.forEach(r => say2("🐈‍⬛ 베로", String(r)));
                else say2("🐈‍⬛ 베로", "베로가 잠깐 연결이 안 됐어요. 조금 뒤 다시 말해 주세요. 😿");
            } else if (busy === "pair" && data && data.ok && /^[a-f0-9]{64}$/.test(String(data.t || ""))) {
                token = String(data.t); saveKey(token); pairCode = "";
                setBusy("", ""); setLinked(true);
                say2("🐈‍⬛ 베로", "연결됐어요! 이제 하고 싶은 말을 적어 주세요.");
                app.activateIgnoringOtherApps(true); chatWin.makeKeyAndOrderFront(null); chatWin.makeFirstResponder(chatInput);
            }
            return;
        }
        if (busy === "pair") {
            if (now > pairUntil) { setBusy("", ""); setLinked(false); say2("🐈‍⬛ 베로", "아직 연결되지 않았어요. 브라우저에서 회사 계정으로 확인했는지 보고 다시 눌러 주세요."); return; }
            if (now >= nextPairPoll) {
                nextPairPoll = now + 2000;
                writeText(outPath, "");
                chatTask = curl(["-sSL", "--max-time", "15", "-o", outPath, BOT_URL + "?veroPair=" + pairCode]);
            }
        }
    }

    const screens = $.NSScreen.screens;
    for (let i = 0; i < Number(screens.count); i++) {
        const f = screens.objectAtIndex(i).frame;
        flog("화면 " + i + ": x=" + f.origin.x + " y=" + f.origin.y + " w=" + f.size.width + " h=" + f.size.height);
    }
    const area = $.NSScreen.mainScreen.visibleFrame;
    flog("mainScreen 작업영역: x=" + area.origin.x + " y=" + area.origin.y + " w=" + area.size.width + " h=" + area.size.height);
    const rect = $.NSMakeRect(area.origin.x + area.size.width - width - 30, area.origin.y + 14, width, height);
    flog("체크포인트 D: 화면 정보 확인됨, 창 만들기 시작 (새 클래스 등록 없이)");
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
    flog("체크포인트 F: 창 속성 설정됨, 뷰 만들기 시작");
    view = $.NSImageView.alloc.initWithFrame($.NSMakeRect(0, 0, width, height));   // 보통 클래스 그대로 사용 (서브클래스 없음)
    flog("체크포인트 G: 이미지 뷰 만들어짐");
    view.setImageScaling($.NSImageScaleProportionallyUpOrDown);
    window.setContentView(view);
    flog("체크포인트 H: 창에 뷰 붙임");
    advance(state, Date.now());
    draw(state.sleeping ? "sleep" : "idle");
    flog("체크포인트 I: 첫 그림 그림, 창 띄우기 직전");
    window.orderFrontRegardless;
    flog("창 생성 위치: x=" + rect.origin.x + " y=" + rect.origin.y +
        " / isVisible=" + window.isVisible + " / alpha=" + window.alphaValue +
        " / screen=" + (window.screen ? "있음" : "없음(화면 밖으로 벗어남)"));
    try { writeText(baseDir + "/shown.flag", String(Date.now())); } catch (_) {}

    // 마우스/클릭 처리: 새 클래스를 만들지 않고, 이벤트를 직접 가로채는 "로컬 모니터"(콜백 함수 하나)로 처리한다.
    function hitTest(buttons, pointInWindow, contentView) {
        const p = contentView.convertPointFromView(pointInWindow, null);
        for (let i = 0; i < buttons.length; i++) {
            const f = buttons[i].frame;
            if (p.x >= f.origin.x && p.x <= f.origin.x + f.size.width &&
                p.y >= f.origin.y && p.y <= f.origin.y + f.size.height) return buttons[i];
        }
        return null;
    }
    const LEFT_DOWN = 1, LEFT_UP = 2, LEFT_DRAG = 6, RIGHT_UP = 4;
    const mask = Number($.NSEventMaskLeftMouseDown) | Number($.NSEventMaskLeftMouseDragged) |
        Number($.NSEventMaskLeftMouseUp) | Number($.NSEventMaskRightMouseUp);
    function onMouseEvent(event) {
        try {
            const w = event.window;
            if (!w) return event;
            const type = Number(event.type);
            if (w.isEqual(window)) {
                if (type === LEFT_DOWN) { dragStart = $.NSEvent.mouseLocation; moved = false; }
                else if (type === LEFT_DRAG && dragStart) {
                    const point = $.NSEvent.mouseLocation;
                    const dx = point.x - dragStart.x, dy = point.y - dragStart.y;
                    if (!moved && Math.abs(dx) + Math.abs(dy) < 5) return event;
                    moved = true;
                    const origin = window.frame.origin;
                    window.setFrameOrigin($.NSMakePoint(origin.x + dx, origin.y + dy));
                    dragStart = point;
                } else if (type === LEFT_UP) {
                    const wasMoved = moved;
                    dragStart = null; moved = false;
                    if (!wasMoved) toggleCare();
                    else {
                        const origin = window.frame.origin;
                        window.setFrameOrigin(clamp(origin, screenArea($.NSEvent.mouseLocation)));
                        nextMove = Date.now() + 7000; moveUntil = 0;
                    }
                } else if (type === RIGHT_UP) toggleCare();
            } else if (careOpen && careWin && w.isEqual(careWin) && type === LEFT_UP) {
                const b = hitTest(careButtons, event.locationInWindow, careWin.contentView);
                if (b) b.onClick();
            } else if (chatWin && w.isEqual(chatWin) && type === LEFT_UP) {
                const b = hitTest(chatButtons, event.locationInWindow, chatWin.contentView);
                if (b) b.onClick();
            }
        } catch (_) {}
        return event;
    }
    KEEP_ALIVE.push(onMouseEvent);
    const monitor = $.NSEvent.addLocalMonitorForEventsMatchingMaskHandler(mask, onMouseEvent);
    KEEP_ALIVE.push(monitor);
    flog("체크포인트 J: 이벤트 모니터 등록됨 (새 클래스 없음)");

    // 반복 동작(tick)도 블록 기반 타이머로: 새 클래스가 필요 없다.
    function onTick(t) { try { tick(); } catch (_) {} }
    KEEP_ALIVE.push(onTick);
    const timer = $.NSTimer.scheduledTimerWithTimeIntervalRepeatsBlock(0.125, true, onTick);
    KEEP_ALIVE.push(timer);
    // 창·뷰 등 핵심 객체도 함께 붙잡아 둔다 (혹시 모를 조기 정리 방지)
    KEEP_ALIVE.push(window, view, app, state, art);
    flog("체크포인트 K: 타이머 등록됨 (콜백 "+ KEEP_ALIVE.length +"개 붙잡아 둠), 실행 루프 진입");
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
