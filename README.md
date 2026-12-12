# Car BLE Remote

Simple phone remote for the ESP32 M5Stack toy car (`Yaron-BLE`).

Live page: **https://yaronvel.github.io/car-ble-remote/**

## Controls

- **Connect** — pick `Yaron-BLE`
- Hold **Forward / Back / Left / Right** to drive
- Release to **Stop**
- Optional invert toggles for forward/back and left/right

## Requirements

- Web Bluetooth browser (Android Chrome recommended)
- On iPhone, try [Bluefy](https://apps.apple.com/app/bluefy-web-ble-browser/id1492822185) — Safari does not support Web Bluetooth
- Writes use GATT write-with-response when available (needed for iPhone); Android still works

## BLE protocol

- Service: `c45a1000-65cc-46ed-a550-a30373a92e46`
- Characteristic: `c45a1001-65cc-46ed-a550-a30373a92e46`
- Payloads: `F`, `B`, `L`, `R`, `S`
- Firmware auto-stops if no write for ~550ms
