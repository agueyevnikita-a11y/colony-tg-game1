'use strict';
// Minimal DOM for exercising the actual React bundle without an SDK or a browser.
const assert = require('node:assert/strict');
const timers = new Map();
let seq = 0;

class Listeners {
  registry = {};
  addEventListener(type, fn, opts = false) {
    (this.registry[type] ??= []).push({ fn, capture: typeof opts === 'object' ? !!opts.capture : !!opts });
  }
  removeEventListener(type, fn) {
    this.registry[type] = this.registry[type]?.filter(x => x.fn !== fn);
  }
  dispatchEvent(e) {
    const chain = [];
    for (let n = this; n; n = n.parentNode) chain.push(n);
    Object.assign(e, {
      target: this,
      srcElement: this,
      bubbles: true,
      cancelable: true,
      timeStamp: Date.now(),
      defaultPrevented: false,
      preventDefault() { this.defaultPrevented = true; },
      stopPropagation() { this.cancelBubble = true; }
    });
    for (const capture of [true, false]) {
      for (const node of (capture ? [...chain].reverse() : chain)) {
        e.currentTarget = node;
        e.eventPhase = node === this ? 2 : capture ? 1 : 3;
        for (const entry of node.registry[e.type] ?? []) if (entry.capture === capture) entry.fn.call(node, e);
        if (e.cancelBubble) return !e.defaultPrevented;
      }
    }
    return !e.defaultPrevented;
  }
}

class Style {
  setProperty(prop, value) { this[prop] = value; }
  getPropertyPriority() { return ''; }
  getPropertyValue(prop) { return this[prop] || ''; }
  removeProperty(prop) { delete this[prop]; }
}

class Node extends Listeners {
  childNodes = [];
  parentNode = null;
  nodeValue = null;
  constructor(type, name, doc) {
    super();
    this.nodeType = type;
    this.nodeName = name;
    this.ownerDocument = doc;
  }
  appendChild(child) { return this.insertBefore(child, null); }
  insertBefore(child, before) {
    if (child.parentNode) child.parentNode.removeChild(child);
    const i = before ? this.childNodes.indexOf(before) : this.childNodes.length;
    this.childNodes.splice(i, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child) {
    const i = this.childNodes.indexOf(child);
    assert(i >= 0, 'Missing child');
    this.childNodes.splice(i, 1);
    child.parentNode = null;
    return child;
  }
  get firstChild() { return this.childNodes[0] ?? null; }
  get lastChild() { return this.childNodes.at(-1) ?? null; }
  get nextSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) + 1] ?? null; }
  get previousSibling() { return this.parentNode?.childNodes[this.parentNode.childNodes.indexOf(this) - 1] ?? null; }
  get textContent() { return this.nodeType === 3 ? this.nodeValue : this.childNodes.map(n => n.textContent).join(''); }
  set textContent(value) {
    for (const c of this.childNodes) c.parentNode = null;
    this.childNodes = [];
    if (value) this.appendChild(this.ownerDocument.createTextNode(value));
  }
  contains(n) {
    for (let p = n; p; p = p.parentNode) if (p === this) return true;
    return false;
  }
  get isConnected() { return this.nodeType === 9 || !!this.parentNode?.isConnected; }
  *descendants() {
    for (const item of this.childNodes) {
      if (item.nodeType === 1) yield item;
      yield* item.descendants();
    }
  }
  querySelector(q) { return this.querySelectorAll(q)[0] ?? null; }
  querySelectorAll(q) { return Array.from(this.descendants()).filter(n => n.matches(q)); }
}

class Element extends Node {
  attrs = new Map();
  style = new Style();
  dataset = {};
  scrollTop = 0;
  clientWidth = 390;
  offsetWidth = 100;
  scrollWidth = 390;
  scrollLeft = 0;
  tabIndex = 0;
  constructor(name, doc, ns) {
    super(1, name.toUpperCase(), doc);
    this.tagName = this.nodeName;
    this.localName = name.toLowerCase();
    this.namespaceURI = ns ?? 'http://www.w3.org/1999/xhtml';
  }
  get options() { return this.querySelectorAll("option"); }
  get parentElement() { return this.parentNode; }
  setAttribute(name, val) {
    this.attrs.set(name, String(val));
    if (name.startsWith('data-')) this.dataset[name.slice(5).replace(/-([a-z])/g, (_, s) => s.toUpperCase())] = String(val);
  }
  getAttribute(name) { return this.attrs.get(name) ?? null; }
  hasAttribute(name) { return this.attrs.has(name); }
  removeAttribute(name) { this.attrs.delete(name); }
  setAttributeNS(ns, name, val) { this.setAttribute(name, val); }
  getAttributeNS(ns, name) { return this.getAttribute(name); }
  removeAttributeNS(ns, name) { this.removeAttribute(name); }
  get classList() { return { contains: s => this.className.split(/\s+/).includes(s) }; }
  get value() { return this._value ?? ''; }
  set value(v) { this._value = String(v); }
  get checked() { return !!this._checked; }
  set checked(v) { this._checked = v; }
  get form() { return this.closest('form'); }
  getBoundingClientRect() { return { top: 0, bottom: 0, left: 0, right: this.offsetWidth, width: this.offsetWidth, height: 20 }; }
  getClientRects() { return [this.getBoundingClientRect()]; }
  focus() { this.ownerDocument.activeElement = this; }
  blur() { this.ownerDocument.activeElement = this.ownerDocument.body; }
  showModal() { this.open = true; }
  close() { this.open = false; }
  scrollIntoView() { }
  scrollTo() { }
  matches(selector) {
    return selector.split(',').some(q => {
      q = q.trim();
      const tag = q.match(/^[a-zA-Z0-9-]+/);
      if (tag && tag[0].toLowerCase() !== this.localName) return false;
      for (const [, name] of q.matchAll(/\.([\w-]+)/g)) if (!this.classList.contains(name)) return false;
      for (const [, key, value] of q.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
        if (!this.hasAttribute(key) || value !== undefined && this.getAttribute(key) !== value) return false;
      }
      if (q.includes(':disabled') && !this.disabled) return false;
      return true;
    });
  }
  closest(q) {
    for (let p = this; p?.nodeType === 1; p = p.parentNode) if (p.matches(q)) return p;
    return null;
  }
  click() {
    if (this.disabled) return;
    const ok = this.dispatchEvent({ type: 'click', button: 0, detail: 1 });
    if (!ok) return;
    if (this.localName === 'summary' && this.parentNode?.localName === 'details') this.parentNode.open = !this.parentNode.open;
    if (this.localName === 'button' && this.form && (!this.type || this.type === 'submit')) this.form.dispatchEvent({ type: 'submit', submitter: this });
  }
  input(text) {
    Object.getOwnPropertyDescriptor(Element.prototype, 'value').set.call(this, text);
    this.dispatchEvent({ type: 'input', data: text });
  }
}

for (const a of ['hidden', 'disabled', 'open', 'multiple', 'required', 'inert', 'readonly']) {
  Object.defineProperty(Element.prototype, a, {
    get() { return this.hasAttribute(a); },
    set(v) { if (v) this.setAttribute(a, ''); else this.removeAttribute(a); },
  });
}
for (const a of ['id', 'name', 'type', 'className']) {
  const k = a === 'className' ? 'class' : a;
  Object.defineProperty(Element.prototype, a, {
    get() { return this.getAttribute(k) ?? (a === 'type' && this.localName === 'input' ? 'text' : ''); },
    set(value) { this.setAttribute(k, value); }
  });
}

class HTMLDetailsElement extends Element {}

class Doc extends Node {
  constructor() {
    super(9, '#document', null);
    this.documentElement = this.appendChild(this.createElement('html'));
    this.head = this.documentElement.appendChild(this.createElement('head'));
    this.body = this.documentElement.appendChild(this.createElement('body'));
    this.activeElement = this.body;
    this.hidden = false;
    this.oninput = null;
  }
  createElement(n) {
    return n === 'details' ? new HTMLDetailsElement(n, this) : new Element(n, this);
  }
  createElementNS(ns, n) { return new Element(n, this, ns); }
  createTextNode(text) {
    const node = new Node(3, '#text', this);
    node.nodeValue = String(text);
    return node;
  }
}
const document = new Doc();
const no = () => { };
const window = Object.assign(new Listeners(), {
  document,
  Node,
  Element,
  HTMLElement: Element,
  HTMLInputElement: Element,
  HTMLIFrameElement: class extends Element { },
  HTMLDialogElement: Element,
  HTMLDetailsElement,
  innerWidth: 390,
  innerHeight: 844,
  scrollY: 0,
  scrollX: 0,
  scrollTo: no,
  location: { protocol: 'file:', pathname: '/demo' },
  setInterval(fn) {
    timers.set(++seq, fn);
    return seq;
  },
  clearInterval(id) { timers.delete(id); },
  setTimeout(fn) {
    timers.set(++seq, fn);
    return seq;
  },
  clearTimeout(id) { timers.delete(id); },
  requestAnimationFrame: fn => {
    queueMicrotask(fn);
    return ++seq;
  },
  cancelAnimationFrame: no,
  matchMedia: () => Object.assign(new Listeners(), { matches: false, addListener: no, removeListener: no }),
  getComputedStyle: () => ({ display: 'block', visibility: 'visible', paddingRight: '0px' }),
});
document.defaultView = window;
window.window = window;
module.exports = { document, window };
