// A narrative time of day alone does not imply a precise hour.
export function storyClock(label = '') {
    const text = label.trim();
    const match = /(?:^|[^\d])((?:[01]?\d|2[0-3])[:：][0-5]\d)(?!\d)/.exec(text);
    const period = text.match(/凌晨|黎明|拂晓|清晨|早晨|早上|上午|正午|中午|午后|下午|傍晚|黄昏|入夜|夜晚|晚上|深夜|午夜|白天|夜间|夜/)?.[0];
    if (match) {
        const [h,m] = match[1].split(/[:：]/);
        let hour = Number(h);
        if (/下午|午后|傍晚|晚上|夜晚/.test(period || '') && hour < 12) hour += 12;
        return { face:String(hour).padStart(2,'0') + ':' + m, detail:text.replace(match[1], '').trim() };
    }
    return { face:period || (text.length <= 6 && text ? text : '--:--'), detail:text || '剧情时间待同步' };
}

// Keep code spans and drive-letter paths literal when recovering line breaks in prose.
export function phoneProse(value) {
    if (typeof value !== 'string' || !value.includes('\\')) return value;
    return value.replace(/\x60{3}[\s\S]*?\x60{3}|~~~[\s\S]*?~~~|\x60[^\x60\n]+\x60|[A-Za-z]:\\[^\s，。；！？]+|\\+r\\+n|\\+n/g,
        token => /^\\+(?:r\\+)?n$/.test(token) ? '\n' : token);
}
