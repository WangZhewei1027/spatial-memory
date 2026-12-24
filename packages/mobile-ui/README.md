# Mobile UI

The interface of the app on mobile web and on iOS: one React view and one style sheet for every page and component. The WeChat mini program keeps its own interface in WXML and WXSS; the two are maintained separately ([ADR 0004](../../docs/adr/0004-shared-ar-runtime.md)).

Everything under the interface is shared with the mini program: scene playback, recognition and activities come from the packages next to this one, and the page code (what a tap does, which request it sends, what state a page holds) is the mini program's own, read from its repository when the app is built. This package draws that state.

## Layout

| Path | Contents |
| --- | --- |
| `views/<page or component path>.jsx` | The view of one page or component: a React function of its data |
| `views/index.js` | Every view by the path the page code knows it by |
| `styles/<same path>.css` | The style of that page or component. `styles/app.css` applies to every page |
| `runtime.js` | Runs page and component definitions under React |

A page or component keeps the path it has in the mini program, for example `pages/forest/forest` or `components/ar-shell/index`.

## Views

A view receives the instance's data and draws it. It holds no state and sends no request.

```jsx
import { El, Use } from "../../../runtime.js";

export default function View({ d, bind, cx, self }) {
  return (
    <El tag="view" className={cx("panel")}>
      {d.items.map(item => (
        <El key={item.id} tag="button" className={cx("row")} dataset={{ id: item.id }} onTap={bind("open")}>{item.title}</El>
      ))}
      <Use path="components/forest-view/index" owner={self} tree={d.tree} onTreeopen={bind("onTreeOpen")} />
    </El>
  );
}
```

| Name | Meaning |
| --- | --- |
| `d` | The instance's `data`; for a component it includes its properties |
| `bind("name")` | The handler of that name in the page code. `onTap` lets the event go on to the elements around it, `catchTap` stops it there |
| `cx("a b")` | Class names. A component's own classes carry its folder name as a prefix (`ar-shell--top-slot`), so two components can use the same name |
| `self` | The instance, passed as `owner` to every component the view uses |
| `slots`, `children` | What the owner put into the component: `slots["name"]` for a named slot, `children` for the rest |
| `<El tag="…">` | A built-in element: `view`, `text`, `image`, `button`, `input`, `picker`, `scroll-view`, `swiper`, `canvas`, `map` and so on. `dataset` reaches the handler as `event.currentTarget.dataset` |
| `<Use path="…">` | A component of the app. `on…` properties receive what it sends with `triggerEvent` |

Lengths in a style are written `calc(24 * var(--rpx))`; 750 of these units span the page. An inline `style` may still use `rpx`.

## Changing the interface

- A change to how something looks goes into the view and the style here, and separately into the mini program's WXML and WXSS if it should change there too.
- A change to what a page does goes into the page code in the mini program repository. When it adds a data field or a handler, use it in the view here.
- A new page or component needs a view here under the same path, a line in `views/index.js`, and a style if it has one.

The browser version's tests (`spatial-memory-mobile-web`, `npm test`) check that every page and component has a view, that every element, property and event a view uses is provided, and that every handler a view binds exists in the page code.

## Hosts

A host app builds this package together with the page code and supplies what belongs to its platform:

```js
import { createRuntime, views } from "@spatial-memory/mobile-ui";

const runtime = createRuntime({ views, builtIns, units, describeElement, reportError, app });
runtime.define("pages/index/index", () => loadPageCode());   // the script calls Page() or Component()
const page = runtime.createPage("pages/index/index");
page.attach(container, frame);                                // draws the page
page.instance.onLoad?.(query);
page.show(); page.instance.onShow?.(); page.ready();          // components become ready once the page is shown
```

| Option | Supplied by the host |
| --- | --- |
| `builtIns` | The DOM of each built-in element: `{ create({ host, component, trigger, app }) → { update, slot, detach }, slotted }` |
| `units(style)` | Converts an inline style's `rpx` |
| `describeElement(element, fields, isViewport)` | What a selector query reports, including the canvas object for `node` |
| `reportError(error)` | Where errors from page code go |
| `app` | What elements with an `open-type` need, for example `share()` |

Taps and touches come from the host too: it calls `element.__wxElement.dispatch(type, detail, { touches, changedTouches })` on the innermost element under the finger. The host adopts each style sheet into the page's root; a page gets `app.css`, its own style and the styles of all components.

React and React DOM 19 are peer dependencies. The package uses no Next.js API.
