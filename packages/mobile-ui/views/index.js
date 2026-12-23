/** Every page and component of the app, by the path the app's own code knows it by. */
import ComponentsArDanmakuPanel from "./components/ar-danmaku-panel/index.jsx";
import ComponentsArDebugBar from "./components/ar-debug-bar/index.jsx";
import ComponentsArForestPanel from "./components/ar-forest-panel/index.jsx";
import ComponentsArRecognitionControls from "./components/ar-recognition-controls/index.jsx";
import ComponentsArShell from "./components/ar-shell/index.jsx";
import ComponentsArShopCompass from "./components/ar-shop-compass/index.jsx";
import ComponentsArShopOverlays from "./components/ar-shop-overlays/index.jsx";
import ComponentsForestPlane from "./components/forest-plane/index.jsx";
import ComponentsForestView from "./components/forest-view/index.jsx";
import ComponentsOfficeVpsAr from "./components/office-vps-ar/index.jsx";
import ComponentsShopCheckin from "./components/shop-checkin/index.jsx";
import ComponentsXrStart from "./components/xr-start/index.jsx";
import PagesArAr from "./pages/ar/ar.jsx";
import PagesEntryEntry from "./pages/entry/entry.jsx";
import PagesForestForest from "./pages/forest/forest.jsx";
import PagesIndexIndex from "./pages/index/index.jsx";
import PagesMeMe from "./pages/me/me.jsx";
import PagesOfficeVpsOfficeVps from "./pages/office-vps/office-vps.jsx";
import PagesSceneScene from "./pages/scene/scene.jsx";

export const views = {
  "components/ar-danmaku-panel/index": ComponentsArDanmakuPanel,
  "components/ar-debug-bar/index": ComponentsArDebugBar,
  "components/ar-forest-panel/index": ComponentsArForestPanel,
  "components/ar-recognition-controls/index": ComponentsArRecognitionControls,
  "components/ar-shell/index": ComponentsArShell,
  "components/ar-shop-compass/index": ComponentsArShopCompass,
  "components/ar-shop-overlays/index": ComponentsArShopOverlays,
  "components/forest-plane/index": ComponentsForestPlane,
  "components/forest-view/index": ComponentsForestView,
  "components/office-vps-ar/index": ComponentsOfficeVpsAr,
  "components/shop-checkin/index": ComponentsShopCheckin,
  "components/xr-start/index": ComponentsXrStart,
  "pages/ar/ar": PagesArAr,
  "pages/entry/entry": PagesEntryEntry,
  "pages/forest/forest": PagesForestForest,
  "pages/index/index": PagesIndexIndex,
  "pages/me/me": PagesMeMe,
  "pages/office-vps/office-vps": PagesOfficeVpsOfficeVps,
  "pages/scene/scene": PagesSceneScene,
};
