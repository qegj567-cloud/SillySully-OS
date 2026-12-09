const iconUrl = new URL('./icon.png', import.meta.url).href;

export function setupLauncher(prefs, save, open) {
    const floating = document.createElement('button');
    floating.id = 'pocket-phone-open';
    floating.type = 'button';
    floating.title = '打开 SillySully OS';
    floating.setAttribute('aria-label', floating.title);
    const image = document.createElement('img');
    image.src = iconUrl; image.alt = ''; image.draggable = false;
    floating.append(image);
    document.body.append(floating);
    const menu = document.createElement('button');
    menu.type = 'button'; menu.id = 'pocket-phone-menu';
    menu.append(image.cloneNode(), '打开随身手机 · SillySully OS');
    document.getElementById('extensionsMenu')?.prepend(menu);
    menu.onclick = open;
    let drag, suppressClick = false;
    const clamp = n => Math.max(0, Math.min(1, n));
    function place(position) {
        if (!position) return;
        const width = Math.max(1, innerWidth - floating.offsetWidth - 8);
        const height = Math.max(1, innerHeight - floating.offsetHeight - 8);
        Object.assign(floating.style, { left: (4 + clamp(position.x) * width) + 'px', top: (4 + clamp(position.y) * height) + 'px', right:'auto', bottom:'auto' });
    }
    function sync() { floating.hidden = prefs.floating === false; if (!floating.hidden) place(prefs.floatPosition); }
    floating.onpointerdown = e => {
        if (e.button !== 0 || !e.isPrimary) return;
        suppressClick = false;
        const rect = floating.getBoundingClientRect();
        drag = { id:e.pointerId, x:e.clientX, y:e.clientY, left:rect.left, top:rect.top };
        floating.setPointerCapture(e.pointerId);
    };
    floating.onpointermove = e => {
        if (drag?.id !== e.pointerId) return;
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.position && Math.hypot(dx, dy) < 7) return;
        drag.position = {x:clamp((drag.left + dx - 4) / Math.max(1,innerWidth - floating.offsetWidth - 8)), y:clamp((drag.top + dy - 4) / Math.max(1,innerHeight - floating.offsetHeight - 8))};
        place(drag.position);
    };
    floating.onpointerup = e => {
        if (drag?.id !== e.pointerId) return;
        suppressClick = true;
        if (drag.position) { prefs.floatPosition = drag.position; save(); } else open();
        drag = undefined;
    };
    floating.onpointercancel = () => { drag = undefined; suppressClick = true; sync(); };
    floating.onclick = e => { if (!suppressClick || e.detail === 0) open(); suppressClick = false; };
    window.addEventListener('resize', sync);
    sync();
    return sync;
}

let updating;
export async function checkUpdate(ctx, prefs, manual = false) {
    if (updating) return updating;
    if (!manual && (prefs.autoUpdate === false || Date.now() - (prefs.updateChecked || 0) < 86400000)) return;
    const parts = new URL(import.meta.url).pathname.split('/').map(decodeURIComponent);
    const folder = parts.at(-2);
    if (parts.at(-3) !== 'third-party') return '当前为开发版。';
    updating = (async () => {
        const list = await fetch('/api/extensions/discover');
        if (!list.ok) throw Error('读取插件安装位置失败');
        const installed = (await list.json()).find(item => item.name === 'third-party/' + folder);
        if (!installed) throw Error('找不到 Git 安装目录');
        const response = await fetch('/api/extensions/update', {method:'POST', headers:ctx.getRequestHeaders(), signal:AbortSignal.timeout(60000),
            body:JSON.stringify({extensionName:folder, global:installed.type === 'global'})});
        if (!response.ok) throw Error('更新失败，请检查 GitHub 连接及酒馆更新权限（HTTP ' + response.status + '）');
        const result = await response.json();
        prefs.updateChecked = Date.now(); ctx.saveSettingsDebounced();
        if (!result.isUpToDate) toastr.info('新版本已安装，保存当前输入后刷新酒馆即可使用。', 'SillySully OS');
        return result.isUpToDate ? '已经是最新版本。' : '已更新，刷新酒馆即可使用。';
    })();
    try { return await updating; } finally { updating = undefined; }
}
