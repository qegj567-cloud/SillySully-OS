import { svgIcon } from './art.js';

export function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
}
export function button(label, action, cls = '') {
    const b = el('button', cls, label);
    b.type = 'button';
    b.addEventListener('click', action);
    return b;
}
export function icon(name, cls = '') {
    return svgIcon(name, cls);
}
export function iconButton(name, label, action, cls = '') {
    const b = button('', action, ('pp-icon ' + cls).trim());
    b.title = label;
    b.setAttribute('aria-label', label);
    b.append(icon(name));
    return b;
}
export function field(label, control) {
    const box = el('label', 'pp-field');
    box.append(el('span', 'pp-field-label', label), control);
    return box;
}

export function sendOnEnter(event) {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    event.currentTarget.form?.requestSubmit();
}

