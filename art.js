const SVG_NS = 'http://www.w3.org/2000/svg';

export const THEMES = [
    { id: 'lilac', label: '暮色紫云', sub: 'Twilight Cloud' },
    { id: 'parfait', label: '草莓茶会', sub: 'Berry Parfait' },
    { id: 'nocturne', label: '月夜星象', sub: 'Moon Nocturne' },
    { id: 'dossier', label: '白昼企划', sub: 'Indie Dossier' },
];

export const WHISPERS = [
    { cn: '今天也辛苦啦，慢慢来就好', sub: 'you did well today', charm: 'teacup' },
    { cn: '愿你的每一刻都闪闪发亮', sub: 'every moment shines softly', charm: 'crystal' },
    { cn: '未寄出的心事，风会替你收好', sub: 'letters kept in the breeze', charm: 'envelope' },
    { cn: '星砂落在窗台，今夜宜做甜梦', sub: 'stardust on the windowsill', charm: 'moon' },
    { cn: '茶温刚好，故事正要翻开下一页', sub: 'turn to the next chapter', charm: 'teacup' },
    { cn: '把零碎的小欢喜折进口袋里', sub: 'pocketful of quiet joys', charm: 'clover' },
    { cn: '云层后面，总有一束偏爱你的光', sub: 'silver lining above the clouds', charm: 'star' },
    { cn: '不必追赶时间，钟摆也懂得停顿', sub: 'breathe between the ticks', charm: 'moon' },
    { cn: '有些温柔藏在没说出口的半句话里', sub: 'unspoken tenderness', charm: 'envelope' },
    { cn: '今日宜：喝一杯甜饮，原谅小笨拙', sub: 'sweetness cures all', charm: 'teacup' },
    { cn: '月亮正在替你保管今晚的秘密', sub: 'secrets under crescent light', charm: 'moon' },
    { cn: '每一次偶然相遇，都是久别重逢', sub: 'serendipity in motion', charm: 'clover' },
    { cn: '哪怕只是发呆，也是很棒的休息', sub: 'gentle pause, soft heart', charm: 'star' },
    { cn: '水晶折射微光，心意终会抵达', sub: 'prisms of quiet hope', charm: 'crystal' },
    { cn: '收集散落的星芒，拼成今晚的序章', sub: 'prologue of falling stars', charm: 'star' },
    { cn: '慢一点也没关系，花期各有先后', sub: 'bloom at your own pace', charm: 'clover' },
];

export function hashStr(value = '') {
    let h = 2166136261;
    const str = String(value);
    for (let i = 0; i < str.length; i++) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return h >>> 0;
}

function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
}

const ICON_PATHS = {
    house: [
        ['path', { d: 'M4 10.8 12 4l8 6.8', fill: 'none' }],
        ['path', { d: 'M6.2 9.5V19a1.5 1.5 0 0 0 1.5 1.5h8.6a1.5 1.5 0 0 0 1.5-1.5V9.5', fill: 'currentColor', 'fill-opacity': '0.12' }],
        ['path', { d: 'M9.8 20.5v-5.2a2.2 2.2 0 0 1 4.4 0v5.2' }],
    ],
    comment: [
        ['path', { d: 'M5 6.5A2.5 2.5 0 0 1 7.5 4h9A2.5 2.5 0 0 1 19 6.5v7A2.5 2.5 0 0 1 16.5 16H11l-4.2 3.4V16H7.5A2.5 2.5 0 0 1 5 13.5z', fill: 'currentColor', 'fill-opacity': '0.12' }],
        ['path', { d: 'M9.5 9.8h5M9.5 12.6h3.2' }],
    ],
    'user-group': [
        ['circle', { cx: '9.2', cy: '8.5', r: '2.8', fill: 'currentColor', 'fill-opacity': '0.14' }],
        ['path', { d: 'M4.2 18.2c.5-2.8 2.4-4.4 5-4.4s4.5 1.6 5 4.4' }],
        ['circle', { cx: '16.2', cy: '9.3', r: '2.2' }],
        ['path', { d: 'M15.8 14.3c2 .2 3.5 1.5 4 3.8' }],
    ],
    'feather-pointed': [
        ['path', { d: 'M18.8 5.2c-3.8-.4-7.8 1.6-10.2 5.2L6 14.5l3.5.5 4.1-2.6c3.6-2.4 5.6-6.4 5.2-7.2z', fill: 'currentColor', 'fill-opacity': '0.13' }],
        ['path', { d: 'M5 19l5.5-5.5M14.5 4.2l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z' }],
    ],
    'heart-pulse': [
        ['path', { d: 'M12 19.6s-6.8-4.2-6.8-9.3a3.9 3.9 0 0 1 6.8-2.5 3.9 3.9 0 0 1 6.8 2.5c0 5.1-6.8 9.3-6.8 9.3z', fill: 'currentColor', 'fill-opacity': '0.14' }],
        ['path', { d: 'M8.6 12h2l1.1-2.1 1.4 4 1.1-1.9h1.6' }],
    ],
    'tower-broadcast': [
        ['rect', { x: '4.2', y: '7.5', width: '15.6', height: '11.5', rx: '3', fill: 'currentColor', 'fill-opacity': '0.12' }],
        ['path', { d: 'M8.8 4.2 12 7.5l3.2-3.3' }],
        ['polygon', { points: '10.4,11 14.8,13.3 10.4,15.6', fill: 'currentColor', stroke: 'none' }],
    ],
    'address-book': [
        ['rect', { x: '5.5', y: '3.8', width: '13.5', height: '16.4', rx: '2.4', fill: 'currentColor', 'fill-opacity': '0.12' }],
        ['path', { d: 'M3.8 7.5h2M3.8 12h2M3.8 16.5h2' }],
        ['circle', { cx: '12.4', cy: '10.2', r: '2' }],
        ['path', { d: 'M9.4 15.8c.6-1.6 1.7-2.4 3-2.4s2.4.8 3 2.4' }],
    ],
    sliders: [
        ['path', { d: 'M4.5 7.5h15M4.5 12h15M4.5 16.5h15', 'stroke-opacity': '0.55' }],
        ['circle', { cx: '9', cy: '7.5', r: '2', fill: 'var(--surface, #fff)' }],
        ['circle', { cx: '15.5', cy: '12', r: '2', fill: 'var(--surface, #fff)' }],
        ['circle', { cx: '10.5', cy: '16.5', r: '2', fill: 'var(--surface, #fff)' }],
    ],
    palette: [
        ['path', { d: 'M14.6 4.5a6.8 6.8 0 1 0 4.9 11.4A5.4 5.4 0 0 1 14.6 4.5z', fill: 'currentColor', 'fill-opacity': '0.14' }],
        ['path', { d: 'M17.5 5.2l.7 1.6 1.6.7-1.6.7-.7 1.6-.7-1.6-1.6-.7 1.6-.7z' }],
    ],
    'chevron-left': [['path', { d: 'M14.5 6 8.5 12l6 6' }]],
    'chevron-right': [['path', { d: 'M9.5 6l6 6-6 6' }]],
    'chevron-down': [['path', { d: 'M6.5 9.5 12 15l5.5-5.5' }]],
    'chevron-up': [['path', { d: 'M6.5 14.5 12 9l5.5 5.5' }]],
    xmark: [['path', { d: 'M7 7l10 10M17 7 7 17' }]],
    plus: [['path', { d: 'M12 5.5v13M5.5 12h13' }]],
    send: [
        ['path', { d: 'M19.5 4.8 4.6 11.1l5.6 2.3 2.3 5.6z', fill: 'currentColor', 'fill-opacity': '0.15' }],
        ['path', { d: 'M10.2 13.4 19.2 5' }],
    ],
    sparkle: [
        ['path', { d: 'M12 3.5l1.9 6.1 6.1 1.9-6.1 1.9-1.9 6.1-1.9-6.1-6.1-1.9 6.1-1.9z', fill: 'currentColor', 'fill-opacity': '0.18' }],
    ],
    layers: [
        ['path', { d: 'M12 4.8 4.5 8.6 12 12.4l7.5-3.8z', fill: 'currentColor', 'fill-opacity': '0.14' }],
        ['path', { d: 'M4.5 12.4 12 16.2l7.5-3.8M4.5 16l7.5 3.8 7.5-3.8' }],
    ],
    refresh: [
        ['path', { d: 'M18.5 10A6.8 6.8 0 1 0 19 14.2' }],
        ['path', { d: 'M19 5.6V10h-4.4' }],
    ],
    book: [
        ['path', { d: 'M5 5.5A2 2 0 0 1 7 3.5h11.5v16H7a2 2 0 0 0-2 2z', fill: 'currentColor', 'fill-opacity': '0.12' }],
        ['path', { d: 'M5 19.5A2 2 0 0 1 7 17.5h11.5M9 7.8h6' }],
    ],
    checklist: [
        ['path', { d:'m3.5 6 1.8 1.8L8.5 4.5M11 6.5h9M3.5 13l1.8 1.8 3.2-3.3M11 13.5h9M11 19h7' }],
    ],
    pen: [
        ['path', { d: 'M15.6 5.2a1.8 1.8 0 0 1 2.6 2.6L8.8 17.2l-3.6.9.9-3.6z', fill: 'currentColor', 'fill-opacity': '0.12' }],
    ],
    trash: [
        ['path', { d: 'M5.5 7.2h13M9.5 7.2V5.4a1.2 1.2 0 0 1 1.2-1.2h2.6a1.2 1.2 0 0 1 1.2 1.2v1.8' }],
        ['path', { d: 'M7.3 7.2l.8 11.4a1.6 1.6 0 0 0 1.6 1.5h4.6a1.6 1.6 0 0 0 1.6-1.5l.8-11.4' }],
    ],
    'comment-dots': [
        ['path', { d: 'M5 6.8A2.4 2.4 0 0 1 7.4 4.4h9.2A2.4 2.4 0 0 1 19 6.8v6.6a2.4 2.4 0 0 1-2.4 2.4H11l-3.8 3v-3H7.4A2.4 2.4 0 0 1 5 13.4z', fill: 'currentColor', 'fill-opacity': '0.11' }],
        ['circle', { cx: '9', cy: '10.1', r: '1', fill: 'currentColor', stroke: 'none' }],
        ['circle', { cx: '12', cy: '10.1', r: '1', fill: 'currentColor', stroke: 'none' }],
        ['circle', { cx: '15', cy: '10.1', r: '1', fill: 'currentColor', stroke: 'none' }],
    ],
    clock: [
        ['circle', { cx: '12', cy: '12', r: '8.2', fill: 'currentColor', 'fill-opacity': '0.11' }],
        ['path', { d: 'M12 7.6V12l3.1 1.9' }],
    ],
    compass: [
        ['circle', { cx: '12', cy: '12', r: '8.2', fill: 'currentColor', 'fill-opacity': '0.11' }],
        ['polygon', { points: '15.6,8.4 13.3,13.3 8.4,15.6 10.7,10.7', fill: 'currentColor', 'fill-opacity': '0.24' }],
    ],
    'map-pin': [
        ['path', { d: 'M12 20.2s5.8-5.1 5.8-9.8a5.8 5.8 0 1 0-11.6 0c0 4.7 5.8 9.8 5.8 9.8z', fill: 'currentColor', 'fill-opacity': '0.13' }],
        ['circle', { cx: '12', cy: '10.3', r: '2.1' }],
    ],
    forward: [
        ['polygon', { points: '5.2,7.2 12.2,12 5.2,16.8', fill: 'currentColor', 'fill-opacity': '0.14' }],
        ['polygon', { points: '12.4,7.2 19.4,12 12.4,16.8', fill: 'currentColor', 'fill-opacity': '0.14' }],
    ],
};

export function svgIcon(name, cls = '') {
    const svg = svgEl('svg', {
        viewBox: '0 0 24 24',
        width: '18',
        height: '18',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.75',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        class: ('pp-svg ' + cls).trim(),
    });
    const shapes = ICON_PATHS[name] || ICON_PATHS.sparkle;
    for (const [tag, attrs] of shapes) svg.append(svgEl(tag, attrs));
    return svg;
}

export function charmSvg(kind = 'star') {
    const svg = svgEl('svg', {
        viewBox: '0 0 24 24',
        width: '20',
        height: '20',
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': '1.5',
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'aria-hidden': 'true',
        class: 'pp-charm-svg',
    });
    const defs = {
        teacup: [
            ['path', { d: 'M5 9.5h11v4.2a4.8 4.8 0 0 1-4.8 4.8H9.8A4.8 4.8 0 0 1 5 13.7z', fill: 'currentColor', 'fill-opacity': '0.14' }],
            ['path', { d: 'M16 10.8h1.6a2.1 2.1 0 0 1 0 4.2H16M4.2 20h12.6M8.8 6.5c0-1 .8-1.4.8-2.3M12.2 6.5c0-1 .8-1.4.8-2.3' }],
        ],
        moon: [
            ['path', { d: 'M14.8 4.2a7.2 7.2 0 1 0 5 11.8A5.7 5.7 0 0 1 14.8 4.2z', fill: 'currentColor', 'fill-opacity': '0.15' }],
            ['path', { d: 'M17.6 5.4l.6 1.4 1.4.6-1.4.6-.6 1.4-.6-1.4-1.4-.6 1.4-.6z' }],
        ],
        crystal: [
            ['polygon', { points: '12,3.2 17.2,8.5 15.2,19.8 8.8,19.8 6.8,8.5', fill: 'currentColor', 'fill-opacity': '0.14' }],
            ['path', { d: 'M12 3.2v16.6M6.8 8.5h10.4' }],
        ],
        envelope: [
            ['rect', { x: '3.8', y: '6.2', width: '16.4', height: '11.6', rx: '2.2', fill: 'currentColor', 'fill-opacity': '0.13' }],
            ['path', { d: 'M4.4 7l7.6 5.6L19.6 7' }],
        ],
        clover: [
            ['circle', { cx: '9.8', cy: '9.4', r: '2.6', fill: 'currentColor', 'fill-opacity': '0.14' }],
            ['circle', { cx: '14.2', cy: '9.4', r: '2.6', fill: 'currentColor', 'fill-opacity': '0.14' }],
            ['circle', { cx: '9.8', cy: '13.6', r: '2.6', fill: 'currentColor', 'fill-opacity': '0.14' }],
            ['circle', { cx: '14.2', cy: '13.6', r: '2.6', fill: 'currentColor', 'fill-opacity': '0.14' }],
            ['path', { d: 'M12 15.5c0 2.2-.8 3.8-2.2 4.8' }],
        ],
        star: [
            ['path', { d: 'M12 3.6l2 6.2 6.2 2-6.2 2-2 6.2-2-6.2-6.2-2 6.2-2z', fill: 'currentColor', 'fill-opacity': '0.16' }],
            ['circle', { cx: '18.2', cy: '5.8', r: '1', fill: 'currentColor', stroke: 'none' }],
        ],
    };
    for (const [tag, attrs] of defs[kind] || defs.star) svg.append(svgEl(tag, attrs));
    return svg;
}

export function analogClockSvg(date = new Date()) {
    const svg = svgEl('svg', {
        viewBox: '0 0 80 80',
        width: '74',
        height: '74',
        fill: 'none',
        stroke: 'currentColor',
        'aria-hidden': 'true',
        class: 'pp-analog-svg',
    });
    svg.append(
        svgEl('circle', { cx: '40', cy: '40', r: '36', 'stroke-width': '1.2', 'stroke-opacity': '0.28', fill: 'currentColor', 'fill-opacity': '0.05' }),
        svgEl('circle', { cx: '40', cy: '40', r: '32', 'stroke-width': '0.9', 'stroke-dasharray': '1.6 3.6', 'stroke-opacity': '0.35' }),
    );
    for (let i = 0; i < 12; i++) {
        const angle = (i * Math.PI) / 6;
        const inner = i % 3 === 0 ? 25.5 : 28;
        const outer = 30.8;
        svg.append(svgEl('line', {
            x1: (40 + Math.sin(angle) * inner).toFixed(2),
            y1: (40 - Math.cos(angle) * inner).toFixed(2),
            x2: (40 + Math.sin(angle) * outer).toFixed(2),
            y2: (40 - Math.cos(angle) * outer).toFixed(2),
            'stroke-width': i % 3 === 0 ? '1.6' : '1.1',
            'stroke-linecap': 'round',
            'stroke-opacity': i % 3 === 0 ? '0.82' : '0.42',
        }));
    }
    const mins = date.getMinutes();
    const hrs = (date.getHours() % 12) + mins / 60;
    const hAngle = (hrs * Math.PI) / 6;
    const mAngle = (mins * Math.PI) / 30;
    svg.append(
        svgEl('line', {
            class: 'pp-hand-hour',
            x1: '40', y1: '40',
            x2: (40 + Math.sin(hAngle) * 15.5).toFixed(2),
            y2: (40 - Math.cos(hAngle) * 15.5).toFixed(2),
            'stroke-width': '2.2',
            'stroke-linecap': 'round',
        }),
        svgEl('line', {
            class: 'pp-hand-min',
            x1: '40', y1: '40',
            x2: (40 + Math.sin(mAngle) * 22.5).toFixed(2),
            y2: (40 - Math.cos(mAngle) * 22.5).toFixed(2),
            'stroke-width': '1.5',
            'stroke-linecap': 'round',
            'stroke-opacity': '0.85',
        }),
        svgEl('circle', { cx: '40', cy: '40', r: '2.3', fill: 'currentColor', stroke: 'none' }),
    );
    return svg;
}

export function updateAnalogHands(svg, date = new Date()) {
    if (!svg) return;
    const mins = date.getMinutes();
    const hrs = (date.getHours() % 12) + mins / 60;
    const hAngle = (hrs * Math.PI) / 6;
    const mAngle = (mins * Math.PI) / 30;
    const hourHand = svg.querySelector('.pp-hand-hour');
    const minHand = svg.querySelector('.pp-hand-min');
    if (hourHand) {
        hourHand.setAttribute('x2', (40 + Math.sin(hAngle) * 15.5).toFixed(2));
        hourHand.setAttribute('y2', (40 - Math.cos(hAngle) * 15.5).toFixed(2));
    }
    if (minHand) {
        minHand.setAttribute('x2', (40 + Math.sin(mAngle) * 22.5).toFixed(2));
        minHand.setAttribute('y2', (40 - Math.cos(mAngle) * 22.5).toFixed(2));
    }
}

export function renderAvatar(name = '?', cls = 'pp-avatar') {
    const text = String(name || '?').trim();
    const h = hashStr(text);
    const slot = h % 8;
    const motif = (h >>> 3) % 6;
    const box = document.createElement('span');
    box.className = cls;
    box.dataset.slot = String(slot);
    box.dataset.avatarName = text;
    box.setAttribute('aria-hidden', 'true');

    const frame = svgEl('svg', {
        viewBox: '0 0 40 40',
        fill: 'none',
        stroke: 'currentColor',
        class: 'pp-avatar-frame',
    });
    if (motif === 0) {
        // Stitched biscuit stamp + tiny star
        frame.append(
            svgEl('rect', { x: '4', y: '4', width: '32', height: '32', rx: '11', 'stroke-width': '1', 'stroke-dasharray': '2.4 2.4', 'stroke-opacity': '0.45' }),
            svgEl('path', { d: 'M32.5 5.2l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z', fill: 'currentColor', stroke: 'none', 'fill-opacity': '0.65' }),
        );
    } else if (motif === 1) {
        // Delicate top ribbon bow
        frame.append(
            svgEl('circle', { cx: '20', cy: '21', r: '15.2', 'stroke-width': '1', 'stroke-opacity': '0.35' }),
            svgEl('path', { d: 'M20 6.2c-2.6-2.4-5.4-1.6-5.2.6.2 1.8 2.8 1.6 5.2-.6zm0 0c2.6-2.4 5.4-1.6 5.2.6-.2 1.8-2.8 1.6-5.2-.6z', 'stroke-width': '1.2', fill: 'currentColor', 'fill-opacity': '0.2' }),
        );
    } else if (motif === 2) {
        // Tarot cathedral arch
        frame.append(
            svgEl('path', { d: 'M7 34.5V17.5a13 13 0 0 1 26 0v17z', 'stroke-width': '1', 'stroke-opacity': '0.42' }),
            svgEl('circle', { cx: '20', cy: '6.8', r: '1.3', fill: 'currentColor', stroke: 'none', 'fill-opacity': '0.55' }),
        );
    } else if (motif === 3) {
        // Star compass corner ticks
        frame.append(
            svgEl('path', { d: 'M5 11V5h6M29 5h6v6M35 29v6h-6M11 35H5v-6', 'stroke-width': '1.2', 'stroke-opacity': '0.42' }),
        );
    } else if (motif === 4) {
        // Wax seal double ring
        frame.append(
            svgEl('circle', { cx: '20', cy: '20', r: '15.8', 'stroke-width': '1', 'stroke-opacity': '0.36' }),
            svgEl('circle', { cx: '20', cy: '20', r: '13.4', 'stroke-width': '0.8', 'stroke-dasharray': '1.5 2.5', 'stroke-opacity': '0.35' }),
        );
    } else {
        // Crescent corner halo
        frame.append(
            svgEl('rect', { x: '4.5', y: '4.5', width: '31', height: '31', rx: '12', 'stroke-width': '1', 'stroke-opacity': '0.34' }),
            svgEl('path', { d: 'M10.5 7.2a2.8 2.8 0 1 0 2.2 4.5 2.3 2.3 0 0 1-2.2-4.5z', fill: 'currentColor', stroke: 'none', 'fill-opacity': '0.55' }),
        );
    }

    const ch = document.createElement('b');
    ch.className = 'pp-avatar-char';
    ch.textContent = Array.from(text)[0] || '?';
    box.append(frame, ch);
    return box;
}

export function starGlyphSvg() {
    const svg = svgEl('svg', {
        viewBox: '0 0 12 12',
        width: '10',
        height: '10',
        fill: 'currentColor',
        'aria-hidden': 'true',
        class: 'pp-star-glyph',
    });
    svg.append(svgEl('path', { d: 'M6 0.8l1.3 3.9 3.9 1.3-3.9 1.3L6 11.2 4.7 7.3 0.8 6l3.9-1.3z' }));
    return svg;
}

const STAMP_LABELS = ['花笺', '风信', '星语', '茶歇', '月影', '拾光', '晴昼', '微澜'];

export function postMoodStamp(seedValue = '') {
    const h = hashStr(seedValue);
    return {
        slot: h % 8,
        tag: STAMP_LABELS[(h >>> 4) % STAMP_LABELS.length],
    };
}
