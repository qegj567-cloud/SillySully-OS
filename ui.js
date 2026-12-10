import { secondaryWaitSeconds, maxWaitSeconds, requestSignal, phoneFailure } from './manual.js';
import { phoneApiEditor } from './phone-api.js';
import { storyClock } from './story-display.js';
import { labels, key, sendEntry, clearEntries, markRead } from './records.js';
import { enabled, local, channels, phoneState, phoneContext, setCorrection, setGroup, removeGroup, setFollowing, mergeIdentities, setRemark } from './directory.js';
import { preferences, profiles, connection, listModels, complete } from './connection.js';

import { el, button, icon, iconButton, field, sendOnEnter } from './elements.js';
import { renderMinds, renderStreams } from './side-apps.js';
import { attachmentPicker, messageContent } from './chat-media.js';
import { decorateAvatars, profilePage } from './profile.js';
import { renderDiary } from './diary.js';
import { renderTimeApp, renderMapApp, renderTodos } from './world.js';
import { planPrompt } from './planner.js';
import { applyWallpaper, wallpaperSettings } from './wallpaper.js';
import {
    THEMES, WHISPERS, hashStr, charmSvg,
    renderAvatar, starGlyphSvg, postMoodStamp,
} from './art.js';

function floorSpanLabel(items) {
    const floors = items.map(r => r.floor).filter(f => Number.isInteger(f));
    if (!floors.length) return '早期记录';
    const min = Math.min(...floors);
    const max = Math.max(...floors);
    return min === max ? '#' + min + ' 楼' : '#' + min + ' ~ #' + max + ' 楼';
}

function snapFloorCutoff(rows, rawIndex) {
    if (rawIndex <= 0) return 0;
    if (rawIndex >= rows.length) return rows.length;
    const boundaryFloor = rows[rawIndex].floor;
    let idx = rawIndex;
    while (idx > 0 && rows[idx - 1].floor === boundaryFloor && rawIndex - idx < 8) idx--;
    return idx;
}

export function openPhone(context, hooks) {
    const dialog = el('dialog', 'pp-dialog');
    dialog.setAttribute('aria-label', 'SillySully OS');

    const getThemeId = () => {
        const saved = preferences(context()).theme;
        return THEMES.some(t => t.id === saved) ? saved : 'lilac';
    };
    const applyTheme = id => {
        const prefs = preferences(context());
        prefs.theme = id;
        dialog.dataset.theme = id;
        context().saveSettingsDebounced();
    };
    dialog.dataset.theme = getThemeId();

    const screen = el('div', 'pp-screen');
    const bar = el('div', 'pp-status');
    const statusLeft = el('div', 'pp-status-left');
    const clock = el('time');
    const homePower = el('span', 'pp-desk-power');
    statusLeft.append(clock, starGlyphSvg(), homePower);
    const tokens = el('span', 'pp-tokens');
    tokens.title = '下一轮可见手机记录及其说明的 token 数';
    bar.append(statusLeft, el('span', 'pp-notch'), tokens);

    const head = el('header', 'pp-head');
    const titleWrap = el('div', 'pp-head-title');
    const title = el('h2');
    const subtitle = el('small', 'pp-head-sub');
    titleWrap.append(title, subtitle);

    const back = iconButton('chevron-left', '返回', () => {
        if (profileName) profileName = '';
        else if (editingRemark) editingRemark = '';
        else if (settings) settings = false;
        else if (merging) merging = null;
        else if (editingContact) editingContact = '';
        else if (composing) composing = false;
        else if (thread) thread = '';
        else if (tab === 'live' && room) room = '';
        else if (tab === 'post' && commentId) commentId = '';
        else if (tab === 'post' && topic) forum = topic = '';
        else tab = 'home';
        render();
    }, 'pp-back-btn');

    const cycleTheme = () => {
        const idx = THEMES.findIndex(t => t.id === getThemeId());
        const next = THEMES[(idx + 1) % THEMES.length];
        applyTheme(next.id);
        render();
    };
    const themePill = button('', cycleTheme, 'pp-theme-pill');
    themePill.title = '切换手机主题外观';
    const retryBtn = iconButton('refresh', '重新生成本楼手机内容', () => hooks.regenerate?.());
    const stopBtn = button('取消生成', () => hooks.cancelPhoneJob?.(), 'pp-chip-btn');
    const gear = iconButton('sliders', '生成设置', () => { settings = !settings; render(); });
    const closeBtn = iconButton('xmark', '关闭手机', close);
    head.append(back, titleWrap, themePill, retryBtn, stopBtn, gear, closeBtn);

    const notice = el('div', 'pp-notice');
    const noticeText = el('span');
    noticeText.setAttribute('role', 'status');
    const dismiss = iconButton('xmark', '关闭这条更新提示', () => hooks.dismissNotice(noticeText.textContent));
    notice.append(noticeText, dismiss);
    function syncNotice() {
        const value = hooks.activity();
        if (noticeText.textContent !== value) noticeText.textContent = value;
        notice.hidden = !value;
        dismiss.hidden = !!hooks.busy?.();
    }
    const body = el('div', 'pp-body');
    const compose = el('div', 'pp-compose');
    const nav = el('nav', 'pp-nav');
    nav.setAttribute('aria-label', '手机应用');
    const tabs = {};
    const symbols = {
        home: 'house',
        dm: 'comment',
        group: 'user-group',
        post: 'feather-pointed',
        mind: 'heart-pulse',
        live: 'tower-broadcast',
        contacts: 'address-book',
        chrono: 'clock',
        map: 'compass',
    };
    function go(kind) { profileName = ''; foldState.delete('mind:author'); foldState.delete('diaryProfile'); tab = kind; foldState.delete('mind:editor'); thread = editingContact = editingRemark = ''; merging = null; settings = composing = false; render(); }
    for (const [kind, label] of Object.entries({ home: '主屏', ...labels, mind: '心声' })) {
        const b = button('', () => go(kind));
        b.append(icon(symbols[kind]), el('span', '', label));
        tabs[kind] = b;
        nav.append(b);
    }
    screen.append(bar, head, notice, body, compose, nav, el('div', 'pp-home'));
    dialog.append(screen);

    let tab = 'home', thread = '', editingContact = '', settings = preferences(context()).setupPending === true || (!preferences(context()).epoch && !enabled(context()) && !preferences(context()).setupDone), composing = false;
    let lane = 'all', forum = '', topic = '', commentId = '', room = '';
    let lastLedger, tokenVersion = 0, apiRequest, confirming = false;
    let merging = null, primary = '', editingRemark = '', selectedPlace = '';
    let firstSetup = settings;
    if (firstSetup && !preferences(context()).setupPending) { preferences(context()).setupPending = true; context().saveSettingsDebounced(); }
    let profileName = '';
    const openProfile = event => {
        const avatar = event.target.closest?.('[data-avatar-name]');
        if (!avatar || merging || !context().chatId || avatar.dataset.avatarName === context().name1) return;
        if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
        event.preventDefault(); event.stopPropagation();
        profileName = currentState().rename(avatar.dataset.avatarName); render();
    };
    dialog.addEventListener('click', openProfile, true);
    dialog.addEventListener('keydown', openProfile, true);
    let whisperRoll = 0;
    const drafts = new Map();
    const foldState = new Map();

    const draftKey = () => JSON.stringify(tab === 'post' ? [tab, forum, topic, commentId] : [tab, thread]);
    const currentState = () => phoneState(context());
    function messageTime(row, cls) {
        return el('small', cls, row.storyTime || '剧情时间未知');
    }
    const save = () => context().saveChat().catch(() => toastr.error('手机记录保存失败，请检查酒馆连接。'));
    const persistRead = hooks.readChanged ?? save;
    const activeChat = context().chatMetadata;
    const observedRows = new Map();
    const readObserver = new IntersectionObserver(entries => {
        if (!dialog.open || document.hidden || context().chatMetadata !== activeChat) return;
        const viewed = [];
        for (const entry of entries) {
            const row = observedRows.get(entry.target);
            if (!row || !entry.isIntersecting || !body.contains(entry.target)) continue;
            viewed.push(row);
            readObserver.unobserve(entry.target);
            observedRows.delete(entry.target);
        }
        if (markRead(viewed)) { persistRead(); syncBadges(currentState()); }
    }, { root: body });
    function watchRead(node, row) {
        if (!row?.unread || row.mine) return;
        observedRows.set(node, row);
        readObserver.observe(node);
    }
    function resetObserved() { readObserver.disconnect(); observedRows.clear(); }
    function syncBadges(state) {
        const unread = new Set();
        for (const row of [...state.rows, ...state.activity, ...state.todos]) if (row.unread && !row.mine && !(row.kind === 'todo' && (row.done || row.dormant || row.decision === '放弃'))) unread.add(row.kind);
        for (const control of [...Object.values(tabs), ...body.querySelectorAll('.pp-desk-app')]) {
            const kind = control.dataset.app;
            const has = unread.has(kind);
            control.classList.toggle('has-unread', has);
            control.setAttribute('aria-label', control.textContent.trim() + (has ? '，有未读消息' : ''));
        }
    }
    for (const [kind, control] of Object.entries(tabs)) control.dataset.app = kind;
    function resumeRead() {
        if (!document.hidden) for (const node of observedRows.keys()) { readObserver.unobserve(node); readObserver.observe(node); }
    }
    document.addEventListener('visibilitychange', resumeRead);
    function close() {
        if (dialog.open) dialog.close();
        dispose();
    }

    function measure(state) {
        const value = enabled(context()) ? [phoneContext(state), planPrompt(state)].filter(Boolean).join('\n\n') : '';
        if (value === lastLedger) return;
        lastLedger = value;
        const version = ++tokenVersion;
        tokens.textContent = value ? '… tok' : '0 tok';
        if (value) context().getTokenCountAsync(value).then(n => {
            if (version === tokenVersion) tokens.textContent = n.toLocaleString() + ' tok';
        }).catch(() => { if (version === tokenVersion) tokens.textContent = '统计失败'; });
    }

    function empty(text, name = symbols[tab] || 'sparkle') {
        const box = el('div', 'pp-empty');
        box.append(icon(name), el('p', '', text));
        body.append(box);
    }

    function makeFoldBar(label, spanText, expanded, action) {
        const barBtn = button('', action, 'pp-fold-bar' + (expanded ? ' is-collapse' : ''));
        barBtn.append(
            icon('layers'),
            el('span', 'pp-fold-text', label),
            spanText ? el('small', 'pp-fold-span', spanText) : '',
            icon(expanded ? 'chevron-up' : 'chevron-down'),
        );
        return barBtn;
    }

    function toggle(label, checked, change, description) {
        const wrap = el('label', 'pp-toggle');
        const copy = el('span', 'pp-toggle-copy');
        copy.append(el('strong', '', label));
        if (description) copy.append(el('small', '', description));
        const input = el('input');
        input.type = 'checkbox';
        input.setAttribute('role', 'switch');
        input.setAttribute('aria-label', label);
        input.checked = checked;
        input.onchange = () => change(input.checked);
        wrap.append(copy, input);
        return wrap;
    }

    function master(state) {
        const ctx = context();
        const isOn = enabled(ctx);
        const description = !isOn ? '已休眠 · 仍可翻阅全部历史记录' : !state.initialized ? '已唤醒 · 下一轮建立出场角色档案' : '联机中 · 随每一楼剧情同步演进';
        const card = toggle('SillySully OS 总开关', isOn, value => {
            const prefs = preferences(ctx);
            prefs.enabled = value;
            if (value) prefs.epoch = ctx.uuidv4();
            else hooks.cancelWork();
            ctx.saveSettingsDebounced();
            render();
        }, description);
        card.classList.add('pp-master-toggle');
        return card;
    }

    function homePage(state) {
        const ctx = context();
        const dial = storyClock(state.scene.storyTime);
        const isOn = enabled(ctx);
        homePower.textContent = isOn ? '联机中' : '已休眠';
        homePower.classList.toggle('is-on', isOn);

        // Seamless upper art canopy melting into stationery ground + collector's hairline margin
        const canopy = el('div', 'pp-desk-canopy');
        canopy.setAttribute('aria-hidden', 'true');
        const marginFrame = el('div', 'pp-desk-frame');
        marginFrame.setAttribute('aria-hidden', 'true');

        // Clean Horizon Axis: Sculpted Clock + Date/Story + Current Story Time & Location Capsule
        const hero = el('div', 'pp-desk-hero');
        hero.tabIndex = -1;
        hero.setAttribute('autofocus', '');

        const metaRow = el('div', 'pp-desk-meta');
        const dateNode = el('time', 'pp-desk-date', dial.detail);
        metaRow.append(el('span', 'pp-desk-rule'), dateNode);
        const story = ctx.groups?.find(g => g.id === ctx.groupId)?.name || ctx.name2;
        if (story) {
            const storySpan = el('span', 'pp-desk-story');
            storySpan.title = story;
            storySpan.append(starGlyphSvg(), el('span', '', story));
            metaRow.append(storySpan);
        }
        metaRow.append(el('span', 'pp-desk-rule'));

        const scene = state?.scene ?? {};
        const spacetimeWrap = el('div', 'pp-desk-spacetime-wrap');
        const spacetimeBar = el('div', 'pp-desk-spacetime');
        const timeBtn = button('', () => go('chrono'), 'pp-desk-st-btn');
        timeBtn.title = '查看剧情时间与快进预约';
        timeBtn.append(icon('clock'), el('span', '', scene.storyTime || '时间待同步'));

        const locBtn = button('', () => go('map'), 'pp-desk-st-btn');
        locBtn.title = '查看当前地点与场域地图';
        locBtn.append(icon('map-pin'), el('span', '', scene.location || '地点待测绘'));

        spacetimeBar.append(timeBtn, el('span', 'pp-desk-st-sep'), locBtn);
        spacetimeWrap.append(spacetimeBar);

        if (scene.nextTime) {
            const skipSub = button('', () => go('chrono'), 'pp-desk-st-sub is-armed');
            skipSub.title = '已预约下一次回复时间快进，轻触修改或清空';
            skipSub.append(icon('forward'), el('span', '', '下轮快进至：' + scene.nextTime));
            spacetimeWrap.append(skipSub);
        } else if (scene.note) {
            spacetimeWrap.append(el('small', 'pp-desk-st-note', scene.note));
        }

        hero.append(
            el('time', 'pp-clock-face', dial.face),
            metaRow,
            spacetimeWrap,
        );

        // World apps above the social dock.
        const consoleWrap = el('div', 'pp-desk-console');
        const ledger = el('div', 'pp-desk-ledger');
        const dock = el('nav', 'pp-desk-dock');
        dock.setAttribute('aria-label', '常用应用');

        for (const [kind, label, glyph] of [
            ['map', '地图', symbols.map],
            ['todo', '待办', 'checklist'],
            ['chrono', '时间', symbols.chrono],
            ['mind', '心声', symbols.mind],
            ['diary', '日记', 'book'],
            ['live', '直播', symbols.live],
        ]) {
            const app = button('', () => go(kind), 'pp-desk-app pp-ledger-cell');
            app.dataset.app = kind;
            const tile = el('span', 'pp-desk-tile');
            tile.append(icon(glyph));
            app.append(tile, el('span', 'pp-desk-label', label));
            ledger.append(app);
        }

        for (const [kind, label, glyph] of [
            ['dm', labels.dm, symbols.dm],
            ['group', labels.group, symbols.group],
            ['post', labels.post, symbols.post],
            ['contacts', '档案', symbols.contacts],
        ]) {
            const app = button('', () => go(kind), 'pp-desk-app pp-dock-cell');
            app.dataset.app = kind;
            const tile = el('span', 'pp-desk-tile');
            tile.append(icon(glyph));
            app.append(tile, el('span', 'pp-desk-label', label));
            dock.append(app);
        }

        consoleWrap.append(ledger, dock);
        body.append(canopy, marginFrame, hero, consoleWrap);
    }

    function whisperPage() {
        const ctx = context();
        const daySeed = currentState().scene.storyTime || '';
        const wIdx = (hashStr((ctx.chatId || 'pocket') + ':' + daySeed) + whisperRoll) % WHISPERS.length;
        const whisper = WHISPERS[wIdx];
        const whisperBtn = button('', () => { whisperRoll++; render(); }, 'pp-whisper-card');
        whisperBtn.title = '轻触抽取新的今日签语';
        const charmBox = el('span', 'pp-whisper-charm');
        charmBox.append(charmSvg(whisper.charm));
        const whisperCopy = el('span', 'pp-whisper-copy');
        whisperCopy.append(el('strong', '', whisper.cn), el('small', '', whisper.sub + ' ✦'));
        const rollHint = el('span', 'pp-whisper-roll');
        rollHint.append(icon('refresh'));
        whisperBtn.append(charmBox, whisperCopy, rollHint);

        body.append(whisperBtn);
    }

    function startRemark(name) {
        editingRemark = name;
        render();
        body.querySelector('.pp-remark-form input')?.focus();
    }
    function remarkEditor(state) {
        const form = el('form', 'pp-editor pp-card-panel pp-remark-form');
        const input = el('input');
        input.maxLength = 64;
        input.value = state.remark(editingRemark);
        input.placeholder = '给对方起个专属称呼';
        const actions = el('div', 'pp-actions');
        const submit = el('button', 'pp-send', '保存备注'); submit.type = 'submit';
        actions.append(submit, button('取消', () => { editingRemark = ''; render(); }, 'pp-chip-btn'));
        form.append(field('备注名', input), el('small', 'pp-source', '原名：' + editingRemark + ' · 留空可恢复原名'), actions);
        form.onsubmit = event => {
            event.preventDefault(); setRemark(context(), editingRemark, input.value);
            save(); editingRemark = ''; render();
        };
        body.append(form);
    }
    function contactsPage(state) {
        const c = state.contacts.find(person => person.original === editingContact);
        if (c) {
            const form = el('form', 'pp-editor pp-card-panel');
            const name = el('input'), source = el('textarea'), setting = el('textarea'), aliases = el('input'), accounts = el('textarea');
            name.value = c.name; name.required = true;
            source.value = c.source; source.rows = 2; source.placeholder = '书名 › 条目名';
            setting.value = c.setting; setting.rows = 5;
            const saveButton = el('button', 'pp-send', '保存角色校正');
            saveButton.type = 'submit';
            aliases.value = (c.aliases ?? []).join('、'); aliases.placeholder = '同一个人的昵称、旧称';
            accounts.rows = 2; accounts.value = (c.accounts ?? []).map(a => a.name + '｜' + a.type).join('\n');
            accounts.placeholder = '如有独立马甲，每行填写：账号名｜小号';
            form.append(
                field('角色标准姓名', name),
                field('同一人的别名', aliases),
                field('独立账号及马甲身份', accounts),
                field('世界书来源', source),
                bookPicker(source, setting),
                field('角色设定摘要', setting),
                saveButton,
            );
            form.onsubmit = e => {
                e.preventDefault();
                if (!name.value.trim()) return name.focus();
                if (!currentState().contacts.some(p => p.original === c.original)) { editingContact = ''; render(); return; }
                const separate = accounts.value.split('\n').map(s => s.trim()).filter(Boolean).map(s => s.split(/[｜|]/).map(x => x.trim()));
                if (separate.some(a => a.length !== 2 || !a[0] || !a[1])) { accounts.setCustomValidity('请按“账号名｜身份”逐行填写'); accounts.reportValidity(); return; }
                setCorrection(context(), {
                    original: c.original,
                    name: name.value.trim(),
                    aliases: aliases.value.split(/[,，、]/).map(s => s.trim()).filter(Boolean),
                    accounts: separate.map(([accName, type]) => ({ name: accName, type })),
                    source: source.value.trim(),
                    setting: setting.value.trim(),
                });
                save(); editingContact = ''; render();
            };
            accounts.oninput = () => accounts.setCustomValidity('');
            body.append(form);
            return;
        }
        editingContact = '';
        if (!state.contacts.length) {
            empty(state.initialized ? '本轮暂未识别到出场角色。' : '开启手机总开关后，下一轮会根据剧情与世界书自动建立角色手账档案。', 'address-book');
            return;
        }
        for (const person of state.contacts) {
            const item = el('article', 'pp-contact-card');
            const top = el('div', 'pp-contact-top');
            const nameBox = el('div', 'pp-contact-title');
            nameBox.append(
                el('strong', '', state.displayName(person.name)),
                el('small', '', '#' + person.floor + ' 楼建档 · ' + (person.edited ? '已手动校正' : '自动识别')),
            );
            const edit = button('', () => { editingContact = person.original; render(); }, 'pp-chip-btn');
            edit.append(icon('pen'), el('span', '', '校正'));
            if (state.remark(person.name)) nameBox.append(el('small', '', '原名：' + person.name));
            top.append(renderAvatar(person.name, 'pp-avatar'), nameBox, button('备注', () => startRemark(person.name), 'pp-chip-btn'), edit);
            item.append(top);

            if (person.aliases?.length || person.accounts?.length) {
                const tags = el('div', 'pp-tag-row');
                for (const al of person.aliases ?? []) tags.append(el('span', 'pp-meta-chip', '别名 · ' + al));
                for (const acc of person.accounts ?? []) tags.append(el('span', 'pp-meta-chip is-alt', acc.name + ' · ' + acc.type));
                item.append(tags);
            }
            item.append(
                el('p', 'pp-contact-desc', person.setting || '暂无匹配到的详细设定摘要'),
                el('div', 'pp-source', person.source || '未关联世界书条目'),
            );
            body.append(item);
        }
    }

    function bookPicker(source, setting) {
        const panel = el('details', 'pp-book-picker');
        const sum = el('summary', '');
        sum.append(icon('book'), el('span', '', '查阅世界书并套用条目'));
        panel.append(sum);
        panel.ontoggle = async () => {
            if (!panel.open || panel.children.length > 1) return;
            const book = el('select'), entry = el('select'), preview = el('p', 'pp-source');
            book.add(new Option('选择世界书…', ''));
            entry.disabled = true;
            const use = button('采用此条目', () => {
                const item = items.get(entry.value);
                if (!item) return;
                source.value = book.value + ' › ' + entry.selectedOptions[0].text + ' (#' + item.uid + ')';
                setting.value = item.content ?? '';
                panel.open = false;
            }, 'pp-chip-btn');
            use.disabled = true;
            panel.append(field('世界书', book), field('条目', entry), preview, use);
            const items = new Map();
            try {
                const { world_names } = await import('/scripts/world-info.js');
                for (const name of world_names ?? []) book.add(new Option(name, name));
            } catch { preview.textContent = '无法加载世界书列表，仍可手动填写来源。'; }
            book.onchange = async () => {
                const selected = book.value;
                items.clear(); entry.replaceChildren(new Option('选择条目…', ''));
                use.disabled = entry.disabled = true;
                preview.textContent = '';
                if (!selected) return;
                try {
                    const data = await context().loadWorldInfo(selected);
                    if (book.value !== selected || !panel.isConnected) return;
                    for (const item of Object.values(data?.entries ?? {})) {
                        items.set(String(item.uid), item);
                        entry.add(new Option(item.comment || item.key?.join('、') || '未命名条目', String(item.uid)));
                    }
                    entry.disabled = !items.size;
                    if (!items.size) preview.textContent = '这本世界书没有条目。';
                } catch { if (book.value === selected) preview.textContent = '读取条目失败。'; }
            };
            entry.onchange = () => {
                const item = items.get(entry.value);
                preview.textContent = item?.content || '';
                use.disabled = !item;
            };
            const current = /^(.+?) › .* \(#(\d+)\)$/m.exec(source.value);
            if (current && [...book.options].some(option => option.value === current[1])) {
                book.value = current[1];
                await book.onchange();
                if (book.value === current[1] && items.has(current[2])) { entry.value = current[2]; entry.onchange(); }
            }
        };
        return panel;
    }

    let groupWritable;
    function composer(state) {
        if (tab === 'group') {
            groupWritable = state.memberGroups.has(thread);
            if (!groupWritable) {
                compose.append(el('small', 'pp-paused', '旁观中 · 当前角色不在群成员名单内，仅可阅读。'));
                return;
            }
        }
        if (!enabled(context()) || channels(context())[tab] === false) {
            compose.append(el('small', 'pp-paused', !enabled(context()) ? '手机处于休眠状态，可在主屏开启更新' : labels[tab] + '频道已暂停，可在设置中开启'));
            return;
        }
        const form = el('form', 'pp-form');
        const forumList = tab === 'post' && lane === 'forums' && !topic && !commentId;
        if (forumList && !composing) {
            const launch = button('', () => { composing = true; render(); }, 'pp-send pp-full-btn');
            launch.append(icon('plus'), el('span', '', '发起新的论坛话题'));
            compose.append(launch);
            return;
        }
        const board = el('input'), subject = el('input');
        if (forumList) {
            form.classList.add('pp-new-topic');
            board.required = subject.required = true;
            board.placeholder = '例如：树洞版 / 校园杂谈';
            subject.placeholder = '输入吸引眼球的帖子标题…';
            form.append(field('所属版面', board), field('话题标题', subject));
        }
        const input = el('textarea');
        input.rows = forumList ? 2 : 1;
        input.setAttribute('aria-label', tab === 'post' ? '动态内容' : '消息内容');
        input.placeholder = tab === 'post' ? (commentId ? '写下你的评论…' : topic ? '跟帖回复这个话题…' : '记录一条此刻的动态…') : '发送消息…';
        const dk = draftKey();
        input.value = drafts.get(dk) || '';
        input.oninput = () => drafts.set(dk, input.value);
        const send = el('button', 'pp-send');
        send.type = 'submit';
        send.append(icon('send'), el('span', '', tab === 'post' ? (commentId || topic ? '回帖' : '发布') : '发送'));
        form.onsubmit = e => {
            e.preventDefault();
            const text = input.value.trim();
            if (!text) return input.focus();
            const ctx = context();
            const entry = { kind: tab, thread, author: ctx.name1 || '我', text };
            if (tab === 'post' && commentId) entry.replyTo = commentId;
            else if (tab === 'post' && lane === 'forums') {
                if (forumList && (!board.value.trim() || !subject.value.trim())) return;
                entry.forum = forumList ? board.value.trim() : forum;
                entry.topic = forumList ? subject.value.trim() : topic;
            }
            entry.storyTime = currentState().scene.storyTime;
            if (!sendEntry(ctx, entry)) { render(); return; }
            drafts.delete(dk);
            input.value = '';
            save();
            if (forumList) { openTopic(entry); return; }
            refresh();
            body.scrollTop = tab === 'post' && !topic && !commentId ? 0 : body.scrollHeight;
            input.focus();
        };
        input.onkeydown = sendOnEnter;
        if (forumList) {
            const row = el('div', 'pp-topic-submit-row');
            const cancelBtn = button('收起', () => { composing = false; render(); }, 'pp-chip-btn');
            row.append(cancelBtn, send);
            form.append(field('主楼正文', input), row);
        } else {
            if (tab === 'dm' || tab === 'group') {
                const more = attachmentPicker(compose, thread, tab === 'group', text => {
                    const ctx = context();
                    if (!sendEntry(ctx, {kind:tab, thread, author:ctx.name1 || '我', storyTime:currentState().scene.storyTime, text})) { render(); return; }
                    save(); render(); body.scrollTop = body.scrollHeight;
                });
                form.append(more);
            }
            form.append(input, send);
        }
        compose.append(form);
    }

    function groupForm(name = '') {
        const group = currentState().groups.find(g => g.name === name);
        const form = el('form', 'pp-editor pp-card-panel');
        const input = el('input'), members = el('textarea');
        input.required = true;
        input.value = name;
        input.readOnly = !!name;
        input.placeholder = '输入群聊名称…';
        members.rows = 2;
        members.placeholder = '用顿号、逗号或换行分隔成员姓名';
        members.value = group?.members.join('、') ?? '';
        const submitBtn = el('button', 'pp-send', name ? '保存群成员' : '创建新群聊');
        submitBtn.type = 'submit';
        const actions = el('div', 'pp-actions');
        actions.append(button('取消', () => { composing = false; render(); }, 'pp-chip-btn'), submitBtn);
        form.append(field('群聊名称', input), field('群成员名单', members), actions);
        form.onsubmit = e => {
            e.preventDefault();
            const groupTitle = input.value.trim();
            if (!groupTitle) return input.focus();
            if (!name && currentState().groups.some(g => g.name === groupTitle)) { input.setCustomValidity('此群已存在'); input.reportValidity(); return; }
            setGroup(context(), groupTitle, members.value.split(/[、，,\n]/).map(s => s.trim()).filter(Boolean), !!name);
            save(); openThread(groupTitle);
        };
        input.oninput = () => input.setCustomValidity('');
        body.append(form);
    }

    function conversationList(rows, state) {
        const topBar = el('div', 'pp-list-toolbar');
        topBar.append(el('small', 'pp-list-count', (tab === 'group' ? '群聊频道' : '私信会话')));
        const add = button('', () => { composing = !composing; render(); body.querySelector('input')?.focus(); }, 'pp-new');
        add.append(icon('plus'), el('span', '', '新建' + labels[tab]));
        if (tab === 'dm' && state.dmNames.length > 1 && !composing) {
            topBar.append(button(merging ? '取消' : '合并角色', () => {
                merging = merging ? null : new Set(); primary = ''; render();
            }, 'pp-chip-btn'));
        }
        if (!merging) topBar.append(add);
        body.append(topBar);

        if (composing && tab === 'group') groupForm();
        else if (composing) {
            const form = el('form', 'pp-new-form pp-card-panel');
            const input = el('input');
            input.placeholder = '输入对方的名字发起私聊…';
            input.setAttribute('aria-label', input.placeholder);
            input.required = true;
            const start = el('button', 'pp-send', '开启');
            start.type = 'submit';
            form.onsubmit = e => {
                e.preventDefault();
                const name = state.rename(input.value.trim());
                if (!name) return;
                const meta = local(context());
                if (!(meta.manualDms ?? []).some(n => state.rename(n) === name)) {
                    meta.manualDms = [...new Set([...(meta.manualDms ?? []), name])];
                    save();
                }
                openThread(name);
            };
            form.append(input, start);
            body.append(form);
        }

        const latest = new Map();
        const counts = new Map();
        for (const row of rows) {
            latest.set(row.thread, row);
            if (row.unread && !row.mine) counts.set(row.thread, (counts.get(row.thread) || 0) + 1);
        }
        const names = tab === 'group' ? state.groups.map(g => g.name) : state.dmNames;
        for (const name of names) if (!latest.has(name)) latest.set(name, null);
        if (tab === 'dm' && !latest.size && context().name2) latest.set(context().name2, null);
        if (!latest.size) { empty('还没有群聊频道，新建一个群发出第一条消息吧。'); return; }

        if (merging) {
            for (const name of merging) if (!latest.has(name)) merging.delete(name);
            if (!merging.has(primary)) primary = merging.values().next().value || '';
            const panel = el('div', 'pp-merge-panel');
            const select = el('select');
            if (!merging.size) select.add(new Option('先勾选下方的会话', ''));
            for (const name of merging) select.add(new Option(name, name));
            select.value = primary;
            select.disabled = merging.size < 2;
            select.onchange = () => { primary = select.value; };
            const apply = button('合并所选', () => {
                if (!mergeIdentities(context(), merging, primary)) return;
                merging = null; save(); render();
                [...body.querySelectorAll('.pp-thread')].find(b => b.dataset.thread === primary)?.focus({ preventScroll: true });
            }, 'pp-send');
            apply.disabled = merging.size < 2;
            panel.append(field('保留姓名', select), apply);
            body.append(panel);
        }
        const listWrap = el('div', 'pp-thread-list');
        for (const [name, row] of [...latest].sort((a, b) => (b[1]?.time ?? 0) - (a[1]?.time ?? 0))) {
            const line = button('', () => {
                if (!merging) return openThread(name);
                if (merging.has(name)) merging.delete(name); else merging.add(name);
                render();
                [...body.querySelectorAll('.pp-thread')].find(b => b.dataset.thread === name)?.focus({ preventScroll: true });
            }, 'pp-thread');
            line.dataset.thread = name;
            if (merging) {
                line.setAttribute('aria-pressed', String(merging.has(name)));
                line.append(el('span', 'pp-merge-check', merging.has(name) ? '✓' : ''));
            }
            const copy = el('span', 'pp-thread-copy');
            const headRow = el('span', 'pp-thread-head');
            headRow.append(
                el('strong', '', tab === 'dm' ? (merging && state.remark(name) ? state.remark(name) + '（' + name + '）' : state.displayName(name)) : name),
                row ? messageTime(row, 'pp-thread-time') : el('small', 'pp-thread-time', '新会话'),
            );
            const previewText = row
                ? (tab === 'group' || row.mine ? (row.mine ? row.author : state.displayName(row.author)) + '：' : '') + row.text
                : (tab === 'group' ? '轻触查看或编辑群聊' : '轻触发出第一条私信 ✦');
            const footRow = el('span', 'pp-thread-foot');
            footRow.append(el('small', '', previewText));
            if (tab === 'group' && !state.memberGroups.has(name)) headRow.append(el('small', 'pp-spectator', '旁观'));
            const total = counts.get(name) || 0;
            if (total > 0) {
                const badge = el('em', 'pp-thread-count', total > 99 ? '99+' : String(total));
                badge.setAttribute('aria-label', total + ' 条未读消息');
                footRow.append(badge);
            }
            copy.append(headRow, footRow);
            const avatar = renderAvatar(name, 'pp-avatar');
            if (tab === 'group') delete avatar.dataset.avatarName;
            line.append(avatar, copy);
            listWrap.append(line);
        }
        body.append(listWrap);
    }

    function openThread(name) {
        thread = name; composing = false;
        if (markRead(currentState().rows.filter(r => r.kind === tab && r.thread === thread))) persistRead();
        render(); body.scrollTop = body.scrollHeight;
    }
    function openTopic(row) {
        lane = 'forums'; forum = row.forum; topic = row.topic; commentId = ''; composing = false; render();
    }

    function renderPostCard(row, state, commentCounts, isPinnedOp = false) {
        const stamp = postMoodStamp(row.postId || (row.author + ':' + row.time));
        const item = el('article', 'pp-post' + (isPinnedOp ? ' is-op' : '') + (row.replyTo ? ' is-reply' : ''));
        watchRead(item, row);
        const by = el('div', 'pp-byline');
        const authorBlock = el('div', 'pp-post-author');
        const nameLine = el('div', 'pp-post-name-row');
        nameLine.append(el('strong', '', row.mine ? row.author : state.displayName(row.author)));
        if (isPinnedOp) nameLine.append(el('span', 'pp-op-badge', '楼主'));
        if (row.account) nameLine.append(el('span', 'pp-alt-badge', row.account.owner + ' · ' + row.account.type));
        const timeText = [row.floor === null ? '待归楼' : '#' + row.floor + ' 楼', row.storyTime].filter(Boolean).join(' · ');
        authorBlock.append(nameLine, el('small', 'pp-post-time', timeText));
        by.append(renderAvatar(row.author, 'pp-post-avatar'), authorBlock);

        if (!row.mine) {
            const follows = state.following.includes(row.author);
            const follow = button(follows ? '已关注' : '+ 关注', () => { setFollowing(context(), row.author, !follows); save(); refresh(); }, 'pp-follow' + (follows ? ' is-following' : ''));
            follow.setAttribute('aria-label', (follows ? '取消关注 ' : '关注 ') + row.author);
            by.append(follow);
        } else {
            const mood = el('span', 'pp-stamp-pill', stamp.tag);
            mood.dataset.slot = String(stamp.slot);
            by.append(mood);
        }
        item.append(by);

        if (row.topic && !topic) {
            const topicBtn = button('', () => openTopic(row), 'pp-topic-tag');
            topicBtn.append(starGlyphSvg(), el('span', '', row.forum + ' › ' + row.topic));
            item.append(topicBtn);
        }
        item.append(el('p', 'pp-post-body', row.text));

        if (!commentId && row.postId) {
            const foot = el('div', 'pp-post-foot');
            const mood = el('span', 'pp-post-stamp-text', '✦ ' + stamp.tag);
            const cCount = commentCounts.get(row.postId) ?? 0;
            const cBtn = button('', () => { commentId = row.postId; render(); body.scrollTop = 0; }, 'pp-comment-btn');
            if (state.unreadComments.has(row.postId)) cBtn.classList.add('pp-unread-link');
            cBtn.append(icon('comment-dots'), el('span', '', cCount ? cCount + ' 条评论' : '评论'));
            foot.append(mood, cBtn);
            item.append(foot);
        }
        return item;
    }

    function postFeed(rows, state) {
        if (!commentId && !topic) {
            const filters = el('div', 'pp-feed-filters');
            for (const [id, label] of [['all', '广场动态'], ['following', '特别关注'], ['forums', '兴趣论坛']]) {
                const b = button(label, () => { lane = id; forum = topic = commentId = ''; composing = false; render(); });
                b.setAttribute('aria-pressed', String(id === lane));
                filters.append(b);
            }
            body.append(filters);
        }

        if (lane === 'forums' && !topic && !commentId) {
            const boards = new Map();
            for (const r of [...rows].reverse()) {
                if (!r.forum) continue;
                if (!boards.has(r.forum)) boards.set(r.forum, new Map());
                const topics = boards.get(r.forum);
                if (!topics.has(r.topic)) topics.set(r.topic, { row: r, count: 0, latestFloor: r.floor });
                const info = topics.get(r.topic);
                info.count++;
                if (Number.isInteger(r.floor) && (!Number.isInteger(info.latestFloor) || r.floor > info.latestFloor)) {
                    info.latestFloor = r.floor;
                }
            }
            if (!boards.size) { empty('论坛版面还是空的。你可以发起第一个话题，或等待下一楼场外网友发帖。'); return; }
            for (const [boardName, topics] of boards) {
                const sec = el('div', 'pp-board-header');
                sec.append(starGlyphSvg(), el('h3', 'pp-section-title', boardName));
                body.append(sec);
                for (const { row, count, latestFloor } of topics.values()) {
                    const link = button('', () => openTopic(row), 'pp-topic-link');
                    const topLine = el('div', 'pp-topic-link-top');
                    topLine.append(el('strong', '', row.topic), el('span', 'pp-reply-pill', count + ' 帖'));
                    link.append(
                        topLine,
                        el('small', '', '楼主：' + (row.mine ? row.author : state.displayName(row.author)) + (Number.isInteger(latestFloor) ? ' · 最新 #' + latestFloor + ' 楼' : '')),
                    );
                    body.append(link);
                }
            }
            return;
        }

        const commentCounts = new Map();
        for (const r of rows) if (r.replyTo) commentCounts.set(r.replyTo, (commentCounts.get(r.replyTo) ?? 0) + 1);

        // Thread mode: Comment detail or Forum Topic detail (chronological, OP pinned at top, middle replies foldable)
        if (commentId || topic) {
            const threadPosts = commentId
                ? rows.filter(r => r.postId === commentId || r.replyTo === commentId)
                : rows.filter(r => r.topic === topic && r.forum === forum && !r.replyTo);

            if (topic && !commentId) {
                const banner = el('div', 'pp-topic-banner');
                banner.append(el('span', 'pp-board-badge', forum), el('h3', '', topic));
                body.append(banner);
            }
            if (!threadPosts.length) { empty('没有找到对应的帖子内容。'); return; }

            const [op, ...replies] = threadPosts;
            body.append(renderPostCard(op, state, commentCounts, true));

            if (replies.length) {
                const divider = el('div', 'pp-divider-ribbon');
                divider.append(starGlyphSvg(), el('span', '', (commentId ? '评论区 · ' : '跟帖讨论 · ') + replies.length + ' 条'), starGlyphSvg());
                body.append(divider);

                const scopeKey = 'thread:' + (commentId || (forum + '/' + topic));
                const batches = foldState.get(scopeKey) || 0;
                const keepTail = 14 + batches * 20;
                const hideCount = replies.length > 18 ? Math.max(0, replies.length - keepTail) : 0;

                if (hideCount > 0) {
                    const hidden = replies.slice(0, hideCount);
                    body.append(makeFoldBar(
                        '展开中间 ' + hidden.length + ' 条早期回复',
                        floorSpanLabel(hidden),
                        false,
                        () => { foldState.set(scopeKey, batches + 1); render(); },
                    ));
                } else if (batches > 0 && replies.length > 18) {
                    body.append(makeFoldBar('收起早期回复', '', true, () => { foldState.delete(scopeKey); render(); }));
                }

                for (const reply of replies.slice(hideCount)) {
                    body.append(renderPostCard(reply, state, commentCounts, false));
                }
            } else if (commentId) {
                body.append(el('p', 'pp-quiet-hint', '还没有人评论，抢下沙发吧 ✦'));
            }
            return;
        }

        // Square Feed (newest first, folds older batches at bottom when > 14 posts)
        let posts = rows.filter(r => !r.replyTo);
        if (lane === 'following') posts = posts.filter(r => state.following.includes(r.author));
        posts = [...posts].reverse();

        if (!posts.length) {
            empty(lane === 'following' ? '在广场点选「+ 关注」后，这里会专门收纳你关注对象的日常。' : '广场上还静悄悄的，下一轮剧情会带来场外动态与传闻。');
            return;
        }

        const scopeKey = 'feed:' + lane;
        const batches = foldState.get(scopeKey) || 0;
        const shouldFold = posts.length > 15;
        const limit = shouldFold ? 12 + batches * 15 : posts.length;
        for (const row of posts.slice(0, limit)) {
            body.append(renderPostCard(row, state, commentCounts, false));
        }

        if (limit < posts.length) {
            const rest = posts.slice(limit);
            body.append(makeFoldBar(
                '展开更早的 ' + rest.length + ' 条动态',
                floorSpanLabel(rest),
                false,
                () => { foldState.set(scopeKey, batches + 1); render(); },
            ));
        } else if (batches > 0) {
            body.append(makeFoldBar('收起早期动态', '', true, () => { foldState.delete(scopeKey); render(); }));
        }

        if (posts.length && lane === 'all') {
            const clearBtn = button('清空全部动态', () => confirmClear(false), 'pp-clear');
            body.append(clearBtn);
        }
    }

    function timeline(rows, state) {
        if (tab === 'post') { postFeed(rows, state); return; }
        if (tab === 'group') {
            if (composing) { groupForm(thread); return; }
            const group = state.groups.find(g => g.name === thread);
            const info = el('section', 'pp-group-banner');
            const membersText = group?.members.length ? '成员：' + group.members.map(state.displayName).join(' · ') : '尚未登记群成员';
            const actions = el('div', 'pp-group-actions');
            actions.append(
                button('成员', () => { composing = true; render(); }, 'pp-chip-btn'),
                button('删除', () => confirmClear(false, true), 'pp-chip-btn pp-danger'),
            );
            info.append(el('small', '', membersText), actions);
            body.append(info);
        }
        if (!rows.length) { empty('对话框还空着。你可以主动发消息，或等待对方在剧情里找你 ✦'); return; }

        // High-performance floor-snapped folding for older chat history
        const distinctFloors = new Set(rows.map(r => r.floor));
        const scopeKey = 'chat:' + tab + ':' + thread;
        const batches = foldState.get(scopeKey) || 0;
        let startIdx = 0;
        if (rows.length > 26 || (distinctFloors.size > 8 && rows.length > 18)) {
            const keepCount = 24 + batches * 36;
            const rawCut = Math.max(0, rows.length - keepCount);
            const snapped = snapFloorCutoff(rows, rawCut);
            if (snapped >= 5) startIdx = snapped;
        }

        if (startIdx > 0) {
            const hidden = rows.slice(0, startIdx);
            body.append(makeFoldBar(
                '展开更早的 ' + hidden.length + ' 条聊天记录',
                floorSpanLabel(hidden),
                false,
                () => {
                    const prevHeight = body.scrollHeight;
                    foldState.set(scopeKey, batches + 1);
                    render();
                    body.scrollTop += Math.max(0, body.scrollHeight - prevHeight);
                },
            ));
        } else if (batches > 0 && (rows.length > 26 || distinctFloors.size > 8)) {
            body.append(makeFoldBar('收起早期聊天记录', '', true, () => { foldState.delete(scopeKey); render(); }));
        }

        const visible = rows.slice(startIdx);
        let lastFloor = Symbol('init');

        for (const [index, row] of visible.entries()) {
            if (row.floor !== lastFloor) {
                lastFloor = row.floor;
                const divider = el('div', 'pp-floor-divider');
                divider.append(
                    starGlyphSvg(),
                    el('span', '', row.floor === null ? '待归楼' : '第 ' + row.floor + ' 幕'),
                    starGlyphSvg(),
                );
                body.append(divider);
            }

            const item = el('article', 'pp-msg' + (row.mine ? ' pp-mine' : ''));
            watchRead(item, row);
            const previous = visible[index - 1];
            const next = visible[index + 1];
            const linked = previous && previous.floor === row.floor && previous.author === row.author && previous.mine === row.mine;
            const tail = !next || next.floor !== row.floor || next.author !== row.author || next.mine !== row.mine;
            item.classList.toggle('pp-linked', !!linked);
            item.classList.toggle('pp-tail', !!tail);

            if (!linked) {
                item.append(renderAvatar(row.author, 'pp-chat-avatar'));
                if (!row.mine) {
                    const info = el('div', 'pp-msg-author');
                    info.append(el('strong', '', state.displayName(row.author)));
                    if (row.account) info.append(el('span', 'pp-alt-badge', row.account.owner + ' · ' + row.account.type));
                    item.append(info);
                }
            }

            const bubbleWrap = el('div', 'pp-bubble-row');
            const bubble = el('div', 'pp-bubble');
            bubble.append(messageContent(row.text));
            bubbleWrap.append(bubble, messageTime(row, 'pp-bubble-time'));
            item.append(bubbleWrap);
            body.append(item);
        }

        if (rows.length) body.append(button('清空此会话记录', () => confirmClear(false), 'pp-clear'));
    }

    function confirmClear(all, deletingGroup = false) {
        confirming = true;
        const card = el('div', 'pp-confirm-card');
        card.append(
            icon('trash'),
            el('h3', '', deletingGroup ? '解散并删除群聊' : '确认清空记录'),
            el('p', 'pp-question', deletingGroup
                ? '删除「' + thread + '」及其全部消息？AI 后续会跳过这个群，你仍可随时手动重建。'
                : '确定清空' + (all ? '这份聊天的全部手机消息' : tab === 'post' ? '这份聊天的全部动态' : '「' + thread + '」的聊天记录') + '？隐藏楼层与其他候选回复中的对应记录也会一并清理。'),
        );
        const actions = el('div', 'pp-actions');
        const cancel = button('保留返回', () => { confirming = false; render(); }, 'pp-chip-btn');
        const confirmBtn = button(deletingGroup ? '确认删除' : '确认清空', () => {
            hooks.cancelWork();
            const { rename } = currentState();
            clearEntries(context(), row => all || (row.kind === tab && (row.thread === thread || (tab === 'dm' && rename(row.thread) === thread))));
            if (all) {
                const meta = local(context());
                delete meta.destination;
                delete meta.priorityTodo;
                delete meta.abandonedTodos;
            }
            if (deletingGroup) { removeGroup(context(), thread); thread = ''; }
            confirming = false;
            save();
            render();
        }, 'pp-send pp-danger-fill');
        actions.append(cancel, confirmBtn);
        card.append(actions);
        body.replaceChildren(card);
        compose.replaceChildren();
        cancel.focus();
    }

    let editingPhonePreset = false;
    function settingsPage() {
        const ctx = context(), prefs = preferences(ctx);

        // Theme Picker Card
        const themeSection = el('section', 'pp-card-panel');
        const themeHead = el('div', 'pp-panel-head');
        themeHead.append(icon('palette'), el('strong', '', '手机外观主题'));
        const themeGrid = el('div', 'pp-theme-grid');
        const activeTheme = getThemeId();
        for (const t of THEMES) {
            const swatch = button('', () => { applyTheme(t.id); render(); }, 'pp-theme-card' + (t.id === activeTheme ? ' is-active' : ''));
            swatch.dataset.preview = t.id;
            swatch.setAttribute('aria-pressed', String(t.id === activeTheme));
            const dots = el('span', 'pp-theme-dots');
            dots.append(el('i'), el('i'), el('i'));
            swatch.append(dots, el('strong', '', t.label), el('small', '', t.sub));
            themeGrid.append(swatch);
        }
        themeSection.append(themeHead, themeGrid);
        body.append(themeSection, wallpaperSettings(ctx, render));
        const updatePanel = el('section', 'pp-card-panel');
        const updateNote = el('p', 'pp-feedback');
        updateNote.setAttribute('role','status');
        const updateNow = button('检查更新', async () => {
            updateNow.disabled = true; updateNote.textContent = '正在检查 GitHub…';
            try { updateNote.textContent = await hooks.checkUpdate(); } catch (e) { updateNote.textContent = e.message; }
            finally { updateNow.disabled = false; }
        }, 'pp-chip-btn');
        updatePanel.append(toggle('自动更新插件', prefs.autoUpdate !== false, value => { prefs.autoUpdate = value; ctx.saveSettingsDebounced(); }, '打开手机时每天检查一次，有新版时从 GitHub 安装。'), updateNow, updateNote);
        body.append(updatePanel);

        // Channels & Switch Card
        const channelSection = el('section', 'pp-card-panel');
        const chHead = el('div', 'pp-panel-head');
        chHead.append(icon('sliders'), el('strong', '', '频道更新开关'), el('small', '', '仅作用于当前聊天'));
        channelSection.append(chHead);
        if (!firstSetup) channelSection.append(master(currentState()));
        const chatChannels = ctx.chatId ? { ...labels, live: '镜头直播', diary: '角色日记', todo: '剧情待办' } : {};
        for (const [kind, label] of Object.entries(chatChannels)) {
            channelSection.append(toggle(label, channels(ctx)[kind] !== false, value => {
                (local(ctx).channels ??= {})[kind] = value;
                ctx.saveMetadataDebounced();
            }));
        }
        if (ctx.chatId) {
            const age = el('select');
            for (const n of [0,1,2,3,5,10]) age.add(new Option(n === 0 ? '仅发布当楼' : '发布后 ' + n + ' 楼内', String(n)));
            age.value = String(ctx.chatMetadata[key]?.commentWindow ?? 3);
            age.onchange = () => { local(ctx).commentWindow = Number(age.value); ctx.saveMetadataDebounced(); };
            channelSection.append(field('角色可继续评论动态的期限', age));
        }
        channelSection.append(toggle('显示悬浮入口', prefs.floating !== false, value => {
            prefs.floating = value; hooks.launcherChanged?.(); ctx.saveSettingsDebounced();
        }, '可拖动墨镜猫调整位置，魔杖菜单也可打开。'));
        body.append(channelSection);

        // Model & Secondary API Card
        const apiSection = el('section', 'pp-card-panel');
        const apiHead = el('div', 'pp-panel-head');
        apiHead.append(icon('sparkle'), el('strong', '', '生成模型与连接'));
        apiSection.append(apiHead);

        const mode = el('select');
        mode.add(new Option('跟随主模型 · 随正文一次生成', 'main'));
        mode.add(new Option('推荐副模型 · 正文完成后独立生成', 'secondary'));
        mode.value = prefs.mode;
        mode.onchange = () => { prefs.mode = mode.value; ctx.saveSettingsDebounced(); render(); };
        apiSection.append(field('生成方式', mode));

        const secondary = prefs.mode === 'secondary';
        let ownEditor = false;
        if (secondary) {
            const wait = el('input');
            wait.type = 'number'; wait.min = '1'; wait.max = String(maxWaitSeconds); wait.step = '1';
            wait.inputMode = 'numeric'; wait.value = String(secondaryWaitSeconds(prefs.waitSeconds));
            wait.onchange = () => {
                if (wait.validity.badInput || !wait.checkValidity()) {
                    wait.reportValidity(); wait.value = String(secondaryWaitSeconds(prefs.waitSeconds)); return;
                }
                prefs.waitSeconds = secondaryWaitSeconds(wait.value);
                wait.value = String(prefs.waitSeconds);
                ctx.saveSettingsDebounced();
            };
            apiSection.append(field('副 API 单次请求等待时间（秒）', wait));
            apiSection.append(toggle('副 API 自动补试一次', prefs.retryEmpty !== false, value => {
                prefs.retryEmpty = value; ctx.saveSettingsDebounced();
            }, '手机格式有误、回复被截断或缺少应有的场外内容时，每轮最多追加一次请求。'));
            const profile = el('select');
            profile.add(new Option('复用当前聊天补全连接', ''));
            for (const p of profiles(ctx)) profile.add(new Option(p.name, p.id));
            if (prefs.profile && !Array.from(profile.options).some(o => o.value === prefs.profile)) profile.add(new Option('原连接已删除，请重新选择', prefs.profile));
            for (const p of prefs.phonePresets ?? []) profile.add(new Option('手机 · ' + p.name, 'phone:' + p.id));
            profile.add(new Option('＋ 自定义 API / 新建手机预设', 'phone:new'));
            profile.value = editingPhonePreset ? 'phone:new' : prefs.phonePreset ? 'phone:' + prefs.phonePreset : prefs.profile || '';
            ownEditor = profile.value.startsWith('phone:');
            profile.onchange = () => {
                editingPhonePreset = profile.value === 'phone:new';
                if (!editingPhonePreset) {
                    if (profile.value.startsWith('phone:')) prefs.phonePreset = profile.value.slice(6);
                    else { delete prefs.phonePreset; prefs.profile = profile.value; prefs.model = ''; }
                    ctx.saveSettingsDebounced();
                }
                render();
            };
            apiSection.append(field('副 API 连接配置', profile));
            if (ownEditor) phoneApiEditor(ctx, apiSection, editingPhonePreset ? null : prefs.phonePresets?.find(p => p.id === prefs.phonePreset),
                () => { editingPhonePreset = false; render(); }, () => { apiRequest?.abort(); return apiRequest = new AbortController(); });
        }

        const model = el('input');
        let current;
        try { current = connection(ctx, secondary).model; } catch { /* Show the connection error when testing. */ }
        model.placeholder = current || '输入模型 ID';
        model.value = secondary ? prefs.model || '' : current || '';
        model.readOnly = !secondary;
        const suggestions = el('select');
        suggestions.hidden = true;
        suggestions.setAttribute('aria-label', '选择拉取到的模型');
        suggestions.onchange = () => { if (suggestions.value) { model.value = suggestions.value; model.oninput(); } };
        if (!ownEditor) apiSection.append(field(secondary ? '副模型 ID（可手填或拉取）' : '当前主模型', model), suggestions);

        const feedback = el('p', 'pp-feedback');
        feedback.setAttribute('role', 'status');
        model.oninput = () => {
            apiRequest?.abort();
            prefs.model = model.value.trim();
            ctx.saveSettingsDebounced();
            feedback.textContent = '';
        };
        async function run(list) {
            apiRequest?.abort();
            const request = new AbortController();
            apiRequest = request;
            const seconds = secondary ? secondaryWaitSeconds(prefs.waitSeconds) : 45;
            feedback.textContent = list ? '正在拉取可用模型…' : '正在发送测试消息…';
            try {
                const cfg = connection(ctx, secondary);
                const signal = requestSignal(request.signal, seconds);
                if (list) {
                    const models = await listModels(ctx, cfg, signal);
                    if (request.signal.aborted) return;
                    suggestions.replaceChildren(new Option('选择拉取到的模型…', ''), ...models.map(m => new Option(m, m)));
                    suggestions.hidden = false;
                    feedback.textContent = '已拉取 ' + models.length + ' 个模型';
                } else {
                    await complete(ctx, cfg, [{ role: 'user', content: 'Reply with OK.' }], signal, true);
                    if (!request.signal.aborted) feedback.textContent = '连接畅通 · ' + cfg.model;
                }
            } catch (error) { if (!request.signal.aborted) feedback.textContent = phoneFailure(error, seconds); }
        }
        const actions = el('div', 'pp-actions');
        if (secondary && !ownEditor) actions.append(button('拉取模型列表', () => run(true), 'pp-chip-btn'));
        const test = button('测试连接', () => run(false), 'pp-chip-btn');
        test.disabled = !enabled(ctx);
        if (!ownEditor) actions.append(test);
        if (ctx.chatId && hooks.regenerate) {
            const retry = hooks.retryState?.() ?? { id: -1, reason: '' };
            const manualBtn = button(retry.id >= 0 ? '重刷 #' + retry.id + ' 楼手机内容' : '重刷本楼手机内容', () => hooks.regenerate(), 'pp-chip-btn');
            manualBtn.disabled = !!retry.reason;
            if (retry.reason) manualBtn.title = retry.reason;
            actions.append(manualBtn);
        }
        apiSection.append(actions, feedback);
        if (!prefs.setupDone && !prefs.epoch || firstSetup) {
            apiSection.prepend(el('p', 'pp-plan-hint', '先开启总开关，再选择连接和模型。推荐副模型，让正文和手机各自使用一份输出额度。'));
            apiSection.prepend(master(currentState()));
            actions.append(button('完成设置', () => {
                if (!enabled(ctx)) { feedback.textContent = '请先开启上方总开关'; return; }
                if (secondary && editingPhonePreset) { feedback.textContent = '请先保存并使用手机预设'; return; }
                if (secondary) { try { if (!connection(ctx, true).model) throw Error('请选择模型'); } catch (e) { feedback.textContent = e.message; return; } }
                prefs.setupDone = true; delete prefs.setupPending; firstSetup = false; ctx.saveSettingsDebounced(); settings = false; render();
            }, 'pp-chip-btn'));
            body.prepend(apiSection);
        } else body.append(apiSection);
        if (ctx.chatId) body.append(button('清空这份聊天的全部手机记录', () => confirmClear(true), 'pp-clear'));
    }

    function syncRetryButton() {
        const retry = hooks.retryState?.();
        stopBtn.hidden = !hooks.busy?.();
        retryBtn.hidden = !stopBtn.hidden || !hooks.regenerate || !context().chatId;
        if (!retry) return;
        retryBtn.disabled = !!retry.reason;
        const label = retry.reason || ('重新生成 #' + retry.id + ' 楼手机更新');
        retryBtn.title = label;
        retryBtn.setAttribute('aria-label', label);
    }

    function render() {
        apiRequest?.abort();
        confirming = false;
        const activeThemeId = getThemeId();
        dialog.dataset.theme = activeThemeId;
        const themeMeta = THEMES.find(t => t.id === activeThemeId) || THEMES[0];
        themePill.replaceChildren(icon('palette'), el('span', '', themeMeta.label));
        syncRetryButton();

        const state = currentState();
        clock.textContent = storyClock(state.scene.storyTime).face;
        if (commentId && !state.rows.some(r => r.postId === commentId)) commentId = '';
        if (topic && !state.rows.some(r => r.topic === topic && r.forum === forum)) forum = topic = '';
        if (room && !state.activity.some(r => r.kind === 'live' && r.room === room)) room = '';
        measure(state);

        const isHome = !profileName && !settings && tab === 'home';
        if (isHome) applyWallpaper(dialog, preferences(context()));
        title.textContent = editingRemark ? '设置备注' : settings
            ? '终端设置'
            : (tab === 'dm' && thread ? state.displayName(thread) : thread) || ({
                home: 'SillySully OS', whisper: '今日签', diary: '日记本',
                chrono: '剧情时间', map: '场域地图', todo: '剧情待办',
                contacts: editingContact ? '校正角色档案' : '角色档案',
                mind: '潜台词心声',
                live: room || '镜头直播',
                ...labels,
                post: commentId ? '帖子评论' : topic ? forum : labels.post,
            })[tab];

        if (settings) subtitle.textContent = themeMeta.label + ' · 偏好与连接';
        else if (thread && tab === 'group') {
            const g = state.groups.find(item => item.name === thread);
            subtitle.textContent = (state.memberGroups.has(thread) ? '已入群' : '旁观') + (g?.members.length ? ' · ' + g.members.length + ' 位成员' : ' · 尚未登记成员');
        } else if (thread && tab === 'dm') {
            subtitle.textContent = '';
            if (!editingRemark) subtitle.append(button((state.remark(thread) ? '原名：' + thread + ' · ' : '') + '备注', () => startRemark(thread), 'pp-edit-remark'));
        } else if (tab === 'post' && topic && !commentId) {
            subtitle.textContent = '论坛主题帖';
        } else {
            subtitle.textContent = '';
        }

        if (isHome) {
            themePill.replaceChildren(icon('palette'));
            themePill.classList.add('is-icon-only');
            themePill.title = '切换主题（当前：' + themeMeta.label + '）';
        } else {
            themePill.classList.remove('is-icon-only');
            themePill.title = '切换手机主题外观';
        }
        themePill.hidden = false;
        if (profileName) { title.textContent = state.displayName(profileName); subtitle.textContent = '角色名片'; }
        back.hidden = isHome;
        gear.hidden = settings || !!editingRemark;
        nav.hidden = isHome;
        dialog.classList.toggle('pp-launcher', isHome);
        syncNotice();
        resetObserved();
        body.replaceChildren();
        compose.replaceChildren();
        for (const [kind, b] of Object.entries(tabs)) b.setAttribute('aria-current', String(!settings && kind === tab));

        if (profileName) profilePage(body, context(), state, profileName, render, kind => {
            const name = profileName;
            go(kind);
            if (kind === 'diary') { foldState.set('diaryBook', name); foldState.set('diaryProfile', name); }
            if (kind === 'mind') foldState.set('mind:author', name);
            render();
        });
        else if (editingRemark) remarkEditor(state);
        else if (settings) settingsPage();
        else if (tab === 'home') homePage(state);
        else if (!context().chatId && tab !== 'whisper') empty('先在酒馆选择角色或群聊，再来查看这段剧情的手机内容。', 'book');
        else if (tab === 'chrono') renderTimeApp(body, context(), state, render, () => go('map'), foldState);
        else if (tab === 'todo') renderTodos(body, context(), state, render, foldState, watchRead);
        else if (tab === 'map') renderMapApp(body, context(), state, selectedPlace, place => { selectedPlace = place; render(); }, () => go('chrono'));
        else if (tab === 'whisper') whisperPage();
        else if (tab === 'contacts') contactsPage(state);
        else if (tab === 'mind') renderMinds(body, context(), state, save, render, foldState, watchRead);
        else if (tab === 'diary') renderDiary(body, context(), state, foldState, watchRead, render);
        else if (tab === 'live') renderStreams(body, compose, context(), state, room, value => { room = value; render(); }, save, render, drafts, foldState, watchRead);
        else {
            const selected = state.rows.filter(r => r.kind === tab && (!thread || r.thread === thread));
            if (!thread && tab !== 'post') conversationList(selected, state);
            else { timeline(selected, state); if (!composing || tab === 'post') composer(state); }
        }
        decorateAvatars(body, context(), state);
        syncBadges(state);
    }

    function refresh() {
        if (!context().chatId) { if (!settings) render(); return; }
        const state = currentState();
        clock.textContent = storyClock(state.scene.storyTime).face;
        measure(state);
        syncRetryButton();
        syncNotice();
        syncBadges(state);
        if (profileName) return;
        if (!settings && ['mind', 'live', 'chrono', 'diary'].includes(tab)) {
            const inputs = [...dialog.querySelectorAll('input,textarea')];
            const active = inputs.indexOf(document.activeElement);
            const values = inputs.map(i => i.value);
            const caret = active < 0 ? null : inputs[active].selectionStart;
            const oldRoom = room;
            const y = body.scrollTop;
            const nearBottom = body.scrollHeight - y - body.clientHeight < 8;
            render();
            const next = [...dialog.querySelectorAll('input,textarea')];
            if (oldRoom === room && next.length === values.length) {
                next.forEach((input, i) => { input.value = values[i]; });
                if (active >= 0) { next[active].focus({ preventScroll: true }); if (caret !== null) next[active].setSelectionRange(caret, caret); }
            }
            body.scrollTop = room && nearBottom ? body.scrollHeight : y;
            return;
        }
        if (tab === 'post' && commentId && !state.rows.some(r => r.postId === commentId)) { commentId = ''; render(); return; }
        if (tab === 'post' && topic && !state.rows.some(r => r.forum === forum && r.topic === topic)) {
            forum = topic = ''; render(); return;
        }
        if (settings || composing || confirming || editingContact || editingRemark) return;
        if (tab === 'group' && thread && groupWritable !== state.memberGroups.has(thread)) { render(); return; }
        resetObserved();
        const atEnd = body.scrollHeight - body.scrollTop - body.clientHeight < 8;
        const y = body.scrollTop;
        body.replaceChildren();
        const selected = state.rows.filter(r => r.kind === tab && (!thread || r.thread === thread));
        if (tab === 'home') homePage(state);
        else if (tab === 'todo') renderTodos(body, context(), state, render, foldState, watchRead);
        else if (tab === 'map') renderMapApp(body, context(), state, selectedPlace, place => { selectedPlace = place; render(); }, () => go('chrono'));
        else if (tab === 'whisper') whisperPage();
        else if (tab === 'contacts') contactsPage(state);
        else if (!thread && tab !== 'post') conversationList(selected, state);
        else timeline(selected, state);
        decorateAvatars(body, context(), state);
        syncBadges(state);
        body.scrollTop = atEnd && thread ? body.scrollHeight : y;
    }

    const observer = new MutationObserver(refresh);
    const chat = document.getElementById('chat');
    if (chat) observer.observe(chat, { subtree: true, attributes: true, attributeFilter: ['is_system'] });

    // /hide can change a floor outside the loaded part of the chat DOM.
    const visibility = () => {
        const list = context().chat;
        let mask = context().name1 + ':' + list.length + ':';
        for (let i = 0; i < list.length; i++) {
            const m = list[i];
            if (m[key] && !m.is_system) mask += i + ',';
        }
        return mask;
    };
    let previousVisibility = visibility();
    const timer = setInterval(() => {
        if (document.hidden) return;
        const next = visibility();
        if (next !== previousVisibility) { previousVisibility = next; refresh(); }
    }, 1000);

    let disposed = false;
    function dispose() {
        if (disposed) return;
        disposed = true;
        clearInterval(timer);
        observer.disconnect();
        resetObserved();
        document.removeEventListener('visibilitychange', resumeRead);
        apiRequest?.abort();
        dialog.remove();
        hooks.closed();
    }
    dialog.onclose = dispose;
    dialog.onclick = e => { if (e.target === dialog) close(); };
    document.body.append(dialog);
    try {
        render();
        dialog.showModal();
    } catch (error) {
        dispose();
        throw error;
    }
    return { close, refresh, get isOpen() { return dialog.open && dialog.isConnected; } };
}
