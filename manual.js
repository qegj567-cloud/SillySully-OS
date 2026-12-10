import { splitReply, diaryInstruction, groupInstruction, dmInstruction } from './records.js';
import { todoGuide } from './planner.js';

// Individual fields are positional. Only the fixed prefix is split, so dialogue
// may contain quotes, brackets, commas and even the separator itself.
const columns = { 来信: 2, 私聊: 3, 群聊: 3, 动态: 3, 论坛: 5, 评论: 3, 建群: 2, 角色: 4, 账号: 3, 心声: 2, 直播: 6, 弹幕: 3, 日记: 5, 时空: 3, 地点: 4, 待办: 6, 待办依据: 2, 待办待解: 2, 待办脉络: 4 };
const names = value => value === '-' ? [] : value.split(/[、,，]/).map(s => s.trim()).filter(Boolean);

export function manualInstruction(turn) {
    const lines = ['正文已经完成。只更新玩家的手机。使用逐行文本格式，无需 JSON、标签或代码围栏。第一行写「手机开始」，最后一行写「手机结束」，中间每条独占一行，用 ｜ 分栏。结合刚完成的剧情，优先接续玩家刚发的消息，避免重复已经当面说过的回复。只写有更新的行型，不抄字段名。',
        '时空｜当前剧情日期与时段｜玩家当前所在具体地点｜一句简短环境氛围（无则填 -）',
        '地点｜地点名称｜所属片区或方位（未知填 -）｜已知在场角色（顿号分隔，无则填 -）｜此处此刻动向或传闻'];
    lines.push('私聊群聊可在消息正文开头使用 [语音] 加转写、[图片] 加画面描述、[表情] 加表情或 [转账] 加金额及备注。只在情境合适时使用。');
    if (turn.commentWindow != null) lines.push('只评论发布距本楼不超过 ' + turn.commentWindow + ' 楼的动态。');
    if (turn.channels.dm !== false) lines.push(dmInstruction(turn.playerName), '来信｜发信角色账号｜直接对玩家说的一句消息。角色连发短气泡时分行，收件人固定为玩家。');
    if (turn.channels.todo !== false) lines.push('待办｜稳定ID｜主线或支线｜待办标题｜进行中或已完成｜一句话进展｜具体下一步（未知或已完成填 -）',
        '待办依据｜同一条待办的ID｜本楼正文逐字原句', '待办待解｜同一条待办的ID｜本楼仍待解决的正文原句（新开或重新唤起时填写）', '待办脉络｜同一条待办的ID｜具体起因｜已发生的影响｜如果暂缓的可能影响（未知填 -）', todoGuide);
    if (turn.channels.group !== false) lines.push(groupInstruction(turn.playerName), '群聊｜群名｜发件人｜一句消息', '建群｜群名｜成员姓名（顿号分隔）');
    if (turn.channels.post !== false) lines.push('动态｜本帖ID｜作者｜正文', '论坛｜本帖ID｜版面｜主题｜作者｜正文', '评论｜所回复的可见帖子ID｜作者｜评论正文');
    if (turn.channels.live !== false) lines.push('直播｜房间名｜主播｜剧情时间｜标题｜开播或下播｜现场', '弹幕｜本批直播的房间名｜观众｜弹幕正文');
    if (turn.channels.diary !== false) lines.push('日记｜作者｜剧情日期或时段（未知填 -）｜文风｜标题｜Markdown 正文（直接按回车分段并留空行，不写反斜杠加 n）', diaryInstruction(turn.diaryStyle, turn.diaryAuthors));
    if (turn.targets.length) lines.push('心声｜指定角色｜内心独白', '只为以下对象写指定方面的心声：' + JSON.stringify(turn.targets));
    if (turn.first) lines.push('角色｜标准姓名｜别名（顿号分隔或 -）｜世界书编号（顿号分隔或 -）｜设定摘要或 -', '账号｜本批角色的标准姓名｜账号名｜账号身份', '仅为已经出场的人建档，别名并入同一人；独立账号需有设定依据。', ...(turn.catalog ?? []).map((s, i) => (i + 1) + '. ' + s.label + ' ' + s.hint));
    lines.push('遵循当前预设和世界设定。写少量具体的新事情，聊天分短句，一句一行；不代玩家说话。场外人物只知公开或亲历的事情，直播使用故事时间。');
    if (turn.focus) lines.push('本楼优先：' + turn.focus);
    if (turn.following?.length) lines.push('玩家关注：' + turn.following.join('、'));
    if (turn.liveDue && turn.channels.live !== false) lines.push('近期没有直播片段，剧情时段合适时可开播。');
    return lines.join('\n');
}

export class PhoneFormatError extends Error {}

// Browsers use signed 32-bit millisecond timer intervals.
export const maxWaitSeconds = Math.floor(0x7fffffff / 1000);
export function secondaryWaitSeconds(value) {
    const seconds = typeof value === 'string' || typeof value === 'number' ? Number(value) : 0;
    return Number.isInteger(seconds) && seconds > 0 && seconds <= maxWaitSeconds ? seconds : 240;
}
export function requestSignal(cancel, seconds) {
    return AbortSignal.any([cancel, AbortSignal.timeout(seconds * 1000)]);
}

export function phoneFailure(error, seconds) {
    if (error?.name === 'TimeoutError') return seconds ? '请求超时 · 等待接口回复达到 ' + seconds + ' 秒' : '请求超时';
    if (error instanceof PhoneFormatError) return '手机内容格式错误 · ' + error.message;
    return error?.message || '酒馆没有返回错误详情';
}

// Retry only a model-output problem. HTTP, configuration and cancellation errors go straight to the caller.
export async function requestPhoneBatch(request, canRetry, current, replacing = false) {
    for (const retry of [false, true]) {
        try {
            const raw = await request(retry);
            const result = readManualReply(raw || '');
            if (!result.found || result.invalid) {
                throw new PhoneFormatError((result.reason || result.warning || '回复中缺少手机更新') + (replacing ? '，已保留本楼原记录' : ''));
            }
            return { result, retried:retry };
        } catch (error) {
            if (!(error instanceof PhoneFormatError) || !canRetry || retry || !current()) throw error;
        }
    }
}

// When the provider explicitly reports a token limit, the unfinished final
// record may already have all its separators. Keep only records with a boundary.
export function boundedPhoneText(raw) {
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    if (lines.at(-1).trim() === '' || lines.some(s => /^(?:【手机结束】|\*\*手机结束\*\*|手机结束)$/.test(s.trim()))) return raw;
    if (!lines.some(s => /^(?:【手机开始】|\*\*手机开始\*\*|手机开始)$/.test(s.trim())) &&
        !Object.hasOwn(columns, lines[0]?.split(/[｜|]/, 1)[0]?.trim())) return raw;
    let last = lines.length - 1;
    while (last >= 0 && !Object.hasOwn(columns, lines[last].trim().split(/[｜|]/, 1)[0]) && !/^[\p{L}]{1,12}[｜|]/u.test(lines[last].trim())) last--;
    return last >= 0 ? lines.slice(0, last).join('\n') : raw;
}

export function readManualReply(raw) {
    const text = raw.trim().replace(/<(think|thinking)\b[^>]*>[\s\S]*?<\/\1>/gi, '').trim();
    const original = text.split(/\r?\n/);
    // Some chat models fence even a plain-text batch. Strip the outer wrapper only.
    if (/^\x60{3}(?:text|plaintext|markdown|md)?\s*$/i.test(original[0]) && /^\x60{3}\s*$/.test(original.at(-1))) {
        original.pop();
        original.shift();
    }
    const lines = original.map(s => s.trim().replace(/^(?:【(手机开始|手机结束)】|\*\*(手机开始|手机结束)\*\*)$/, (_, label, bold) => label || bold));
    const start = lines.lastIndexOf('手机开始');
    if (start < 0 && !Object.hasOwn(columns, lines[0]?.split(/[｜|]/, 1)[0]?.trim())) {
        const result = splitReply(text, true);
        if (!result.found) result.reason = '未找到可读取的手机记录行或 JSON';
        return result;
    }
    const fail = reason => ({ found: true, invalid: true, entries: [], reason });
    const closing = lines.indexOf('手机结束', start + 1);
    const end = closing < 0 ? lines.length : closing;
    const payload = { updates: [], groups: [], streams: [], thoughts: [], diaries: [] };
    const children = [];
    const skipped = [];
    const contextRows = [];
    for (let i = start + 1; i < end; i++) {
        if (!lines[i]) continue;
        const rowNumber = i - start;
        const separators = [...lines[i].matchAll(/[|｜]/g)];
        const tag = lines[i].slice(0, separators[0]?.index).trim(), n = columns[tag];
        const required = tag === '待办' ? 5 : tag === '待办脉络' ? 2 : n;
        if (!Object.hasOwn(columns, tag) || separators.length < required) {
            skipped.push('手机记录第 ' + rowNumber + ' 行的类型或栏数不正确');
            continue;
        }
        const fields = separators.slice(0, n).map((s, j) => lines[i].slice(s.index + 1, j + 1 < n ? separators[j + 1]?.index : undefined).trim());
        // A wrapped line belongs to the last text field. Never infer missing columns.
        if (tag === '日记') {
            while (i + 1 < end && !Object.hasOwn(columns, /^([^｜|]+)[｜|]/.exec(lines[i + 1])?.[1]?.trim()) && !/^[^｜\s]{1,12}｜/.test(lines[i + 1])) {
                fields[n - 1] += '\n' + original[++i];
            }
            fields[n - 1] = fields[n - 1].trim();
        } else if (!['建群', '账号', '时空', '地点'].includes(tag) && fields.length === n) {
            while (i + 1 < end && !/[|｜]/.test(lines[i + 1])) {
                const next = lines[++i];
                if (next) fields[n - 1] += '\n' + next;
            }
        }
        if (tag !== '待办' && tag !== '待办脉络' && fields.some(s => !s)) {
            skipped.push('手机记录第 ' + rowNumber + ' 行缺少内容');
            continue;
        }
        const [a,b,c,d,e,f] = fields;
        switch (tag) {
            case '来信': payload.updates.push({kind:'dm', thread:a, author:a, text:b}); break;
            case '私聊': case '群聊': payload.updates.push({ kind: tag === '私聊' ? 'dm' : 'group', thread: a, author: b, text: c }); break;
            case '动态': payload.updates.push({ kind: 'post', postId: a, author: b, text: c }); break;
            case '论坛': payload.updates.push({ kind: 'post', postId: a, forum: b, topic: c, author: d, text: e }); break;
            case '评论': payload.updates.push({ kind: 'post', replyTo: a, author: b, text: c }); break;
            case '建群': payload.groups.push({ name: a, members: names(b) }); break;
            case '角色': (payload.contacts ??= []).push({ name: a, aliases: names(b), sources: names(c).map(Number), setting: d === '-' ? '' : d, accounts: [] }); break;
            case '直播': payload.streams.push({ room: a, host: b, storyTime: c, title: d, status: e === '下播' || e === 'ended' ? 'ended' : 'live', scene: f, bullets: [] }); break;
            case '心声': payload.thoughts.push({ name: a, text: b }); break;
            case '待办': (payload.todos ??= []).push({ id:a, track:b, title:c, status:d, summary:e, next:f === '-' ? '' : f }); break;
            case '待办待解': contextRows.push({id:a, pendingEvidence:b, rowNumber}); break;
            case '待办依据': contextRows.push({id:a, evidence:b, rowNumber}); break;
            case '待办脉络': contextRows.push({ id:a, cause:b, effect:c, stakes:d, rowNumber }); break;
            case '日记': payload.diaries.push({ author: a, storyTime: b === '-' ? '' : b, style: c, title: d, markdown: e }); break;
            case '时空': payload.scene = { ...(payload.scene ?? {}), storyTime: a === '-' ? '' : a, location: b === '-' ? '' : b, note: c === '-' ? '' : c, places: payload.scene?.places ?? [] }; break;
            case '地点': ((payload.scene ??= { places: [] }).places ??= []).push({ name: a, area: b === '-' ? '' : b, who: names(c), status: d === '-' ? '' : d }); break;
            case '账号': case '弹幕': children.push({ tag, a, b, c }); break;
        }
    }
    for (const {id, rowNumber, ...details} of contextRows) {
        const matches = payload.todos?.filter(t => (t.id || t.title) === id);
        if (matches?.length === 1) Object.assign(matches[0], details);
        else skipped.push('第 ' + rowNumber + ' 行的待办脉络缺少唯一对应事项');
    }
    for (const { tag, a, b, c } of children) {
        const parent = tag === '账号' ? payload.contacts?.find(p => p.name === a) : payload.streams.find(s => s.room === a);
        if (!parent) { skipped.push(tag + '缺少本批对应的' + (tag === '账号' ? '角色' : '直播间')); continue; }
        if (tag === '账号') parent.accounts.push({ name: b, type: c });
        else parent.bullets.push({ author: b, text: c });
    }
    const result = splitReply(JSON.stringify(payload), true);
    if (result.invalid) return result;
    if (!skipped.length && closing >= 0) return result;
    if (!result.scene && ![result.entries, result.contacts, result.groups, result.diaries, result.streams, result.thoughts, result.todos].some(rows => rows?.length)) return fail(skipped[0] || '缺少结束标记，且没有可读取的记录');
    result.warning = [result.warning, closing < 0 && '未写结束标记，已按条读取', skipped.length && '已跳过 ' + skipped.length + ' 条异常记录（' + skipped[0] + '）'].filter(Boolean).join(' · ');
    return result;
}
