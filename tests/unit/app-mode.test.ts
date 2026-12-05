import { describe, expect, it } from "vitest";
import {
  detectAppMode,
  isAppMode,
  isIosAppUserAgent,
  type AppModeEnvironment,
} from "@/lib/app-mode";

/** Nachbau der wenigen Browser-Eigenschaften, die die Erkennung liest. */
function browser({
  referrer = "",
  displayMode = "browser",
  standalone,
  userAgent,
  storage = new Map<string, string>(),
  storageThrows = false,
}: {
  referrer?: string;
  displayMode?: "browser" | "standalone" | "fullscreen";
  standalone?: boolean;
  userAgent?: string;
  storage?: Map<string, string>;
  storageThrows?: boolean;
} = {}): AppModeEnvironment {
  return {
    document: { referrer },
    matchMedia: (query) => ({ matches: query === `(display-mode: ${displayMode})` }),
    navigator: {
      ...(standalone === undefined ? {} : { standalone }),
      ...(userAgent === undefined ? {} : { userAgent }),
    },
    sessionStorage: {
      getItem: (key) => {
        if (storageThrows) throw new Error("gesperrt");
        return storage.get(key) ?? null;
      },
      setItem: (key, value) => {
        if (storageThrows) throw new Error("gesperrt");
        storage.set(key, value);
      },
    },
  };
}

const IOS_APP =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 VereinsFlow-iOS/1.0.0";
const IPHONE_SAFARI =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

describe("App-Ansicht erkennen (detectAppMode)", () => {
  it("normaler Browser-Tab", () => {
    expect(detectAppMode(browser())).toBe("browser");
    expect(detectAppMode(browser({ referrer: "https://app.vereins-flow.com/dashboard" }))).toBe(
      "browser",
    );
    expect(isAppMode(browser())).toBe(false);
  });

  it("vom Startbildschirm: Media-Abfrage standalone/fullscreen oder navigator.standalone (ältere iPhones)", () => {
    expect(detectAppMode(browser({ displayMode: "standalone" }))).toBe("home-screen");
    expect(detectAppMode(browser({ displayMode: "fullscreen" }))).toBe("home-screen");
    expect(detectAppMode(browser({ standalone: true }))).toBe("home-screen");
    expect(detectAppMode(browser({ standalone: false }))).toBe("browser");
    expect(isAppMode(browser({ displayMode: "standalone" }))).toBe(true);
  });

  it("Android-App: erkennt den Start-Verweis und merkt ihn sich für die weiteren Seiten dieses Tabs", () => {
    const storage = new Map<string, string>();
    expect(
      detectAppMode(browser({ referrer: "android-app://com.vereinsflow.app/", storage })),
    ).toBe("android-app");
    // Nächste Seite: Der Verweis zeigt jetzt auf die vorige Seite – die Erkennung bleibt.
    expect(
      detectAppMode(
        browser({
          referrer: "https://app.vereins-flow.com/anmelden",
          displayMode: "standalone",
          storage,
        }),
      ),
    ).toBe("android-app");
    expect(storage.get("vf:app-mode")).toBe("android-app");
  });

  it("iPhone-App: erkennt das Zeichen im User-Agent – auch wenn die Webansicht wie ein Browser-Tab aussieht", () => {
    expect(detectAppMode(browser({ userAgent: IOS_APP }))).toBe("ios-app");
    expect(isAppMode(browser({ userAgent: IOS_APP }))).toBe(true);
    // Safari auf demselben iPhone ist keine App
    expect(detectAppMode(browser({ userAgent: IPHONE_SAFARI }))).toBe("browser");
  });

  it("gesperrter Sitzungsspeicher bricht die Erkennung nicht ab", () => {
    expect(
      detectAppMode(
        browser({ referrer: "android-app://com.vereinsflow.app/", storageThrows: true }),
      ),
    ).toBe("android-app");
    expect(detectAppMode(browser({ displayMode: "standalone", storageThrows: true }))).toBe(
      "home-screen",
    );
  });
});

describe("iPhone-App am User-Agent erkennen (isIosAppUserAgent)", () => {
  it("erkennt das Zeichen mit Versionsnummer am Ende des User-Agents", () => {
    expect(isIosAppUserAgent(IOS_APP)).toBe(true);
    expect(isIosAppUserAgent("VereinsFlow-iOS/2.10.3")).toBe(true);
  });

  it("alles andere ist keine iPhone-App", () => {
    expect(isIosAppUserAgent(IPHONE_SAFARI)).toBe(false);
    expect(isIosAppUserAgent(null)).toBe(false);
    expect(isIosAppUserAgent(undefined)).toBe(false);
    expect(isIosAppUserAgent("")).toBe(false);
    // Nur das ganze Zeichen zählt – nicht ein Name, der bloß so endet oder ohne Version dasteht
    expect(isIosAppUserAgent("NichtVereinsFlow-iOS/1.0.0")).toBe(false);
    expect(isIosAppUserAgent("VereinsFlow-iOS")).toBe(false);
  });
});
