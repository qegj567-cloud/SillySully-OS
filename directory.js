import { key, labels, floorRows, ledger, format, postId, diaryInstruction, pendingActions, storyActionGuide, groupRosters, includesPlayer, isPlayerName, groupInstruction, dmInstruction, validInboxRow } from './records.js';
import { todoGuide, visibleTodos } from './planner.js';

export const enabled = ctx => ctx.extensionSettings[key]?.enabled === true;
export const epoch = ctx => ctx.extensionSettings[key]?.epoch;
export const channels = ctx => ctx.chatMetadata[key]?.channels ?? {};
export const local = ctx => ctx.chatMetadata[key] ??= {};
export function setRemark(ctx, name, value) {
    const state = phoneState(ctx), target = state.rename(name);
    const meta = local(ctx);
    meta.remarks = (meta.remarks ?? []).filter(([id]) => state.rename(id) !== target);
    if (value.trim()) meta.remarks.push([target, value.trim()]);
}
export function mergeIdentities(ctx, selected, primary) {
    const state = phoneState(ctx);
    const names = new Set(selected);
    if (names.size < 2 || !names.has(primary) || [...names].some(n => !state.dmNames.includes(n))) return false;
    const meta = local(ctx);
    const keptRemark = state.remark(primary) || [...names].map(state.remark).find(Boolean);
    meta.remarks = (meta.remarks ?? []).filter(([id]) => !names.has(state.rename(id)));
    if (keptRemark) meta.remarks.push([primary, keptRemark]);
    const links = new Map(meta.mergedNames ?? []);
    for (const [alias, target] of links) if (names.has(state.rename(target))) links.set(alias, primary);
    for (const name of names) if (name !== primary) links.set(name, primary);
    links.delete(primary);
    meta.mergedNames = [...links];
    return true;
}
export function setFollowing(ctx, author, value) {
    const meta = local(ctx);
    const names = new Set(phoneState(ctx).following);
    if (value) names.add(author);
    else names.delete(author);
    meta.following = [...names];
}

export function setDiarySubscription(ctx, author, subscribe) {
    const state = phoneState(ctx);
    const name = state.rename(author.trim());
    if (!name) return;
    const authors = new Set(state.diaryAuthors);
    if (subscribe) authors.add(name); else authors.delete(name);
    local(ctx).diaryAuthors = [...authors];
}

export function setNextTime(ctx, value) {
    const meta = local(ctx);
    const trimmed = String(value ?? '').trim();
    if (trimmed) meta.nextTime = trimmed;
    else delete meta.nextTime;
}

export function setDestination(ctx, name) {
    const meta = local(ctx);
    if (!name) delete meta.destination;
    else if (phoneState(ctx).scene.places.some(p => p.name === name && !p.current)) {
        meta.destination = { name, id: ctx.uuidv4() };
    }
}

export function finishTravel(meta, requested) {
    if (!requested || meta.destination?.id !== requested.id) return false;
    delete meta.destination;
    return true;
}

export function setTodoDecision(ctx, id, decision) {
    const task = phoneState(ctx).todos.find(t => t.id === id);
    if (task && decision === '撤销完成' && ctx.chatMetadata[key]?.finishedTodos?.includes(id)) {
        local(ctx).finishedTodos = ctx.chatMetadata[key].finishedTodos.filter(n => n !== id);
        return;
    }
    if (!task || task.done || !['完成','优先','放弃',''].includes(decision)) return;
    const meta = local(ctx);
    if (decision === '完成') meta.finishedTodos = [...new Set([...(meta.finishedTodos ?? []), id])];
    const abandoned = new Set(meta.abandonedTodos);
    if (decision === '放弃') abandoned.add(id); else abandoned.delete(id);
    meta.abandonedTodos = [...abandoned];
    if (decision === '优先') meta.priorityTodo = id;
    else if (meta.priorityTodo === id) delete meta.priorityTodo;
}

export function timeSkipPrompt(nextTime) {
    const target = String(nextTime ?? '').trim();
    if (!target) return '';
    return '【时间推进指令】玩家指定本轮回复将剧情时间快进至：「' + target.replaceAll('{{', '\\u007b\\u007b').replaceAll('}}', '\\u007d\\u007d') + '」。请让本轮正文自然衔接或过渡到该时间点展开（若玩家本轮发送框正文中另有更具体的时刻或行动补充，则与之配合为准），并同步将手机里的剧情时间、地点动态与场外消息推进至该时刻。';
}

export function phoneState(ctx, skipFloor = -1) {
    const meta = ctx.chatMetadata[key] ?? {};
    const people = new Map(), rows = [], activity = [], rawScenes = [], todoUpdates = [];
    const removed = new Set(meta.removedGroups);
    const corrections = new Map((meta.corrections ?? []).map(c => [c.original, c]));
    const correctedNames = new Map((meta.corrections ?? []).map(c => [c.name, c]));
    let initialized = false;
    const visibleRecords = floorRows(ctx, skipFloor);
    const groups = groupRosters(visibleRecords, meta);
    const memberGroups = new Set([...groups.values()].filter(g => includesPlayer(g, ctx.name1)).map(g => g.name));
    for (const row of visibleRecords) {
        if (row.kind === 'directory') {
            if (row.identityVersion && row.epoch && row.epoch === epoch(ctx)) initialized = true;
            for (const c of row.contacts) {
                const override = corrections.get(c.name) ?? correctedNames.get(c.name);
                const original = override?.original ?? c.name;
                people.set(original, { ...c, ...override, original, floor: row.floor, edited: !!override });
            }
        } else if (row.kind === 'scene') {
            rawScenes.push(row);
        } else if (row.kind === 'todo') {
            if (!row.evidence || ctx.chat[row.floor]?.mes?.includes(row.evidence)) todoUpdates.push(row);
        } else if (['live', 'bullet', 'mind', 'diary'].includes(row.kind)) {
            activity.push(row);
        } else if (Object.hasOwn(labels, row.kind) && !(row.kind === 'group' && removed.has(row.thread))) {
            rows.push(row);
        }
    }
    const aliases = new Map(), accounts = new Map();
    for (const p of [...people.values()].sort((a,b) => Number(a.edited) - Number(b.edited))) {
        aliases.set(p.original, p.name);
        for (const alias of p.aliases ?? []) aliases.set(alias, p.name);
        for (const a of p.accounts ?? []) accounts.set(a.name, { owner: p.name, type: a.type });
    }
    // A standalone legacy card named after an alias must not undo an explicit identity link.
    for (const p of people.values()) for (const alias of p.aliases ?? []) if (!accounts.has(alias)) aliases.set(alias, p.name);
    const links = new Map(meta.mergedNames ?? []);
    const baseName = name => accounts.has(name) ? name : aliases.get(name) ?? name;
    const rename = name => {
        const seen = new Set();
        while (!seen.has(name)) {
            seen.add(name);
            const next = links.get(name) ?? links.get(baseName(name)) ?? baseName(name);
            if (next === name) break;
            name = next;
        }
        return name;
    };
    for (const r of activity) {
        if (r.author && !r.mine) r.author = rename(r.author);
        if (r.kind === 'live') {
            r.host = rename(r.host);
            r.bullets = r.bullets.map(b => ({ ...b, author: rename(b.author) }));
        }
    }
    for (const row of rows) {
        if (row.kind === 'post' && !row.replyTo) row.postId = postId(row);
        if (!row.mine) row.author = rename(row.author);
        if (row.kind === 'dm') row.thread = rename(row.thread);
        if (accounts.has(row.author)) {
            const account = accounts.get(row.author);
            if (rename(account.owner) !== row.author) row.account = { ...account, owner: rename(account.owner) };
        }
    }
    const following = [...new Set((meta.following ?? []).map(rename))];
    const roots = new Set(rows.filter(r => r.postId && !r.replyTo).map(r => r.postId));
    const visible = rows.filter(r => (!r.replyTo || roots.has(r.replyTo)) && validInboxRow(r, ctx.name1));
    for (const row of visible) if (row.kind === 'dm' && !row.mine) row.thread = row.author;
    const byName = new Map();
    for (const person of people.values()) {
        const name = rename(person.name);
        if (accounts.has(name) && rename(accounts.get(name).owner) !== name) continue;
        const list = byName.get(name) ?? [];
        list.push(person);
        byName.set(name, list);
    }
    const contacts = [...byName].map(([name, list]) => {
        const primary = list.find(p => p.name === name) ?? list[0];
        const allAliases = list.flatMap(p => [p.name, ...(p.aliases ?? [])]);
        const allAccounts = list.flatMap(p => p.accounts ?? []).filter(a => rename(a.name) !== name);
        return { ...primary, name, aliases: [...new Set(allAliases)].filter(a => a !== name && rename(a) === name),
            accounts: [...new Map(allAccounts.map(a => [a.name, a])).values()] };
    });
    const dmNames = [...new Set([...contacts.map(c => c.name), ...visible.filter(r => r.kind === 'dm').map(r => r.thread), ...(meta.manualDms ?? []).map(rename)])];
    if (!dmNames.length && ctx.name2) dmNames.push(rename(ctx.name2));
    const mergedNames = [...links].map(([alias, target]) => [alias, rename(target)]).filter(([alias, target]) => alias !== target && dmNames.includes(target));
    const targets = [...new Map((meta.targets ?? []).map(p => [rename(p.name), { ...p, name: rename(p.name) }])).values()];
    const unreadComments = new Set(visible.filter(r => r.replyTo && r.unread && !r.mine).map(r => r.replyTo));
    const remarks = new Map((meta.remarks ?? []).map(([id, value]) => [rename(id), value]));
    const remark = name => remarks.get(rename(name)) ?? '';
    const displayName = name => remark(name) || name;

    const placeMap = new Map();
    const sceneHistory = [];
    let currentTime = '', currentLocation = '', currentNote = '', currentSceneFloor = null;
    for (const s of rawScenes) {
        if (s.storyTime) currentTime = s.storyTime;
        if (s.location) currentLocation = s.location;
        if (s.note || s.location || s.storyTime) currentNote = s.note || currentNote;
        if (s.floor !== undefined) currentSceneFloor = s.floor;
        if (s.storyTime || s.location) {
            sceneHistory.push({ floor: s.floor, storyTime: s.storyTime || currentTime, location: s.location || currentLocation, note: s.note || '' });
        }
        for (const p of s.places ?? []) {
            const prev = placeMap.get(p.name);
            placeMap.set(p.name, {
                name: p.name,
                area: p.area || prev?.area || '',
                who: [...new Set((p.who ?? []).map(rename))],
                status: p.status || prev?.status || '',
                floor: s.floor,
            });
        }
    }
    if (!currentTime) {
        const fallbackTime = [...activity].reverse().find(r => r.storyTime)?.storyTime;
        if (fallbackTime) currentTime = fallbackTime;
    }
    if (currentLocation) {
        const existingLoc = placeMap.get(currentLocation);
        placeMap.set(currentLocation, {
            name: currentLocation,
            area: existingLoc?.area || '当前区域',
            who: existingLoc?.who ?? [],
            status: existingLoc?.status || currentNote || '当前所在位置',
            floor: currentSceneFloor,
        });
    }
    const places = [...placeMap.values()].map(p => ({ ...p, current: !!currentLocation && p.name === currentLocation }));
    places.sort((a, b) => Number(b.current) - Number(a.current) || (b.floor ?? -1) - (a.floor ?? -1));
    let storyTime = '';
    const floorTimes = new Map(rawScenes.filter(s => s.storyTime).map(s => [s.floor,s.storyTime]));
    const timesByFloor = new Map();
    for (let floor = 0; floor < ctx.chat.length; floor++) {
        storyTime = floorTimes.get(floor) || storyTime;
        if (storyTime) timesByFloor.set(floor, storyTime);
    }
    for (const row of visible) if (row.storyTime == null) row.storyTime = timesByFloor.get(row.floor) || '';
    const scene = { storyTime: currentTime, location: currentLocation, note: currentNote, floor: currentSceneFloor, history: sceneHistory, places, nextTime: (meta.nextTime || '').trim() };
    scene.destination = places.some(p => !p.current && p.name === meta.destination?.name) ? meta.destination : undefined;
    const todos = visibleTodos(todoUpdates, meta, ctx.chat.map((m,i) => !m.is_system && !m.is_user && i !== skipFloor ? i : -1).filter(i => i >= 0).slice(-3));

    const diaryAuthors = [...new Set((meta.diaryAuthors ?? []).map(rename))];
    const diaryAliases = [...new Set([...aliases.keys(), ...links.keys()])].map(name => [name, rename(name)]).filter(([name, target]) => name !== target && diaryAuthors.includes(target));
    const actions = pendingActions(ctx, visible, skipFloor);
    return { rows: visible, memberGroups, initialized, contacts, dmNames, mergedNames, rename, remark, displayName, unreadComments, groups: [...groups.values()].map(g => ({ name: g.name, members: [...new Set(g.members.map(n => isPlayerName(n, ctx.name1) ? ctx.name1.trim() : rename(n)))] })), removed: [...removed], following, targets, activity, scene, todos, actions, diaryAuthors, diaryAliases };
}

export function phoneContext(state, forStory = true) {
    const directory = {};
    if (state.contacts.length) directory.contacts = state.contacts.map(({ name, setting, source, original, aliases, accounts }) => ({ name, setting, source, aliases, accounts, ...(name !== original && { previously: original }) }));
    if (state.groups.length) directory.groups = state.groups.map(g => ({ ...g, 玩家已入群: state.memberGroups?.has(g.name) ?? false }));
    if (state.removed.length) directory.deletedGroups = state.removed;
    if (state.mergedNames?.length) directory['玩家合并的账号（旧称、保留姓名）'] = state.mergedNames;
    const json = JSON.stringify(directory).replaceAll('{{', '\\u007b\\u007b').replaceAll('}}', '\\u007d\\u007d');
    const extras = state.activity.map(({ time, unread, ...row }) => row);
    const todos = state.todos?.map(({ id, track, title, cause, causeFloor, summary, effect, stakes, next, done, dormant, decision, floor }) =>
        ({ id, track, title, cause:cause || undefined, causeFloor, summary, effect:effect || undefined, stakes:stakes || undefined, next:done || dormant ? undefined : next, done, dormant:dormant || undefined, decision, floor }));
    const worldSnap = (state.scene?.storyTime || state.scene?.location || state.scene?.places?.length)
        ? '当前剧情时空与已知地点：' + JSON.stringify({
            storyTime: state.scene.storyTime,
            location: state.scene.location,
            places: state.scene.places.map(({ name, area, who, status, current }) => ({ name, area, who, status, ...(current && { current: true }) })),
        }).replaceAll('{{', '\\u007b\\u007b').replaceAll('}}', '\\u007d\\u007d')
        : '';
    const actions = forStory ? state.actions ?? [] : [];
    return [Object.keys(directory).length && '手机通讯录（以用户校正为准；已删除群聊不得重建）：' + json, worldSnap, ledger(state.rows, actions),
        todos?.length && '手机待办（done 已结案；dormant 仅供回看，不主动续写。只推进正文有依据的未结事项）：' + JSON.stringify(todos).replaceAll('{{','\\u007b\\u007b').replaceAll('}}','\\u007d\\u007d'),
        extras.length && '以下为手机里的内容。心声和日记仅供玩家私下查看，其他角色不知情；正文继续眼前剧情。直播观众只知公开播出的部分。\n' + JSON.stringify(extras).replaceAll('{{','\\u007b\\u007b').replaceAll('}}','\\u007d\\u007d'),
        actions.length && storyActionGuide].filter(Boolean).join('\n\n');
}

export function outputInstruction(turn) {
    const available = Object.keys(labels).filter(k => turn.channels[k] !== false);
    const parts = [format, '本轮允许生成的消息类别：' + (available.join('、') || '无') + '。'];
    if (available.includes('dm')) parts.push(dmInstruction(turn.playerName) + ' 对于 dm，author 和 thread 都填写同一个发信角色的账号名；recipient 填玩家姓名。');
    parts.push('私聊群聊可用 [语音] 转写、[图片] 画面描述、[表情] 表情、[转账] 金额和备注作为 text。按人物和场景偶尔发送。');
    if (turn.commentWindow != null) parts.push('只评论距本楼不超过 ' + turn.commentWindow + ' 楼的帖子，更早的帖子保留供阅读。');
    parts.push('本名、昵称、头衔默认归属同一角色同一账号，统一沿用通讯录标准姓名；仅在设定或档案标明独立大号、小号、身份号时启用对应马甲。私聊与群聊须有真人碎片化打字感，拒绝书面长段独白：善用 text 字符串数组拆分连发短气泡，写出停顿、追问、秒回的急切、故作冷淡的克制、欲言又止的改口或简短反应，贴合各自性格与亲疏分寸，口吻自然适配当前故事世界观。玩家刚发的消息应结合收件人是否有机会阅读及本轮正文决定怎样回应；若已当面回应或暂时无法查看，不要重复或强造回信。');
    if (available.includes('group') || available.includes('post')) {
        parts.push('这始终是用户本人的手机。即便正文里无人碰手机或正处二人独处，正常剧情楼层也应让场外世界自行运转：群友闲聊吐槽、路人吃瓜偶遇、地方传闻发酵、前帖后续推进，避免复读旧信息。严守信息边界——场外账号只知道亲历、公开或有合理渠道获知的事，私密主线谈话绝不凭空外泄；这些消息留在手机里，不强行安排正文角色掏手机。', turn.quietAllowed ? '上楼已有场外活动，若本楼仅是极短一瞬或适合留白，可偶尔安静。' : '本楼必须至少有一条新群消息或公开帖，不要继续空更。');
        if (turn.focus) parts.push('本楼场外切入点：' + turn.focus);
        if (available.includes('group')) parts.push(groupInstruction(turn.playerName), '群聊可写玩家所在群或未参与的第三方群，安排不同性格成员来回接话、拆台玩梗、歪楼或暗藏机锋；有合理关系依据时可在 groups 创建贴合剧情的新群并给出成员。');
        if (available.includes('post')) {
            parts.push('公开动态（kind:"post"）需展现鲜活网感与多元口吻：既有生活切片、吃瓜路人的半真半假传闻、暗戳戳意有所指的心情帖或熟人马甲小号试探，也有论坛讨论。论坛发帖与回帖仍用 kind:"post"，额外填写 forum（版面名）与 topic（有网感、悬念、吐槽或树洞风的主题标题；同一话题沿用同一对名字）；普通短帖省略这两个字段。在合适楼层轮换群聊、短帖与论坛，已有热帖可接着盖楼。');
            parts.push('新帖可设独特 postId，并安排其他账号在可见原帖下互动评论（同样 kind:"post"，用 replyTo 指向原帖 postId，text 只写接梗、追问、纠偏或拆台的评论内容）。');
            if (turn.following?.length) parts.push('玩家特别关注的账号（适时刷出动态，同时保留其他路人与社群声音）：' + JSON.stringify(turn.following));
        }
    }
    parts.push('同时在 JSON 顶层输出 scene 对象记录本楼结束时的剧情时空与周边地图：{"storyTime":"剧情内具体日期、时段或钟点（勿照抄现实系统时间）","location":"玩家当前所在具体地点","note":"一句简短环境氛围","places":[{"name":"地点名","area":"所属片区或方位","who":["已知在此处的角色，无则 []"],"status":"此处此刻的动向或传闻"}]}。places 含当前所在地点及 2 至 5 个剧情相关的周边或场外地点，随剧情推进自然更新各处状态。');
    if (turn.channels.group === false) parts.push('groups 留空。');
    if (turn.channels.todo !== false) parts.push(todoGuide + ' 顶层 todos 数组，每项含 id、track（主线或支线）、title、cause（起因）、summary（当前进展）、effect（已发生的影响）、next（可选行动）、stakes（如果暂缓的可能影响）、status（open 或 done）。新开或重提搁置事项另填 pendingEvidence（本楼仍待解决的原句）。缺乏依据的细节可省略。');
    if (turn.channels.diary !== false) parts.push(diaryInstruction(turn.diaryStyle, turn.diaryAuthors) + '放入 diaries 数组，每项含 author、title、style、storyTime（剧情日期或时段，可留空）、markdown。正文优先用按行排列的字符串数组，空行用空字符串。');
    if (turn.channels.live !== false) parts.push('按剧情当天或相对时段决定开播动态，定期让合适角色或场外主播开播、延续画面或自然下播。用 streams 数组，每项 {"room":"稳定的直播间名","host":"主播","storyTime":"剧情内日期或时段","title":"有吸引力的直播主题","scene":"镜头里刚发生的具体小动作、意外插曲、背景动静或微妙神态变化","status":"live 或 ended","bullets":[{"author":"风格鲜明的观众网名","text":"紧扣刚才画面的即时弹幕"}]}。弹幕需分化出不同性格（如真爱粉护航、乐子人起哄调侃、考据党抓细节、路人满头问号），观众不知镜头外秘密，不照抄现实系统时间；时段不合时允许无人开播。');
    if (turn.channels.live !== false && turn.liveDue) parts.push('手机里近期暂无直播片段。若当前剧情时段适合，本楼请呈现一个生动的直播小场面与几条不同性格观众的即时弹幕；无明确钟点时用“当天傍晚”等剧情时间。');
    if (turn.targets?.length) parts.push('仅为以下选定角色，结合本轮剧情与预设暗线，输出 thoughts 数组，每项 {"name":"指定姓名","text":"此刻私密内心独白"}。拒绝平淡复述正文动作，重点写出「表面克制/言行 vs 内心破防/真实波澜」的心口不一与反差感——咽回去的半句话、嘴硬心软、暗自吃味或反复回味某个小细节的悸动与计较。紧扣每个人的 focus，不代写用户本人；心声仅供玩家偷看，任何角色不得知晓。' + JSON.stringify(turn.targets));
    if (turn.first) {
        parts.push('这是开启后的首轮建档。盘点当前可见剧情中确实出场的角色，识别同名与别名，排除仅在背景设定提及的人。额外输出 contacts 数组，每项为 {"name":"角色姓名","sources":[1],"setting":"与该角色对应的条目设定摘要"}。sources 仅引用下列本轮已激活条目的编号。无对应条目时 sources 为 []，setting 留空；不要猜测。允许 contacts 为 []。');
        parts.push('每人只建一张档案，补充 aliases:["外号","旧称"]、accounts:[{"name":"账号昵称","type":"大号/小号/身份号的具体标注"}]；别名本身不能充当新账号，缺少依据时 accounts 留空。');
        if (turn.channels.group !== false) parts.push('依据已建立的人物关系填写符合剧情的群名及成员，无依据则 groups 留空。');
        parts.push('本轮世界书条目：\n' + (turn.catalog?.map((s, i) => (i + 1) + '. ' + s.label + ' ' + s.hint).join('\n') || '无'));
    }
    return parts.join('\n');
}

const focusPrompts = {
    group: [
        '熟人或同好群里的鲜活交锋：有人吐槽眼前糟心事或抛出奇葩求助，有人拆台接梗、顺嘴带出半截新八卦，气泡短促自然',
        '日常群聊的即时热闹：两三位成员围绕近期风吹草动各执一词，穿插抢话、简短感叹与欲言又止的暗中试探',
        '场外小群的生活切片：从一件身边小插曲歪楼到近期传闻，有人故作漫不经心打听消息，有人纠偏辟谣',
    ],
    post: [
        '公开广场的众生相短帖：路人吃瓜偶遇、带主观滤镜的半真半假传闻，或熟人暗戳戳意有所指的心情动态，可配一两条接梗或拆台评论',
        '广场日常切片与评论区互动：深夜碎碎念、微妙炫耀、目击吐槽或马甲小号暗中观察，让评论区出现追问细节或反差吐槽',
        '公开广场周边新鲜事：店铺与社团动向、路人随手记录的见闻，与角色不便当面说出口的隐晦短帖交错呈现',
    ],
    forum: [
        '地方或兴趣论坛的热门主题帖（使用 forum 和吸睛的标题党/树洞风 topic）：楼主抛出悬念或吐槽，回帖里有吃瓜群众、考据党或疑似熟人马甲下场盖楼',
        '论坛版面盖楼讨论（填写 forum 与 topic）：延续已有热帖或新开话题，让不同立场的网友争辩、歪楼玩梗或补充一手目击进展',
        '论坛匿名树洞或八卦版讨论帖（使用 forum 与 topic）：围绕近期风波或微妙人际，写出半遮半掩的爆料与楼里真假难辨的吃瓜推理',
    ],
};

export function nextFocus(rows, settings) {
    const venues = [];
    if (settings.group !== false) venues.push('group');
    if (settings.post !== false) venues.push('post', 'forum');
    if (!venues.length) return '';
    const recent = [...rows].reverse().find(r => !r.mine && venues.includes(r.forum ? 'forum' : r.kind));
    const last = venues.indexOf(recent ? (recent.forum ? 'forum' : recent.kind) : '');
    const kind = venues[(last + 1) % venues.length];
    const pool = focusPrompts[kind];
    return pool[rows.length % pool.length];
}

export function sourceCatalog(entries) {
    return entries.map(e => {
        const title = e.comment || (Array.isArray(e.key) && e.key.join('、')) || '未命名条目';
        return { label: e.world + ' › ' + title + ' (#' + e.uid + ')', hint: String(e.content ?? '').replace(/\s+/g, ' ').slice(0, 120) };
    });
}

export function setCorrection(ctx, contact) {
    const meta = local(ctx);
    meta.corrections = [...(meta.corrections ?? []).filter(c => c.original !== contact.original), contact];
}

export function setGroup(ctx, name, members, editing = false) {
    const meta = local(ctx);
    meta.removedGroups = (meta.removedGroups ?? []).filter(n => n !== name);
    const existing = meta.manualGroups?.find(g => g.name === name);
    const requiresSource = editing && (!existing || existing.requiresSource === true);
    meta.manualGroups = [...(meta.manualGroups ?? []).filter(g => g.name !== name), { name, members: [...new Set(members)], requiresSource }];
}

export function removeGroup(ctx, name) {
    const meta = local(ctx);
    meta.manualGroups = (meta.manualGroups ?? []).filter(g => g.name !== name);
    meta.removedGroups = [...new Set([...(meta.removedGroups ?? []), name])];
}
