// Opened automatically when the background engine can't use the camera (it can't ask by itself).
async function ask() {
  const msg = document.getElementById("msg");
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: true });
    s.getTracks().forEach((t) => t.stop());
    msg.textContent = "Done! Scribe is starting. This tab will close by itself.";
    msg.style.background = "#e3f6e3";
    await chrome.storage.local.set({ cameraOk: Date.now() });
    setTimeout(() => window.close(), 2000);
  } catch (e) {
    msg.textContent = `Not allowed yet (${e.message}). Click "Ask again". If no box appears, click the camera icon in the address bar and choose Allow, then click "Ask again".`;
    msg.style.background = "#fde8e8";
    document.getElementById("fix").style.display = "block";
  }
}
document.getElementById("ask").onclick = ask;
document.getElementById("settings").onclick = () =>
  chrome.tabs.create({ url: "chrome://settings/content/siteDetails?site=" + encodeURIComponent(location.origin) });
ask();
