const API = typeof browser !== "undefined" ? browser : chrome;

function normalizeReceiver(receiver) {
  const host = String(receiver.host || "").trim();
  const port = String(receiver.port || "").trim();
  if (!host || !port) {
    throw new Error("Configure the Pi address and receiver port in extension settings.");
  }

  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(host)
    ? host
    : `http://${host}`;
  const url = new URL(withProtocol);
  url.protocol = "http:";
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  url.hostname = url.hostname.replace(/^\[|\]$/g, "");
  if (!url.port) {
    url.port = port;
  }
  return url.origin + "/api/torrents";
}

async function getConfig() {
  return await API.storage.local.get(["receiverHost", "receiverPort", "sharedSecret"]);
}

async function submitUri(uri) {
  const config = await getConfig();
  const secret = String(config.sharedSecret || "").trim();
  if (!secret) {
    throw new Error("Configure the shared secret in extension settings.");
  }

  const endpoint = normalizeReceiver({
    host: config.receiverHost,
    port: config.receiverPort
  });

  let response;
  try {
    response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Authorization": `Bearer ${secret}`
      },
      body: JSON.stringify({ uri })
    });
  } catch (_error) {
    throw new Error("Could not reach the Raspberry Pi receiver.");
  }

  let payload = {};
  try {
    payload = (await response.json()) || {};
  } catch (_error) {
    // The HTTP status and a generic message below are more useful than no feedback.
  }

  if (!response.ok) {
    throw new Error(payload.error || `Receiver rejected the request (${response.status}).`);
  }
  if (response.status !== 202 || payload.status !== "queued" ||
      typeof payload.id !== "string" || !payload.id.trim()) {
    throw new Error("The receiver returned an unexpected response.");
  }
  return payload;
}

API.runtime.onInstalled.addListener(() => {
  API.contextMenus.create({
    id: "send-torrent-link",
    title: "Send link to Raspberry Pi",
    contexts: ["link"]
  });
});

API.contextMenus.onClicked.addListener(async (info) => {
  if (info.menuItemId !== "send-torrent-link") return;
  const uri = info.linkUrl;
  if (!uri) return;

  await API.action.setBadgeText({ text: "…" });
  let badge = "OK";
  let title = "Torrent accepted by the Raspberry Pi";
  try {
    await submitUri(uri);
  } catch (error) {
    badge = "!";
    title = error.message;
  }
  await API.action.setTitle({ title });
  await API.action.setBadgeText({ text: badge });
});

API.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (message.type !== "submit-uri") return;
  submitUri(message.uri)
    .then((payload) => sendResponse({ ok: true, payload }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});
