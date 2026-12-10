import { key } from './records.js';
import { el, button, icon } from './elements.js';
import { enabled, channels, setNextTime, setDestination, setTodoDecision } from './directory.js';
import { hashStr, renderAvatar } from './art.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const TIME_PRESETS = ['片刻之后', '一小时后', '今晚入夜', '次日清晨', '三天后', '周末'];

function svgNode(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
}

function shortPlaceLabel(name = '') {
    const clean = String(name).trim();
    const parts = clean.split(/[·›/\s]+/).filter(Boolean);
    const tail = parts.at(-1) || clean;
    return Array.from(tail).length > 7 ? Array.from(tail).slice(0, 6).join('') + '…' : tail;
}

export function renderTimeApp(body, ctx, state, render, openMap, foldState) {
    const scene = state.scene ?? { storyTime: '', location: '', note: '', history: [], nextTime: '' };

    // 1. Current Story Spacetime Card
    const hero = el('section', 'pp-card-panel pp-chrono-hero');
    const topRow = el('div', 'pp-chrono-top');
    topRow.append(
        el('span', 'pp-chrono-kicker', scene.floor != null ? '当前剧情时刻 · #' + scene.floor + ' 楼同步' : '当前剧情时刻'),
    );
    const mainTime = el('div', 'pp-chrono-now', scene.storyTime || '尚待剧情同步');
    hero.append(topRow, mainTime);

    const locBar = button('', () => openMap(), 'pp-chrono-loc');
    locBar.title = '打开场域地图';
    locBar.append(
        icon('map-pin'),
        el('span', '', scene.location || '地点待下一轮测绘'),
        icon('chevron-right'),
    );
    hero.append(locBar);
    if (scene.note) hero.append(el('p', 'pp-chrono-note', scene.note));
    body.append(hero);

    // 2. Next-Reply Time Fast-Forward Card
    const skipPanel = el('section', 'pp-card-panel pp-skip-panel');
    const head = el('div', 'pp-panel-head');
    const statusPill = el('small', 'pp-skip-badge' + (scene.nextTime ? ' is-armed' : ''), scene.nextTime ? '已预约下轮生效' : '默认自然推进');
    head.append(icon('forward'), el('strong', '', '下一次回复时间快进'), statusPill);

    const desc = el('p', 'pp-skip-hint', '设定后仅对下一次回复生效，收到回复自动清空；留空则按发送框内容或 AI 理解自然推进。');

    const inputRow = el('div', 'pp-skip-input-row');
    const input = el('input');
    input.type = 'text';
    input.maxLength = 80;
    input.placeholder = '留空不干预，例如：次日清晨七点 / 两小时后…';
    input.value = scene.nextTime || '';
    input.setAttribute('aria-label', '下一次回复时间快进目标');

    const clearBtn = button('清空', () => {
        setNextTime(ctx, '');
        ctx.saveMetadataDebounced();
        render();
    }, 'pp-chip-btn');
    clearBtn.hidden = !scene.nextTime;

    const commit = value => {
        const trimmed = value.trim();
        setNextTime(ctx, trimmed);
        ctx.saveMetadataDebounced();
        const armed = !!trimmed;
        statusPill.textContent = armed ? '已预约下轮生效' : '默认自然推进';
        statusPill.classList.toggle('is-armed', armed);
        clearBtn.hidden = !armed;
        for (const chip of presets.querySelectorAll('button')) {
            chip.setAttribute('aria-pressed', String(chip.dataset.preset === trimmed));
        }
    };

    input.oninput = () => commit(input.value);
    inputRow.append(input, clearBtn);

    const presets = el('div', 'pp-skip-presets');
    for (const label of TIME_PRESETS) {
        const chip = button(label, () => {
            const next = input.value.trim() === label ? '' : label;
            input.value = next;
            commit(next);
        }, 'pp-preset-chip');
        chip.dataset.preset = label;
        chip.setAttribute('aria-pressed', String(scene.nextTime === label));
        presets.append(chip);
    }

    skipPanel.append(head, inputRow, presets, desc);
    body.append(skipPanel);

    // 3. Story Spacetime Footprint Timeline
    const history = [...(scene.history ?? [])].reverse();
    if (!history.length) return;

    const secTitle = el('div', 'pp-board-header');
    secTitle.append(icon('clock'), el('h3', 'pp-section-title', '时空足迹纪要'));
    body.append(secTitle);

    const scopeKey = 'chrono:history';
    const batches = foldState?.get(scopeKey) || 0;
    const limit = history.length > 12 ? 10 + batches * 14 : history.length;
    const list = el('div', 'pp-chrono-timeline');

    for (const item of history.slice(0, limit)) {
        const row = el('article', 'pp-chrono-step');
        const headLine = el('div', 'pp-chrono-step-top');
        headLine.append(
            el('strong', '', item.storyTime || '时刻未详'),
            el('small', '', item.floor != null ? '#' + item.floor + ' 楼' : ''),
        );
        row.append(headLine);
        if (item.location) row.append(el('div', 'pp-chrono-step-loc', item.location));
        if (item.note) row.append(el('p', 'pp-chrono-step-note', item.note));
        list.append(row);
    }
    body.append(list);

    if (limit < history.length) {
        const more = button('展开更早的 ' + (history.length - limit) + ' 条足迹', () => {
            foldState?.set(scopeKey, batches + 1);
            render();
        }, 'pp-fold-bar');
        body.append(more);
    }
}

export function renderMapApp(body, ctx, state, selectedPlace, onSelectPlace, openTime) {
    const scene = state.scene ?? { storyTime: '', location: '', places: [] };
    const places = scene.places ?? [];

    // Top Time & Current Sector Ribbon
    const bar = el('div', 'pp-map-topbar');
    const timeChip = button('', () => openTime(), 'pp-map-time-pill');
    timeChip.title = '前往时间与快进设置';
    timeChip.append(
        icon('clock'),
        el('span', '', scene.storyTime || '时间待同步'),
        scene.nextTime ? el('em', 'pp-map-skip-tag', '快进: ' + scene.nextTime) : '',
    );
    bar.append(timeChip, el('small', 'pp-map-count', places.length ? places.length + ' 处已知地点' : '待测绘'));
    body.append(bar);
    if (scene.destination) {
        const pending = el('div', 'pp-route-pending');
        pending.append(el('strong', '', '下一轮前往 · ' + scene.destination.name), button('取消前往', () => {
            setDestination(ctx, '');
            ctx.saveMetadataDebounced();
            onSelectPlace(scene.destination.name);
        }, 'pp-chip-btn'));
        body.append(pending);
    }

    if (!places.length) {
        const empty = el('div', 'pp-empty');
        empty.append(icon('compass'), el('p', '', '尚未收录场景地点。推进下一轮剧情或点右上角重刷本楼，将自动生成当前区域地图。'));
        body.append(empty);
        return;
    }

    const activeName = places.some(p => p.name === selectedPlace)
        ? selectedPlace
        : (places.find(p => p.current)?.name || places[0].name);

    // Minimalist Architectural SVG Node Map
    const mapCard = el('section', 'pp-map-board');
    const svg = svgNode('svg', {
        viewBox: '0 0 340 216',
        class: 'pp-map-svg',
        role: 'img',
        'aria-label': '剧情场域方位图',
    });

    // Subtle radar grid & crosshair lines
    svg.append(
        svgNode('line', { x1: '170', y1: '14', x2: '170', y2: '202', stroke: 'currentColor', 'stroke-opacity': '0.1', 'stroke-width': '1' }),
        svgNode('line', { x1: '18', y1: '108', x2: '322', y2: '108', stroke: 'currentColor', 'stroke-opacity': '0.1', 'stroke-width': '1' }),
        svgNode('ellipse', { cx: '170', cy: '108', rx: '64', ry: '42', fill: 'none', stroke: 'currentColor', 'stroke-opacity': '0.16', 'stroke-dasharray': '2.5 3.5', 'stroke-width': '1' }),
        svgNode('ellipse', { cx: '170', cy: '108', rx: '124', ry: '78', fill: 'none', stroke: 'currentColor', 'stroke-opacity': '0.12', 'stroke-width': '1' }),
    );

    // Compass N indicator at top-right
    const compassGroup = svgNode('g', { transform: 'translate(314, 24)', opacity: '0.55' });
    compassGroup.append(
        svgNode('path', { d: 'M0 -8 L2.6 2 L0 0 L-2.6 2 Z', fill: 'currentColor' }),
        svgNode('circle', { cx: '0', cy: '0', r: '10', fill: 'none', stroke: 'currentColor', 'stroke-width': '0.8', 'stroke-opacity': '0.45' }),
    );
    svg.append(compassGroup);

    const visibleNodes = places.slice(0, 7);
    const currentNode = visibleNodes.find(p => p.current) || visibleNodes[0];
    const others = visibleNodes.filter(p => p !== currentNode);

    const coords = new Map();
    coords.set(currentNode.name, { x: 170, y: 108 });

    others.forEach((p, idx) => {
        const h = hashStr(p.name + ':' + (p.area || ''));
        const baseAngle = (idx / Math.max(1, others.length)) * Math.PI * 2 - Math.PI / 2.6;
        const jitter = ((h % 100) / 100 - 0.5) * 0.34;
        const angle = baseAngle + jitter;
        const ring = idx % 2 === 0 ? 0.72 : 0.96;
        const rx = 114 * ring;
        const ry = 70 * ring;
        const x = Math.max(44, Math.min(296, Math.round(170 + Math.cos(angle) * rx)));
        const y = Math.max(32, Math.min(184, Math.round(108 + Math.sin(angle) * ry)));
        coords.set(p.name, { x, y });
    });

    // Route lines from center to surrounding places
    const routesLayer = svgNode('g', { class: 'pp-map-routes' });
    const centerPt = coords.get(currentNode.name);
    for (const p of others) {
        const pt = coords.get(p.name);
        const isSel = p.name === activeName;
        routesLayer.append(svgNode('line', {
            x1: centerPt.x,
            y1: centerPt.y,
            x2: pt.x,
            y2: pt.y,
            stroke: 'currentColor',
            'stroke-width': isSel ? '1.35' : '0.95',
            'stroke-opacity': isSel ? '0.52' : '0.22',
            'stroke-dasharray': isSel ? 'none' : '2.5 3.5',
        }));
    }
    svg.append(routesLayer);

    // Interactive Nodes
    for (const p of visibleNodes) {
        const pt = coords.get(p.name);
        const isSel = p.name === activeName;
        const g = svgNode('g', {
            class: 'pp-map-node' + (p.current ? ' is-current' : '') + (isSel ? ' is-selected' : ''),
            transform: `translate(${pt.x}, ${pt.y})`,
        });
        g.style.cursor = 'pointer';
        g.addEventListener('click', () => onSelectPlace(p.name));

        // Larger invisible hit target for easy touch
        g.append(svgNode('circle', { cx: '0', cy: '0', r: '18', fill: 'transparent' }));

        if (p.current) {
            g.append(svgNode('circle', { cx: '0', cy: '0', r: '11.5', class: 'pp-map-halo' }));
        } else if (isSel) {
            g.append(svgNode('circle', { cx: '0', cy: '0', r: '9.5', class: 'pp-map-sel-ring' }));
        }

        g.append(svgNode('circle', {
            cx: '0',
            cy: '0',
            r: p.current ? '5.2' : isSel ? '4.4' : '3.6',
            class: 'pp-map-dot',
        }));

        if (p.who?.length) {
            g.append(svgNode('circle', { cx: '5.5', cy: '-5.5', r: '2.3', class: 'pp-map-who-pip' }));
        }

        const labelY = pt.y > 148 ? -12 : 16;
        const text = svgNode('text', {
            x: '0',
            y: String(labelY),
            'text-anchor': 'middle',
            class: 'pp-map-label',
        });
        text.textContent = shortPlaceLabel(p.name);
        g.append(text);
        svg.append(g);
    }

    mapCard.append(svg);
    body.append(mapCard);

    // Place Dossier Cards (Selected first or highlighted in place)
    const listWrap = el('div', 'pp-place-list');
    for (const p of [...places].sort((a, b) => Number(b.name === activeName) - Number(a.name === activeName))) {
        const isSel = p.name === activeName;
        const card = el('article', 'pp-place-card' + (isSel ? ' is-selected' : '') + (p.current ? ' is-current' : ''));
        card.onclick = () => { if (activeName !== p.name) onSelectPlace(p.name); };

        const head = el('div', 'pp-place-head');
        const titleGroup = el('div', 'pp-place-title');
        titleGroup.append(icon('map-pin'), el('strong', '', p.name));
        if (p.current) titleGroup.append(el('span', 'pp-place-now-badge', '当前所在'));
        head.append(titleGroup);
        if (p.area) head.append(el('small', 'pp-place-area', p.area));
        card.append(head);

        if (p.who?.length) {
            const whoRow = el('div', 'pp-place-who');
            for (const person of p.who) {
                const pill = el('span', 'pp-place-person');
                pill.append(renderAvatar(person, 'pp-mini-avatar'), el('span', '', state.displayName(person)));
                whoRow.append(pill);
            }
            card.append(whoRow);
        }

        if (p.status) card.append(el('p', 'pp-place-status', p.status));
        if (!p.current) {
            const chosen = scene.destination?.name === p.name;
            const move = button(chosen ? '已选为目的地' : '下一轮前往', event => {
                event.stopPropagation();
                setDestination(ctx, p.name);
                ctx.saveMetadataDebounced();
                onSelectPlace(p.name);
            }, 'pp-chip-btn pp-route-button');
            move.disabled = chosen || !enabled(ctx);
            move.setAttribute('aria-label', (chosen ? '已选目的地：' : '下一轮前往：') + p.name);
            if (!enabled(ctx)) move.title = '开启随身手机后可选择目的地';
            card.append(move);
        }
        listWrap.append(card);
    }
    body.append(listWrap);
}

export function renderTodos(body, ctx, state, render, folds, watchRead) {
    if (!state.todos.length) {
        const empty = el('div', 'pp-empty');
        const hint = enabled(ctx) && channels(ctx).todo !== false
            ? '继续一轮剧情，或重刷本楼手机。这里会写清眼前发生了什么，以及你可以先做哪件事。'
            : '在手机设置里开启随身手机和「剧情待办」，即可随剧情整理主线和支线。';
        empty.append(icon('checklist'), el('p', '', hint));
        body.append(empty);
        return;
    }
    const active = state.todos.filter(t => !t.done && !t.dormant && t.decision !== '放弃');
    const restoreFocus = (task, value) => {
        setTodoDecision(ctx, task.id, value);
        ctx.saveMetadataDebounced();
        render();
        [...body.querySelectorAll('[data-task-id]')].find(node => node.dataset.taskId === task.id && node.offsetHeight)?.focus({preventScroll:true});
    };
    function row(task) {
        const card = el('article', 'pp-todo-row');
        card.dataset.taskId = task.id;
        card.tabIndex = -1;
        const chosen = task.decision === '优先';
        const title = el('div', 'pp-todo-title');
        title.append(el('strong', '', task.title), el('small', '', '#' + task.floor + ' 楼'));
        card.append(title);
        const facts = el('dl', 'pp-todo-facts');
        for (const [label, value] of [
            ['本楼原文', task.evidence || '旧记录 · 未核对原文'], ['起因', task.cause], ['进展', task.summary], ['已知影响', task.effect],
            ['下一步', !task.done && task.next], ['如果暂缓', !task.done && task.stakes],
        ]) {
            if (!value) continue;
            const description = el('dd', '', value);
            if (label === '起因' && Number.isInteger(task.causeFloor) && task.causeFloor !== task.floor) {
                description.append(el('small', 'pp-origin-floor', ' #' + task.causeFloor + ' 楼'));
            }
            facts.append(el('dt', '', label), description);
        }
        card.append(facts);
        const actions = el('div', 'pp-actions');
        if (task.done && ctx.chatMetadata[key]?.finishedTodos?.includes(task.id)) actions.append(button('撤销手动完成', () => restoreFocus(task, '撤销完成'), 'pp-chip-btn'));
        else if (!task.done && task.decision === '放弃') actions.append(button('恢复待办', () => restoreFocus(task, ''), 'pp-chip-btn'));
        else if (!task.done) {
            const priority = button(chosen ? '已优先 · 取消' : '优先推进', () => restoreFocus(task, chosen ? '' : '优先'), 'pp-chip-btn');
            priority.setAttribute('aria-pressed', String(chosen));
            if (!task.dormant) actions.append(priority);
            actions.append(button('标记完成', () => restoreFocus(task, '完成'), 'pp-chip-btn'), button('放弃', () => restoreFocus(task, '放弃'), 'pp-chip-btn'));
        }
        if (actions.childElementCount) card.append(actions);
        watchRead(card, task);
        return card;
    }
    body.append(el('p', 'pp-plan-hint', '正文明确收尾的事项归入已完成。连续三轮没有进展的事项收进「暂无线索」，有新进展时再显示。'));
    for (const track of ['主线', '支线']) {
        const tasks = active.filter(t => t.track === track).sort((a,b) => Number(b.decision === '优先') - Number(a.decision === '优先'));
        if (tasks.length) body.append(el('h3', 'pp-section-title', track), ...tasks.map(row));
    }
    for (const name of ['暂无线索','已放弃','已完成']) {
        const tasks = state.todos.filter(t => name === '已完成' ? t.done : name === '暂无线索' ? t.dormant && t.decision !== '放弃' : !t.done && t.decision === '放弃');
        if (!tasks.length) continue;
        const archive = el('details', 'pp-todo-archive');
        const summary = el('summary', '', name + '（' + tasks.length + '）');
        archive.open = !!folds.get(name);
        archive.ontoggle = () => { if (archive.isConnected) folds.set(name, archive.open); };
        archive.append(summary, ...tasks.map(row));
        body.append(archive);
    }
}
