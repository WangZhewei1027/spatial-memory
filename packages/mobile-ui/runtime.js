/**
 * Runs the app's page and component definitions under React.
 *
 * A definition is the object a page passes to `Page()` or a component to `Component()`:
 * its data, its handlers and its lifetimes. This file gives each one an instance with
 * `data`, `setData`, `triggerEvent`, `selectComponent` and `createSelectorQuery`, and
 * renders the instance's view, a React function of that data. Views are in `./views`.
 *
 * The host app supplies what belongs to the platform: the DOM of the built-in
 * elements (`builtIns`), unit conversion and how to describe a canvas.
 */
import { createContext, createElement as h, useContext, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal, flushSync } from "react-dom";
import { createRoot } from "react-dom/client";

const isObject = value => value !== null && typeof value === "object";
const defaults = new Map([[String, ""], [Number, 0], [Boolean, false], [Array, []], [Object, null]]);

/** `a.b[0].c` → ["a", "b", 0, "c"] */
function parsePath(key) {
  const parts = [];
  key.replace(/\[(\d+)\]|[^.[\]]+/g, (part, index) => { parts.push(index === undefined ? part : Number(index)); return part; });
  return parts;
}

function writePath(data, key, value) {
  const parts = parsePath(key);
  let target = data;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = target[parts[i]];
    // Copy on the way down, so a view that compares by identity sees the change.
    target[parts[i]] = Array.isArray(next) ? [...next] : isObject(next) ? { ...next } : typeof parts[i + 1] === "number" ? [] : {};
    target = target[parts[i]];
  }
  target[parts.at(-1)] = value;
  return parts[0];
}

/**
 * React forbids a synchronous render from inside its own render or effects. Changes made
 * there are published as soon as React is done.
 */
let insideReact = 0;
const guarded = run => { insideReact++; try { return run(); } finally { insideReact--; } };
const waiting = new Set();
function publishLater(instance) {
  if (!waiting.size) queueMicrotask(() => {
    const instances = [...waiting];
    waiting.clear();
    flushSync(() => { for (const each of instances) each.__publish(); });
  });
  waiting.add(instance);
}

class Instance {
  constructor(runtime, name, kind, definition) {
    Object.assign(this, { __runtime: runtime, __name: name, __kind: kind, __definition: definition });
    this.__version = 0;
    this.__listeners = new Set();
    this.__children = new Set();
    this.__afterRender = [];
    this.__handlers = new Map();
    this.__scope = kind === "component" ? runtime.scopeOf(name) : "";
    const members = kind === "page" ? definition : definition.methods || {};
    for (const [key, value] of Object.entries(members)) if (key !== "data") this[key] = value;
    this.data = structuredClone(definition.data || {});
    this.__properties = {};
    for (const [key, spec] of Object.entries((kind === "component" && definition.properties) || {})) {
      const property = typeof spec === "function" || spec === null ? { type: spec } : spec;
      this.__properties[key] = property;
      this.data[key] = property.value !== undefined ? structuredClone(property.value) : structuredClone(defaults.get(property.type) ?? null);
    }
    this.properties = this.data;
    this.is = name;
    this.id = "";
    this.dataset = {};
    this.__subscribe = listener => { this.__listeners.add(listener); return () => this.__listeners.delete(listener); };
    this.__snapshot = () => this.__version;
    this.__bind = name => {
      if (!this.__handlers.has(name)) this.__handlers.set(name, event => this.__call(name, event));
      return this.__handlers.get(name);
    };
    this.__cx = names => this.__scope && names ? String(names).split(/\s+/).filter(Boolean).map(part => `${this.__scope}--${part}`).join(" ") : names || undefined;
  }

  __call(name, ...args) {
    const method = this[name];
    if (typeof method !== "function") return undefined;
    try {
      const result = method.apply(this, args);
      if (result?.catch) result.catch(error => this.__runtime.reportError(error));
      return result;
    } catch (error) { this.__runtime.reportError(error); return undefined; }
  }
  __lifetime(name, ...args) {
    const lifetimes = this.__definition.lifetimes || {};
    const method = lifetimes[name] || (this.__kind === "component" ? this.__definition[name] : undefined);
    if (typeof method !== "function") return;
    try { method.apply(this, args); } catch (error) { this.__runtime.reportError(error); }
  }
  __pageLifetime(name) {
    try { this.__definition.pageLifetimes?.[name]?.call(this); } catch (error) { this.__runtime.reportError(error); }
  }
  /** Runs the `observers` whose fields are among `names`. */
  __observe(names) {
    for (const [fields, observer] of Object.entries(this.__definition.observers || {})) {
      const list = fields.split(",").map(field => field.trim());
      if (!list.some(field => field === "**" || names.has(parsePath(field)[0]))) continue;
      try { observer.apply(this, list.map(field => field === "**" ? this.data : parsePath(field).reduce((value, part) => value?.[part], this.data))); }
      catch (error) { this.__runtime.reportError(error); }
    }
  }
  /** Properties the owner passed; a changed one behaves like `setData` from outside. */
  __receive(props) {
    const changed = new Set();
    for (const [key, property] of Object.entries(this.__properties)) {
      if (!(key in props) || props[key] === undefined || Object.is(this.data[key], props[key])) continue;
      const previous = this.data[key];
      this.data[key] = props[key];
      changed.add(key);
      if (typeof property.observer === "function") { try { property.observer.call(this, props[key], previous); } catch (error) { this.__runtime.reportError(error); } }
    }
    this.id = props.id || "";
    this.dataset = props.dataset || {};
    if (changed.size) this.__observe(changed);
  }
  __publish() { for (const listener of [...this.__listeners]) listener(); }
  __notify() {
    this.__version++;
    if (insideReact) publishLater(this); else flushSync(() => this.__publish());
  }
  __rendered() {
    const callbacks = this.__afterRender.splice(0);
    for (const callback of callbacks) { try { callback(); } catch (error) { this.__runtime.reportError(error); } }
  }

  setData(patch, callback) {
    const changed = new Set();
    for (const [key, value] of Object.entries(patch || {})) if (value !== undefined) changed.add(writePath(this.data, key, value));
    if (callback) this.__afterRender.push(callback);
    if (changed.size) this.__observe(changed);
    if (changed.size || callback) this.__notify();
  }
  triggerEvent(type, detail, options = {}) {
    const handler = this.__events?.[type.toLowerCase()];
    const event = { type, detail, timeStamp: Date.now(), target: { id: this.id, dataset: this.dataset }, currentTarget: { id: this.id, dataset: this.dataset }, mark: {} };
    if (handler) handler(event);
    else if (options.bubbles && this.__host) this.__host.dispatchEvent(new CustomEvent(`wx:${type.toLowerCase()}`, { bubbles: true, composed: !!options.composed, detail: { detail } }));
  }
  selectComponent(selector) { return this.selectAllComponents(selector)[0] || null; }
  selectAllComponents(selector) {
    return [...this.__children].filter(child => selector.startsWith("#") ? child.id === selector.slice(1) : child.__host?.matches(selector));
  }
  selectOwnerComponent() { return this.__owner || null; }
  createSelectorQuery() { return new SelectorQuery(this); }
  getRelationNodes() { return []; }
  /** Elements of this page or component that match. A class in a component's own styles carries its prefix. */
  __findAll(selector) {
    if (!this.__host) return [];
    return [...this.__host.querySelectorAll(selector.replace(/\.([\w-]+)/g, (_, name) => `.${CSS.escape(this.__cx(name))}`))];
  }
  createIntersectionObserver(options = {}) {
    let observer = null, root = null;
    const api = {
      relativeToViewport: () => { root = null; return api; },
      relativeTo: selector => { root = this.__findAll(selector)[0] || null; return api; },
      observe: (selector, callback) => {
        const target = this.__findAll(selector)[0];
        if (!target) return;
        observer = new IntersectionObserver(entries => {
          for (const entry of entries) callback({ intersectionRatio: entry.intersectionRatio, intersectionRect: entry.intersectionRect,
            boundingClientRect: entry.boundingClientRect, relativeRect: entry.rootBounds, time: entry.time });
        }, { root, threshold: options.thresholds || [0] });
        observer.observe(target);
      },
      disconnect: () => { observer?.disconnect(); observer = null; },
    };
    return api;
  }
}

/** `createSelectorQuery`, read after the pending render, as in WeChat. */
class SelectorQuery {
  constructor(owner) { this.owner = owner; this.requests = []; }
  in(owner) { this.owner = owner; return this; }
  select(selector) { return new NodesRef(this, selector, true); }
  selectAll(selector) { return new NodesRef(this, selector, false); }
  selectViewport() { return new NodesRef(this, null, true); }
  exec(callback = () => {}) {
    Promise.resolve().then(() => {
      const results = this.requests.map(request => { const result = request.ref.read(request.fields); request.callback?.(result); return result; });
      callback(results);
    });
    return this;
  }
}
class NodesRef {
  constructor(query, selector, single) { Object.assign(this, { query, selector, single }); }
  add(fields, callback) { this.query.requests.push({ ref: this, fields, callback }); return this.query; }
  fields(fields, callback) { return this.add(fields, callback); }
  node(callback) { return this.add({ node: true }, callback); }
  context(callback) { return this.add({ context: true }, callback); }
  boundingClientRect(callback) { return this.add({ id: true, dataset: true, rect: true, size: true }, callback); }
  scrollOffset(callback) { return this.add({ id: true, dataset: true, scrollOffset: true }, callback); }
  read(fields) {
    const owner = this.query.owner, describe = element => owner.__runtime.describeElement(element, fields);
    if (this.selector === null) return owner.__page.__frame ? owner.__runtime.describeElement(owner.__page.__frame, fields, true) : null;
    const found = owner.__findAll(this.selector);
    return this.single ? (found[0] ? describe(found[0]) : null) : found.map(describe);
  }
}

const PageContext = createContext(null);

function useInstance(instance) {
  useSyncExternalStore(instance.__subscribe, instance.__snapshot, instance.__snapshot);
  useEffect(() => guarded(() => instance.__rendered()));
}

function renderView(instance, slots, children) {
  const View = instance.__runtime.views[instance.__name];
  if (!View) throw new Error(`没有 ${instance.__name} 的界面`);
  return h(View, { d: instance.data, bind: instance.__bind, cx: instance.__cx, self: instance, slots: slots || {}, children });
}

/** A component of the app, used in a view as `<Use path="components/…" owner={self} … />`. */
export function Use({ path, owner, slots, children, className, style, ...props }) {
  const page = useContext(PageContext);
  const [instance] = useState(() => guarded(() => {
    const created = page.__runtime.instantiate(path, "component");
    created.__owner = owner;
    created.__page = page;
    created.__receive(props);
    created.__lifetime("created");
    return created;
  }));
  guarded(() => instance.__receive(props));
  instance.__events = {};
  for (const [key, value] of Object.entries(props)) if (/^on[A-Z]/.test(key) && typeof value === "function") instance.__events[key.slice(2).toLowerCase()] = value;
  useInstance(instance);
  const host = useRef(null);
  useLayoutEffect(() => guarded(() => {
    instance.__host = host.current;
    owner.__children.add(instance);
    page.__components.add(instance);
    instance.__lifetime("attached");
    return () => guarded(() => {
      instance.__detached = true;
      instance.__lifetime("detached");
      owner.__children.delete(instance);
      page.__components.delete(instance);
    });
  }), [instance, owner, page]);
  // A component is ready after its first layout, and never before its page is shown.
  useEffect(() => guarded(() => page.__whenShown(() => { if (!instance.__detached) instance.__lifetime("ready"); })), [instance, page]);
  useLayoutEffect(() => { host.current.style.cssText = style ? page.__runtime.units(style) : ""; }, [style, page]);
  // The element is named after the component, so a page can style it by tag.
  return h(`wx-${instance.__scope}`, { ref: host, "wx-host": instance.__scope, class: className, id: props.id || undefined }, renderView(instance, slots, children));
}

function PageRoot({ instance }) {
  useInstance(instance);
  return h(PageContext.Provider, { value: instance }, renderView(instance));
}

const ARIA_NAME = /^(aria[A-Z]\w*|role)$/;
const attributeName = name => name === "ariaRole" ? "role" : name.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`);
const eventName = key => /^(on|catch)[A-Z]/.test(key) ? key.replace(/^(on|catch)/, "").toLowerCase() : null;
const SCROLL_EVENTS = new Set(["touchstart", "touchmove"]);
/** An element the host app gives no DOM of its own. */
const PLAIN = {};

/**
 * A built-in element (`view`, `button`, `image`, …). The host app's definition owns the DOM
 * inside it; this component passes properties on and delivers events in the shape pages expect.
 */
export function El({ tag, className, style, id, dataset, hidden, children, ...props }) {
  const runtime = useContext(PageContext).__runtime, definition = runtime.builtIns[tag] || PLAIN;
  const host = useRef(null), state = useRef(null), latest = useRef(null);
  const [slot, setSlot] = useState(null);
  latest.current = { props, dataset, id };

  useLayoutEffect(() => guarded(() => {
    const element = host.current, inner = new Map();
    const target = () => ({ id: latest.current.id || "", dataset: latest.current.dataset || {}, offsetLeft: element.offsetLeft, offsetTop: element.offsetTop });
    const deliver = (type, fields, source) => {
      for (const listener of inner.get(type) || []) listener();
      const current = latest.current.props, name = type[0].toUpperCase() + type.slice(1);
      const caught = current[`catch${name}`];
      if (caught) source?.stopPropagation();
      (caught || current[`on${name}`])?.({ type, timeStamp: Date.now(), mark: {}, ...fields, currentTarget: target(), target: fields.target || target() });
    };
    const wrapper = {
      get data() { return latest.current.props; },
      get dataset() { return latest.current.dataset || {}; },
      get id() { return latest.current.id || ""; },
      classList: { toggle: (name, on) => element.classList.toggle(name, on) },
      addListener: (type, listener) => { if (!inner.has(type)) inner.set(type, []); inner.get(type).push(listener); },
      /** Taps and touches, sent by the host app's gesture code. They bubble like DOM events. */
      dispatch: (type, detail, fields) => element.dispatchEvent(new CustomEvent(`wx:${type}`, { bubbles: true, composed: true, detail: { detail, ...fields, target: target() } })),
    };
    element.__wxElement = wrapper;
    const parts = definition.create?.({ host: element, component: wrapper, trigger: (type, detail) => deliver(type, { detail }), app: runtime.app }) || {};
    state.current = { parts, deliver, previous: {}, listening: new Set(), style: "" };
    if (parts.slot && parts.slot !== element) setSlot(parts.slot);
    return () => { parts.detach?.(); delete element.__wxElement; };
  }), [definition, runtime]);

  useLayoutEffect(() => guarded(() => {
    const element = host.current, current = state.current, { parts, deliver, previous, listening } = current, changed = new Set();
    const listen = type => {
      if (listening.has(type)) return;
      listening.add(type);
      element.addEventListener(`wx:${type}`, event => deliver(type, event.detail, event));
    };
    for (const [key, value] of Object.entries(props)) {
      const type = eventName(key);
      if (type) {
        listen(type);
        // A caught touch keeps the page behind it from scrolling.
        if (key.startsWith("catch") && SCROLL_EVENTS.has(type) && !current.blocksScroll) {
          current.blocksScroll = true;
          element.addEventListener("touchmove", event => { if (event.cancelable) event.preventDefault(); }, { passive: false });
        }
        continue;
      }
      if (Object.is(previous[key], value)) continue;
      previous[key] = value;
      if (ARIA_NAME.test(key)) {
        const attribute = attributeName(key);
        if (attribute === "aria-label" && parts.label) parts.label(String(value ?? ""));
        else if (value === undefined || value === null) element.removeAttribute(attribute);
        else element.setAttribute(attribute, String(value));
        if (attribute === "role" && value === "button") element.tabIndex = 0;
      } else if (value !== undefined && value !== null && parts.update?.[key]) { parts.update[key](value, props); changed.add(key); }
    }
    // Buttons, links and pickers act on a tap even when the view binds none.
    if (definition.create) listen("tap");
    if (changed.size) parts.changed?.(props, changed);
    const text = style ? runtime.units(style) : "";
    if (text !== current.style) { current.style = text; element.style.cssText = text; }
    element.hidden = !!hidden;
  }));

  // Some elements keep their children in an inner node, known once the element exists.
  const content = definition.slotted ? (slot ? createPortal(children, slot) : null) : children;
  return h(`wx-${tag}`, { ref: host, class: className || undefined, id: id || undefined }, content);
}

/** The class prefix of a component's own styles: the name of its folder. */
const folderName = path => { const parts = path.split("/"); return parts.at(-1) === "index" ? parts.at(-2) : parts.at(-1); };

/**
 * `views` maps a page or component path to its view. The host app supplies the built-in
 * elements (`builtIns`), `units(style)` for inline styles, `describeElement(element, fields, isViewport)`
 * for selector queries, `reportError`, and `app` for what buttons with an `open-type` need.
 */
export function createRuntime({ views, builtIns, units, describeElement, reportError, app, scopeOf = folderName }) {
  const definitions = new Map();
  const runtime = {
    views, builtIns, scopeOf, units, describeElement, reportError, app,
    /** Runs a page's or component's script, which registers itself with `Page()` or `Component()`. */
    define(name, load, scope = globalThis) {
      if (definitions.has(name)) return;
      const previous = { Page: scope.Page, Component: scope.Component };
      scope.Page = scope.Component = definition => { definitions.set(name, definition); };
      try { load(); } finally { Object.assign(scope, previous); }
      if (!definitions.has(name)) throw new Error(`${name} 没有调用 Page() 或 Component()`);
    },
    instantiate(name, kind) {
      const definition = definitions.get(name);
      if (!definition) throw new Error(`${name} 尚未加载`);
      return new Instance(runtime, name, kind, definition);
    },
    /**
     * One open page. `attach` draws it into `container`; `frame` is the element selector
     * queries call the viewport. The host app calls the page's own `onLoad`, `onShow` and so on.
     */
    createPage(name) {
      const instance = runtime.instantiate(name, "page");
      const queue = [];
      let root = null, shown = false;
      Object.assign(instance, { __page: instance, __components: new Set(),
        __whenShown: run => { if (shown) run(); else queue.push(run); } });
      const each = name => { for (const component of [...instance.__components]) component.__pageLifetime(name); };
      return {
        instance,
        /** The page as a React element, for a host that draws it itself. */
        element: () => h(PageRoot, { instance }),
        attach(container, frame) {
          instance.__host = container;
          instance.__frame = frame;
          root = createRoot(container, { onUncaughtError: reportError, onCaughtError: reportError });
          flushSync(() => root.render(h(PageRoot, { instance })));
        },
        show() { each("show"); },
        /** Components become ready in the order they were laid out, children first. */
        ready() { shown = true; guarded(() => { for (const run of queue.splice(0)) run(); }); },
        hide() { each("hide"); },
        resize() { each("resize"); },
        detach() { flushSync(() => root?.unmount()); root = null; },
        find: selector => instance.__findAll(selector)[0] || null,
      };
    },
  };
  return runtime;
}
