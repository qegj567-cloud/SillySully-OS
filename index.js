import { setupLauncher, checkUpdate } from './launcher.js';
import { key, splitReply, batchRows, partialFloorAdditions, newActivity, needsAmbient, recordStoryActions, migrateInputFloors, bindUserFloor, resetInputFloor, pruneOrphanInputs } from './records.js';
import { enabled, epoch, channels, local, phoneState, phoneContext, outputInstruction, sourceCatalog, nextFocus, timeSkipPrompt, finishTravel } from './directory.js';
import { complete, connection, preferences } from './connection.js';
import { planPrompt } from './planner.js';
import { manualInstruction, readManualReply, requestPhoneBatch, PhoneFormatError, phoneFailure, requestSignal, secondaryWaitSeconds } from './manual.js';
import { getGenerateUrl, isGenerating, saveChatDebounced } from '/script.js';

const context = () => SillyTavern.getContext();
const { eventSource: events, eventTypes: E } = context();
const storyTypes = new Set([undefined, '', 'normal', 'swipe', 'continue', 'regenerate']);
let preparing;
let awaitingReply;
let pending;
let view;
let activity = '';
let lastPrompt;

function syncLauncherBadge() {
    const button = document.getElementById('pocket-phone-open');
    if (!button) return;
    const ctx = context();
    let hasUnread = false;
    if (enabled(ctx) && ctx.chatId && ctx.chat.some(m => !m.is_system && m[key]?.replies?.[m.swipe_id ?? 0]?.some(r => r.unread))) {
        const state = phoneState(ctx);
        hasUnread = state.rows.some(r => r.unread && !r.mine) || state.activity.some(r => r.unread && !r.mine) || state.todos.some(r => r.unread);
    }
    button.classList.toggle('has-unread', hasUnread);
    button.setAttribute('aria-label', hasUnread ? '打开 SillySully OS，有未读消息' : '打开 SillySully OS');
}
function changed() { syncLauncherBadge(); view?.refresh(); }
function status(value) {
    activity = value;
    const button = document.getElementById('pocket-phone-open');
    if (button) {
        button.title = value || '打开 SillySully OS';
        button.setAttribute('aria-busy', String(!!pending));
    }
    changed();
}
function dismissNotice(value) { if (!pending && activity === value) status(''); }
function warn(message) { toastr.warning(message, 'SillySully OS', { preventDuplicates: true, escapeHtml: true, closeButton: true, onCloseClick: () => dismissNotice(message) }); }
function unsetPrompt() { context().setExtensionPrompt(key, '', 1, 0); }
function live(ctx, turn) { return enabled(ctx) && !turn.discard && ctx.chatMetadata[key] === turn.owner && epoch(ctx) === turn.epoch; }
function instructionFor(ctx, turn) {
    const skip = turn.skipFloor ?? (turn.type === 'swipe' ? ctx.chat.length - 1 : -1);
    const state = phoneState(ctx, skip);
    turn.first = !state.initialized;
    turn.channels = { ...channels(ctx) };
    turn.playerName = ctx.name1;
    turn.actions = turn.manual ? [] : state.actions;
    turn.diaryAuthors = state.diaryAuthors;
    if (!turn.diaryAuthors.length) turn.channels.diary = false;
    turn.diaryStyle = turn.owner.diaryStyle;
    turn.following = state.following;
    turn.commentWindow = ctx.chatMetadata[key]?.commentWindow ?? 3;
    turn.focus = nextFocus(state.rows, turn.channels);
    turn.previous = state.rows;
    turn.targets = state.targets;
    const latestStream = state.activity.findLast(r => r.kind === 'live');
    turn.liveDue = !latestStream || ctx.chat.length - latestStream.floor >= 5;
    const previousFloor = ctx.chat.findLastIndex((m,i) => !m.is_user && !m.is_system && i !== skip);
    turn.quietAllowed = !turn.first && state.rows.some(r => r.floor === previousFloor && !r.mine && (r.kind === 'group' || r.kind === 'post'));
    turn.nextTime = !turn.manual ? (turn.owner.nextTime || '').trim() : '';
    turn.destination = turn.manual ? undefined : state.scene.destination;
    turn.plan = turn.manual ? '' : planPrompt(state);
    turn.writes = turn.first || turn.targets.length || ['dm', 'group', 'post', 'live', 'diary', 'todo'].some(k => turn.channels[k] !== false);
    return [
        phoneContext(state, !turn.manual),
        turn.plan,
        turn.nextTime && timeSkipPrompt(turn.nextTime),
        turn.writes && turn.mode === 'main' && '写完酒馆正文及预设要求的部分后，另起一行输出手机更新。' + outputInstruction(turn),
    ].filter(Boolean).join('\n\n');
}
function setSlot(turn, value) {
    context().setExtensionPrompt(key, value ? turn.start + value.replaceAll('{{', '｛｛') + turn.end : '', 1, 0, false);
}
function responsePolicy(ctx, turn, floor) {
    const allowed = Object.fromEntries(['dm', 'group', 'post', 'live', 'diary', 'todo'].map(k => [k, turn.channels?.[k] !== false && channels(ctx)[k] !== false]));
    const state = phoneState(ctx);
    const currentTargets = state.targets;
    const targets = turn.targets.filter(t => currentTargets.some(p => p.name === t.name && p.focus === t.focus));
    const diaryAuthors = turn.diaryAuthors.map(state.rename).filter(name => state.diaryAuthors.includes(name));
    const window = ctx.chatMetadata[key]?.commentWindow ?? 3;
    const expiredPosts = state.rows.filter(r => r.kind === 'post' && !r.replyTo && r.floor != null && floor - r.floor > window).map(r => r.postId);
    const knownNames = [...state.contacts.flatMap(p => [p.name, p.original, ...p.aliases, ...p.accounts.map(a => a.name)]), ...state.mergedNames.map(([name]) => name)];
    const dmAliases = [...new Set(knownNames)].map(name => [name, state.rename(name)]);
    return { knownTodos:turn.type === 'continue' ? state.todos : phoneState(ctx, floor).todos, expiredPosts, dmAliases, playerName:turn.playerName, first: turn.first, epoch: turn.epoch, sources: turn.sources, channels: allowed, removed: ctx.chatMetadata[key]?.removedGroups ?? [], discard: turn.discard, quietAllowed: turn.quietAllowed, targets, diaryAuthors, diaryAliases: state.diaryAliases };
}

// The host has already removed regenerated floors and run its summary interceptors here.
globalThis.pocketPhoneBeforeGeneration = async (_messages, _limit, _abort, type) => {
    const ctx = context();
    if (preparing) { preparing = undefined; unsetPrompt(); }
    if (!enabled(ctx) || preferences(ctx).setupPending || !ctx.chatId || !storyTypes.has(type)) return;
    const owner = local(ctx);
    const runEpoch = epoch(ctx);
    if (pending) await pending.promise;
    if (!enabled(context()) || runEpoch !== epoch(context()) || owner !== context().chatMetadata[key]) return;
    const mode = preferences(ctx).mode;
    let config;
    let configError;
    if (mode === 'secondary') {
        try { config = connection(ctx, true); } catch (error) { configError = error.message; }
    }
    awaitingReply = undefined;
    const marker = ctx.uuidv4();
    const start = '[phone:' + marker + ']';
    const end = '[/phone:' + marker + ']';
    preparing = { owner, epoch: runEpoch, type, mode, config, configError, start, end };
    setSlot(preparing, instructionFor(ctx, preparing));
};

events.on(E.WORLD_INFO_ACTIVATED, entries => {
    if (!preparing?.first || !live(context(), preparing)) return;
    preparing.catalog = sourceCatalog(entries);
    preparing.sources = preparing.catalog.map(c => c.label);
    if (preparing.mode === 'main') setSlot(preparing, instructionFor(context(), preparing));
});

events.makeLast(E.GENERATE_AFTER_DATA, (data, dryRun) => {
    if (dryRun || !preparing || preparing.owner !== context().chatMetadata[key]) return;
    const turn = preparing;
    preparing = undefined;
    unsetPrompt();
    const field = 'prompt' in data ? 'prompt' : 'input';
    const ctx = context();
    const instruction = live(ctx, turn) ? instructionFor(ctx, turn) : '';
    // Recheck visibility at dispatch. Preserve the preset's placement, including multimodal turns.
    let inserted = false;
    function replaceSlot(text) {
        const begin = text.indexOf(turn.start);
        const finish = text.indexOf(turn.end, begin);
        if (begin < 0 || finish < 0) return text;
        const result = text.slice(0, begin) + (inserted ? '' : instruction) + text.slice(finish + turn.end.length);
        inserted = true;
        return result;
    }
    const prompt = data[field];
    if (Array.isArray(prompt)) {
        for (const msg of prompt) {
            if (typeof msg.content === 'string') msg.content = replaceSlot(msg.content);
            else if (Array.isArray(msg.content)) {
                for (const part of msg.content) if (typeof part.text === 'string') part.text = replaceSlot(part.text);
            }
        }
        if (instruction && !inserted) prompt.unshift({ role: 'system', content: instruction });
    } else if (typeof prompt === 'string') {
        data[field] = replaceSlot(prompt);
        if (instruction && !inserted) data[field] = instruction + '\n\n' + prompt;
    }
    turn.prompt = data[field];
    turn.instruction = instruction;
    awaitingReply = live(ctx, turn) && (turn.writes || turn.nextTime || turn.plan || turn.actions.length) ? turn : undefined;
    if (awaitingReply && turn.writes && turn.mode === 'main') {
        toastr.info('本轮手机更新随正文一起生成', 'SillySully OS · 主模型', { timeOut: 2200, escapeHtml: true });
    }
});

// Keep the actual message array, including changes made by other request listeners.
events.makeLast(E.CHAT_COMPLETION_SETTINGS_READY, payload => {
    const turn = awaitingReply;
    if (!turn || !storyTypes.has(payload.type)) return;
    if (!live(context(), turn) && turn.instruction) {
        for (const message of payload.messages) {
            if (typeof message.content === 'string') message.content = message.content.replace(turn.instruction, '');
            else if (Array.isArray(message.content)) {
                for (const part of message.content) if (typeof part.text === 'string') part.text = part.text.replace(turn.instruction, '');
            }
        }
    }
    if (Array.isArray(payload.messages)) turn.prompt = payload.messages;
});

function saveReplyRows(message, swipe, entries, append = false) {
    const data = message[key] ??= {};
    const replies = data.replies ??= [];
    replies[swipe] = append ? [...(replies[swipe] ?? []), ...entries] : entries;
}

function retryTarget(ctx) {
    const id = ctx.chat.findLastIndex(m => !m.is_system);
    return id >= 0 && !ctx.chat[id].is_user && ctx.chat[id].mes?.trim() ? id : -1;
}

// Keep one prompt in memory so an immediate retry uses the original generation
// interceptors. Rebuild if the story, swipes or visible phone context changed.
function retryPhoneSnapshot(ctx, id) {
    const state = phoneState(ctx, id);
    return JSON.stringify([phoneContext(state, false), state.targets, state.following, state.diaryAuthors, state.diaryAliases]);
}

function sameStory(chat, history) {
    return chat.length === history.length && chat.every((m, i) => m.is_system ? history[i] === null : history[i]?.text === m.mes && history[i]?.swipe === m.swipe_id);
}

function retryState() {
    const ctx = context(), id = retryTarget(ctx);
    const reason = !enabled(ctx) ? '请先开启手机' : pending || isGenerating() ? '正在生成，请稍候' : id < 0 ? '请等待一条可见的角色回复' : '';
    return { id, reason };
}

function regenerate() {
    const ctx = context(), { id, reason } = retryState();
    if (reason) return warn(reason);
    const mode = preferences(ctx).mode;
    const turn = { manual: true, skipFloor: id, type: 'manual', mode, owner: local(ctx), epoch: epoch(ctx) };
    instructionFor(ctx, turn);
    if (!turn.writes) return warn('请先启用要生成的手机频道。');
    try {
        if (mode === 'secondary' || ctx.mainApi === 'openai') turn.config = connection(ctx, mode === 'secondary');
    } catch (error) { status(error.message); return warn(activity); }
    startJob(ctx, turn, ctx.chat[id], id);
}

// Rebuild from the host after a refresh as well. The quiet dry run includes this
// floor's finished story, visible history, world info and the selected preset.
async function requestManual(ctx, turn, signal, current, dispatch, instruction) {
    if (turn.config && lastPrompt?.owner === turn.owner && lastPrompt.epoch === turn.epoch && lastPrompt.message === ctx.chat[turn.skipFloor] && sameStory(ctx.chat, lastPrompt.history) && lastPrompt.snapshot === retryPhoneSnapshot(ctx, turn.skipFloor)) {
        turn.catalog = lastPrompt.catalog;
        turn.sources = lastPrompt.sources;
        const messages = Array.isArray(lastPrompt.prompt) ? structuredClone(lastPrompt.prompt) : [{ role: 'user', content: lastPrompt.prompt }];
        messages.push({ role: 'assistant', content: lastPrompt.message.mes }, { role: 'user', content: instruction });
        return complete(ctx, turn.config, messages, requestSignal(signal, turn.waitSeconds), false, dispatch);
    }
    const marker = 'pocket-phone-' + ctx.uuidv4();
    let request;
    const scan = args => {
        if (turn.first && args.activated?.entries) {
            turn.catalog = sourceCatalog([...args.activated.entries.values()]);
            turn.sources = turn.catalog.map(s => s.label);
        }
    };
    const capture = (data, dryRun) => {
        if (dryRun && JSON.stringify(data.prompt ?? data.input ?? '').includes(marker)) request = structuredClone(data);
    };
    events.on(E.GENERATE_AFTER_DATA, capture);
    events.on(E.WORLDINFO_SCAN_DONE, scan);
    try {
        const state = phoneState(ctx, turn.skipFloor);
        const prompt = [phoneContext(state, false), instruction, marker].filter(Boolean).join('\n\n');
        await ctx.generate('quiet', { quiet_prompt: prompt }, true);
    } finally {
        events.removeListener(E.GENERATE_AFTER_DATA, capture);
        events.removeListener(E.WORLDINFO_SCAN_DONE, scan);
    }
    signal.throwIfAborted();
    if (!current() || retryTarget(ctx) !== turn.skipFloor) throw new Error('楼层或候选回复已切换，本次重试已取消');
    if (!request) throw new Error('当前预设未装入手机指令，请检查预设的静默提示（quietPrompt）');
    const sourceInfo = turn.first && turn.catalog?.length ? '本次可引用的世界书条目：\n' + turn.catalog.map((s,i) => (i + 1) + '. ' + s.label + ' ' + s.hint).join('\n') : '';
    const replace = s => s.replace(marker, () => sourceInfo);
    const field = 'prompt' in request ? 'prompt' : 'input';
    const prompt = request[field];
    if (Array.isArray(prompt)) {
        for (const msg of prompt) {
            if (typeof msg.content === 'string') msg.content = replace(msg.content);
            else if (Array.isArray(msg.content)) for (const p of msg.content) if (typeof p.text === 'string') p.text = replace(p.text);
        }
    } else request[field] = replace(prompt);
    if (turn.config) {
        const messages = Array.isArray(prompt) ? prompt : [{ role: 'user', content: request[field] }];
        return complete(ctx, turn.config, messages, requestSignal(signal, turn.waitSeconds), false, dispatch);
    }
    dispatch();
    request.streaming = request.stream = false;
    if (ctx.mainApi === 'koboldhorde') return ctx.extractMessageFromData(await ctx.sendGenerationRequest('quiet', request), ctx.mainApi);
    const response = await fetch(getGenerateUrl(ctx.mainApi), { method: 'POST', headers: ctx.getRequestHeaders(), body: JSON.stringify(request), signal:requestSignal(signal, turn.waitSeconds) });
    if (!response.ok) throw new Error('主模型接口报错（HTTP ' + response.status + '）');
    return ctx.extractMessageFromData(await response.json(), ctx.mainApi);
}

function unpack(message, swipe, turn = {}, append = false, previous) {
    const active = swipe === (message.swipe_id ?? 0);
    const text = active ? message.mes : message.swipes?.[swipe];
    if (!text) return false;
    const result = splitReply(text);
    if (!result.found) return false;
    if (previous && !result.invalid) {
        result.entries = newActivity(result.entries, previous, turn.channels, turn.removed);
        if (needsAmbient(result.entries, turn.channels, turn.quietAllowed)) warn('主模型本楼未给出新的场外群消息或动态。');
    }
    const rows = batchRows(result, turn, result.story);
    const inboxNote = skippedInbox(result, rows, turn);
    const existing = message[key]?.replies?.[swipe] || [];
    const partial = !append && (result.warning || inboxNote) && existing.length;
    if (!turn.discard && !result.invalid) saveReplyRows(message, swipe, partial ? partialFloorAdditions(existing, rows) : rows, append || partial);
    if (active) {
        message.mes = result.story;
        if (message.extra?.display_text) message.extra.display_text = splitReply(message.extra.display_text).story;
    }
    if (message.swipes) message.swipes[swipe] = result.story;
    if (!turn.discard && result.invalid) { status('手机内容格式错误 · ' + result.reason); warn(activity); }
    else if (!turn.discard && (result.warning || inboxNote)) warn([result.warning, inboxNote].filter(Boolean).join(' · ') + (partial ? '，已保留本楼原记录' : ''));
    else if (!turn.discard && turn.first && !result.contacts) warn('本轮未返回角色档案，将在下次生成时再识别。');
    return true;
}

function skippedInbox(result, rows, policy) {
    if (policy.channels?.dm === false || policy.discard) return '';
    const count = result.entries.filter(r => r.kind === 'dm').length - rows.filter(r => r.kind === 'dm').length;
    return count > 0 ? '已略过 ' + count + ' 条发件人、收件人或会话不匹配的私聊' : '';
}

async function generatePhone(ctx, turn, message, swipe, signal, onDispatch) {
    const story = message.mes;
    const current = () => !signal.aborted && live(context(), turn) && ctx.chat.includes(message) && !message.is_system && story === message.mes && (message.swipe_id ?? 0) === swipe && (!turn.manual || retryTarget(ctx) === turn.skipFloor);
    const messages = turn.manual ? [] : [...(Array.isArray(turn.prompt) ? turn.prompt : [{ role:'user', content:turn.prompt }]), { role:'assistant', content:story }];
    const deadline = () => requestSignal(signal, turn.waitSeconds);
    const allowRetry = turn.mode === 'secondary' && preferences(ctx).retryEmpty !== false;
    const { result, retried } = await requestPhoneBatch(retry => {
        const dispatch = () => onDispatch(retry ? '正在重试手机格式（第 2 次请求）' : '');
        let instruction = manualInstruction(turn);
        if (!turn.manual && !turn.quietAllowed && (turn.channels.group !== false || turn.channels.post !== false)) instruction += '\n本楼至少写一条场外群消息或公开动态。';
        if (retry) instruction += '\n上次没有得到可用批次。请缩短内容，只写本楼必要的新记录，保留完整的开始行和结束行。';
        if (turn.manual) return requestManual(ctx, turn, signal, current, dispatch, instruction);
        return complete(ctx, turn.config, [...messages, {role:'user', content:instruction}], deadline(), false, dispatch);
    }, allowRetry, current, turn.type !== 'continue' && !!message[key]?.replies?.[swipe]?.length);
    if (!current()) return;
    let policy = responsePolicy(ctx, turn, ctx.chat.indexOf(message));
    result.entries = newActivity(result.entries, turn.previous, policy.channels, policy.removed);
    let retryError;
    if (!turn.manual && !result.warning && !retried && allowRetry && needsAmbient(result.entries, policy.channels, turn.quietAllowed)) {
        const repair = [...messages, { role:'user', content:[ '只补本楼的新场外活动。第一行写手机开始，最后一行写手机结束。',
            policy.channels.group && '群聊｜群名｜发件人｜内容', policy.channels.post && '动态｜本帖ID｜作者｜正文' ].filter(Boolean).join('\n') }];
        try {
            const extra = readManualReply(await complete(ctx, turn.config, repair, deadline(), false, () => onDispatch('副 API 正在补更（第 2 次请求）')));
            if (!extra.found || extra.invalid) throw new PhoneFormatError(extra.reason);
            if (extra.warning) result.warning = extra.warning;
            result.entries.push(...extra.entries.filter(row => row.kind === 'group' || row.kind === 'post'));
            result.groups.push(...extra.groups);
            result.contacts ??= extra.contacts;
        } catch (error) {
            retryError = phoneFailure(error, turn.waitSeconds);
        }
    }
    signal.throwIfAborted();
    if (!current()) return;
    policy = responsePolicy(ctx, turn, ctx.chat.indexOf(message));
    result.entries = newActivity(result.entries, turn.previous, policy.channels, policy.removed);
    let saved = batchRows(result, policy, story);
    const receivedCount = saved.filter(r => r.kind !== 'directory').length;
    const missing = needsAmbient(result.entries, policy.channels, turn.quietAllowed);
    const inboxNote = skippedInbox(result, saved, policy);
    const note = [result.warning, inboxNote, retryError ? '场外补更失败 · ' + retryError : missing ? '本楼没有新的群消息或动态' : ''].filter(Boolean).join(' · ');
    if (!saved.length && (turn.manual || note)) throw new Error('模型返回了空更新' + (note ? ' · ' + note : ''));
    const previousRows = message[key]?.replies?.[swipe];
    const partial = turn.type !== 'continue' && (result.warning || inboxNote) && previousRows?.length;
    let count = receivedCount;
    if (partial) {
        saved = partialFloorAdditions(previousRows, saved);
        count = saved.filter(r => r.kind !== 'directory').length;
    } else if (turn.manual && previousRows?.length) {
        const { rename } = phoneState(ctx);
        const rewritten = new Set(saved.filter(row => row.kind === 'diary').map(row => rename(row.author)));
        saved.push(...previousRows.filter(row => row.kind === 'diary' && !rewritten.has(rename(row.author))));
    }
    saveReplyRows(message, swipe, saved, turn.type === 'continue' || !!partial);
    if (turn.first && !result.contacts) warn('本轮未返回角色档案，将在下次生成时再识别。');
    try { await ctx.saveChat(); } catch {
        message[key].replies[swipe] = previousRows;
        throw new Error('酒馆未能保存手机记录，请检查本机酒馆连接');
    }
    return { count, note:[note, partial && '已保留本楼原记录'].filter(Boolean).join(' · ') };
}

const received = (id, type) => {
    const ctx = context();
    const turn = awaitingReply;
    const message = ctx.chat[id];
    if (!turn || turn.owner !== ctx.chatMetadata[key] || !message || message.is_user || (!storyTypes.has(type) && type !== 'appendFinal')) return;
    awaitingReply = undefined;
    const swipe = message.swipe_id ?? 0;
    if (!live(ctx, turn)) {
        if (turn.mode === 'main') {
            (message[key] ??= {}).candidateContext = { discard: true };
            if (unpack(message, swipe, { discard: true })) ctx.updateMessageBlock(id, message);
        }
        return;
    }
    const unanchored = turn.owner.unanchored;
    if (turn.actions.length && !turn.stopped && !message.is_system && splitReply(message.mes || '').story.trim()) {
        recordStoryActions(message, swipe, turn.actions, turn.type === 'continue');
    }
    if (unanchored?.length) {
        const data = message[key] ??= {};
        (data.sent ??= []).push(...unanchored);
        delete turn.owner.unanchored;
    }
    if (turn.nextTime && turn.owner.nextTime === turn.nextTime && turn.type !== 'continue') {
        delete turn.owner.nextTime;
        ctx.saveMetadataDebounced();
    }
    if (turn.destination && !message.is_system && !turn.stopped && splitReply(message.mes || '').story.trim() && finishTravel(turn.owner, turn.destination)) {
        ctx.saveMetadataDebounced();
    }
    if (!turn.writes) { changed(); return; }
    if (turn.mode === 'main') {
        const candidate = responsePolicy(ctx, turn, ctx.chat.indexOf(message));
        (message[key] ??= {}).candidateContext = candidate;
        if (unpack(message, swipe, candidate, turn.type === 'continue', turn.previous)) ctx.updateMessageBlock(id, message);
        else if (!turn.stopped) { status('#' + id + ' 楼 · 主模型只返回了剧情，没有手机更新标签。'); warn(activity); }
        changed();
    }
    lastPrompt = turn.prompt && turn.type !== 'continue' ? {
        owner: turn.owner, epoch: turn.epoch, prompt: turn.prompt, catalog: turn.catalog, sources: turn.sources, message,
        history: ctx.chat.map(m => m.is_system ? null : { text: m.mes, swipe: m.swipe_id }), snapshot: retryPhoneSnapshot(ctx, Number(id)),
    } : undefined;
    if (turn.mode === 'main') return;
    if (turn.configError) { status('副 API 未调用 · ' + turn.configError); return warn(activity); }
    if (!message.mes?.trim() || !turn.prompt) return;
    startJob(ctx, turn, message, id);
};
events.makeFirst(E.MESSAGE_RECEIVED, received);

function startJob(ctx, turn, message, id) {
    turn.waitSeconds = turn.mode === 'secondary' ? secondaryWaitSeconds(preferences(ctx).waitSeconds) : 120;
    const swipe = message.swipe_id ?? 0;
    const controller = new AbortController();
    const job = { controller };
    pending = job;
    const label = '#' + id + ' 楼 · ' + (turn.config?.model || ctx.mainApi);
    status('正在准备手机更新 · ' + label);
    const signal = controller.signal;
    function announce(stage) {
        if (job.toast) toastr.clear(job.toast, { force: true });
        status((stage || (turn.manual ? '正在重新生成手机内容' : '副 API 正在生成手机内容')) + ' · ' + label);
        job.toast = toastr.info(activity, 'SillySully OS', { timeOut: 0, extendedTimeOut: 0, escapeHtml: true });
    }
    let outcome = '';
    job.promise = generatePhone(ctx, turn, message, swipe, signal, announce).then(result => {
        if (pending !== job) return;
        outcome = result === undefined ? '本次手机更新已丢弃' : '手机更新完成 · 写入 ' + result.count + ' 条' + (result.note ? ' · ' + result.note : '');
        outcome += ' · ' + label;
        toastr.info(outcome, 'SillySully OS', { escapeHtml: true, timeOut: 3200, closeButton: true, onCloseClick: () => dismissNotice(outcome) });
    }).catch(error => {
        if (pending === job) {
            outcome = '手机更新失败 · ' + label + ' · ' + phoneFailure(error, turn.waitSeconds);
            warn(outcome);
        }
    }).finally(() => {
        if (job.toast) toastr.clear(job.toast, { force: true });
        if (pending === job) { pending = undefined; status(outcome); }
    });
}

function cancelWork() {
    lastPrompt = undefined;
    if (preparing) preparing.discard = true;
    if (awaitingReply) awaitingReply.discard = true;
    unsetPrompt();
    cancelPhoneJob();
}

function cancelPhoneJob() {
    pending?.controller.abort();
    if (pending?.toast) {
        toastr.clear(pending.toast, { force: true });
        pending.toast = null;
        toastr.info('本次手机更新已取消', 'SillySully OS', { timeOut: 2200 });
    }
    pending = undefined;
    status('');
}
events.on(E.GENERATION_STOPPED, () => {
    if (!preparing && !awaitingReply && !pending) return;
    if (awaitingReply?.mode === 'main') awaitingReply.stopped = true;
    else cancelWork();
});
events.on(E.CHAT_CHANGED, () => {
    if (migrateInputFloors(context())) saveChatDebounced();
    const reopen = view?.isOpen;
    view?.close();
    lastPrompt = undefined;
    if (preparing || awaitingReply || pending) cancelWork();
    preparing = awaitingReply = undefined;
    status('');
    if (reopen) void open();
});
events.on(E.MESSAGE_SENT, id => { bindUserFloor(context(), Number(id)); changed(); });
events.on(E.MESSAGE_EDITED, id => { resetInputFloor(context(), Number(id)); changed(); });
events.on(E.MESSAGE_DELETED, () => pruneOrphanInputs(context()));
events.on(E.MESSAGE_SWIPE_DELETED, ({ messageId, swipeId }) => {
    const data = context().chat[messageId]?.[key];
    if (data?.sent) {
        data.sent = data.sent.filter(row => row.sourceSwipe !== swipeId);
        for (const row of data.sent) if (row.sourceSwipe > swipeId) row.sourceSwipe--;
    }
    context().chat[messageId]?.[key]?.replies?.splice(swipeId, 1);
    context().chat[messageId]?.[key]?.storyActions?.splice(swipeId, 1);
    changed();
});
events.makeFirst(E.MESSAGE_SWIPED, async id => {
    const ctx = context();
    const message = ctx.chat[id];
    // Older, unopened candidates can still contain the original phone block. Keep it
    // out of narrative history even when the master switch is currently off.
    if (message && (message[key] || enabled(ctx) || ctx.chatMetadata[key]?.enabled) && unpack(message, message.swipe_id ?? 0, message[key]?.candidateContext)) {
        ctx.updateMessageBlock(id, message);
        await ctx.saveChat();
    }
    changed();
});
for (const event of [E.MESSAGE_DELETED, E.MESSAGE_UPDATED, E.CHARACTER_MESSAGE_RENDERED]) events.on(event, changed);

let syncLauncher;
let opening = false;
async function open() {
    if (view?.isOpen || opening) return;
    view?.close();
    opening = true;
    try {
        const { openPhone } = await import('./ui.js');
        void checkUpdate(context(), preferences(context())).catch(error => console.debug('[SillySully OS]', error.message));
        view = openPhone(context, { launcherChanged: () => syncLauncher?.(), checkUpdate: () => checkUpdate(context(), preferences(context()), true), activity: () => activity, busy: () => !!pending, dismissNotice, readChanged: () => { saveChatDebounced(); syncLauncherBadge(); }, retryState, regenerate, cancelWork, cancelPhoneJob, closed: () => { view = undefined; } });
    } catch (error) {
        console.error('[Pocket Phone] Unable to open the phone', error);
        warn('手机打开失败：' + (error?.message || '界面加载异常'));
    } finally { opening = false; }
}
events.on(E.APP_READY, () => {
    if (migrateInputFloors(context())) saveChatDebounced();
    syncLauncher = setupLauncher(preferences(context()), () => context().saveSettingsDebounced(), open);
    syncLauncherBadge();
});
