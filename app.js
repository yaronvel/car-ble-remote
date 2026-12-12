const SERVICE_UUID = "c45a1000-65cc-46ed-a550-a30373a92e46";
const COMMAND_UUID = "c45a1001-65cc-46ed-a550-a30373a92e46";
const DEVICE_NAME = "Yaron-BLE";
const KEEP_MS = 280; // firmware lease is ~550ms; with-response writes are slower

const encoder = new TextEncoder();

/** Prefer write-with-response (needed on iPhone); fall back for Android-only chars. */
async function writeCommand(bytes) {
  if (!characteristic) throw new Error("Not connected");
  const props = characteristic.properties || {};
  if (props.write) {
    await characteristic.writeValue(bytes);
    return;
  }
  if (props.writeWithoutResponse) {
    await characteristic.writeValueWithoutResponse(bytes);
    return;
  }
  // Last resort: try with response, then without.
  try {
    await characteristic.writeValue(bytes);
  } catch {
    await characteristic.writeValueWithoutResponse(bytes);
  }
}

const els = {
  status: document.getElementById("status"),
  btnConnect: document.getElementById("btn-connect"),
  btnDisconnect: document.getElementById("btn-disconnect"),
  invertFb: document.getElementById("invert-fb"),
  invertLr: document.getElementById("invert-lr"),
  log: document.getElementById("log"),
  pad: document.getElementById("pad"),
};

let device = null;
let characteristic = null;
let activeCmd = "S";
let keepTimer = 0;

function log(msg) {
  const line = `${new Date().toLocaleTimeString()}  ${msg}`;
  els.log.textContent = `${line}\n${els.log.textContent}`.slice(0, 2500);
}

function setStatus(text, ok = false) {
  els.status.textContent = text;
  els.status.dataset.ok = String(ok);
}

function setConnected(ok) {
  els.btnConnect.disabled = ok;
  els.btnDisconnect.disabled = !ok;
  for (const btn of els.pad.querySelectorAll("button")) {
    btn.disabled = !ok;
  }
  setStatus(ok ? `Connected to ${device?.name || "Yaron-BLE"}` : "Disconnected", ok);
}

function mapCmd(cmd) {
  if (cmd === "F" || cmd === "B") {
    if (!els.invertFb.checked) return cmd;
    return cmd === "F" ? "B" : "F";
  }
  if (cmd === "L" || cmd === "R") {
    if (!els.invertLr.checked) return cmd;
    return cmd === "L" ? "R" : "L";
  }
  return "S";
}

async function send(cmd) {
  if (!characteristic) return;
  const payload = mapCmd(cmd);
  await writeCommand(encoder.encode(payload));
  return payload;
}

async function stopMotors() {
  activeCmd = "S";
  clearInterval(keepTimer);
  keepTimer = 0;
  for (const btn of els.pad.querySelectorAll("button")) {
    btn.classList.remove("active");
  }
  try {
    await send("S");
  } catch {
    /* ignore */
  }
}

function startHold(cmd, button) {
  if (!characteristic || cmd === "S") {
    void stopMotors();
    button?.classList.add("active");
    setTimeout(() => button?.classList.remove("active"), 120);
    return;
  }

  activeCmd = cmd;
  for (const btn of els.pad.querySelectorAll("button")) {
    btn.classList.toggle("active", btn === button);
  }

  clearInterval(keepTimer);
  const pulse = async () => {
    if (!characteristic || activeCmd === "S") return;
    try {
      const payload = await send(activeCmd);
      setStatus(`Driving ${activeCmd} → ${payload}`, true);
    } catch (err) {
      log(`Send failed: ${err.message}`);
      await disconnect();
    }
  };
  void pulse();
  keepTimer = setInterval(() => void pulse(), KEEP_MS);
}

async function connect() {
  if (!navigator.bluetooth) {
    setStatus("Web Bluetooth unavailable on this browser");
    log("Need Android Chrome, or Bluefy on iPhone.");
    return;
  }
  try {
    setStatus("Choose Yaron-BLE…");
    device = await navigator.bluetooth.requestDevice({
      filters: [{ name: DEVICE_NAME }, { services: [SERVICE_UUID] }],
      optionalServices: [SERVICE_UUID],
    });
    device.addEventListener("gattserverdisconnected", () => {
      characteristic = null;
      clearInterval(keepTimer);
      keepTimer = 0;
      setConnected(false);
      log("Disconnected");
    });
    const server = await device.gatt.connect();
    const service = await server.getPrimaryService(SERVICE_UUID);
    characteristic = await service.getCharacteristic(COMMAND_UUID);
    setConnected(true);
    log("Connected");
  } catch (err) {
    setStatus(`Connect failed: ${err.message}`);
    log(`Connect error: ${err.message}`);
    characteristic = null;
    setConnected(false);
  }
}

async function disconnect() {
  await stopMotors();
  try {
    if (device?.gatt?.connected) device.gatt.disconnect();
  } catch {
    /* ignore */
  }
  characteristic = null;
  setConnected(false);
}

function bindDriveButton(btn) {
  const cmd = btn.dataset.cmd;
  const down = (e) => {
    e.preventDefault();
    startHold(cmd, btn);
  };
  const up = (e) => {
    e.preventDefault();
    if (cmd !== "S") void stopMotors();
  };

  btn.addEventListener("pointerdown", down);
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
  btn.addEventListener("pointerleave", (e) => {
    if (cmd !== "S" && activeCmd === cmd) up(e);
  });
}

els.btnConnect.addEventListener("click", () => void connect());
els.btnDisconnect.addEventListener("click", () => void disconnect());
for (const btn of els.pad.querySelectorAll("button[data-cmd]")) {
  bindDriveButton(btn);
}

window.addEventListener("pagehide", () => {
  void stopMotors();
});

document.addEventListener("visibilitychange", () => {
  if (document.hidden) void stopMotors();
});

setConnected(false);
log("Ready. Connect to Yaron-BLE, then hold Forward / Back / Left / Right.");
