# SendToRPI Torrent

Separate Safari and desktop Firefox extensions send magnet links and
`.torrent` URLs to one Raspberry Pi HTTP receiver, which queues them in
qBittorrent.

## Supported software

- macOS 13 or newer with Safari 16 or newer
- Safari Web Extension Xcode packaging
- Desktop Firefox 140 or newer
- Raspberry Pi OS 64-bit or 32-bit
- Python 3.9 or newer
- qBittorrent-nox with its Web UI enabled

## What is included

- `safari-extension/`: Safari Web Extension source
- `firefox-extension/`: standalone desktop Firefox WebExtension source
- `receiver/receiver.py`: authenticated HTTP receiver
- `receiver/config.example.json`: receiver configuration template
- `receiver/send-to-rpi.service`: systemd unit
- `receiver/install.sh`: Raspberry Pi receiver installer
- `receiver/test_receiver.py`: receiver tests

## Configure and install qBittorrent

On the Raspberry Pi:

```bash
sudo apt-get update
sudo apt-get install qbittorrent-nox
```

Enable qBittorrent's Web UI and configure a strong Web UI username and
password. Keep the Web UI bound to localhost when possible; the receiver
connects to it locally at `http://127.0.0.1:8080`. The receiver logs into the
Web API and submits URLs through `POST /api/v2/torrents/add`. For instructions
on enabling the Web UI, see the
[qBittorrent Web UI guide](https://github.com/lgallard/qBittorrent-Controller/wiki/How-to-enable-the-qBittorrent-Web-UI).
On Raspberry Pi OS with the packaged systemd unit, run `qbittorrent-nox`
once interactively under the Linux account that will own the downloads and
finish the initial setup. Stop it with Ctrl+C, then start it as a service
under the same account. Replace `your-user` with that Linux username:

```bash
sudo systemctl enable --now qbittorrent-nox@your-user.service
sudo systemctl status qbittorrent-nox@your-user.service
```

## Install the receiver

On the Raspberry Pi, clone this repository and run the installer from the
repository root. Git, Python 3.9 or newer, and systemd are required:

```bash
sudo apt-get install git python3
git clone https://github.com/ItsHaysus/SendToRPI-Torrent.git
cd SendToRPI-Torrent
sudo ./receiver/install.sh
```

The script creates the `send-to-rpi` service account, installs the receiver
under `/opt/send-to-rpi`, and installs the systemd unit. It creates
`/etc/send-to-rpi/config.json` from the template on first install and preserves
an existing configuration on subsequent runs. It does not start or enable the
service. Edit the configuration before starting it:

```bash
sudoedit /etc/send-to-rpi/config.json
```

In `/etc/send-to-rpi/config.json`, set `qbittorrent_url` to the Web UI base
URL and enter the Web UI credentials in `qbittorrent_username` and
`qbittorrent_password`. Set `shared_secret` to a long random value generated with:

```bash
openssl rand -hex 32
```

Keep the JSON file out of source control. It is intentionally not created
with a real secret in this repository.

The receiver only needs HTTP access to qBittorrent and should bind only to
the Pi's LAN interface. Set `bind_host` to that LAN IPv4 address instead of
`0.0.0.0` if the address is stable. Before starting the receiver, restrict the port with UFW
(using the actual LAN interface and subnet):

```bash
sudo ufw allow in on eth0 from 192.168.1.0/24 to any port 8787 proto tcp
sudo ufw deny in 8787
sudo ufw enable
```

If you administer the Pi over SSH, ensure your SSH access is allowed before
enabling UFW. Keep port 8787 accessible only from your trusted LAN. The
extension sends the shared secret over plain HTTP.

Start the receiver after configuring the firewall and both sets of credentials:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now send-to-rpi
```

For an upgrade, rerun the installer and restart the service with
`sudo systemctl restart send-to-rpi` after reviewing the configuration.
The service starts after reboot through systemd. Check status and logs:

```bash
sudo systemctl status send-to-rpi
sudo journalctl -u send-to-rpi -f
```

## Build and install the Safari extension

On macOS, package the Web Extension source with Apple's converter:

```bash
xcrun safari-web-extension-converter safari-extension \
  --app-name "Send to Raspberry Pi" \
  --bundle-identifier com.example.sendtorpi
```

Open the generated Xcode project, select a Development Team, build, and run
the app once to register the extension. Enable it in Safari > Settings >
Extensions. Replace the example bundle identifier with an identifier owned or
reserved for the developer. The generated `Send to Raspberry Pi/` project and
its builds stay in your local checkout. Make Safari extension changes in
`safari-extension/`.

### Auto capture magnet links in Safari

Enable **Auto capture magnet** in the extension settings. The option is off
by default. Grant the extension access to the website through Safari’s
toolbar or extension settings, then reload the page if needed.

Click a magnet link and choose **OK** to send the full link to the Pi. Choose
**Cancel** to let Safari open the link as usual. The toolbar badge shows
`OK` when the receiver queues the magnet.

## Install the Firefox extension

1. Open `about:debugging#/runtime/this-firefox` in desktop Firefox.
2. Choose **Load Temporary Add-on** and select
   `firefox-extension/manifest.json`.
3. Configure the extension as described below.

Firefox removes temporary add-ons when it restarts. For a permanent install,
package `firefox-extension/` and obtain a Mozilla-signed XPI through
[Firefox Add-ons](https://www.extensionworkshop.com/documentation/publish/signing-and-distribution-overview/).
Both extensions use the same receiver installation and configuration.

### Auto capture magnet links in Firefox

Enable **Auto capture magnet** in the Firefox extension settings and grant
website access when Firefox asks. Reload any pages that were already open.
The option is off by default.

Click a magnet link on a website and choose **OK** to send the full link to
the Pi. Choose **Cancel** to let Firefox open the link as usual. The toolbar
badge shows `OK` when the receiver queues the magnet. The option applies to
ordinary clicks on HTTP and HTTPS pages. The popup and context menu remain
available for manual submissions.

Some website buttons generate a magnet link when clicked. To send those links,
open Firefox **Settings → General → Applications**, find **magnet**, and select
**Use Send to Raspberry Pi**. Firefox opens the extension with the magnet filled
in. Select **Send** to queue it on the Pi. You can also choose **Always ask** in
Firefox to pick an application each time.

## Configure either extension

Open the extension settings and enter:

- the Pi LAN hostname or address
- receiver port (default `8787`)
- the exact same shared secret used in `config.json`

Each browser stores its settings in extension local storage. The extension
sends the shared secret and selected link to the configured Pi receiver.
Anyone with access to your browser profile may be able to recover the stored
secret, so use a dedicated secret and keep the profile locked.

If Firefox reports that it cannot reach the receiver, run this from the same
computer with your Pi's LAN address and receiver port:

```bash
curl --noproxy '*' --connect-timeout 5 -i -X POST http://192.168.1.50:8787/api/torrents
```

The receiver should return HTTP `401` with `Invalid or missing shared secret`
in the response body. This check leaves the torrent queue untouched. If the
connection fails, check `sudo systemctl status send-to-rpi` on the Pi and
verify the receiver's bind address, port, and firewall. If curl reaches the
receiver and Firefox still fails, compare the address in the Firefox error
with the curl URL and check Firefox's proxy settings and the add-on's site
access in `about:addons`.

## Receiver API

```http
POST /api/torrents
Content-Type: application/json
Authorization: Bearer <shared-secret>

{"uri":"magnet:?xt=urn:btih:..."}
```

Status responses:

- `202` with `{"id":"<uuid>","status":"queued"}`: qBittorrent accepted the add
- `400`: malformed JSON or unsupported/invalid URI
- `401`: missing or incorrect shared secret
- `404`: wrong endpoint
- `502`: qBittorrent unavailable or rejected the request

The receiver accepts magnets with a 40-character hex or 32-character base32
BTIH hash and HTTP(S) URLs whose path ends in
`.torrent`. URLs to arbitrary pages are deliberately rejected.

## Test the receiver

Run the tests on the Pi or development machine:

```bash
cd receiver
python3 -m unittest -v test_receiver.py
```

For a smoke test, replace the address with the Pi LAN address and configured
port. Substitute your configured secret and a working magnet link for a
torrent you intend to queue. Run this from a trusted LAN client.

```bash
curl -i http://192.168.1.50:8787/api/torrents \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer REPLACE_WITH_CONFIGURED_SECRET' \
  --data '{"uri":"REPLACE_WITH_WORKING_MAGNET_LINK"}'
```

## Acceptance verification

1. Configure and start qBittorrent and the receiver.
2. Configure the extension in the browser you are testing. Repeat the
   browser steps in Safari and Firefox.
3. Paste a magnet and confirm a `202`/queued feedback.
4. Paste an HTTP(S) `.torrent` URL and confirm it is queued.
5. Right-click a magnet or `.torrent` link and use **Send link to Raspberry Pi**.
   Confirm the link target is queued and the toolbar badge shows `OK`. An
   exclamation mark indicates failure. Hover over the button for details.
6. Submit empty, malformed, FTP, and bad credentials; confirm errors.
7. Stop the receiver or isolate the Pi network and confirm connection failure.
8. Stop qBittorrent and confirm a non-success receiver response.
9. Reboot the Pi and verify both services with `systemctl`.
10. Browse normally and confirm no requests are sent unless the popup or
    context-menu action is used.
