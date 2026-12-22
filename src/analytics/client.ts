import type { ClientModule } from "@docusaurus/types";
import { capturePageview, synchronizePreferences } from "./index";
import { initSearchTracking } from "./search";
import { recordPageView } from "./views";

let listening = false;

const clientModule: ClientModule = {
  onRouteDidUpdate({ location, previousLocation }) {
    if (!listening) {
      synchronizePreferences();
      initSearchTracking();
      listening = true;
    }
    if (location.pathname === previousLocation?.pathname) return;
    void recordPageView(location.pathname);
    // The new page is mounted; read its heading rather than a potentially stale head title.
    const title = document.querySelector("h1")?.textContent || document.title;
    void capturePageview(location.pathname, title);
  },
};

export default clientModule;
