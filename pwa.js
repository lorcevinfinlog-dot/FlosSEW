(() => {
  const localhost = ["localhost", "127.0.0.1"].includes(location.hostname);
  if (!("serviceWorker" in navigator) || (!window.isSecureContext && !localhost)) return;
  navigator.serviceWorker.register("./service-worker.js").catch(error => {
    console.warn("FloxZert offline shell could not be registered", error);
  });
})();
