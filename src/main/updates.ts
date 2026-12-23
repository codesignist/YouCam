// New versions: unless it is turned off, YouCam asks GitHub for its latest
// release at start and once a day; nothing else is sent. A newer one is
// offered in the menu and the settings window, and said once in a notice.
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { t } from "../i18n";
import { hidden } from "./hiding";
import { closeNotice, showNotice } from "./message";
import { changed, settings } from "./store";

const LATEST_RELEASE = "https://api.github.com/repos/codesignist/YouCam/releases/latest";
// The only page YouCam may open (see src-tauri/capabilities)
const DOWNLOAD_PAGE = "https://github.com/codesignist/YouCam/releases/latest";

export let version = ""; // this one's
export let newVersion = ""; // a newer one, once it is found

export function openDownloadPage(): void {
  openUrl(DOWNLOAD_PAGE).catch((err) => console.error("download page:", err));
}

// "2.1.0" as numbers to compare
function versionParts(value: string): number[] | undefined {
  return /^(\d+)\.(\d+)\.(\d+)$/.exec(value)?.slice(1).map(Number);
}

function isNewer(a: string, b: string): boolean {
  const [pa, pb] = [versionParts(a), versionParts(b)];
  if (!pa || !pb) return false;
  const i = pa.findIndex((n, j) => n !== pb[j]);
  return i >= 0 && pa[i] > pb[i];
}

export async function checkForUpdate(): Promise<void> {
  if (!settings.checkUpdates) {
    newVersion = "";
    return;
  }
  let latest: string;
  try {
    const response = await fetch(LATEST_RELEASE, { signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const release: { tag_name?: unknown } = await response.json();
    latest = String(release.tag_name ?? "").replace(/^v/, "");
  } catch (err) {
    console.error("update check:", err); // e.g. offline; asked again tomorrow
    return;
  }
  if (!settings.checkUpdates) return; // turned off while asking
  const found = isNewer(latest, version) ? latest : "";
  if (found !== newVersion) {
    newVersion = found;
    changed();
  }
  if (!found || hidden || localStorage.getItem("updateNotice") === found) return;
  const shown = showNotice(
    {
      title: t("message.newVersion", { version: found }),
      hint: t("message.newVersionHint"),
      actions: [
        {
          label: t("message.download"),
          action: () => {
            closeNotice();
            openDownloadPage();
          },
        },
      ],
    },
    10000
  );
  // Once for each version; the menu keeps offering it
  if (shown) localStorage.setItem("updateNotice", found);
}

export async function startUpdateChecks(): Promise<void> {
  version = await getVersion();
  void checkForUpdate();
  setInterval(() => void checkForUpdate(), 24 * 60 * 60 * 1000);
}
