import { el, button, icon, field, sendOnEnter } from './elements.js';
import { channels, enabled, local } from './directory.js';
import { sendEntry } from './records.js';
import { hashStr, renderAvatar, postMoodStamp, starGlyphSvg } from './art.js';

function floorSpanLabel(items) {
    const floors = items.map(r => r.floor).filter(f => Number.isInteger(f));
    if (!floors.length) return '早期记录';
    const min = Math.min(...floors);
    const max = Math.max(...floors);
    return min === max ? '#' + min + ' 楼' : '#' + min + ' ~ #' + max + ' 楼';
}

function makeFoldButton(label, sub, expanded, onClick) {
    const bar = button('', onClick, 'pp-fold-bar' + (expanded ? ' is-collapse' : ''));
    bar.append(
        icon('layers'),
        el('span', 'pp-fold-text', label),
        sub ? el('small', 'pp-fold-span', sub) : '',
        icon(expanded ? 'chevron-up' : 'chevron-down'),
    );
    return bar;
}

export function renderMinds(body, ctx, state, save, render, foldState, watchRead) {
    const panel = el('section', 'pp-card-panel pp-mind-panel');
    const header = el('div', 'pp-panel-head');
    const add = button('＋ 添加', () => {
        setEditor(form.hidden ? 'add' : 'closed');
        if (!form.hidden) name.focus();
    }, 'pp-chip-btn pp-mind-add');
    add.setAttribute('aria-controls', 'pp-mind-editor');
    header.append(icon('heart-pulse'), el('strong', '', '关注的角色'), add);
    panel.append(header);

    const form = el('form', 'pp-editor pp-compact-editor');
    form.id = 'pp-mind-editor';
    const name = el('input'), focus = el('input');
    name.required = true;
    name.placeholder = '选择或输入剧情角色';
    const names = el('datalist');
    names.id = 'pp-mind-names';
    name.setAttribute('list', names.id);
    for (const n of new Set([ctx.name2, ...state.contacts.map(c => c.name)].filter(Boolean))) names.append(new Option(n, n));
    focus.placeholder = '例如：嘴硬背后的真实想法';
    const submit = el('button', 'pp-send', '添加关注');
    submit.type = 'submit';
    form.append(field('想偷听谁的心声', name), names, field('关注焦点', focus), submit);
    function setEditor(mode) {
        foldState.set('mind:editor', mode);
        form.hidden = mode === 'closed';
        add.textContent = form.hidden ? '＋ 添加' : '收起';
        add.setAttribute('aria-expanded', String(!form.hidden));
        submit.textContent = mode === 'edit' ? '保存修改' : '添加关注';
        if (mode === 'add') { name.value = foldState.get('mind:author') || ''; focus.value = ''; }
        if (mode === 'edit') {
            const target = state.targets.find(t => t.name === foldState.get('mind:editingName'));
            if (!target) return setEditor('closed');
            name.value = target.name;
            focus.value = target.focus;
        }
        name.readOnly = mode === 'edit';
        name.setCustomValidity('');
    }
    setEditor(foldState.get('mind:editor') ?? 'closed');

    const store = targets => { local(ctx).targets = targets; save(); render(); };
    form.onsubmit = e => {
        e.preventDefault();
        const input = name.value.trim();
        const who = state.contacts.find(c => c.name === input || c.aliases?.includes(input) || c.accounts?.some(a => a.name === input))?.name ?? input;
        if (!who || who === ctx.name1) { name.setCustomValidity('请选择故事里的其他角色'); name.reportValidity(); return; }
        setEditor('closed');
        store([...state.targets.filter(t => t.name !== who), { name: who, focus: focus.value.trim() || '此刻最在意的事' }]);
    };
    name.oninput = () => name.setCustomValidity('');
    panel.append(form);

    if (state.targets.length) {
        const chips = el('div', 'pp-target-list');
        for (const t of state.targets) {
            const row = el('div', 'pp-target-chip');
            row.append(
                renderAvatar(t.name, 'pp-mini-avatar'),
                el('div', 'pp-target-copy', ''),
            );
            row.lastChild.append(el('strong', '', state.displayName(t.name)), el('small', '', t.focus));
            const editBtn = button('修改', () => { foldState.set('mind:editingName', t.name); setEditor('edit'); focus.focus(); }, 'pp-chip-btn');
            const delBtn = button('移除', () => store(state.targets.filter(p => p.name !== t.name)), 'pp-chip-btn pp-danger');
            row.append(editBtn, delBtn);
            chips.append(row);
        }
        panel.append(chips);
    }
    body.append(panel);

    const author = foldState.get('mind:author');
    if (author) body.append(button(state.displayName(author) + '的心声 · 查看全部', () => { foldState.delete('mind:author'); render(); }, 'pp-chip-btn'));
    const entries = state.activity.filter(r => r.kind === 'mind' && (!author || r.author === author)).reverse();
    if (!entries.length) {
        const emptyBox = el('div', 'pp-empty');
        emptyBox.append(icon('heart-pulse'), el('p', '', '锁定关注角色后，下一楼剧情将浮现对方藏在表面言行下的真实心声。'));
        body.append(emptyBox);
        return;
    }

    const scopeKey = 'mind:feed';
    const batches = foldState?.get(scopeKey) || 0;
    const shouldFold = entries.length > 14;
    const limit = shouldFold ? 10 + batches * 14 : entries.length;
    const visible = entries.slice(0, limit);

    for (const r of visible) {
        const stamp = postMoodStamp(r.author + ':' + r.floor);
        const item = el('article', 'pp-mind-card');
        watchRead(item, r);
        const top = el('div', 'pp-mind-top');
        const meta = el('div', 'pp-mind-meta');
        meta.append(
            el('strong', '', state.displayName(r.author)),
            el('small', '', (r.floor === null ? '待归楼' : '#' + r.floor + ' 楼') + ' · ' + r.focus),
        );
        const tag = el('span', 'pp-stamp-pill', stamp.tag);
        tag.dataset.slot = String(stamp.slot);
        top.append(renderAvatar(r.author, 'pp-post-avatar'), meta, tag);

        const quote = el('div', 'pp-mind-quote');
        const lines = r.text.split(/\n+/).map(s => s.trim()).filter(Boolean);
        const long = r.text.length > 220 || lines.length > 4;
        const readKey = 'mind:read:' + JSON.stringify([r.floor, r.author, r.time]);
        const expanded = foldState.get(readKey);
        if (long && !expanded) quote.append(el('p', '', Array.from(r.text).slice(0, 150).join('') + '…'));
        else for (const line of lines) quote.append(el('p', '', line));
        if (long) quote.append(button(expanded ? '收起' : '读完这段心声', () => { foldState.set(readKey, !expanded); render(); }, 'pp-chip-btn'));
        item.append(top, quote);
        body.append(item);
    }

    if (limit < entries.length) {
        const rest = entries.slice(limit);
        body.append(makeFoldButton(
            '展开更早的 ' + rest.length + ' 条心声',
            floorSpanLabel(rest),
            false,
            () => { foldState?.set(scopeKey, batches + 1); render(); },
        ));
    } else if (batches > 0) {
        body.append(makeFoldButton('收起早期心声记录', '', true, () => { foldState?.delete(scopeKey); render(); }));
    }
}

export function renderStreams(body, compose, ctx, state, room, openRoom, save, render, drafts, foldState, watchRead) {
    const latest = new Map();
    for (const entry of state.activity) if (entry.kind === 'live') latest.set(entry.room, entry);
    if (!room || !latest.has(room)) {
        if (!latest.size) {
            const emptyBox = el('div', 'pp-empty');
            emptyBox.append(icon('tower-broadcast'), el('p', '', '此刻暂无开播信号。剧情推进到合适时段，角色或场外频道会自动亮起直播间。'));
            body.append(emptyBox);
            return;
        }
        const grid = el('div', 'pp-stream-list');
        const unreadRooms = new Set(state.activity.filter(r => r.kind === 'live' && r.unread).map(r => r.room));
        for (const s of [...latest.values()].sort((a, b) => Number(a.ended) - Number(b.ended) || b.time - a.time)) {
            const card = button('', () => openRoom(s.room), 'pp-stream-card' + (s.ended ? ' is-ended' : ' is-live'));
            if (unreadRooms.has(s.room)) card.classList.add('pp-unread-link');
            const top = el('div', 'pp-stream-card-top');
            top.append(
                el('span', 'pp-live-pill' + (s.ended ? ' is-ended' : ''), s.ended ? '已下播' : '● 直播中'),
                el('small', 'pp-stream-time', s.storyTime),
            );
            const hostRow = el('div', 'pp-stream-host-row');
            hostRow.append(renderAvatar(s.host, 'pp-mini-avatar'), el('span', '', state.displayName(s.host)), el('small', '', '· ' + s.room));
            card.append(top, el('strong', 'pp-stream-title', s.title), hostRow);
            grid.append(card);
        }
        body.append(grid);
        return;
    }

    const stream = latest.get(room);
    const stage = el('section', 'pp-live-stage' + (stream.ended ? ' is-ended' : ''));
    const frameCorners = el('span', 'pp-viewfinder');
    frameCorners.setAttribute('aria-hidden', 'true');
    const top = el('div', 'pp-live-host');
    const hostInfo = el('div', 'pp-live-host-copy');
    hostInfo.append(el('strong', '', state.displayName(stream.host)), el('small', 'pp-live-time', room + ' · ' + stream.storyTime));
    top.append(
        renderAvatar(stream.host, 'pp-post-avatar'),
        hostInfo,
        el('small', 'pp-live-badge' + (stream.ended ? ' is-ended' : ''), stream.ended ? '回放存档' : '● ON AIR'),
    );
    stage.append(frameCorners, top, el('h3', '', stream.title), el('p', 'pp-live-scene', stream.text));
    watchRead(stage, stream);

    const sectionHead = el('div', 'pp-divider-ribbon');
    sectionHead.append(starGlyphSvg(), el('span', '', '直播间实时弹幕'), starGlyphSvg());
    body.append(stage, sectionHead);

    const roomItems = state.activity.filter(r => r.room === room);
    const scopeKey = 'live:' + room;
    const batches = foldState?.get(scopeKey) || 0;
    let startIdx = 0;
    if (roomItems.length > 10) {
        const keep = 7 + batches * 12;
        startIdx = Math.max(0, roomItems.length - keep);
    }
    if (startIdx > 0) {
        const hidden = roomItems.slice(0, startIdx);
        body.append(makeFoldButton(
            '展开更早的 ' + hidden.length + ' 段镜头与弹幕',
            floorSpanLabel(hidden),
            false,
            () => {
                const prev = body.scrollHeight;
                foldState?.set(scopeKey, batches + 1);
                render();
                body.scrollTop += Math.max(0, body.scrollHeight - prev);
            },
        ));
    } else if (batches > 0 && roomItems.length > 10) {
        body.append(makeFoldButton('收起早期镜头记录', '', true, () => { foldState?.delete(scopeKey); render(); }));
    }

    const renderBullet = (author, text, mine = false) => {
        const pill = el('div', 'pp-bullet' + (mine ? ' is-mine' : ''));
        const badge = el('span', 'pp-bullet-author', mine ? author : state.displayName(author));
        badge.dataset.slot = String(hashStr(author) % 8);
        pill.append(badge, el('span', 'pp-bullet-text', text));
        return pill;
    };

    const danmakuWrap = el('div', 'pp-danmaku-wrap');
    for (const s of roomItems.slice(startIdx)) {
        if (s.kind === 'bullet') {
            danmakuWrap.append(renderBullet(s.author, s.text, s.mine));
            continue;
        }
        const segment = el(s === stream ? 'div' : 'details', 'pp-replay');
        const when = s.storyTime + (s.floor === null || s.floor === undefined ? '' : ' · #' + s.floor + ' 楼');
        if (s === stream) segment.append(el('small', 'pp-replay-tag', '当前画面 · ' + when));
        else segment.append(el('summary', '', when + ' · 镜头回顾'), el('p', 'pp-replay-scene', s.text));
        if (s !== stream) watchRead(segment, s);
        danmakuWrap.append(segment);
        for (const b of s.bullets) danmakuWrap.append(renderBullet(b.author, b.text, false));
    }
    body.append(danmakuWrap);

    if (stream.ended || !enabled(ctx) || channels(ctx).live === false) return;
    const form = el('form', 'pp-form'), input = el('textarea');
    input.rows = 1; input.placeholder = '发一条弹幕飘过…'; input.setAttribute('aria-label', '弹幕');
    const dk = JSON.stringify(['live', room]);
    input.value = drafts.get(dk) || '';
    input.oninput = () => drafts.set(dk, input.value);
    input.onkeydown = sendOnEnter;
    const sendBtn = el('button', 'pp-send');
    sendBtn.type = 'submit';
    sendBtn.append(icon('send'), el('span', '', '发送'));
    form.append(input, sendBtn);
    form.onsubmit = e => {
        e.preventDefault();
        if (!input.value.trim()) return;
        sendEntry(ctx, { kind: 'bullet', mine: true, room, author: ctx.name1 || '我', text: input.value.trim() });
        drafts.delete(dk); save(); render(); body.scrollTop = body.scrollHeight; compose.querySelector('textarea')?.focus();
    };
    compose.append(form);
}
