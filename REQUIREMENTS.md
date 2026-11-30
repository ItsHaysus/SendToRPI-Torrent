# SendToRPI Torrent — Requirements and Acceptance Criteria

## 1. Purpose

Send a torrent magnet link or `.torrent` URL from Safari to a Raspberry Pi on
the same local network, where a headless torrent client queues the download.
This is a simple, personal-use MVP.

## 2. Users and operating assumptions

- One person submits links from Safari on their Mac.
- A Raspberry Pi is reachable on the same trusted LAN at a stable IP address.
- The Pi runs a small receiver service and a headless torrent client.
- The receiver communicates with the torrent client through its local API;
  submitted URLs must never be executed as shell commands.
- The torrent client is selected during implementation. qBittorrent-nox or
  Transmission-daemon are candidates; do not assume headless µTorrent is
  available for the Pi's operating system and CPU architecture.

## 3. Scope

### In scope

- Safari extension popup that accepts a pasted magnet link or torrent URL.
- Safari context-menu action for sending a selected magnet or torrent link.
- A receiver service on the Pi with a small HTTP API.
- Input validation, authentication, downloader API integration, and useful
  success/error feedback.
- Basic installation and configuration instructions.

### Out of scope for the MVP

- Automatically intercepting every navigation or download.
- Public internet access, remote access, or cloud relay.
- Download progress UI, pause/resume controls, and queue management.
- Multiple Pi devices, user accounts, or a polished pairing flow.
- Guaranteeing that an arbitrary web page URL resolves to a torrent.

## 4. Functional requirements

### Safari extension

**FR-1 — Paste and submit:** The popup must provide an input for a magnet link
or HTTP(S) torrent URL and a Send action.

**FR-2 — Send selected link:** The extension must provide a context-menu action
for a selected link. It must submit the link target, not merely the page URL.

**FR-3 — Configurable receiver:** The user must be able to configure the Pi's
LAN address, receiver port, and shared secret without editing extension source.

**FR-4 — Submission feedback:** The extension must show a clear result for
accepted submissions and understandable errors for invalid input, rejected
requests, or an unreachable receiver.

**FR-5 — Deliberate submission:** The extension must not silently submit every
visited page or intercepted download. Submitting requires a user action.

### Raspberry Pi receiver

**FR-6 — Submission endpoint:** The receiver must expose an endpoint equivalent
to `POST /api/torrents` accepting a JSON body containing a single `uri` string.

**FR-7 — Accepted input:** The receiver must accept syntactically valid
`magnet:` URIs and HTTP(S) URLs intended to identify a `.torrent` resource.
It must reject unsupported schemes and malformed or empty values.

**FR-8 — Authentication and network boundary:** The receiver must require the
configured shared secret and be restricted to the trusted LAN. It must not be
exposed to the public internet as part of the MVP.

**FR-9 — Queue download:** For a valid, authenticated request, the receiver
must ask the configured headless torrent client to add the torrent using its
local API and report whether it was queued.

**FR-10 — Response:** A successful request must return an accepted response
and a request identifier or equivalent useful confirmation. Failures must use
an appropriate non-success status and a human-readable error; they must not be
reported as success.

**FR-11 — Service operation:** The receiver must be runnable as a managed
service on the Pi and recover after reboot. It must log operational errors
without logging the shared secret.

## 5. Non-functional requirements

- **Security:** Bind the receiver to the LAN interface or otherwise restrict
  access with the host firewall. Require authentication, validate input, and
  use the downloader's API rather than shell interpolation.
- **Privacy:** Do not send submitted URLs or credentials to third-party
  services. Keep credentials out of source control and logs.
- **Reliability:** A downloader/API failure must be surfaced to the extension
  and logged on the Pi.
- **Simplicity:** Prefer a small receiver and an existing headless client's
  API over implementing torrent protocol behavior.
- **Compatibility:** Document the supported Safari/macOS and Raspberry Pi OS
  versions and the chosen downloader.

## 6. API contract (MVP)

Request:

```http
POST /api/torrents
Content-Type: application/json
Authorization: Bearer <shared-secret>

{"uri":"magnet:?xt=..."}
```

Accepted response:

```http
202 Accepted
Content-Type: application/json

{"id":"<request-id>","status":"queued"}
```

Invalid input, failed authentication, unavailable downloader, and other
failures must return non-success HTTP statuses and a JSON error message. The
exact status codes and downloader-specific API details are implementation
decisions, but must be documented and tested.

## 7. Acceptance criteria

### AC-1 — Paste a magnet link

**Given** the extension is configured with a reachable Pi and valid shared
secret, **when** the user pastes a valid magnet URI and selects Send, **then**
the Pi queues it through the torrent client's API and the extension confirms
the request was accepted.

### AC-2 — Paste a torrent URL

**Given** the same configured environment, **when** the user submits a valid
HTTP(S) URL to a torrent file, **then** the Pi queues it and the extension
confirms acceptance.

### AC-3 — Send a link from Safari

**Given** a page contains a magnet or torrent link, **when** the user invokes
the extension's context-menu action on that link, **then** the link target is
submitted and the result is shown to the user.

### AC-4 — Reject invalid input

**Given** the user submits an empty, malformed, or unsupported-scheme value,
**when** the receiver validates it, **then** it rejects the request, does not
contact the downloader, and returns an error the extension can display.

### AC-5 — Reject unauthenticated requests

**Given** a missing or incorrect shared secret, **when** a request reaches the
receiver, **then** it is rejected and no torrent is added.

### AC-6 — Report unreachable receiver

**Given** the Pi cannot be reached, **when** the user submits a link, **then**
the extension reports a connection failure rather than indicating success.

### AC-7 — Report downloader failure

**Given** the receiver is reachable but the torrent client API is unavailable
or rejects the link, **when** a valid request is submitted, **then** the
receiver returns a failure, records a useful error without exposing secrets,
and the extension does not claim the torrent was queued.

### AC-8 — Restart behavior

**Given** the Pi has been rebooted, **when** its services finish starting,
**then** the receiver is running and can accept a valid authenticated
submission.

### AC-9 — No background interception

**Given** the user browses or downloads normally without invoking the
extension, **when** links are encountered, **then** the extension sends
nothing to the Pi.

## 8. Configuration and deployment

Document these deployment steps when implementation choices are finalized:

1. Install and configure the chosen headless torrent client on the Pi.
2. Create a dedicated receiver configuration containing the downloader API
   address and shared secret; keep secrets out of the repository.
3. Install and enable the receiver as a managed service.
4. Reserve a stable LAN address for the Pi and restrict the receiver port to
   the LAN using the host firewall.
5. Configure the Safari extension with the receiver address, port, and secret.
6. Verify the acceptance criteria above, including bad credentials and an
   unavailable downloader.

## 9. Open implementation decisions

- Select the downloader based on the Pi model, OS, and CPU architecture.
- Select the receiver implementation language/runtime and HTTP framework.
- Confirm target Safari/macOS versions and the appropriate Safari extension
  packaging/signing workflow.
- Decide whether the extension stores the shared secret in extension storage
  or asks for it each session; document the tradeoff.
