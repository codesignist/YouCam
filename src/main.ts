// The camera window: a frameless, shaped webcam view with a right-click /
// tray menu for what is used most, keyboard shortcuts, and a settings window
// (settings.ts) for everything else. Its parts are in main/; this file ties
// them to the settings and starts them.
import { emit, listen } from "@tauri-apps/api/event";
import { version } from "../package.json";
import { setLanguage, t } from "./i18n";
import {
  CHANGE,
  SETTINGS_READY,
  STATE,
  borderColors,
  type Change,
  type State,
} from "./options";
import {
  cameraId,
  cameraName,
  cameras,
  pickCamera,
  reopenCamera,
  startCamera,
  translateCameraMessage,
} from "./main/camera";
import { updateBackground } from "./main/effect";
import { isReframed, reframe, resetFraming, startFraming, zoomSoft } from "./main/framing";
import { applyHideShortcut, setHidden, shortcutTaken } from "./main/hiding";
import { startInput } from "./main/input";
import { updateLook } from "./main/look";
import { startMenu } from "./main/menu";
import { showNotice } from "./main/message";
import { applyWith, keep, onChange, set, settings } from "./main/store";
import {
  checkForUpdate,
  newVersion,
  openDownloadPage,
  startUpdateChecks,
} from "./main/updates";
import { openWindow, rotate, setWidth, updateAspectRatio, win } from "./main/window";
import { light, toggleScreenLight } from "./main/windows";
import "./app.css";

// ---- What changing a setting does -----------------------------------------------

const updateAlwaysOnTop = () => win.setAlwaysOnTop(settings.alwaysOnTop);

// Clicks, the wheel and right-clicks go to whatever is under the window, e.g.
// a game, so it can't be dragged, resized or right-clicked meanwhile
async function updateClickThrough(): Promise<void> {
  // Says how to get the window back, which otherwise looks stuck
  if (settings.clickThrough) {
    showNotice({ title: t("message.clickThrough"), hint: t("message.clickThroughHint") });
  }
  await win.setIgnoreCursorEvents(settings.clickThrough);
}

// A colour of one's own is kept for its swatch in the settings window
function updateBorderColor(): void {
  const { borderColor } = settings;
  if (borderColor !== "off" && !borderColors.some((c) => c.color === borderColor)) {
    keep("customBorderColor", borderColor);
  }
  updateLook();
}

applyWith({
  quality: reopenCamera,
  mirror: updateLook,
  shape: updateLook,
  aspectRatio: updateAspectRatio,
  background: updateBackground,
  brightness: updateLook,
  contrast: updateLook,
  blackAndWhite: updateLook,
  borderColor: updateBorderColor,
  borderWidth: updateLook,
  alwaysOnTop: () => void updateAlwaysOnTop(),
  opacity: updateLook,
  clickThrough: () => void updateClickThrough(),
  hideShortcut: applyHideShortcut,
  // Every window follows the language: this one's menu and messages here, the
  // settings window and the screen light when they get the new state
  language: () => {
    setLanguage(settings.language);
    translateCameraMessage();
  },
  checkUpdates: () => void checkForUpdate(),
});

// ---- The settings window ----------------------------------------------------------

function currentState(): State {
  return {
    ...settings,
    deviceId: cameraId ?? "",
    screenLight: light !== null,
    cameras: cameras.map((camera, i) => ({
      deviceId: camera.deviceId,
      label: cameraName(camera, i),
    })),
    width: Math.round(window.innerWidth),
    height: Math.round(window.innerHeight),
    shortcutTaken,
    reframed: isReframed(),
    zoomSoft: zoomSoft(),
    version,
    newVersion,
  };
}
const sendState = () => void emit(STATE, currentState());

function applyChange(change: Change): void {
  switch (change.key) {
    case "deviceId":
      pickCamera(change.value);
      break;
    case "zoom":
      reframe(change.value);
      break;
    case "resetFraming":
      resetFraming();
      break;
    case "rotate":
      rotate(change.value);
      break;
    case "size":
      setWidth(change.value);
      break;
    case "screenLight":
      if (change.value !== (light !== null)) toggleScreenLight();
      break;
    case "download":
      openDownloadPage();
      break;
    default:
      set(change.key, change.value);
  }
}

// ---- Start ------------------------------------------------------------------------

// The camera and the model of the background effect take the longest, so they
// start as early as they can; nothing below waits for them
updateBackground();
await openWindow();
updateLook();
startFraming();
startCamera();

onChange(sendState);
await Promise.all([
  listen(SETTINGS_READY, sendState),
  listen<Change>(CHANGE, ({ payload }) => applyChange(payload)),
  // Starting YouCam again (e.g. from the Start menu while it is hidden) brings
  // this window back instead of opening a second one (see src-tauri)
  listen("youcam:second-instance", () => void setHidden(false)),
  // Shift or Ctrl was held while an edge was dragged (see src-tauri)
  listen("youcam:resized-freely", () => set("aspectRatio", "None")),
  updateAlwaysOnTop(),
  updateClickThrough(),
]);
await startMenu();
applyHideShortcut();
startInput();
startUpdateChecks();
