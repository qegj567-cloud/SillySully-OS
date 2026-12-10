import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readManualReply, manualInstruction, requestPhoneBatch, PhoneFormatError } from '../manual.js';
import { batchRows, key } from '../records.js';
import { phoneState, phoneContext, outputInstruction } from '../directory.js';

const policy = {playerName:'阿澄', channels:{}, targets:[], dmAliases:[['小林','林舟']]};
const incoming = (author, thread, text, extra = {}) => ({kind:'dm',author,thread,text,...extra});
const letter = '【手机开始】\n来信｜林舟｜阿澄，小唐把钥匙交给我了。\n【手机结束】';
const receive = text => batchRows(readManualReply(text), policy);

test('only NPC-to-player messages enter the sender account in both supported formats', () => {
    for (const prompt of [manualInstruction(policy),outputInstruction(policy)]) assert.match(prompt,/阿澄.*角色之间互发的私信不进入/);
    assert.deepEqual(receive(letter).map(r=>[r.thread,r.text]),[['林舟','阿澄，小唐把钥匙交给我了。']]);
    const rows = [
        incoming('林舟','林舟','给玩家',{recipient:'阿澄'}),
        incoming('小林','林舟','别名',{to:'user'}),
        incoming('小唐','林舟','串线'),
        incoming('林舟','林舟','给第三人',{receiver:'小唐'}),
        incoming('阿澄','林舟','冒充玩家'),
        incoming('林舟','阿澄','会话写了玩家名'),
        incoming('林舟','林舟','冲突',{recipient:'阿澄',to:'小唐'}),
        incoming('林舟小号','林舟','不同账号'),
        {kind:'group',author:'林舟',thread:'社团',text:'好'},
    ];
    assert.deepEqual(receive(JSON.stringify({updates:rows})).map(r=>r.text),['给玩家','别名','会话写了玩家名','好']);
    assert.deepEqual(receive('手机开始\n私聊｜林舟｜小唐｜给第三人\n动态｜p｜作者｜有效动态\n手机结束').map(r=>r.text),['有效动态']);
});

test('legacy cross-account records stay out of the UI and prompt; player sends remain visible', () => {
    const sent = {...incoming('阿澄','林舟','玩家发的'),mine:true};
    const old = incoming('林舟','小唐','第三方私信');
    const ctx = {name1:'阿澄',extensionSettings:{},chatMetadata:{},chat:[{[key]:{sent:[sent],replies:[[old]]}}]};
    const state = phoneState(ctx);
    assert.deepEqual(state.rows.map(r=>r.text),['玩家发的']);
    assert.doesNotMatch(phoneContext(state),/第三方私信/);
    assert.equal(ctx.chat[0][key].replies[0][0],old);
});

test('retry only malformed standalone output, once, with a live turn and enabled retry', async () => {
    const calls = [];
    const batch = await requestPhoneBatch(async retry => {
        calls.push(retry); return retry ? letter : '手机开始\n来信｜甲｜没写完';
    }, true, ()=>true);
    assert.deepEqual(calls,[false,true]); assert.equal(batch.result.entries.length,1);
    for (const [enabled,live,err,expected] of [
        [false,true,new PhoneFormatError('截断'),1],[true,false,new PhoneFormatError('截断'),1],
        [true,true,new Error('HTTP 429'),1],[true,true,new PhoneFormatError('空正文'),2],
    ]) {
        let attempts = 0;
        await assert.rejects(requestPhoneBatch(async()=>{attempts++; throw err;},enabled,()=>live),err);
        assert.equal(attempts,expected);
    }
});

test('the narrative clock and historical timestamps follow only visible story floors', async () => {
    const {storyClock} = await import('../story-display.js');
    assert.equal(storyClock('2026-10-20 夜').face, '夜');
    assert.equal(storyClock('第三日下午 3：12').face, '15:12');
    assert.equal(storyClock('').face, '--:--');
    const msg = {kind:'dm', thread:'A', author:'A', text:'hi'};
    const floor = (...rows) => ({pocketPhone:{replies:[rows]}});
    const ctx = {chatMetadata:{}, extensionSettings:{}, chat:[floor(msg),floor({kind:'scene',storyTime:'黄昏'},msg),floor(msg)]};
    const times = () => phoneState(ctx).rows.map(r => r.storyTime);
    assert.deepEqual(times(), ['', '黄昏', '黄昏']);
    ctx.chat[1].is_system = true;
    assert.deepEqual(times(), ['', '']);
});

test('escaped diary prose regains Markdown lines without changing raw saves or player text', async () => {
    const {phoneProse} = await import('../story-display.js');
    const text = '旧页\\n\\n> 她说\\r\\n\\n- 明天';
    const expected = '旧页\n\n> 她说\n\n- 明天';
    assert.equal(phoneProse(text), expected);
    assert.equal(phoneProse('C:\\new\\note.txt'), 'C:\\new\\note.txt');
    const diary = {kind:'diary', author:'A', text};
    const sent = {kind:'dm', thread:'A',author:'我',text,mine:true};
    const ctx = {chatMetadata:{}, extensionSettings:{},chat:[{pocketPhone:{sent:[sent],replies:[[diary]]}}]};
    assert.equal(phoneState(ctx).activity[0].text, expected);
    assert.equal(phoneState(ctx).rows[0].text, text);
    assert.equal(diary.text, text);
    assert.equal(readManualReply('手机开始\n日记｜A｜夜｜深沉｜旧页｜'+text+'\n手机结束').diaries[0].text, expected);
});

test('grounded tasks close once, age out of the active list, and follow hidden floors', async () => {
    const {visibleTodos} = await import('../planner.js');
    const task = {kind:'todo',id:'a',title:'取信',floor:1};
    assert.equal(visibleTodos([{...task}],{},[2,3,4])[0].dormant,true);
    assert.equal(visibleTodos([{...task}],{},[1,3,4])[0].dormant,false);
    assert.equal(visibleTodos([{...task},{...task,done:true,floor:2},{...task,floor:3}],{})[0].done,true);
    const source = '明天去取信。';
    const result = readManualReply('手机开始\n待办｜a｜主线｜取信｜进行中｜有来信｜去邮局\n待办依据｜a｜'+source+'\n手机结束');
    assert.equal(batchRows(result,{knownTodos:[]},source).length,0);
    result.todos[0].pendingEvidence = source;
    assert.equal(batchRows(result,{knownTodos:[]},source).length,1);
    assert.equal(batchRows(result,{knownTodos:[{...task,done:true}]},source).length,0);
});
