import { el, button } from './elements.js';

const types = ['表情', '语音', '图片', '转账'];
const catStickers = ['收到啦', '抱一下', '等你哦', '装酷中'];
const stickers = [...catStickers, '(づ｡◕‿‿◕｡)づ', '🥹🫶', 'ฅ^•ﻌ•^ฅ', '૮₍ ˶ᵔ ᵕ ᵔ˶ ₎ა', '💤', '✨'];

export function attachmentPicker(compose, thread, group, send) {
    const open = button('＋', () => { tray.hidden = !tray.hidden; open.setAttribute('aria-expanded', String(!tray.hidden)); }, 'pp-attach-open');
    open.setAttribute('aria-label', '聊天附件');
    open.setAttribute('aria-expanded', 'false');
    const tray = el('section', 'pp-attach-tray');
    tray.hidden = true;
    const choices = el('div', 'pp-actions'), editor = el('div');
    for (const type of types) choices.append(button(type, () => select(type), 'pp-chip-btn'));
    tray.append(choices, editor);
    compose.append(tray);
    function submit(type, text) {
        send('[' + type + '] ' + text);
        tray.hidden = true;
        open.setAttribute('aria-expanded', 'false');
        editor.replaceChildren();
    }
    function select(type) {
        editor.replaceChildren();
        if (type === '表情') {
            for (const sticker of stickers) {
                const pick = button('', () => submit(type, sticker), 'pp-chip-btn');
                pick.setAttribute('aria-label', sticker); pick.append(messageContent('[表情] ' + sticker)); editor.append(pick);
            }
            return;
        }
        const form = el('form', 'pp-attachment-form');
        const input = el('input');
        input.required = true;
        input.placeholder = type === '转账' ? '金额' : type === '图片' ? '描述照片里的画面' : '输入这段语音的内容';
        input.setAttribute('aria-label', input.placeholder);
        if (type === '转账') { input.type = 'number'; input.min = '0.01'; input.step = '0.01'; }
        form.append(input);
        const recipient = el('input');
        if (group && type === '转账') {
            recipient.placeholder = '群内收款人'; recipient.required = true;
            recipient.setAttribute('aria-label', recipient.placeholder); form.append(recipient);
        }
        const confirm = el('button', 'pp-send', type === '转账' ? '发送模拟转账' : '发送');
        confirm.type = 'submit';
        form.append(confirm);
        form.onsubmit = event => {
            event.preventDefault();
            if (!input.value.trim() || (type === '转账' && group && !recipient.value.trim())) return;
            submit(type, type === '转账' ? '¥' + Number(input.value).toFixed(2) + ' → ' + (group ? recipient.value.trim() : thread) : input.value.trim());
        };
        editor.append(form); input.focus();
    }
    return open;
}

export function messageContent(text) {
    const match = /^\s*[[【](语音|表情|图片|转账)[\]】]\s*([\s\S]+)/u.exec(text);
    if (!match) return el('p', '', text);
    const [, type, value] = match;
    if (type === '表情') {
        if (!catStickers.includes(value.trim())) return el('span', 'pp-sticker', value);
        const card = el('span', 'pp-cat-sticker');
        const img = el('img'); img.src = new URL('./icon.png', import.meta.url).href; img.alt = '';
        card.dataset.variant = String(catStickers.indexOf(value.trim()));
        card.append(img, el('b', '', value)); return card;
    }
    if (type === '转账') {
        const card = el('div', 'pp-transfer');
        card.append(el('small', '', '模拟转账'), el('strong', '', value));
        return card;
    }
    const detail = el('details', 'pp-media-message');
    const summary = el('summary', '', type === '语音' ? '◖)))  ' + Math.max(1, Math.ceil(value.length / 4)) + '″ · 查看转写' : '▧  图片 · 查看描述');
    detail.append(summary, el('p', '', value));
    return detail;
}
