import { createGenerationParameters, proxies } from '/scripts/openai.js';
import { key } from './records.js';
import { readManualReply, boundedPhoneText, PhoneFormatError } from './manual.js';

export function preferences(ctx) {
    return ctx.extensionSettings[key] ??= { mode: 'secondary', profile: '', model: '' };
}

// These saved profile types carry the complete connection in the profile itself.
const profileSources = new Set(['custom', 'openai', 'openrouter', 'makersuite', 'claude', 'deepseek', 'mistralai', 'groq', 'xai']);
export function profiles(ctx) {
    return (ctx.extensionSettings.connectionManager?.profiles ?? []).filter(p => profileSources.has(ctx.CONNECT_API_MAP[p.api]?.source));
}

export function phoneEndpoint(input) {
    let url;
    try { url = new URL(input.trim()); } catch { throw new Error('请填写完整的 API 地址，例如 https://example.com/v1'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('API 地址仅支持 HTTP(S)，密钥请单独填写。');
    return url.href.replace(/\/+$/, '').replace(/\/(?:chat\/completions|models)$/i, '');
}

const credentialSlot = id => 'sillysully:phone-key:' + id;
function phoneCredential(preset, input = '') {
    if (input.trim()) return input.trim();
    if (!preset.hasKey) return '';
    const saved = JSON.parse(localStorage.getItem(credentialSlot(preset.id)) || 'null');
    if (!saved || saved.url !== preset.url) throw new Error('请在本浏览器为这个 API 地址填写密钥，再保存手机预设。');
    return saved.key;
}

export function savePhonePreset(ctx, draft, input) {
    const prefs = preferences(ctx);
    const preset = { ...draft, url:phoneEndpoint(draft.url), name:draft.name.trim(), model:draft.model.trim() };
    if (!preset.name || !preset.model) throw new Error('请填写预设名和模型 ID。');
    const keyValue = phoneCredential(preset, input);
    if (keyValue) localStorage.setItem(credentialSlot(preset.id), JSON.stringify({url:preset.url,key:keyValue}));
    else localStorage.removeItem(credentialSlot(preset.id));
    preset.hasKey = !!keyValue;
    prefs.phonePresets = [...(prefs.phonePresets ?? []).filter(p => p.id !== preset.id), preset];
    prefs.phonePreset = preset.id;
    ctx.saveSettingsDebounced();
}

export function deletePhonePreset(ctx, id) {
    const prefs = preferences(ctx);
    localStorage.removeItem(credentialSlot(id));
    prefs.phonePresets = (prefs.phonePresets ?? []).filter(p => p.id !== id);
    if (prefs.phonePreset === id) delete prefs.phonePreset;
    ctx.saveSettingsDebounced();
}

export function phoneConnection(ctx, preset, input) {
    const url = phoneEndpoint(preset.url);
    const keyValue = phoneCredential({ ...preset, url }, input);
    return { model:preset.model.trim(), secretId:'pocket-phone-no-secret',
        settings:{ ...structuredClone(ctx.chatCompletionSettings), chat_completion_source:'custom', custom_url:url,
            custom_include_headers:keyValue ? JSON.stringify({Authorization:'Bearer ' + keyValue}) : '',
            custom_include_body:'', custom_exclude_body:'', custom_prompt_post_processing:'', reverse_proxy:'', proxy_password:'' } };
}

export function connection(ctx, secondary) {
    const prefs = preferences(ctx);
    if (secondary && prefs.phonePreset) {
        const preset = prefs.phonePresets?.find(p => p.id === prefs.phonePreset);
        if (!preset) throw new Error('当前手机预设已删除，请选择连接。');
        return phoneConnection(ctx, preset);
    }
    const settings = structuredClone(ctx.chatCompletionSettings);
    let model;
    let secretId;
    if (secondary && prefs.profile) {
        const profile = profiles(ctx).find(p => p.id === prefs.profile);
        if (!profile) throw new Error('副连接已删除，请重新选择。');
        const source = ctx.CONNECT_API_MAP[profile.api].source;
        const proxy = proxies.find(p => p.name === profile.proxy);
        settings.chat_completion_source = source;
        settings.custom_url = profile['api-url'] || '';
        settings.custom_include_headers = '';
        settings.custom_include_body = '';
        settings.custom_exclude_body = '';
        settings.custom_prompt_post_processing = profile['prompt-post-processing'] || '';
        settings.reverse_proxy = proxy?.url || '';
        settings.proxy_password = proxy?.password || '';
        // Never substitute the active custom key at another profile's endpoint.
        secretId = profile['secret-id'] || (source === 'custom' ? 'pocket-phone-no-secret' : undefined);
        model = profile.model;
    } else {
        if (ctx.mainApi !== 'openai') throw new Error('请为副模型选择一个聊天补全连接配置。');
        model = ctx.getChatCompletionModel(settings);
    }
    return { settings, model: (secondary && prefs.model?.trim()) || model, secretId };
}

export async function listModels(ctx, config, signal) {
    const { settings, secretId } = config;
    const fields = ['chat_completion_source', 'custom_url', 'custom_include_headers', 'reverse_proxy', 'proxy_password', 'azure_base_url', 'azure_deployment_name', 'azure_api_version', 'siliconflow_endpoint', 'workers_ai_account_id'];
    const body = Object.fromEntries(fields.map(field => [field, settings[field]]));
    const response = await fetch('/api/backends/chat-completions/status', {
        method: 'POST', headers: ctx.getRequestHeaders(), body: JSON.stringify({ ...body, secret_id: secretId }), signal,
    });
    if (!response.ok) throw new Error('拉取模型失败（HTTP ' + response.status + '）。');
    const json = await response.json();
    const models = Array.isArray(json.data) ? json.data.map(m => m.id).filter(Boolean) : [];
    if (json.error || !models.length) throw new Error('接口未返回模型列表，可以手填模型 ID 后测试。');
    return [...new Set(models)].sort();
}

export async function complete(ctx, config, messages, signal, test = false, onDispatch) {
    const { settings, model, secretId } = config;
    if (!model) throw new Error('请选择或输入模型 ID。');
    const { generate_data: data } = await createGenerationParameters(settings, model, 'quiet', structuredClone(messages));
    data.secret_id = secretId;
    data.stream = false;
    delete data.tools;
    delete data.tool_choice;
    if (test) {
        const limit = 'max_completion_tokens' in data ? 'max_completion_tokens' : 'max_tokens';
        data[limit] = Math.min(data[limit] || 128, 128);
    }
    signal?.throwIfAborted();
    onDispatch?.();
    let response;
    try {
        response = await fetch('/api/backends/chat-completions/generate', {
            method: 'POST', headers: ctx.getRequestHeaders(), cache: 'no-cache', body: JSON.stringify(data), signal,
        });
    } catch (error) {
        signal?.throwIfAborted();
        throw new Error('网络请求失败，浏览器未收到酒馆的响应。');
    }
    const json = await response.json().catch(() => null);
    signal?.throwIfAborted();
    if (!response.ok || json?.error) {
        const provider = json?.error;
        const details = [provider?.code, provider?.type, provider?.message, json?.message, typeof provider === 'string' && provider]
            .filter(v => typeof v === 'string' || typeof v === 'number').join(' · ')
            .replace(/https?:\/\/\S+|\bBearer\s+\S+|\bsk-[\w-]+/gi, '[已隐藏]').slice(0, 260);
        if ([408,504,524].includes(response.status) || /(?:timed?\s*out|timeout|超时)/i.test(details)) {
            throw new Error('接口返回请求超时（HTTP ' + response.status + '）');
        }
        let category = '接口报错';
        if (response.status === 401 || response.status === 403 || /invalid.api.key|unauthori[sz]ed/i.test(details)) category = '连接鉴权失败，请检查密钥或模型权限';
        else if (/insufficient.quota|余额不足|credit balance/i.test(details)) category = '接口额度不足';
        else if (response.status === 429 || /rate.limit/i.test(details)) category = '接口限流，请稍后重试';
        else if (/model.not.found|unknown.model/i.test(details)) category = '接口未识别所选模型，请核对模型 ID';
        else if (/context.length|context.window|too many tokens/i.test(details)) category = '请求超过模型的上下文长度';
        throw new Error(category + '（HTTP ' + response.status + '）' + (details ? ' · ' + details : ' · 酒馆未提供更多错误信息'));
    }
    if (!json) throw new Error('接口响应格式错误 · 酒馆未返回有效 JSON。');
    const reason = json.choices?.[0]?.finish_reason || json.stop_reason || json.candidates?.[0]?.finishReason;
    const extracted = typeof json.content === 'string' ? json.content : ctx.extractMessageFromData(json, 'openai');
    let content = (typeof extracted === 'string' && extracted.trim() && extracted) ||
        json.candidates?.[0]?.content?.parts?.filter(p => !p.thought && typeof p.text === 'string').map(p => p.text).join('') || '';
    if (!test && /^(length|max_tokens)$/i.test(reason) && content) content = boundedPhoneText(content);
    content = content.trim();
    if (/^(length|max_tokens)$/i.test(reason) && (!content || (!test && !usablePayload(content)))) {
        throw new PhoneFormatError('模型达到输出 token 上限，手机数据被截断。请提高回复长度后重试。');
    }
    if (!content) {
        const message = '模型返回空正文' + (reason ? ' · 停止原因 ' + reason : '（接口请求已完成）');
        if (!reason || /^(stop|end_turn)$/i.test(reason)) throw new PhoneFormatError(message);
        throw new Error(message);
    }
    return content;
}

function usablePayload(content) {
    const parsed = readManualReply(content);
    return parsed.found && !parsed.invalid;
}
