import { DOMPurify, showdown } from '/lib.js';
import { button, el, field, icon } from './elements.js';
import { channels, enabled, local, setDiarySubscription } from './directory.js';
import { diaryStyles, key } from './records.js';

const markdown = new showdown.Converter({ strikethrough: true, tables: true, noHeaderId: true, simpleLineBreaks: true });
const paperTags = ['p', 'br', 'hr', 'strong', 'em', 'del', 'blockquote', 'ul', 'ol', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'pre', 'code', 'table', 'thead', 'tbody', 'tr', 'td', 'th'];

export function renderDiary(body, ctx, state, folds, watchRead, render) {
    const history = state.activity.filter(r => r.kind === 'diary').reverse();
    const books = [...new Set([...state.diaryAuthors, ...history.map(r => r.author), ...(folds.get('diaryProfile') ? [state.rename(folds.get('diaryProfile'))] : [])])];
    const previous = state.rename(folds.get('diaryBook'));
    const author = books.includes(previous) ? previous : books[0];
    const choose = name => { folds.set('diaryBook', name); render(); };
    const update = (name, subscribe) => {
        setDiarySubscription(ctx, name, subscribe);
        ctx.saveMetadataDebounced();
        choose(state.rename(name.trim()));
    };
    const form = el('form', 'pp-diary-controls');
    const input = el('input');
    input.placeholder = '选择或输入角色名';
    input.setAttribute('aria-label', '订阅角色姓名');
    input.required = true;
    const suggestions = el('datalist');
    suggestions.id = 'pp-diary-characters';
    for (const name of new Set([...state.dmNames, ...books])) {
        const option = new Option(state.displayName(name), name);
        suggestions.append(option);
    }
    input.setAttribute('list', suggestions.id);
    const subscribe = el('button', 'pp-follow', '订阅日记');
    subscribe.type = 'submit';
    form.append(input, suggestions, subscribe);
    form.onsubmit = event => {
        event.preventDefault();
        if (input.value.trim()) update(input.value, true);
    };
    body.append(form);
    if (author) {
        const shelf = el('div', 'pp-diary-controls');
        const picker = el('select');
        picker.setAttribute('aria-label', '选择角色日记本');
        for (const name of books) picker.add(new Option(state.displayName(name) + '的日记' + (state.diaryAuthors.includes(name) ? '' : ' · 存档'), name));
        picker.value = author;
        picker.onchange = () => choose(picker.value);
        const subscribed = state.diaryAuthors.includes(author);
        shelf.append(picker, button(subscribed ? '取消订阅' : '订阅此本', () => update(author, !subscribed), 'pp-follow'));
        body.append(shelf);
    }
    const select = el('select');
    for (const value of ['', ...diaryStyles]) {
        const label = value === '诡谲' ? '重力' : value || '随角色心境';
        select.add(new Option(label, value));
    }
    select.value = ctx.chatMetadata[key]?.diaryStyle || '';
    select.onchange = () => { local(ctx).diaryStyle = select.value; ctx.saveMetadataDebounced(); };
    const prefs = field('新日记文风', select);
    prefs.classList.add('pp-diary-style');
    body.append(prefs);
    const pages = history.filter(row => row.author === author);
    if (!pages.length) {
        const empty = el('div', 'pp-empty');
        const hint = !author ? '订阅一个角色，就能在这里翻阅这个人的日记。' : !enabled(ctx) || channels(ctx).diary === false ? '在手机设置中开启手机和日记频道后，新日记会出现在这里。' : '还没有可见的日记。继续剧情，或重新生成本楼手机内容。';
        empty.append(icon('book'), el('p', '', hint));
        body.append(empty);
        return;
    }
    const occurrence = new Map();
    for (const [index, row] of pages.entries()) {
        const id = JSON.stringify([row.floor, row.time, row.author, row.title]);
        const n = occurrence.get(id) || 0;
        occurrence.set(id, n + 1);
        const fold = 'diary:' + id + ':' + n;
        const page = el('details', 'pp-diary-page');
        page.dataset.style = row.style || '';
        const heading = el('summary');
        heading.append(el('small', '', [state.displayName(row.author), row.storyTime, row.floor != null ? '#' + row.floor + ' 楼' : ''].filter(Boolean).join(' · ')),
            el('strong', '', row.title));
        const content = el('div', 'pp-diary-prose');
        page.append(heading, content);
        body.append(page);
        function reveal() {
            if (!page.open || content.childNodes.length) return;
            const wrapped = /^\s*\x60{3}(?:markdown|md)[^\S\n]*\n([\s\S]*?)\n\x60{3}\s*$/i.exec(row.text);
            const fragment = DOMPurify.sanitize(markdown.makeHtml(wrapped?.[1] ?? row.text), { ALLOWED_TAGS: paperTags, ALLOWED_ATTR: [], RETURN_DOM_FRAGMENT: true });
            if (fragment.textContent.trim()) content.append(fragment);
            else content.textContent = row.text;
            watchRead(content, row);
        }
        page.open = folds.get(fold) ?? index === 0;
        reveal();
        page.ontoggle = () => {
            if (!page.isConnected) return;
            folds.set(fold, page.open);
            reveal();
        };
    }
}
