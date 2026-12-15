import { registerFeedMenu } from "./feed/menu";
import { startAutoTranslate, stopAutoTranslate } from "./feed/autoTranslate";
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
    startAutoTranslate();
  },
  onPrefsLoad(event: Event) {
    registerPrefsScripts((event.target as Element).ownerDocument.defaultView!);
  },
  stopAutoTranslate,
  onShutdown() {
    stopAutoTranslate();
    ztoolkit.unregisterAll();
    Reflect.deleteProperty(Zotero, config.addonInstance);
  },
};
