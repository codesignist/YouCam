// The camera itself: opening the one picked, saying what is wrong when it
// can't be opened, and connecting again by itself.
import { debounced } from "../common";
import { t } from "../i18n";
import { qualities } from "../options";
import { setCameraMessage, type Message } from "./message";
import { changed, settings } from "./store";

export const video = document.getElementById("camera") as HTMLVideoElement;

export let cameras: MediaDeviceInfo[] = [];
// The camera in use, which is the one to wait for if it doesn't work;
// undefined while the system's default one is starting
export let cameraId: string | undefined;

// Labels may be empty until the camera has been allowed
export function cameraName(camera: MediaDeviceInfo, i: number): string {
  return camera.label || t("camera.unnamed", { n: i + 1 });
}

async function refreshCameras(): Promise<void> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    cameras = devices.filter((device) => device.kind === "videoinput");
    changed();
  } catch (err) {
    console.error("cameras:", err);
  }
}

// ---- Opening it ----------------------------------------------------------------

let stream: MediaStream | undefined;
let paused = false; // while the window is hidden
let lastRequest = 0;

const stopTracks = (s: MediaStream) => s.getTracks().forEach((track) => track.stop());

// orDefault: at startup, a saved camera that isn't there gives way to the
// default one until the next start. Otherwise a camera that can't be used is
// waited for.
async function openCamera(id?: string, orDefault = false): Promise<void> {
  // Lets a slower, outdated request be dropped if the camera is switched again
  const request = ++lastRequest;
  if (id !== cameraId) {
    cameraId = id;
    changed();
  }
  stopWaiting();
  if (stream) stopTracks(stream);
  if (paused) {
    // Started again when the window is shown
    stream = undefined;
    video.srcObject = null;
    return;
  }
  // "ideal" lets cameras that can't reach the resolution fall back to the
  // closest mode instead of failing
  const { width, height } = qualities.find((q) => q.label === settings.quality) ?? qualities[1];
  const constraints: MediaTrackConstraints = {
    width: { ideal: width },
    height: { ideal: height },
    ...(id ? { deviceId: { exact: id } } : { facingMode: "user" }),
  };

  let opened: MediaStream;
  try {
    opened = await navigator.mediaDevices.getUserMedia({ video: constraints });
  } catch (err) {
    if (request !== lastRequest) return;
    const { name, message } = err as DOMException;
    console.error(`getUserMedia: ${name}: ${message}`);
    if (orDefault && id && name === "OverconstrainedError") void openCamera();
    else cameraDown(problemOf(name));
    return;
  }
  if (request !== lastRequest) {
    stopTracks(opened);
    return;
  }
  stream = opened;
  video.srcObject = opened;
  const track = opened.getVideoTracks()[0];
  cameraId = track?.getSettings().deviceId;
  // Fires when the camera goes away (e.g. unplugged), not when YouCam stops it
  track?.addEventListener("ended", () => {
    if (opened === stream) cameraDown("missing");
  });
  document.body.classList.remove("camera-off");
  problem = undefined;
  setCameraMessage(null);
  // Device labels may only be exposed once a stream is active
  void refreshCameras();
}

// Picked by the user, so it is the one to start with from now on. Cameras
// have no id until YouCam is allowed to use them.
export function pickCamera(id: string): void {
  if (id) localStorage.setItem("deviceId", id);
  void openCamera(id || undefined);
}

export const reopenCamera = () => void openCamera(cameraId);

// Off while the window is hidden, leaving the CPU (and the camera) to other
// apps, e.g. a game
export function pauseCamera(value: boolean): void {
  paused = value;
  reopenCamera();
}

// Resolves once the video plays, or after a while if it doesn't (the camera
// message is up then)
export function firstFrame(): Promise<void> {
  return new Promise((resolve) => {
    video.addEventListener("playing", () => resolve(), { once: true });
    setTimeout(resolve, 1500);
  });
}

// ---- When it doesn't work ------------------------------------------------------

type Problem = "denied" | "missing" | "busy" | "failed";
// While the camera is down, so its message can change language
let problem: Problem | undefined;

function problemOf(errorName: string): Problem {
  switch (errorName) {
    case "NotAllowedError": // by WebView2 or Windows' privacy settings
    case "SecurityError":
      return "denied";
    case "NotFoundError":
    case "OverconstrainedError": // the exact deviceId isn't there
      return "missing";
    case "NotReadableError": // on Windows: another app has the camera
      return "busy";
    default:
      return "failed";
  }
}

function messageFor(problem: Problem): Message {
  const tryAgain = { label: t("message.tryAgain"), action: reopenCamera };
  switch (problem) {
    case "denied":
      return {
        title: t("message.denied"),
        hint: t("message.deniedHint"),
        actions: [tryAgain],
      };
    case "missing":
      return cameraId
        ? { title: t("message.disconnected"), hint: t("message.disconnectedHint") }
        : { title: t("message.noCamera"), hint: t("message.noCameraHint") };
    case "busy": {
      const isObs = (camera: MediaDeviceInfo) => /OBS Virtual Camera/i.test(camera.label);
      const picked = cameras.find((camera) => camera.deviceId === cameraId);
      if (picked && isObs(picked)) {
        // It can't be opened until it is started in OBS
        return { title: t("message.obsOff"), hint: t("message.obsOffHint") };
      }
      // OBS usually keeps the camera it records to itself, but can pass the
      // picture on through its Virtual Camera
      const obs = cameras.find(isObs);
      return obs
        ? {
            title: t("message.busy"),
            hint: t("message.busyObsHint"),
            actions: [
              { label: t("message.useObs"), action: () => pickCamera(obs.deviceId) },
            ],
          }
        : { title: t("message.busy"), hint: t("message.busyHint") };
    }
    case "failed":
      return {
        title: t("message.failed"),
        hint: t("message.failedHint"),
        actions: [tryAgain],
      };
  }
}

export function translateCameraMessage(): void {
  if (problem) setCameraMessage(messageFor(problem));
}

// Says what is wrong in the window and, unless only the user can fix it,
// keeps trying to connect
function cameraDown(what: Problem): void {
  if (stream) stopTracks(stream);
  stream = undefined;
  video.srcObject = null;
  document.body.classList.add("camera-off");
  problem = what;
  setCameraMessage(messageFor(what));
  if (what !== "denied") waitForCamera();
}

// While the camera is down: how often to try again. Nothing tells when a busy
// camera is free, and a camera plugged back in may not be ready at once.
const RETRY_MS = 3000;
let waiting = false;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

function waitForCamera(): void {
  waiting = true;
  clearTimeout(retryTimer);
  retryTimer = setTimeout(retry, RETRY_MS);
}

function stopWaiting(): void {
  waiting = false;
  clearTimeout(retryTimer);
}

// Only asks for the camera once it is listed, so an unplugged one isn't
// opened (and failed) over and over
async function retry(): Promise<void> {
  if (!waiting) return;
  clearTimeout(retryTimer);
  await refreshCameras();
  if (!waiting) return; // another retry or a camera picked from the menu
  const there = cameraId
    ? cameras.some((camera) => camera.deviceId === cameraId)
    : cameras.length > 0;
  if (there) reopenCamera();
  else waitForCamera();
}

// ---- Start ---------------------------------------------------------------------

export function startCamera(): void {
  // Plugging a camera in fires devicechange more than once
  const retrySoon = debounced(() => void retry(), 1000);
  navigator.mediaDevices.addEventListener("devicechange", () => {
    void refreshCameras();
    retrySoon();
  });
  void refreshCameras();
  void openCamera(localStorage.getItem("deviceId") || undefined, true);
}
