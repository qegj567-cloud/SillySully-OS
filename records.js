import { phoneProse } from './story-display.js';
import { parseTodos } from './planner.js';

export const key = 'pocketPhone';
export const labels = { dm: '私聊', group: '群聊', post: '动态' };
export const guide = '以下是玩家手机的可见通信记录。mine 为 true 表示玩家本人已经发送；私聊的 thread 是收件人，群聊的 thread 是群名。收件人可以通过自己的手机得知内容，旁人只知道亲眼见到或经合理途径得知的事。普通来信与动态留作背景，公开传闻未必属实。';
export const storyActionGuide = '标有 newPlayerAction 的记录是本轮正文要承接的玩家行动，发送已经发生，无需玩家在主聊天重复。结合最新正文与人物处境，写出玩家视角能观察到的一处具体反应或后果。收件人在场且有机会读到时，让消息自然影响其动作、话语或决定；人在远处时，可通过手机回信、约定或稍后出现的行动承接。暂时无法查看时保留等待的状态，不擅自断定已读、泄露私聊、替玩家行动或在正文逐条复述聊天。正文与手机里的回信应说得通。';
export const format = '用 <!--<phone_updates> 与 </phone_updates>--> 包住单个 JSON 对象。updates 为本楼新增手机消息数组，每项含 kind（dm、group 或 post）、thread（私聊填对方标准姓名、群聊填群名、post 填 ""）、author 和 text（私聊与群聊可用字符串数组表达连发短气泡）。严禁代玩家发言。groups 为新增或成员有变动的群组数组，每项 {"name":"群名","members":["成员名"]}；本轮群组无变动时 groups 填 []。';

const unreadSources = new WeakMap();
export const diaryStyles = ['可爱', '深沉', '诡谲'];
export function dmInstruction(playerName) {
    return '这是玩家' + (playerName ? JSON.stringify(playerName) : '') + '本人的手机。每条私聊都是角色主动发给玩家或回复玩家，正文中的“你”指玩家。可以向玩家谈起第三人；角色之间互发的私信不进入这部手机，不代玩家发送消息。';
}

function playerAddress(name, playerName) {
    return isPlayerName(name, playerName) || /^(?:\{\{user\}\}|user|玩家|用户)$/i.test(name);
}

// A thread identifies the NPC account. Never redirect a contradictory envelope to a different conversation.
export function validInboxRow(row, playerName, rename = name => name) {
    if (row.kind !== 'dm' || row.mine) return true;
    if (playerAddress(row.author, playerName) || playerAddress(rename(row.author), playerName)) return false;
    if (row.recipient !== undefined && !playerAddress(row.recipient, playerName)) return false;
    return rename(row.thread) === rename(row.author) || playerAddress(row.thread, playerName);
}
const gravityStyle = '重力：让时间停在本楼一个亲历的瞬间。让角色咬住一句话里的一个字、一个称呼或一个很小的动作，沿着自己的执念反复解释它。每想一遍，都让同一个细节牵动更要紧的东西：我在对方那里算什么，我先前相信的事还作不作数，连我此刻替对方辩解的念头也可能刺回来。推断可以偏执、互相打架，保留第一人称的局限。用角色自己的措辞写出念头怎样往下沉；停在最难解开的那一点，让它悬着。守住原场景和已有关系，无需另编悲剧，也无需凑齐固定步骤。';
export function diaryInstruction(style, authors) {
    const guidance = { 可爱:'可用碎碎念或愿望清单。', 深沉:'可用留白或反复意象。', 诡谲:gravityStyle };
    const selected = ['鬼鬼','重力'].includes(style) ? '诡谲' : style;
    return (authors ? '只为玩家订阅的角色写日记，作者沿用名单中的姓名：' + JSON.stringify(authors) + '。依次照顾各本，有新经历的角色接着自己的上一篇写。' : '写一位剧情角色的日记。') + '用第一人称围绕亲历细节写一篇短日记，不代写玩家。正文分成短段，段间留空行。按心境实际使用至少两种 Markdown 写法：可爱可写愿望清单加 **强调**；深沉可另起一行用 > 引述当天的一句话；重力可用 ~~划去~~ 的自辩再另起一段追问。无需照搬示例，不用代码围栏包住整页。' +
        (diaryStyles.includes(selected) ? '本轮文风选「' + (selected === '诡谲' ? '重力' : selected) + '」。' + guidance[selected] : '按角色与当日心境在可爱、深沉、重力之间挑选。若选重力，让角色困在同一瞬间，把一处细节越想越重。');
}

export function markRead(rows) {
    let changed = false;
    for (const row of rows) {
        const source = unreadSources.get(row);
        if (!source?.unread) continue;
        delete source.unread;
        delete row.unread;
        changed = true;
    }
    return changed;
}

export function floorRows(ctx, skipReplyFloor = -1) {
    const visibleOwners = new Set(ctx.chat.filter(m => m.is_user && !m.is_system).map(m => m[key]?.inputId).filter(Boolean));
    const rows = [];
    function add(entries, floor) {
        for (const entry of entries ?? []) {
            if (entry.ownerId && !visibleOwners.has(entry.ownerId)) continue;
            if (entry.sourceSwipe != null && entry.sourceSwipe !== (ctx.chat[floor]?.swipe_id ?? 0)) continue;
            const row = { ...entry, floor };
            if (row.kind === 'post' && !row.replyTo && !row.postId) row.postId = postId(entry);
            if (!row.mine && typeof row.text === 'string') row.text = phoneProse(row.text);
            if (row.kind === 'live' && row.bullets) row.bullets = row.bullets.map(b => ({ ...b, text:phoneProse(b.text) }));
            if (row.mine && !row.actionId && Object.hasOwn(labels, row.kind)) {
                row.legacyAction = true;
                row.actionId = JSON.stringify([row.time, row.kind, row.thread, row.author, row.text]);
            }
            if (entry.unread && !entry.mine) unreadSources.set(row, entry);
            rows.push(row);
        }
    }
    add(ctx.chatMetadata[key]?.unanchored, null);
    ctx.chat.forEach((message, floor) => {
        const data = message[key];
        if (!data || message.is_system) return;
        const rowsHere = [...(data.sent ?? [])];
        if (floor !== skipReplyFloor) rowsHere.push(...(data.replies?.[message.swipe_id ?? 0] ?? []));
        add(rowsHere.sort((a, b) => a.time - b.time), floor);
    });
    return rows;
}

function signature(row) {
    return JSON.stringify([row.kind, row.thread, row.author, row.forum ?? '', row.topic ?? '', row.replyTo ?? '', row.text.trim()]);
}

export function newActivity(entries, previous, channelSettings, removedGroups) {
    const seen = new Set(previous.map(signature));
    const removed = new Set(removedGroups);
    const fresh = entries.filter(row => {
        if (channelSettings[row.kind] === false || (row.kind === 'group' && removed.has(row.thread))) return false;
        if (row.kind === 'dm') return true;
        const id = signature(row);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
    });
    const roots = new Set([...previous, ...fresh].filter(r => r.kind === 'post' && !r.replyTo).map(postId));
    return fresh.filter(row => !row.replyTo || roots.has(row.replyTo));
}

export function needsAmbient(entries, settings, quietAllowed = false) {
    return !quietAllowed && (settings.group !== false || settings.post !== false) && !entries.some(r => r.kind === 'group' || r.kind === 'post');
}

export function postId(row) {
    if (row.postId) return row.postId;
    let hash = 2166136261;
    for (const ch of JSON.stringify([row.time, row.author, row.text])) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619);
    return 'p' + (hash >>> 0).toString(36);
}

export function visibleRows(ctx, skipReplyFloor = -1) {
    return floorRows(ctx, skipReplyFloor).filter(row => Object.hasOwn(labels, row.kind));
}

export function ledger(rows, actions = []) {
    if (!rows.length) return '';
    // Preserve literal player text through the host's prompt macro substitution.
    const fresh = new Set(actions);
    const json = JSON.stringify(rows.map(({ floor, kind, thread, author, text, forum, topic, postId, replyTo, mine, actionId }) => ({ floor, kind, thread, author, text, forum, topic, postId, replyTo, mine: mine || undefined, newPlayerAction: fresh.has(actionId) || undefined })));
    return guide + '\n' + json.replaceAll('{{', '\\u007b\\u007b').replaceAll('}}', '\\u007d\\u007d');
}

export function groupRosters(rows, meta = {}) {
    const groups = new Map();
    const removed = new Set(meta.removedGroups);
    for (const row of rows) {
        if (row.kind === 'directory') {
            for (const g of row.groups ?? []) if (!removed.has(g.name)) groups.set(g.name, g);
        } else if (row.kind === 'group' && !removed.has(row.thread) && !groups.has(row.thread)) {
            groups.set(row.thread, { name:row.thread, members:[] });
        }
    }
    for (const g of meta.manualGroups ?? []) {
        if (!removed.has(g.name) && (!g.requiresSource || groups.has(g.name))) groups.set(g.name, g);
    }
    return groups;
}

export function isPlayerName(name, playerName) {
    return !!playerName?.trim() && typeof name === 'string' && name.trim().normalize() === playerName.trim().normalize();
}

export function includesPlayer(group, playerName) {
    return group?.members?.some(name => isPlayerName(name, playerName)) ?? false;
}

export function groupInstruction(playerName) {
    return '旁观第三方群不会让玩家入群，群成员不知道玩家正在旁观。只有剧情明确表明玩家是成员时，才把当前玩家姓名'
        + (playerName ? JSON.stringify(playerName) : '') + '列入完整成员名单。新群首次发言时附名单；有明确入群或退群时用同一群名更新完整名单。群聊仅代写其他群成员。';
}

export function sendEntry(ctx, entry) {
    if (entry.kind === 'group' && !includesPlayer(groupRosters(floorRows(ctx), ctx.chatMetadata[key]).get(entry.thread), ctx.name1)) return false;
    const floor = ctx.chat.findLast(message => !message.is_system);
    const target = floor ?? ctx.chatMetadata;
    const data = target[key] ??= {};
    const list = floor ? (data.sent ??= []) : (data.unanchored ??= []);
    const sent = { ...entry, mine: true, anchorVersion: 1, time: Date.now() };
    if (Object.hasOwn(labels, entry.kind)) sent.actionId = ctx.uuidv4?.() ?? crypto.randomUUID();
    const user = ctx.chat.findLast(m => m.is_user && !m.is_system);
    if (user) sent.ownerId = inputId(ctx, user);
    if (floor && !floor.is_user) sent.sourceSwipe = floor.swipe_id ?? 0;
    sent.awaitingUserFloor = !floor?.is_user;
    list.push(sent);
    return true;
}

function inputId(ctx, message) {
    return (message[key] ??= {}).inputId ??= ctx.uuidv4?.() ?? crypto.randomUUID();
}

export function migrateInputFloors(ctx) {
    let user, changed = false;
    for (const message of ctx.chat) {
        if (message.is_user && !message.is_system) user = message;
        for (const row of message[key]?.sent ?? []) {
            if (row.anchorVersion) continue;
            row.anchorVersion = 1;
            if (user) row.ownerId = inputId(ctx, user);
            if (!message.is_user) row.sourceSwipe = message.swipe_id ?? 0;
            changed = true;
        }
    }
    return changed;
}

export function bindUserFloor(ctx, index) {
    const user = ctx.chat[index];
    if (!user?.is_user || user.is_system) return;
    const previous = ctx.chat.slice(0, index).findLast(m => !m.is_system);
    const meta = ctx.chatMetadata[key];
    if (meta?.unanchored?.length) {
        ((user[key] ??= {}).sent ??= []).push(...meta.unanchored);
        delete meta.unanchored;
    }
    for (const row of [...(previous?.[key]?.sent ?? []), ...(user[key]?.sent ?? [])]) {
        if (!row.awaitingUserFloor || (row.sourceSwipe != null && row.sourceSwipe !== (previous?.swipe_id ?? 0))) continue;
        row.ownerId = inputId(ctx, user);
        delete row.awaitingUserFloor;
    }
}

export function resetInputFloor(ctx, index) {
    const data = ctx.chat[index]?.[key];
    if (!data) return;
    delete data.sent;
    delete data.inputId;
    pruneOrphanInputs(ctx);
}

export function pruneOrphanInputs(ctx) {
    const owners = new Set(ctx.chat.map(m => m[key]?.inputId).filter(Boolean));
    for (const message of ctx.chat) {
        const data = message[key];
        if (data?.sent) data.sent = data.sent.filter(row => !row.ownerId || owners.has(row.ownerId));
    }
}

export function pendingActions(ctx, rows, skipFloor) {
    const handled = new Set();
    let lastStoryFloor = -1;
    ctx.chat.forEach((m, floor) => {
        if (m.is_user || floor === skipFloor) return;
        if (!m.is_system) lastStoryFloor = floor;
        for (const id of m[key]?.storyActions?.[m.swipe_id ?? 0] ?? []) handled.add(id);
    });
    // Old saves have no receipts. Only the current beat can still contain a fresh legacy send.
    return rows.filter(r => r.mine && !handled.has(r.actionId) &&
        (!r.legacyAction || r.floor == null || r.floor >= lastStoryFloor)).map(r => r.actionId);
}

export function recordStoryActions(message, swipe, ids, append) {
    if (!ids.length) return;
    const store = (message[key] ??= {}).storyActions ??= [];
    store[swipe] = append ? [...new Set([...(store[swipe] ?? []), ...ids])] : [...ids];
}

// A partial regeneration can only add what it actually returned. Keep existing read
// state and remap comments when the model repeats a post with a new generated ID.
export function partialFloorAdditions(previous, incoming) {
    if (!previous.length) return incoming;
    function fingerprint(row) {
        const { time, unread, postId, ...content } = row;
        return JSON.stringify(Object.keys(content).sort().map(k => [k, content[k]]));
    }
    const roots = new Map(previous.filter(r => r.kind === 'post' && !r.replyTo).map(r => [fingerprint(r), postId(r)]));
    const ids = new Map();
    for (const row of incoming) {
        if (row.kind !== 'post' || row.replyTo) continue;
        const known = roots.get(fingerprint(row));
        if (known) ids.set(postId(row), known);
    }
    const remaining = new Map();
    for (const row of previous) {
        const key = fingerprint(row);
        remaining.set(key, (remaining.get(key) || 0) + 1);
    }
    return incoming.flatMap(row => {
        if (ids.has(row.replyTo)) row = { ...row, replyTo:ids.get(row.replyTo) };
        const key = fingerprint(row);
        const count = remaining.get(key) || 0;
        if (!count) return [row];
        remaining.set(key, count - 1);
        return [];
    });
}

export function clearEntries(ctx, matches) {
    const keep = entry => entry.kind === 'directory' || !matches(entry);
    const meta = ctx.chatMetadata[key];
    if (meta?.unanchored) meta.unanchored = meta.unanchored.filter(keep);
    for (const message of ctx.chat) {
        // The host can save additional candidates after emitting MESSAGE_RECEIVED.
        // Unpack unopened candidates before clearing so a later swipe cannot restore deleted entries.
        if (!message.is_user) message.swipes?.forEach((text, index) => {
            if (index === (message.swipe_id ?? 0) || typeof text !== 'string') return;
            const result = splitReply(text);
            if (!result.found) return;
            const store = message[key] ??= {};
            if (!result.invalid) {
                const rows = batchRows(result, store.candidateContext, result.story);
                const existing = store.replies?.[index] || [];
                (store.replies ??= [])[index] = result.warning ? existing.concat(partialFloorAdditions(existing, rows)) : rows;
            }
            message.swipes[index] = result.story;
        });
        const data = message[key];
        if (!data) continue;
        if (data.sent) data.sent = data.sent.filter(keep);
        if (data.replies) data.replies = data.replies.map(items => items?.filter(keep));
    }
}

// Find the complete outer value, ignoring braces and tag-like text inside strings.
function jsonEnd(source, start) {
    let depth = 0, quoted = false;
    for (let i = start; i < source.length; i++) {
        const c = source[i];
        if (quoted && c === '\\') { i++; continue; }
        if (c === '"') quoted = !quoted;
        else if (!quoted && (c === '{' || c === '[')) depth++;
        else if (!quoted && (c === '}' || c === ']') && --depth === 0) return i + 1;
    }
    return -1;
}

export function splitReply(text, standalone = false) {
    if (standalone) {
        text = text.trim();
        const fenced = /(?:^|\n)\s*```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n[ \t]*```/i.exec(text);
        if (fenced && !text.startsWith('<') && !/^[\[{]/.test(text)) text = fenced[1].trim();
    }
    const bare = standalone && /^[\[{]/.test(text);
    const match = bare ? null : /(?:<!--\s*)?<phone_updates>/i.exec(text);
    if (!match && !standalone) return { story: text, found: false, entries: [] };
    const tail = match ? text.slice(match.index + match[0].length) : text;
    const begin = tail.search(/[\[{]/);
    const end = begin < 0 ? -1 : jsonEnd(tail, begin);
    const close = match ? /<\/phone_updates>(?:\s*-->)?/i.exec(tail.slice(Math.max(0, end))) : null;
    if (close) close.index += Math.max(0, end);
    const story = match ? (text.slice(0, match.index).trimEnd() + (close ? tail.slice(close.index + close[0].length) : '')).trimEnd() : '';
    let json = end >= 0 ? tail.slice(begin, end) : (close ? tail.slice(0, close.index) : tail).trim();
    const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(json);
    if (fence) json = fence[1].trim();
    if (!match && !/^[\[{]/.test(json)) return { story, found: false, entries: [], reason: '模型回复中没有手机数据（需要 JSON 或 phone_updates 标签）' };
    let payload;
    try {
        // The host's “trim incomplete sentences” can end the reply at the closing JSON bracket.
        payload = JSON.parse(json);
    } catch {
        // Only normalize outside-string trailing commas and literal line breaks
        // inside strings. Never guess missing dialogue or close truncated arrays.
        const cleaned = json.replace(/"(?:\\[\s\S]|[^"\\])*"|,\s*(?=[}\]])/g, token =>
            token[0] === ',' ? '' : token.replace(/\r?\n/g, '\\n').replace(/\t/g, '\\t'));
        try { payload = JSON.parse(cleaned); } catch (error) {
            const where = /position (\d+)/i.exec(error.message);
            const line = where ? json.slice(0, Number(where[1])).split('\n').length : json.split('\n').length;
            const reason = /end of JSON|unterminated/i.test(error.message) || !/[}\]]$/.test(json) ? '回复可能被截断或混入了额外文字' : '请检查引号或分隔符';
            return { story, found: true, entries: [], invalid: true, reason: '手机 JSON 第 ' + line + ' 行语法错误，' + reason };
        }
    }
    try {
        const sections = ['groups', 'contacts', 'streams', 'thoughts', 'diaries', 'places', 'todos'];
        const diaryInput = payload?.diaries ?? payload?.diary;
        const diaryItems = Array.isArray(diaryInput) ? diaryInput : diaryInput ? [diaryInput] : [];
        const hasScene = payload && typeof payload === 'object' && !Array.isArray(payload) && (payload.scene && typeof payload.scene === 'object' || Array.isArray(payload.places));
        const skipped = [];
        let items = Array.isArray(payload) ? payload : payload?.updates;
        if (!Array.isArray(items)) {
            if (items?.kind) items = [items];
            else if (diaryItems.length || hasScene || payload?.todos || sections.some(k => Array.isArray(payload?.[k]))) {
                if (items != null) skipped.push('updates 不是消息数组');
                items = [];
            } else throw new Error('手机数据缺少 updates 消息数组');
        }
        const time = Date.now();
        const entries = items.flatMap((item, index) => {
            const { kind, author, text } = item ?? {};
            const thread = kind === 'dm' ? item.thread ?? author : item?.thread;
            const bubbles = kind !== 'post' && Array.isArray(text) ? text : [text];
            const lines = bubbles.filter(s => typeof s === 'string' && s.trim());
            if (lines.length && lines.length < bubbles.length) skipped.push('updates 第 ' + (index + 1) + ' 条含无效气泡');
            if (!Object.hasOwn(labels, kind) || typeof author !== 'string' || !author.trim() || !lines.length || (kind !== 'post' && (typeof thread !== 'string' || !thread.trim()))) {
                skipped.push('updates 第 ' + (index + 1) + ' 条的类别、发件人、会话名或正文无效');
                return [];
            }
            const row = { kind, thread: kind === 'post' ? '' : thread.trim(), author: author.trim(), time };
            if (kind === 'dm') {
                const destinations = ['recipient','to','receiver'].filter(k => item[k] !== undefined).map(k => item[k]);
                if (destinations.length) {
                    if (destinations.some(n => typeof n !== 'string' || !n.trim() || n.trim() !== destinations[0].trim())) {
                        skipped.push('私聊收件人不明确'); return [];
                    }
                    row.recipient = destinations[0].trim();
                }
            }
            if (kind === 'post') for (const prop of ['postId', 'replyTo']) {
                if (typeof item[prop] === 'string' && item[prop].trim()) row[prop] = item[prop].trim();
            }
            if (kind === 'post' && typeof item.forum === 'string' && item.forum.trim() && typeof item.topic === 'string' && item.topic.trim()) {
                row.forum = item.forum.trim();
                row.topic = item.topic.trim();
            }
            return lines.map(s => ({ ...row, text: phoneProse(s.trim()) }));
        });
        const list = (items, parse) => {
            if (!Array.isArray(items)) throw new Error('角色或群档案的列表字段格式错误');
            return items.map(parse);
        };
        const str = v => typeof v === 'string' ? v.trim() : '';
        const readSection = (field, parse) => {
            if (!Array.isArray(field)) { skipped.push('角色或群档案应为列表'); return []; }
            const rows = [];
            for (const item of field) {
                try { rows.push(parse(item)); }
                catch (error) { skipped.push(error.message); }
            }
            return rows;
        };
        const groups = readSection(payload.groups ?? [], g => {
            if (!str(g?.name)) throw new Error('群档案缺少群名');
            return { name: str(g.name), members: list(g.members ?? [], str).filter(Boolean) };
        });
        let contacts = payload.contacts === undefined ? undefined : readSection(payload.contacts, c => {
            if (!str(c?.name)) throw new Error('角色档案缺少姓名');
            return { name: c.name.trim(), setting: str(c.setting), sources: list(c.sources ?? [], n => n).filter(Number.isInteger),
                aliases: list(c.aliases ?? [], str).filter(Boolean),
                accounts: list(c.accounts ?? [], a => ({ name: str(a?.name), type: str(a?.type) })).filter(a => a.name && a.type) };
        });
        if (!contacts?.length && !(Array.isArray(payload.contacts) && !payload.contacts.length)) contacts = undefined;
        const optional = v => Array.isArray(v) ? v.filter(item => item && typeof item === 'object') : [];
        const thoughts = optional(payload.thoughts).map(t => ({ kind: 'mind', author: str(t.name), text: phoneProse(str(t.text)), time })).filter(t => t.author && t.text);
        const streams = optional(payload.streams).map(s => ({
            kind: 'live', room: str(s.room), host: str(s.host), storyTime: str(s.storyTime), title: str(s.title), text: phoneProse(str(s.scene)), ended: s.status === 'ended',
            bullets: optional(s.bullets).map(b => ({ author: str(b.author), text: phoneProse(str(b.text)) })).filter(b => b.author && b.text), time,
        })).filter(s => s.room && s.host && s.storyTime && s.title && s.text);
        const diaries = diaryItems.flatMap(d => {
            const author = str(d?.author) || str(d?.name);
            const value = d?.markdown ?? d?.body ?? d?.text ?? d?.content;
            const text = Array.isArray(value) && value.every(s => typeof s === 'string') ? value.join('\n').trim() : str(value);
            if (!author || !text) return [];
            const style = str(d.style);
            return [{ kind: 'diary', author, title: str(d.title) || '无题', style: ['鬼鬼','重力'].includes(style) ? '诡谲' : style, storyTime: str(d.storyTime), text:phoneProse(text), time }];
        });
        if (diaries.length < diaryItems.length) skipped.push('日记缺少作者或正文');
        const rawScene = payload && typeof payload === 'object' && !Array.isArray(payload) ? (payload.scene && typeof payload.scene === 'object' ? payload.scene : {}) : {};
        const rawPlaces = Array.isArray(rawScene.places) ? rawScene.places : Array.isArray(payload?.places) ? payload.places : [];
        const places = optional(rawPlaces).map(p => ({
            name: str(p.name) || str(p.place),
            area: str(p.area) || str(p.zone),
            who: Array.isArray(p.who) ? p.who.map(str).filter(Boolean) : typeof p.who === 'string' ? p.who.split(/[、,，]/).map(str).filter(Boolean) : [],
            status: str(p.status) || str(p.note) || str(p.desc),
            current: p.current === true,
        })).filter(p => p.name);
        const sceneTime = str(rawScene.storyTime) || str(rawScene.time);
        const sceneLoc = str(rawScene.location) || str(rawScene.place);
        const sceneNote = str(rawScene.note) || str(rawScene.atmosphere);
        const scene = (sceneTime || sceneLoc || places.length)
            ? { kind: 'scene', storyTime: sceneTime, location: sceneLoc, note: sceneNote, places, time }
            : undefined;
        const todos = parseTodos(payload?.todos, time, skipped);
        if (skipped.length && !scene && ![entries, groups, contacts, thoughts, streams, diaries, todos].some(list => list?.length)) throw new Error(skipped[0]);
        const warning = skipped.length ? '已略过异常记录：' + skipped[0] : '';
        return { story, found: true, entries, contacts, groups, thoughts, streams, diaries, scene, todos, warning };
    } catch (error) {
        return { story, found: true, entries: [], invalid: true, reason: error.message };
    }
}

export function batchRows(result, turn = {}, story) {
    if (result.invalid || turn.discard) return [];
    const removed = new Set(turn.removed);
    const expired = new Set(turn.expiredPosts);
    const aliases = new Map(turn.dmAliases);
    for (const person of turn.first ? result.contacts ?? [] : []) {
        for (const alias of person.aliases ?? []) {
            if (!aliases.has(alias) && !result.contacts.some(p => p.name === alias || p.accounts?.some(a => a.name === alias) || (p !== person && p.aliases?.includes(alias)))) {
                aliases.set(alias, aliases.get(person.name) ?? person.name);
            }
        }
    }
    const rename = name => aliases.get(name) ?? name;
    const entries = result.entries.filter(row => validInboxRow(row, turn.playerName, rename) && !(row.replyTo && expired.has(row.replyTo)) && turn.channels?.[row.kind] !== false && !(row.kind === 'group' && (removed.has(row.thread) || isPlayerName(row.author, turn.playerName)))).map(row => ({ ...row }));
    for (const row of entries) if (row.kind === 'dm') {
        row.thread = row.author;
        delete row.recipient;
    }
    // The provider may reuse short IDs across floors. Resolve same-batch comments before persisting.
    const ids = new Map();
    for (const row of entries) if (row.kind === 'post' && !row.replyTo && row.postId) {
        const stable = postId({ ...row, postId: undefined });
        ids.set(row.postId, stable);
        row.postId = stable;
    }
    for (const row of entries) if (row.replyTo && ids.has(row.replyTo)) row.replyTo = ids.get(row.replyTo);
    const groups = turn.channels?.group === false ? [] : (result.groups ?? []).filter(g => !removed.has(g.name));
    const contacts = turn.first ? result.contacts : undefined;
    if (contacts || groups.length) entries.push({
        kind: 'directory', time: Date.now(), epoch: contacts ? turn.epoch : undefined, identityVersion: 1,
        contacts: (contacts ?? []).map(c => {
            const source = [...new Set(c.sources.map(n => turn.sources?.[n - 1]).filter(Boolean))].join('\n');
            return { name: c.name, aliases: c.aliases, accounts: c.accounts, setting: source ? c.setting : '', source };
        }), groups,
    });
    if (turn.channels?.live !== false) entries.push(...(result.streams ?? []));
    if (turn.channels?.diary !== false) {
        const names = new Map(turn.diaryAliases);
        for (const page of result.diaries ?? []) {
            const author = names.get(page.author) ?? page.author;
            if (!turn.diaryAuthors || turn.diaryAuthors.includes(author)) entries.push({ ...page, author });
        }
    }
    if (turn.channels?.todo !== false) {
        for (const task of result.todos ?? []) {
            const previous = turn.knownTodos?.find(t => t.id === task.id || (t.identityTitle || t.title) === task.title);
            if (previous?.done || (task.done && turn.knownTodos && !previous)) continue;
            if (story === undefined) { entries.push(task); continue; }
            if (turn.knownTodos && !task.done && (!previous || previous.dormant) &&
                (!task.next || !task.pendingEvidence || task.pendingEvidence.length < 3 || !story.includes(task.pendingEvidence))) continue;
            if (!task.evidence || task.evidence.length < 3 || !story.includes(task.evidence)) continue;
            const fact = value => value && story.includes(value) ? value : '';
            entries.push({ ...task, id:previous?.id || task.id, identityTitle:task.title, next:task.done ? '' : task.next, title: fact(task.title) || task.evidence.slice(0, 36), summary: fact(task.summary) || task.evidence,
                cause: fact(task.cause), effect: fact(task.effect), stakes: fact(task.stakes) });
        }
    }
    for (const t of result.thoughts ?? []) {
        const target = turn.targets?.find(p => p.name === t.author);
        if (target) entries.push({ ...t, focus: target.focus });
    }
    if (result.scene) entries.push(result.scene);
    return entries.map(row => (row.kind === 'directory' || row.kind === 'scene') ? row : { ...row, unread: true });
}
