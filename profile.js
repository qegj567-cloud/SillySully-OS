import { el, button, field } from './elements.js';
import { renderAvatar } from './art.js';
import { local } from './directory.js';
import { shrinkImage } from './wallpaper.js';

export function decorateAvatars(root, ctx, state) {
    const images = new Map((ctx.chatMetadata.pocketPhone?.avatars ?? []).map(([name, src]) => [state.rename(name), src]));
    for (const box of root.querySelectorAll('[data-avatar-name]')) {
        const name = state.rename(box.dataset.avatarName);
        const src = images.get(name) ?? images.get(box.dataset.avatarName);
        if (src) {
            const img = el('img', 'pp-avatar-photo');
            img.alt = ''; img.referrerPolicy = 'no-referrer'; img.src = src;
            img.onerror = () => img.remove();
            box.append(img);
        }
        if (name !== ctx.name1) {
            box.removeAttribute('aria-hidden'); box.setAttribute('role', 'button');
            box.tabIndex = 0; box.setAttribute('aria-label', '查看' + state.displayName(name) + '的名片');
        }
    }
}

export function profilePage(body, ctx, state, name, render, go) {
    const panel = el('section', 'pp-card-panel pp-profile');
    const person = state.contacts.find(p => p.name === name || p.accounts?.some(a => a.name === name));
    const heading = el('div', 'pp-panel-head');
    heading.append(renderAvatar(name), el('strong', '', state.displayName(name)));
    const links = el('div', 'pp-actions');
    links.append(button('角色日记', () => go('diary'), 'pp-chip-btn'), button('角色心声', () => go('mind'), 'pp-chip-btn'));
    const source = el('p', '', person?.setting || '当前可见楼层还没有这个角色的设定。');
    panel.append(heading, links, el('h3', '', '角色设定'), source);
    if (person?.source) panel.append(el('small', '', '设定来源 · ' + person.source));
    const url = el('input'); url.type = 'url'; url.placeholder = 'https://…';
    const upload = el('input'); upload.type = 'file'; upload.accept = 'image/png,image/jpeg,image/webp,image/avif';
    const feedback = el('p', 'pp-feedback'); feedback.setAttribute('role', 'status');
    const store = src => {
        const meta = local(ctx);
        const images = new Map(meta.avatars ?? []);
        for (const alias of images.keys()) if (state.rename(alias) === name) images.delete(alias);
        if (src) images.set(name, src);
        meta.avatars = [...images]; ctx.saveMetadataDebounced(); render();
    };
    const saveUrl = button('使用图床图片', async () => {
        try {
            const address = new URL(url.value);
            if (!['https:', 'http:'].includes(address.protocol) || address.username || address.password) throw Error();
            const image = new Image(); image.referrerPolicy = 'no-referrer'; image.src = address.href;
            await image.decode(); if (panel.isConnected) store(address.href);
        } catch { feedback.textContent = '图片未能加载，请填写能直接显示图片的网址。'; }
    }, 'pp-chip-btn');
    upload.onchange = async () => {
        const file = upload.files[0];
        if (!file) return;
        try {
            if (file.size > 15 * 1024 * 1024 || !['image/jpeg','image/png','image/webp','image/avif'].includes(file.type)) throw Error();
            const src = await shrinkImage(file, 240); if (panel.isConnected) store(src);
        } catch { feedback.textContent = '请选择 15 MB 以内的 PNG、JPEG、WebP 或 AVIF 图片。'; }
    };
    panel.append(field('从相册设置头像', upload), field('头像图片网址', url), saveUrl, button('恢复默认头像', () => store(''), 'pp-chip-btn'), feedback);
    body.append(panel);
}
