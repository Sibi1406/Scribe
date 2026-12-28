// Where the Scribe panel gets its camera pictures from.
//  1. Normally it opens the camera itself.
//  2. Some meeting sites forbid every other frame on their page to use the camera (a "Permissions-Policy").
//     Then the panel asks the page for pictures: burnin/page_hook.js already holds the camera video, and sends
//     one small picture each time the panel is ready for the next one (through burnin/bridge.js).
const SITE_WAIT_MS = 1000; // no picture for this long (the camera is off, or the site is busy): ask again

const siteForbidsCamera = () => {
  const p = document.permissionsPolicy ?? document.featurePolicy;
  return !!p && !p.allowsFeature("camera");
};

/** -> { label, next() }. next() gives the newest picture (close() it after use), or null when the camera has ended. */
export async function openCamera(width, height) {
  if (siteForbidsCamera()) return fromSite(width);
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width, height }, audio: false });
  const track = stream.getVideoTracks()[0];
  // maxBufferSize 1 = always the newest frame (old ones are dropped)
  const reader = new MediaStreamTrackProcessor({ track, maxBufferSize: 1 }).readable.getReader();
  return { label: track.label, next: async () => { const { value, done } = await reader.read(); return done ? null : value; } };
}

function fromSite(width) {
  let got = null, waiting = null;
  addEventListener("message", (e) => {
    if (e.source !== parent || !e.data?.scribePicture) return;
    got?.close(); got = e.data.scribePicture;
    waiting?.();
  });
  const ask = () => parent.postMessage({ scribePanel: "picture", width }, "*");
  return {
    label: "camera pictures from the meeting page",
    next: async () => {
      ask();
      while (!got) {
        await new Promise((r) => { waiting = r; setTimeout(r, SITE_WAIT_MS); });
        waiting = null;
        if (!got) ask();
      }
      const picture = got; got = null;
      return picture;
    },
  };
}
