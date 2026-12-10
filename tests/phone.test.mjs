import assert from 'node:assert/strict';
import { test } from 'node:test';
import { manualInstruction, readManualReply } from '../manual.js';
import { setTodoDecision, setDestination, finishTravel, setDiarySubscription } from '../directory.js';
import { recordStoryActions, bindUserFloor, resetInputFloor, pruneOrphanInputs } from '../records.js';
import { planPrompt } from '../planner.js';

test('todo context distinguishes observed effects from conditional stakes across both output formats', () => {
    const task = { id:'letter', track:'Main', title:'补上缺页', cause:'阿青从驿站取回一封破损的信。', summary:'会面地点写在缺页上。', effect:'两人暂时无法约定碰头地点。', next:'去问送信员。', stakes:'如果耽误到末班船开走，可能赶不上会面。' };
    const json = splitReply(JSON.stringify({todos:task}), true);
    const manual = readManualReply(['手机开始','待办脉络|letter|' + [task.cause,task.effect,task.stakes].join('|'),
        '待办｜letter｜主线｜补上缺页｜进行中｜' + task.summary + '｜' + task.next,'手机结束'].join('\n'));
    for (const result of [json,manual]) {
        const row = result.todos[0];
        for (const k of ['cause','summary','effect','next','stakes']) assert.equal(row[k],task[k]);
        const ctx = {extensionSettings:{},chatMetadata:{},chat:[{[key]:{replies:[batchRows(result),[]]}}]};
        setTodoDecision(ctx,'letter','放弃');
        const updated = splitReply(JSON.stringify({todos:{id:'letter',track:'main',title:'补上缺页',summary:'送信员已下班。'}}), true);
        ctx.chat.push({[key]:{replies:[batchRows(updated)]}});
        const view = () => phoneState(ctx).todos[0];
        assert.equal(view().cause,task.cause);
        assert.equal(view().causeFloor,0);
        assert.equal(view().decision,'放弃');
        assert.ok(!view().effect && !view().stakes && !view().next);
        assert.match(phoneContext(phoneState(ctx)),/驿站/);
        ctx.chat[0].is_system = true;
        assert.ok(!view().cause && !phoneContext(phoneState(ctx)).includes('驿站'));
        ctx.chat[0].is_system = false; ctx.chat[0].swipe_id = 1;
        assert.ok(!view().cause);
        assert.ok(!ctx.chat[1][key].replies[0][0].cause, 'derived history never written back');
    }
});

test('malformed siblings are isolated; incomplete standalone replies never replace records', () => {
    const result = readManualReply('手机开始\n私聊｜不完整\n待办脉络｜x｜缘由未知\n待办｜x｜支线｜寻人｜进行中｜只知道老李搬走了。\n手机结束');
    assert.ok(result.warning && !result.invalid);
    assert.equal(result.todos[0].summary,'只知道老李搬走了。');
    assert.equal(result.todos[0].next,'');
    assert.ok(readManualReply('手机开始\n待办脉络｜x｜旧事\n手机结束').invalid);
    assert.equal(readManualReply('手机开始\n待办｜x｜主线｜寻人｜进行中｜失联。').todos.length,1);
    const parsed = splitReply(JSON.stringify({contacts:[{}],groups:[{name:'坏数据',members:1}],updates:'wrong',
        todos:{id:7,分类:'主线',标题:'找车票',当前进展:'车票丢了。',起因:'-',已知影响:'不能进站。',暂缓影响:'未知'}}), true);
    assert.ok(parsed.warning && !parsed.invalid);
    assert.equal(parsed.contacts,undefined);
    assert.equal(parsed.todos[0].id,'7');
    assert.equal(parsed.todos[0].effect,'不能进站。');
    assert.ok(!parsed.todos[0].cause && !parsed.todos[0].stakes);
    assert.ok(splitReply('{"todos":[{"title":"截断"',true).invalid);
});

test('clearing one channel preserves unrelated saved records on a malformed alternate reply', () => {
    const task = {kind:'todo', id:'gate', track:'主线', title:'城门', summary:'车队停在城外。', cause:'东门被洪水冲坏。'};
    const message = {swipe_id:0, swipes:['正文','另一段正文。<phone_updates>{"todos":['],
        [key]:{replies:[[],[task, {kind:'dm',text:'你好'}]]}};
    clearEntries({chat:[message],chatMetadata:{}}, row => row.kind === 'dm');
    assert.deepEqual(message[key].replies[1],[task]);
    assert.equal(message.swipes[1],'另一段正文。');
});

test('the map queues a reversible move and only consumes the dispatched selection', () => {
    let serial = 0;
    const meta = {};
    const scene = {location:'车站', places:[{name:'旧书店'},{name:'花房'}]};
    const source = {[key]:{replies:[batchRows(splitReply(JSON.stringify({scene}),true)),[]]}};
    const ctx = {uuidv4:()=>String(++serial), chatMetadata:{[key]:meta}, chat:[source], extensionSettings:{}};
    const state = () => phoneState(ctx);
    setDestination(ctx,'未收录'); setDestination(ctx,'车站');
    assert.equal(meta.destination,undefined);
    setDestination(ctx,'花房');
    const first = meta.destination;
    assert.equal(state().scene.location,'车站');
    assert.match(planPrompt(state()),/花房/);
    setDestination(ctx,'旧书店');
    assert.equal(finishTravel(meta,first),false);
    source.is_system = true; assert.equal(planPrompt(state()),'');
    source.is_system = false; source.swipe_id = 1; assert.equal(planPrompt(state()),'');
    source.swipe_id = 0; assert.match(planPrompt(state()),/旧书店/);
    setDestination(ctx,''); setDestination(ctx,'旧书店');
    assert.equal(finishTravel(meta,meta.destination),true);
    assert.equal(planPrompt(state()),'');
});

test('plain-language errands update by id and project only visible user choices into the main prompt', () => {
    const manual = readManualReply('手机开始\n待办｜letter｜主线｜找信｜进行中｜来信少了最后一页。｜去问送信的人。\n待办｜cat｜支线｜找猫｜进行中｜小猫跑出了花房。｜看看花盆后面。\n手机结束');
    const onFloor = parsed => ({[key]:{replies:[batchRows(parsed)]}});
    const ctx = {chatMetadata:{},extensionSettings:{},chat:[onFloor(manual)]};
    const state = () => phoneState(ctx);
    assert.equal(state().todos.length,2);
    assert.equal(planPrompt(state()),'');
    setTodoDecision(ctx,'letter','优先'); setTodoDecision(ctx,'cat','优先');
    assert.equal(state().todos.find(t=>t.id==='letter').decision,'');
    setTodoDecision(ctx,'letter','放弃');
    assert.match(planPrompt(state()),/放弃/);
    assert.match(planPrompt(state()),/看看花盆后面/);
    const done = splitReply('{"todos":[{"id":"cat","track":"side","title":"找到小猫","summary":"小猫已经回家。","status":"done"}]}',true);
    ctx.chat.push(onFloor(done));
    assert.equal(state().todos.length,2);
    assert.equal(state().todos.find(t=>t.id==='cat').decision,'');
    assert.doesNotMatch(planPrompt(state()),/小猫/);
    ctx.chat[1].is_system=true;
    assert.match(planPrompt(state()),/看看花盆后面/);
    ctx.chat[0].is_system=true; assert.equal(planPrompt(state()),'');
    assert.equal(phoneContext(state()),'');
    ctx.chat[0].is_system=false; setTodoDecision(ctx,'letter','');
    assert.doesNotMatch(planPrompt(state()),/来信/);
    assert.deepEqual(batchRows(manual,{channels:{todo:false}}),[]);
    assert.match(splitReply('{"todos":[{"title":"?"}]}',true).reason,/待办/);
});
import { batchRows, clearEntries, key, ledger, markRead, needsAmbient, newActivity, sendEntry, splitReply, visibleRows } from '../records.js';
import { enabled, phoneState, phoneContext, outputInstruction, setCorrection, setGroup, removeGroup, setFollowing, nextFocus, mergeIdentities, setRemark, setNextTime, timeSkipPrompt } from '../directory.js';

test('diary Markdown survives both protocols, including empty lines, tables and quoted closing tags', () => {
    const lines = ['**窗边**', '', '| 记得 | 忘了 |', '| --- | --- |', '| 茶 | 糖 |', '', '> 门上的字是 </phone_updates>。'];
    const diary = { author:'阿青', title:'门缝', style:'鬼鬼', markdown:lines };
    const json = JSON.stringify({ diaries:[diary] });
    const parsed = splitReply('楼层正文。<phone_updates>' + json + '</phone_updates>后记。');
    assert.equal(parsed.story, '楼层正文。后记。');
    assert.equal(parsed.diaries[0].text, lines.join('\n'));
    assert.equal(parsed.diaries[0].style, '诡谲');
    const raw = ['手机开始', '日记｜阿青｜-｜诡谲｜门缝｜' + lines.join('\n'), '私聊｜阿青｜阿青｜睡了吗', '手机结束'].join('\n');
    const manual = readManualReply(raw);
    assert.equal(manual.diaries[0].text, lines.join('\n'));
    assert.equal(manual.entries[0].text, '睡了吗');
    assert.equal(readManualReply(raw.replace('手机结束','')).diaries[0].text,lines.join('\n'));
    assert.equal(splitReply('更新如下：\n' + json + '\n完毕。', true).diaries[0].title, '门缝');
    assert.equal(splitReply('{"diaries":[' + JSON.stringify(diary), true).invalid, true);
    const mixed = splitReply(JSON.stringify({ updates:[null, dm], diaries:[{}, diary] }), true);
    assert.ok(mixed.warning && !mixed.invalid);
    assert.equal(mixed.entries.length, 1);
    assert.equal(mixed.diaries.length, 1);
    assert.ok(splitReply('{"diaries":[{}]}',true).invalid);
});

test('diary shares floor visibility, read state and both generation modes with a per-chat style', () => {
    const turn = { channels:{}, targets:[], diaryStyle:'深沉' };
    for (const generate of [manualInstruction, outputInstruction]) {
        assert.match(generate(turn), /本轮文风选「深沉」/);
        assert.doesNotMatch(generate({...turn, channels:{diary:false}}), /本轮文风选/);
    }
    const parsed = splitReply('{"diary":{"name":"阿青","body":"秘密日记"}}', true);
    assert.deepEqual(batchRows(parsed,{channels:{diary:false}}), []);
    const rows = batchRows(parsed,turn);
    const message = { [key]:{replies:[rows,[]]} };
    const ctx = { chatMetadata:{}, extensionSettings:{}, chat:[message] };
    const prompt = () => phoneContext(phoneState(ctx));
    assert.match(prompt(),/秘密日记/);
    assert.ok(markRead(phoneState(ctx).activity));
    assert.ok(!rows[0].unread);
    message.is_system = true; assert.equal(prompt(),'');
    message.is_system = false; message.swipe_id = 1; assert.equal(prompt(),'');
    message.swipe_id = 0; assert.match(prompt(),/秘密日记/);
});

const dm = { kind: 'dm', thread: '小满', author: '小满', text: '去河边走走？' };
const post = { kind: 'post', thread: '', author: '小满', text: '河边起风了。' };

test('player inputs follow the source candidate and the user floor even if its assistant reply survives', () => {
    const ctx = { chatMetadata:{}, chat:[{is_user:true},{swipe_id:0}] };
    sendEntry(ctx, {...dm,text:'带上钥匙'});
    ctx.chat[1].swipe_id = 1;
    assert.equal(visibleRows(ctx).length,0);
    ctx.chat[1].swipe_id = 0;
    ctx.chat.push({is_user:true});
    bindUserFloor(ctx,2);
    ctx.chat[2].is_system = true;
    assert.equal(visibleRows(ctx).length,0);
    ctx.chat[2].is_system = false;
    assert.equal(visibleRows(ctx).length,1);
    resetInputFloor(ctx,2);
    assert.equal(visibleRows(ctx).length,0);
    sendEntry(ctx,dm);
    ctx.chat.push({});
    sendEntry(ctx,dm);
    ctx.chat.splice(2,1);
    pruneOrphanInputs(ctx);
    assert.equal(visibleRows(ctx).length,0);
});

test('grounded todos require a quote in the actual reply in both generation formats', () => {
    const story = '小满把钥匙交给了我。';
    const task = {id:'k', track:'主线', title:'逃离火场', summary:'大楼已着火', evidence:story};
    const result = splitReply(JSON.stringify({todos:[task]}),true);
    assert.equal(batchRows(result,{},'大家在吃饭。').length,0);
    const item = batchRows(result,{},story)[0];
    assert.equal(item.title,story); assert.equal(item.summary,story);
    const manual = readManualReply('手机开始\n待办｜k｜主线｜找钥匙｜进行中｜交接钥匙｜-\n待办依据｜k｜'+story+'\n手机结束');
    assert.equal(batchRows(manual,{},story)[0].evidence,story);
    const ctx={chatMetadata:{},chat:[{mes:'原文已修改', [key]:{replies:[[item]]}}]};
    assert.equal(phoneState(ctx).todos.length,0);
});

test('expired post comments are dropped without deleting history or unrelated activity', () => {
    const update = {updates:[{...post,replyTo:'expired'},{...post,replyTo:'fresh'},dm]};
    const rows = batchRows(splitReply(JSON.stringify(update),true), {expiredPosts:['expired']});
    assert.deepEqual(rows.map(r=>r.replyTo || r.kind),['fresh','dm']);
});

test('a player DM reaches the next story with sender and recipient, once per visible candidate', () => {
    const ctx = { chatMetadata:{}, chat:[{}], extensionSettings:{} };
    const state = () => phoneState(ctx);
    sendEntry(ctx, { ...dm, author:'我', text:'替我支开阿青。' });
    ctx.chat.push({ is_user:true, mes:'我继续吃饭。' });
    const dispatched = state().actions;
    assert.equal(dispatched.length, 1);
    assert.match(phoneContext(state()), /"thread":"小满","author":"我","text":"替我支开阿青。","mine":true,"newPlayerAction":true/);
    assert.doesNotMatch(phoneContext(state(), false), /newPlayerAction/);
    sendEntry(ctx, { ...dm, author:'我', text:'钥匙也给你。' }); // Sent after dispatch.
    const reply = { swipe_id:0 };
    ctx.chat.push(reply);
    recordStoryActions(reply, 0, dispatched, false);
    assert.equal(state().actions.length, 1);
    assert.match(phoneContext(state()), /"text":"替我支开阿青。","mine":true}/);
    recordStoryActions(reply, 0, state().actions, true);
    assert.equal(state().actions.length, 0);
    assert.equal(phoneState(ctx, 2).actions.length, 2);
    reply.swipe_id = 1;
    assert.equal(state().actions.length, 2);
    ctx.chat[0].is_system = true;
    assert.doesNotMatch(phoneContext(state()), /替我支开/);
    clearEntries(ctx, () => true);
    assert.equal(state().actions.length, 0);
});

test('legacy messages remain visible without replaying the entire archive on upgrade', () => {
    const old = { ...dm, mine:true, time:1 }, recent = { ...old, time:2 };
    const ctx = { chatMetadata:{}, chat:[{[key]:{sent:[old]}},{[key]:{sent:[recent]}}] };
    const state = phoneState(ctx);
    assert.equal(state.rows.length, 2);
    assert.equal(state.actions.length, 1);
    recordStoryActions(ctx.chat[1], 0, state.actions, true);
    assert.deepEqual(phoneState(ctx).actions, []);
});

test('diary subscriptions scope both protocols, normalize aliases, and retain visible archives', () => {
    const ctx = { chatMetadata:{}, extensionSettings:{}, chat:[{}] };
    ctx.chat[0][key] = { replies:[[{ kind:'directory', contacts:[{ name:'小满', aliases:['满满'] }], groups:[] }]] };
    setDiarySubscription(ctx,'满满',true);
    setDiarySubscription(ctx,'阿青',true);
    const { diaryAuthors, diaryAliases } = phoneState(ctx);
    assert.deepEqual(diaryAuthors,['小满','阿青']);
    const turn = { channels:{}, targets:[], diaryAuthors, diaryAliases };
    for (const prompt of [manualInstruction(turn),outputInstruction(turn)]) assert.match(prompt, /只为玩家订阅的角色.*小满.*阿青/);
    const result = readManualReply('手机开始\n日记｜满满｜晚上｜可爱｜茶｜**好喝**\n日记｜路人｜晚上｜深沉｜风｜很冷\n手机结束');
    const rows = batchRows(result, turn);
    assert.deepEqual(rows.map(row => row.author), ['小满']);
    ctx.chat.push({[key]: {replies:[rows]}});
    setDiarySubscription(ctx,'满满',false);
    assert.deepEqual(phoneState(ctx).diaryAuthors, ['阿青']);
    assert.equal(phoneState(ctx).activity[0].text, '**好喝**');
    assert.deepEqual(batchRows(result, {...turn,diaryAuthors:[]}), []);
    ctx.chat[1].is_system = true;
    assert.equal(phoneState(ctx).activity.length, 0);
});

test('merge and private remarks preserve origin, separate accounts and per-swipe read state', () => {
    const ctx = { chatMetadata:{}, extensionSettings:{}, chat:[] };
    const updates = n => [{...dm, author:n, thread:n}];
    const batch = (updates, contacts) => batchRows(splitReply(JSON.stringify({updates, contacts}), true), {first:true});
    ctx.chat.push({ swipe_id:0, [key]:{replies:[batch(updates('原名'), [{name:'原名', accounts:[{name:'小号', type:'游戏号'}]}]), batch(updates('原名'))]} },
        { [key]:{replies:[batch([...updates('旧称'),...updates('小号')])]} });
    setRemark(ctx,'旧称','特别备注♡');
    assert.ok(mergeIdentities(ctx, ['原名','旧称'], '原名'));
    let state=phoneState(ctx);
    assert.equal(state.displayName('旧称'),'特别备注♡');
    assert.equal(state.rows.filter(r=>r.thread==='原名'&&r.unread).length,2);
    assert.equal(state.rows.at(-1).account.owner,'原名');
    const prompt=phoneContext(state);
    assert.ok(!prompt.includes('特别备注') && !prompt.includes('unread'));
    assert.ok(markRead(state.rows.filter(r=>r.thread==='原名')));
    assert.equal(phoneContext(phoneState(ctx)),prompt);
    ctx.chat[0].swipe_id=1; assert.ok(phoneState(ctx).rows[0].unread);
    ctx.chat[0].is_system=true; state=phoneState(ctx);
    assert.deepEqual(state.rows.map(r=>r.floor),[1,1]); assert.ok(!state.rows[0].unread);
    ctx.chat[0].is_system=false; ctx.chat[0].swipe_id=0;
    assert.ok(!phoneState(ctx).rows[0].unread);
    setRemark(ctx,'原名','');
    assert.equal(phoneState(ctx).displayName('原名'),'原名');
    assert.equal(ctx.chat[1][key].replies[0][0].thread,'旧称');
});

test('floor visibility, swipe selection and clearing share one record source', () => {
    const first = { swipe_id: 0, [key]: { replies: [[dm], [post]] } };
    const last = {};
    const ctx = { chat: [first, last], chatMetadata: {} };
    sendEntry(ctx, { ...dm, author: '我', text: '{{user}}' });
    assert.deepEqual(visibleRows(ctx).map(x => x.floor), [0, 1]);
    first.is_system = true;
    assert.ok(!ledger(visibleRows(ctx)).includes(dm.text));
    assert.equal(JSON.parse(ledger(visibleRows(ctx)).split('\n')[1])[0].text, '{{user}}');
    first.is_system = false;
    first.swipe_id = 1;
    assert.equal(visibleRows(ctx)[0].text, post.text);
    assert.equal(visibleRows(ctx, 0).length, 1);
    clearEntries(ctx, x => x.kind === 'dm');
    assert.equal(visibleRows(ctx).length, 1);
    first.swipe_id = 0;
    assert.equal(ledger(visibleRows(ctx)), '');
    ctx.chat.shift();
    assert.equal(visibleRows(ctx).length, 0);
});

test('separate phone updates from prose after streaming and sentence trimming', () => {
    const json = JSON.stringify([dm, post]);
    for (const block of [`<!--<phone_updates>${json}</phone_updates>-->`, `<phone_updates>${json}</phone_updates>`, `<!--<phone_updates>${json}`]) {
        const result = splitReply('河边见。\n' + block);
        assert.equal(result.story, '河边见。');
        assert.deepEqual(result.entries.map(x => x.text), [dm.text, post.text]);
    }
    const bad = splitReply('河边见。\n<!--<phone_updates>[{"kind":');
    assert.equal(bad.story, '河边见。');
    assert.equal(bad.invalid, true);
    assert.equal(splitReply('河边见。').found, false);
});

test('clearing a conversation also removes it from unopened multi-swipe responses', () => {
    const alt = '另一种剧情。<phone_updates>' + JSON.stringify([dm, post]) + '</phone_updates>';
    const message = { mes: '剧情。', swipe_id: 0, swipes: ['剧情。', alt] };
    const ctx = { chatMetadata: {}, chat: [message] };
    clearEntries(ctx, entry => entry.kind === 'dm');
    message.swipe_id = 1;
    assert.equal(message.swipes[1], '另一种剧情。');
    assert.deepEqual(visibleRows(ctx).map(entry => entry.kind), ['post']);
});

test('standalone generation accepts JSON and fenced JSON without stripping ordinary story text', () => {
    const json = JSON.stringify({ updates: [dm], contacts: [{ name: '甲' }], groups: [{ name: '码头' }] });
    for (const raw of [json, '```json\n' + json + '\n```', '<phone_updates>\n```json\n' + json + '\n```\n</phone_updates>']) {
        const parsed = splitReply(raw, true);
        assert.equal(parsed.entries[0].text, dm.text);
        assert.deepEqual(parsed.contacts[0].sources, []);
        assert.deepEqual(parsed.groups[0].members, []);
    }
    assert.equal(splitReply(json).found, false);
    assert.equal(splitReply('只是正文', true).found, false);
    assert.match(splitReply('{"updates":', true).reason, /语法/);
    assert.match(splitReply('{"updates":[{}]}', true).reason, /第 1 条/);
    assert.match(splitReply('{}', true).reason, /缺少 updates/);
    assert.equal(splitReply('{"streams":[]}', true).invalid, undefined);
});

test('manual updates preserve spoken punctuation, short messages, streams, comments and character identities', () => {
    const raw = ['手机开始', '角色｜阿青｜小青｜1｜馆员', '账号｜阿青｜青禾｜副号', '建群｜书友会｜阿青、乙',
        '私聊｜阿青｜阿青｜看！“今晚”|真的', '就开在这里。', '群聊｜书友会｜乙｜马上来',
        '动态｜p1｜阿青｜今晚延长开放', '评论｜p1｜乙｜太好了',
        '论坛｜p2｜同城｜晚自习｜甲｜有人一起吗？', '弹幕｜馆内｜观众｜到了！',
        '直播｜馆内｜阿青｜周六傍晚｜开门｜开播｜灯亮了', '心声｜阿青｜有点期待', '手机结束'].join('\n');
    const result = readManualReply(raw);
    assert.equal(result.entries[0].text, '看！“今晚”|真的\n就开在这里。');
    assert.equal(result.entries[3].replyTo, 'p1');
    assert.equal(result.entries[4].topic, '晚自习');
    assert.equal(result.streams[0].bullets[0].text, '到了！');
    assert.equal(result.contacts[0].accounts[0].name, '青禾');
    assert.equal(result.thoughts[0].text, '有点期待');
    assert.match(readManualReply(raw.replace('手机结束', '')).warning, /结束标记/);
    assert.match(readManualReply('手机开始\n私聊｜名字\n手机结束').reason, /第 1 行/);
    const instructions = manualInstruction({ first: false, channels: {live:false,post:false}, targets:[] });
    assert.ok(!instructions.includes('直播｜') && !instructions.includes('动态｜') && !instructions.includes('角色｜'));
});

test('legacy standalone JSON accepts explanatory fences, literal newlines and trailing commas while preserving punctuation inside quotes', () => {
    const input = '模型回复如下：\n```json\n{"updates":[{"kind":"post","author":"甲","text":"保留 ,} 和 </phone_updates>\n下一行",},],}\n```\n完毕';
    const parsed = readManualReply(input);
    assert.equal(parsed.entries[0].text, '保留 ,} 和 </phone_updates>\n下一行');
    assert.ok(readManualReply('{"updates":[{"kind":"post",').invalid);
});

test('first-round directory and manual corrections follow the visible source floor and activation', () => {
    const ctx = { chatMetadata: { [key]: { enabled: true } }, extensionSettings: {}, chat: [] };
    assert.equal(enabled(ctx), false, 'opening a chat in the old version must not enable the global switch');
    ctx.extensionSettings[key] = { enabled: true, epoch: 'a' };
    const payload = { contacts: [{ name: '甲', setting: '船长', sources: [1] }, { name: '乙', setting: '虚构来源', sources: [9] }], groups: [{ name: '船员', members: ['甲', '乙'] }], updates: [dm] };
    const result = splitReply('<phone_updates>' + JSON.stringify(payload) + '</phone_updates>');
    const entries = batchRows(result, { first: true, epoch: 'a', sources: ['港口 › 船长 (#1)'] });
    ctx.chat.push({ [key]: { replies: [entries] } });
    const state = () => phoneState(ctx);
    assert.equal(state().initialized, true);
    assert.equal(state().contacts[0].source, '港口 › 船长 (#1)');
    assert.equal(state().contacts[1].setting, '');
    setCorrection(ctx, { original: '甲', name: '丙', source: '港口 › 水手 (#2)', setting: '水手' });
    assert.deepEqual(state().groups[0].members, ['丙', '乙']);
    assert.ok(phoneContext(state()).includes('水手'));
    ctx.chat[0].is_system = true;
    assert.equal(phoneContext(state()), '');
    assert.equal(state().initialized, false);
    ctx.chat[0].is_system = false;
    ctx.chat[0].swipe_id = 1;
    assert.equal(phoneContext(state()), '');
    ctx.chat[0].swipe_id = 0;
    ctx.extensionSettings[key].epoch = 'b';
    assert.equal(state().initialized, false);
    assert.equal(state().contacts[0].name, '丙');
});

test('empty groups persist, removed groups stay removed, and disabled channels cannot write', () => {
    const ctx = { chat: [], chatMetadata: {}, extensionSettings: {} };
    setGroup(ctx, '船员', ['甲', '甲', '乙']);
    assert.deepEqual(phoneState(ctx).groups[0].members, ['甲', '乙']);
    removeGroup(ctx, '船员');
    const payload = { groups: [{ name: '船员', members: ['甲'] }], updates: [dm, { ...dm, kind: 'group', thread: '船员' }, post] };
    const parsed = splitReply('<phone_updates>' + JSON.stringify(payload) + '</phone_updates>');
    const entries = batchRows(parsed, { channels: { dm: false }, removed: ['船员'] });
    assert.deepEqual(entries.map(e => e.kind), ['post']);
    ctx.chat.push({ [key]: { replies: [entries] } });
    assert.deepEqual(phoneState(ctx).groups, []);
    setGroup(ctx, '船员', ['新成员']);
    assert.deepEqual(phoneState(ctx).groups[0].members, ['新成员']);
});

test('spectators can read NPC activity but cannot send text or attachments, even with a stale composer', () => {
    const group = '后厨', player = '阿蓝';
    const message = {kind:'group',thread:group,author:'主厨',text:'汤已经好了。'};
    const roster = members => ({kind:'directory',groups:[{name:group,members}],contacts:[]});
    const source = {[key]:{replies:[[roster(['主厨'])],[roster([player,'主厨'])]]},swipe_id:0};
    const ctx = {name1:player,chatMetadata:{},extensionSettings:{},chat:[source,{[key]:{replies:[[message]]}}]};
    const send = text => sendEntry(ctx,{...message,author:player,text});
    assert.equal(phoneState(ctx).rows[0].text,message.text);
    for (const text of ['试试','[转账] ¥12','[图片] 山','[语音] 喂','[表情] 好']) assert.equal(send(text),false);
    assert.equal(ctx.chat[1][key].sent,undefined);
    source.swipe_id = 1;
    assert.ok(phoneState(ctx).memberGroups.has(group));
    assert.ok(send('开饭啦'));
    source.is_system = true; // Chat history survives, but the roster floor is hidden.
    assert.equal(send('这次不该出现'),false);
    source.is_system = false;
    ctx.name1 = '阿蓝的同事';
    assert.equal(send('换身份'),false);
    setGroup(ctx,group,[ctx.name1],true);
    assert.ok(send('[语音] 到了'));
    removeGroup(ctx,group);
    assert.equal(send('删除后'),false);
    const turn = {playerName:player,channels:{},targets:[]};
    for (const build of [outputInstruction, manualInstruction]) assert.match(build(turn),/旁观第三方群.*阿蓝/);
    const result = splitReply(JSON.stringify({updates:[message,{...message,author:player}]}),true);
    assert.deepEqual(batchRows(result,turn).map(r=>r.author),['主厨']);
});

test('aliases share DMs while an explicitly identified alt account remains distinguishable', () => {
    const ctx = { chat: [], chatMetadata: {}, extensionSettings: {} };
    const person = (name, aliases = [], accounts = []) => ({ name, aliases, accounts, setting: '', sources: [] });
    const parsed = splitReply('<phone_updates>' + JSON.stringify({
        contacts: [person('林一', ['老林'], [{ name: '水鸟', type: '小号' }]), person('老林')],
        updates: [{ kind: 'dm', thread: '老林', author: '老林', text: ['啊', '我在楼下'] }, { ...post, author: '水鸟' }],
    }) + '</phone_updates>');
    ctx.chat.push({ [key]: { replies: [batchRows(parsed, { first: true })] } });
    const state = phoneState(ctx);
    assert.deepEqual(state.contacts.map(p => p.name), ['林一']);
    assert.deepEqual(state.rows.map(r => r.author), ['林一','林一','水鸟']);
    assert.equal(state.rows[1].thread, '林一');
    assert.deepEqual(state.rows[2].account, { owner: '林一', type: '小号' });
    setFollowing(ctx, '水鸟', true);
    assert.deepEqual(phoneState(ctx).following, ['水鸟']);
    setFollowing(ctx, '水鸟', false);
    assert.deepEqual(phoneState(ctx).following, []);
});

test('comments, forum history, streams and private thoughts respect floor visibility', () => {
    const ctx = { chat: [], chatMetadata: {}, extensionSettings: {} };
    const parsed = splitReply('<phone_updates>' + JSON.stringify({
        updates: [{ ...post, postId: 'opening', forum: '本地', topic: '渡口' }, { ...post, replyTo: 'opening', text: '几点？' }],
        streams: [{room:'河岸',host:'水手',storyTime:'第三天傍晚',title:'靠岸',scene:'开始收帆',bullets:[{author:'路人',text:'好大的风'}]}],
        thoughts: [{name:'船长',text:'希望赶上潮汐'}, {name:'旁人',text:'未选中'}],
    }) + '</phone_updates>');
    const rows = batchRows(parsed, { targets:[{name:'船长',focus:'担忧'}] });
    ctx.chat.push({ [key]: { replies:[rows] } });
    const state = phoneState(ctx);
    assert.equal(state.rows[1].replyTo, state.rows[0].postId);
    assert.notEqual(state.rows[0].postId, 'opening');
    assert.ok(phoneContext(state).includes('第三天傍晚'));
    assert.ok(phoneContext(state).includes('希望赶上潮汐'));
    assert.ok(!phoneContext(state).includes('未选中'));
    ctx.chat.push({ [key]: { replies:[[{ ...post, replyTo: state.rows[0].postId }]] } });
    ctx.chat[0].is_system = true;
    assert.equal(phoneContext(phoneState(ctx)), '');
});

test('a quiet beat is allowed after activity; repeated posts and orphan comments cannot mask a dry floor', () => {
    assert.equal(needsAmbient([], {}, true), false);
    assert.equal(needsAmbient([], {}), true);
    assert.equal(needsAmbient([], {group:false,post:false}), false);
    assert.deepEqual(newActivity([post, { ...post, text:'回复', replyTo:'missing' }], [post], {}, []), []);
    assert.equal(needsAmbient([dm], {}), true);
    assert.match(nextFocus([post], {}), /论坛/);
});

test('story spacetime, map places across floors and next-reply time fast-forward work in both protocols', () => {
    const ctx = { chat: [], chatMetadata: {}, extensionSettings: {} };
    const f1 = splitReply('<phone_updates>' + JSON.stringify({
        contacts: [{ name: '沈星回', aliases: ['星回'], setting: '', sources: [] }],
        scene: {
            storyTime: '周三傍晚 18:20',
            location: '旧天文台天台',
            note: '晚风微凉',
            places: [
                { name: '旧天文台天台', area: '北丘', who: ['星回'], status: '门半掩着' },
                { name: '兔子甜品屋', area: '南街', who: [], status: '排起长队' },
            ],
        },
        updates: [post],
    }) + '</phone_updates>');
    const rows1 = batchRows(f1, { first: true });
    assert.equal(rows1.find(r => r.kind === 'scene').unread, undefined);
    ctx.chat.push({ [key]: { replies: [rows1] } });

    let state = phoneState(ctx);
    assert.equal(state.scene.storyTime, '周三傍晚 18:20');
    assert.equal(state.scene.location, '旧天文台天台');
    assert.deepEqual(state.scene.places.find(p => p.name === '旧天文台天台').who, ['沈星回']);
    assert.equal(state.scene.places.find(p => p.name === '旧天文台天台').current, true);

    const f2 = readManualReply([
        '手机开始',
        '时空｜周三入夜 20:10｜南门长椅｜路灯刚亮',
        '地点｜南门长椅｜南街｜星回｜拎着草莓布丁袋',
        '手机结束',
    ].join('\n'));
    ctx.chat.push({ [key]: { replies: [batchRows(f2, {})] } });

    state = phoneState(ctx);
    assert.equal(state.scene.storyTime, '周三入夜 20:10');
    assert.equal(state.scene.location, '南门长椅');
    assert.equal(state.scene.places.find(p => p.name === '南门长椅').current, true);
    assert.equal(state.scene.places.find(p => p.name === '旧天文台天台').current, false);
    assert.equal(state.scene.places.length, 3);
    assert.ok(phoneContext(state).includes('南门长椅'));

    assert.equal(timeSkipPrompt(''), '');
    setNextTime(ctx, '  次日清晨七点  ');
    assert.equal(phoneState(ctx).scene.nextTime, '次日清晨七点');
    assert.match(timeSkipPrompt(phoneState(ctx).scene.nextTime), /次日清晨七点/);
    setNextTime(ctx, '   ');
    assert.equal(phoneState(ctx).scene.nextTime, '');
    assert.equal(ctx.chatMetadata[key].nextTime, undefined);
});
