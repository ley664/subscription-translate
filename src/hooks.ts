import { registerFeedMenu } from "./feed/menu";
import { config } from "../package.json";
import { initLocale } from "./utils/locale";
import { setDefaultPrefSettings } from "./settings/defaultPrefs";
import { registerPrefsScripts, registerPrefsWindow } from "./settings/preferenceWindow";

export default {
  async onStartup() {
    await Zotero.initializationPromise;
    initLocale();
    setDefaultPrefSettings();
    await registerPrefsWindow();
    registerFeedMenu();
  },
  onPrefsLoad(event: Event) {
    registerPrefsScripts((event.target as Element).ownerDocument.defaultView!);
  },
  onShutdown() {
    ztoolkit.unregisterAll();
    Reflect.deleteProperty(Zotero, config.addonInstance);
  },
};
