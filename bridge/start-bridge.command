#!/bin/bash
cd "$(dirname "$0")"
echo "RSS Office Printer Bridge"
echo "Rise Specialised Services"
echo

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed on this Mac."
  echo "Ask Matt to install Node.js LTS from https://nodejs.org then run this file again."
  read -r -p "Press Enter to close."
  exit 1
fi

if [ ! -f config.json ]; then
  echo "First-time setup"
  echo
  read -r -p "Paste the RSS Print & Markup web address: " APPURL
  read -r -p "Paste the bridge secret: " SECRET
  read -r -p "Name for this Mac (example: Matt's PC): " PCNAME
  cat > config.json <<EOF
{
  "appUrl": "${APPURL}",
  "bridgeSecret": "${SECRET}",
  "computerName": "${PCNAME}",
  "printerIp": "192.168.0.215"
}
EOF
  echo "Saved config.json"
  echo
fi

echo "Starting the bridge. Leave this window open while the office is working."
echo
node bridge.js
