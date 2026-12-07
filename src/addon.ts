import api from "./api";
import hooks from "./hooks";
import { services } from "./translation/services";
import { createZToolkit } from "./utils/ztoolkit";
import { config } from "../package.json";

export default class Addon {
  data = {
    config,
    ztoolkit: createZToolkit(),
    locale: {} as { current?: any },
    prefs: { window: null as Window | null },
    translate: { services },
  };
  api = api;
  hooks = hooks;
}
