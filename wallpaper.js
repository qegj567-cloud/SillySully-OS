import { el, button } from './elements.js';
import { preferences } from './connection.js';

// Public-domain images from The Metropolitan Museum of Art's Open Access collection.
const works = [
    ['roses', '白玫瑰', '文森特·梵高', 436534],
    ['flowers', '夏日花束', '亨利·方丹-拉图尔', 438031],
    ['moon', '月下航船', '阿尔伯特·平克汉姆·赖德', 11979],
    ['cypress', '麦田与柏树', '文森特·梵高', 436535],
    ['spring', '春日秋千', '皮埃尔·奥古斯特·科特', 438158],
    ['sunflowers', '向日葵', '文森特·梵高', 436524],
];
const byTheme = { lilac: 'roses', parfait: 'flowers', nocturne: 'moon', dossier: 'cypress' };
const imageUrl = id => new URL('./wallpapers/' + id + '.webp', import.meta.url).href;

export function applyWallpaper(dialog, prefs) {
    const choice = prefs.wallpaper ?? 'auto';
    const id = choice === 'auto' ? byTheme[dialog.dataset.theme] : choice;
    const work = works.find(([key]) => key === id);
    const image = work ? imageUrl(id) : id === 'custom' && prefs.wallpaperImage?.startsWith('data:image/webp;base64,') ? prefs.wallpaperImage : '';
    if (image) dialog.style.setProperty('--desk-art', 'url("' + image + '")');
    else dialog.style.removeProperty('--desk-art');
    dialog.classList.toggle('pp-has-wallpaper', !!image);
}

export async function shrinkImage(file, limit = 1152) {
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const scale = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas.toDataURL('image/webp', .77);
    } finally { URL.revokeObjectURL(url); }
}

export function wallpaperSettings(ctx, render) {
    const prefs = preferences(ctx);
    const panel = el('section', 'pp-card-panel');
    panel.append(el('h3', 'pp-section-title', '主屏壁纸'));
    const select = choice => { prefs.wallpaper = choice; ctx.saveSettingsDebounced(); render(); };
    const grid = el('div', 'pp-wall-grid');
    const choice = prefs.wallpaper ?? 'auto';
    function option(id, name, image) {
        const b = button('', () => select(id), 'pp-wall-option');
        b.setAttribute('aria-pressed', String(choice === id));
        if (image) {
            const pic = el('img'); pic.alt = ''; pic.src = image; b.append(pic);
        }
        b.append(el('span', '', name));
        return b;
    }
    const modes = el('div', 'pp-wall-modes');
    modes.append(option('auto', '跟随主题'), option('plain', '纯色'));
    for (const [id, label] of works) grid.append(option(id, label, imageUrl(id)));
    if (prefs.wallpaperImage) grid.append(option('custom', '我的壁纸', prefs.wallpaperImage));
    const upload = el('input');
    upload.type = 'file'; upload.accept = 'image/jpeg,image/png,image/webp,image/avif'; upload.hidden = true;
    const feedback = el('small', 'pp-feedback'); feedback.setAttribute('role', 'status');
    const choose = button('从相册选择图片', () => upload.click(), 'pp-chip-btn');
    upload.onchange = async () => {
        const file = upload.files[0];
        if (!file) return;
        choose.disabled = true; feedback.textContent = '正在准备壁纸…';
        try {
            const image = await shrinkImage(file);
            if (!panel.isConnected) return;
            prefs.wallpaperImage = image; select('custom');
        } catch { feedback.textContent = '无法读取这张图，请换一张 JPG、PNG 或 WebP 图片。'; }
        finally { choose.disabled = false; upload.value = ''; }
    };
    const actions = el('div', 'pp-actions');
    actions.append(choose, upload);
    if (prefs.wallpaperImage) actions.append(button('移除我的壁纸', () => {
        delete prefs.wallpaperImage; select(choice === 'custom' ? 'auto' : choice);
    }, 'pp-chip-btn'));
    const credits = el('details', 'pp-wall-credits');
    credits.append(el('summary', '', '内置作品来源 · 大都会艺术博物馆'));
    for (const [, label, artist, object] of works) {
        const link = el('a', '', artist + '《' + label + '》');
        link.href = 'https://www.metmuseum.org/art/collection/search/' + object;
        link.target = '_blank'; link.rel = 'noopener noreferrer'; credits.append(link);
    }
    panel.append(modes, grid, actions, feedback, credits);
    return panel;
}
