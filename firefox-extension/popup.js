const API = typeof browser !== "undefined" ? browser : chrome;
const uriInput = document.getElementById("uri");
const sendButton = document.getElementById("send");
const result = document.getElementById("result");

const handledUri = new URLSearchParams(window.location.hash.slice(1)).get("uri");
if (/^magnet:\?/i.test(handledUri)) {
  uriInput.value = handledUri;
}

sendButton.addEventListener("click", async () => {
  const uri = uriInput.value.trim();
  result.className = "";
  result.textContent = "";

  if (!uri) {
    result.className = "error";
    result.textContent = "Enter a magnet link or torrent URL.";
    return;
  }

  sendButton.disabled = true;
  try {
    const response = await API.runtime.sendMessage({ type: "submit-uri", uri });
    if (!response.ok) throw new Error(response.error);
    result.className = "success";
    result.textContent = `Accepted (request ${response.payload.id}).`;
  } catch (error) {
    result.className = "error";
    result.textContent = error.message || "Could not send the torrent.";
  } finally {
    sendButton.disabled = false;
  }
});
document.getElementById("settings").addEventListener("click", () => {
  if (API.runtime.openOptionsPage) {
    API.runtime.openOptionsPage();
  } else {
    API.tabs.create({ url: API.runtime.getURL("options.html") });
  }
});
