#!/bin/sh
# Renders icons/icon-*.png from the mascot SVG using headless Chrome.
cd "$(dirname "$0")/.."
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
python3 -m http.server 8765 >/dev/null 2>&1 &
SERVER=$!
sleep 1
# Headless Chrome has a minimum window width, so render 512 and scale down.
"$CHROME" --headless=new --disable-gpu --hide-scrollbars --force-device-scale-factor=1 \
  --window-size=512,512 --virtual-time-budget=2000 --screenshot="icons/icon-512.png" \
  "http://localhost:8765/tools/icon.html" >/dev/null 2>&1
for s in 180 192; do
  sips -z $s $s icons/icon-512.png --out "icons/icon-$s.png" >/dev/null
done
kill $SERVER
