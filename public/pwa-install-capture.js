window.__sikkaDeferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  window.__sikkaDeferredInstallPrompt = event;
});
window.addEventListener("appinstalled", () => {
  window.__sikkaDeferredInstallPrompt = null;
});
