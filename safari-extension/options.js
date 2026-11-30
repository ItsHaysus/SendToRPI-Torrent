const API = typeof browser !== "undefined" ? browser : chrome;
const host = document.getElementById("host");
const port = document.getElementById("port");
const secret = document.getElementById("secret");
const result = document.getElementById("result");

async function load() {
  const config = await API.storage.local.get([
    "receiverHost",
    "receiverPort",
    "sharedSecret"
  ]);
  host.value = config.receiverHost || "";
  port.value = config.receiverPort || "8787";
  secret.value = config.sharedSecret || "";
}

document.getElementById("save").addEventListener("click", async () => {
  const receiverPort = Number(port.value);
  if (!host.value.trim()) {
    result.textContent = "Enter the Pi LAN address.";
    result.className = "error";
    return;
  }
  if (!Number.isInteger(receiverPort) || receiverPort < 1 || receiverPort > 65535) {
    result.textContent = "Enter a valid receiver port.";
    result.className = "error";
    return;
  }
  if (!secret.value) {
    result.textContent = "Enter a shared secret.";
    result.className = "error";
    return;
  }

  await API.storage.local.set({
    receiverHost: host.value.trim(),
    receiverPort: String(receiverPort),
    sharedSecret: secret.value
  });
  result.textContent = "Settings saved.";
  result.className = "success";
});

load();
