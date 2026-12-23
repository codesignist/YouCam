// The camera window's menu, the same one on right-click and on the tray
// icon. Only what is used most; everything else is in the settings window.
import { Menu, type MenuOptions } from "@tauri-apps/api/menu";
import { TrayIcon, type TrayIconEvent } from "@tauri-apps/api/tray";
import trayIconUrl from "../../assets/icon-tray.png?no-inline";
import { queue } from "../common";
import { option, t } from "../i18n";
import { backgrounds } from "../options";
import { cameraId, cameraName, cameras, openCamera } from "./camera";
import { hidden, setHidden } from "./hiding";
import { changed, onChange, set, settings } from "./store";
import { newVersion, openDownloadPage } from "./updates";
import { win } from "./window";
import { light, openSettings, toggleScreenLight } from "./windows";

type Items = NonNullable<MenuOptions["items"]>;

// Clicking toggles the mark by itself, so put the marks back where the state
// says even if the click changed nothing
const check = (text: string, checked: boolean, action: () => void) => ({
  text,
  checked,
  action: () => {
    shown = "";
    action();
    changed();
  },
});

function menuItems(): Items {
  return [
    {
      text: t("menu.camera"),
      items: cameras.map((camera, i) =>
        check(
          cameraName(camera, i),
          camera.deviceId === cameraId,
          () => void openCamera(camera.deviceId)
        )
      ),
    },
    {
      text: t("menu.background"),
      items: backgrounds.map((background) =>
        check(option("background", background), background === settings.background, () =>
          set("background", background)
        )
      ),
    },
    check(t("menu.mirror"), settings.mirror, () => set("mirror", !settings.mirror)),
    check(t("menu.screenLight"), light !== null, toggleScreenLight),
    // Turned off from the tray menu, as this window then can't be clicked
    check(t("menu.clickThrough"), settings.clickThrough, () =>
      set("clickThrough", !settings.clickThrough)
    ),
    { item: "Separator" },
    { text: t("menu.settings"), action: () => void openSettings() },
    ...(newVersion
      ? [{ text: t("menu.download", { version: newVersion }), action: openDownloadPage }]
      : []),
    // Only the tray menu is there while the window is hidden
    {
      text: hidden ? t("menu.show") : t("menu.hide"),
      action: () => void setHidden(!hidden),
    },
    { item: "Separator" },
    { text: t("menu.exit"), action: () => void win.close() },
  ];
}

let menu: Menu | undefined;
let tray: TrayIcon | undefined;
let shown = ""; // the menu as last made, without its actions

// A menu lives on the Rust side and is replaced as a whole. Most changes
// (e.g. dragging a slider in the settings window) don't show in it.
async function updateMenu(): Promise<void> {
  const items = menuItems();
  const text = JSON.stringify(items);
  if (text === shown) return;
  shown = text;
  const previous = menu;
  menu = await Menu.new({ items });
  await tray?.setMenu(menu);
  await previous?.close();
}

// A click hides or shows the window. A double-click, which many tray icons
// want, comes as click, double-click, click; it counts as one click too.
let doubleClicked = false;
function onTrayEvent(event: TrayIconEvent): void {
  if (event.type === "DoubleClick") doubleClicked = event.button === "Left";
  if (event.type !== "Click" || event.button !== "Left") return;
  if (event.buttonState === "Up" && !doubleClicked) void setHidden(!hidden);
  doubleClicked = false;
}

async function makeTray(): Promise<void> {
  // A dev-server reload runs this again; don't leave the old icon behind
  // (removeById would throw when there is none)
  await (await TrayIcon.getById("main"))?.close();
  tray = await TrayIcon.new({
    id: "main",
    icon: await (await fetch(trayIconUrl)).arrayBuffer(),
    tooltip: "YouCam",
    menu,
    showMenuOnLeftClick: false,
    action: onTrayEvent,
  });
}

// One thing after another: the last update wins, the tray icon misses none,
// and the menu isn't replaced while it is open, which would freeze the app
// (tauri-apps/tauri#16847)
const queued = queue("menu");

export async function startMenu(): Promise<void> {
  onChange(() => void queued(updateMenu));
  await queued(async () => {
    await updateMenu();
    await makeTray();
  });
  // On the window, as the corners its shape leaves out aren't in the body
  window.addEventListener("contextmenu", (ev) => {
    ev.preventDefault();
    void queued(async () => menu?.popup()); // done when the menu closes
  });
}
