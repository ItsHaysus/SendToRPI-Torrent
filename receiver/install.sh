#!/bin/sh
set -eu

# Run from any directory, using the files shipped alongside this script.
script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)

if [ "$(id -u)" -ne 0 ]; then
    echo "Run this installer as root: sudo sh receiver/install.sh" >&2
    exit 1
fi

for file in receiver.py config.example.json send-to-rpi.service; do
    if [ ! -f "$script_dir/$file" ]; then
        echo "Missing required file: $script_dir/$file" >&2
        exit 1
    fi
done

if ! command -v python3 >/dev/null 2>&1 || ! command -v systemctl >/dev/null 2>&1; then
    echo "Python 3 and systemd are required." >&2
    exit 1
fi
if ! python3 -c 'import sys; sys.exit(sys.version_info < (3, 9))'; then
    echo "Python 3.9 or newer is required." >&2
    exit 1
fi

if ! id send-to-rpi >/dev/null 2>&1; then
    useradd --system --home /nonexistent --shell /usr/sbin/nologin send-to-rpi
fi
install -d -m 0755 /opt/send-to-rpi
install -m 0755 "$script_dir/receiver.py" /opt/send-to-rpi/receiver.py
install -d -m 0750 -o send-to-rpi -g send-to-rpi /etc/send-to-rpi
if [ ! -e /etc/send-to-rpi/config.json ]; then
    install -m 0600 -o send-to-rpi -g send-to-rpi "$script_dir/config.example.json" /etc/send-to-rpi/config.json
else
    echo "Preserving existing /etc/send-to-rpi/config.json"
fi
install -m 0644 "$script_dir/send-to-rpi.service" /etc/systemd/system/send-to-rpi.service
systemctl daemon-reload

cat <<'MESSAGE'
Receiver files installed. Edit /etc/send-to-rpi/config.json, configure your
firewall, then enable and start the service as described in the README.
If upgrading a running receiver, restart it after reviewing the configuration:
  sudo systemctl restart send-to-rpi
MESSAGE
