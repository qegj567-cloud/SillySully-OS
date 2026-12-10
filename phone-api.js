import { el, field, button } from './elements.js';
import { requestSignal, secondaryWaitSeconds, phoneFailure } from './manual.js';
import { preferences, savePhonePreset, deletePhonePreset, phoneConnection, listModels, complete } from './connection.js';

export function phoneApiEditor(ctx, section, saved, activate, startRequest) {
    const preset = saved || { id:crypto.randomUUID?.() || 'phone-' + Date.now() + '-' + Math.random().toString(36).slice(2), hasKey:false };
    const input = (label, value, placeholder, type = 'text') => {
        const node = el('input');
        node.type = type; node.value = value || ''; node.placeholder = placeholder;
        node.autocomplete = type === 'password' ? 'new-password' : 'off';
        section.append(field(label, node));
        return node;
    };
    const name = input('手机预设名', preset.name, '例如：日常副模型');
    const url = input('API 地址（OpenAI 兼容）', preset.url, 'https://example.com/v1', 'url');
    const key = input('API 密钥（仅保存在当前浏览器）', '', preset.hasKey ? '已设置 · 留空沿用此地址的密钥' : '无须鉴权的接口可留空', 'password');
    let useSavedKey = preset.hasKey;
    if (preset.hasKey) {
        const clear = el('input'); clear.type = 'checkbox';
        clear.onchange = () => { useSavedKey = !clear.checked; key.disabled = clear.checked; key.value = ''; key.oninput?.(); };
        section.append(field('改为无密钥接口', clear));
    }
    const model = input('模型 ID', preset.model, '手动输入或从列表选择');
    const draft = () => ({ id:preset.id, hasKey:useSavedKey, name:name.value, url:url.value, model:model.value });
    const list = el('select');
    list.hidden = true; list.setAttribute('aria-label','拉取到的模型');
    list.onchange = () => { if (list.value) model.value = list.value; };
    const status = el('p', 'pp-feedback');
    status.setAttribute('role','status');
    const actions = el('div', 'pp-actions');
    for (const control of [url,key,model]) control.oninput = () => {
        startRequest().abort(); list.hidden = true; status.textContent = '';
    };
    async function run(models) {
        const request = startRequest();
        const seconds = secondaryWaitSeconds(preferences(ctx).waitSeconds);
        status.textContent = models ? '正在拉取模型…' : '正在测试连接…';
        try {
            const config = phoneConnection(ctx, draft(), key.value);
            const signal = requestSignal(request.signal, seconds);
            if (models) {
                const names = await listModels(ctx, config, signal);
                if (request.signal.aborted) return;
                list.replaceChildren(new Option('选择模型…',''), ...names.map(n => new Option(n,n)));
                list.hidden = false; status.textContent = '可选模型 ' + names.length + ' 个';
            } else {
                await complete(ctx, config, [{role:'user',content:'Reply with OK.'}], signal, true);
                if (!request.signal.aborted) status.textContent = '连接畅通 · ' + config.model;
            }
        } catch (err) { if (!request.signal.aborted) status.textContent = phoneFailure(err, seconds); }
    }
    actions.append(button('拉取模型', () => run(true), 'pp-chip-btn'), button('测试连接', () => run(false), 'pp-chip-btn'),
        button('保存并使用', () => {
            try { savePhonePreset(ctx, draft(), key.value); activate(); }
            catch (err) { status.textContent = err.message; }
        }, 'pp-chip-btn'));
    if (saved) actions.append(button('删除预设', () => {
        if (window.confirm('删除手机预设「' + saved.name + '」？')) { deletePhonePreset(ctx, saved.id); activate(); }
    }, 'pp-chip-btn'));
    section.append(list, actions, status);
}
