const SERVICE_UUID = "c45a1000-65cc-46ed-a550-a30373a92e46";
const COMMAND_UUID = "c45a1001-65cc-46ed-a550-a30373a92e46";
const DEVICE_NAME = "Yaron-BLE";
const KEEP_MS = 300; // firmware lease ~550ms

const encoder = new TextEncoder();

const els = {
  status: document.getElementById("status"),
  btnConnect: document.getElementById("btn-connect"),
  btnDisconnect: document.getElementById("btn-disconnect"),
  btnTest: document.getElementById("btn-test"),
  invertFb: document.getElementById("invert-fb"),
  invertLr: document.getElementById("invert-lr"),
  log: document.getElementById("log"),
  pad: document.getElementById("pad"),
};

let device = null;
let characteristic = null;
let activeCmd = "S";
let keepTimer = 0;
let writeMode = "unknown";
let sending = false;

function log(msg) {
  const line = `${new Date().toLocaleTimeString()}  ${msg}`;
  els.log.textContent = `${line}\n${els.log.textContent}`.slice(0, 3500);
}

function setStatus(text, ok = false) {
  els.status.textContent = text;
  els.status.dataset.ok = String(ok);
}

function setConnected(ok) {
  els.btnConnect.disabled = ok;
  els.btnDisconnect.disabled = !ok;
  els.btnTest.disabled = !ok;
  for (const btn of els.pad.querySelectorAll("button")) {
    btn.disabled = !ok;
  }
  if (!ok) {
    setStatus("Disconnected", false);
  }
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

/**
 * Always try write-with-response first (iPhone/Bluefy).
 * Fall back to without-response for Android stacks that prefer it.
 */
async function writeCommand(bytes) {
  if (!characteristic) throw new Error("Not connected");

  // 1) Forced with-response (ignore properties — Bluefy can misreport them)
  try {
    await characteristic.writeValue(bytes);
    writeMode = "write";
    return "write";
  } catch (err1) {
    log(`writeValue failed: ${err1.message}`);
  }

  // 2) Without response
  try {
    await characteristic.writeValueWithoutResponse(bytes);
    writeMode = "writeWithoutResponse";
    return "writeWithoutResponse";
  } catch (err2) {
    throw new Error(`Both write modes failed: ${err2.message}`);
  }
}

async function send(cmd) {
  if (!characteristic) throw new Error("Not connected");
  const payload = mapCmd(cmd);
  const mode = await writeCommand(encoder.encode(payload));
  return { payload, mode };
}

async function stopMotors() {
  activeCmd = "S";
  clearInterval(keepTimer);
  keepTimer = 0;
  for (const btn of els.pad.querySelectorAll("button")) {
    btn.classList.remove("active");
  }
  if (!characteristic) return;
  try {
    const { payload, mode } = await send("S");
    log(`Stop → ${payload} (${mode})`);
  } catch (err) {
    log(`Stop failed: ${err.message}`);
  }
}

function startHold(cmd, button) {
  if (!characteristic) {
    log("Ignored press: not connected");
    return;
  }

  if (cmd === "S") {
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
    if (!characteristic || activeCmd === "S" || sending) return;
    sending = true;
    try {
      const { payload, mode } = await send(activeCmd);
      setStatus(`Driving ${activeCmd} → ${payload} (${mode})`, true);
    } catch (err) {
      setStatus(`Send failed: ${err.message}`, false);
      log(`Send failed: ${err.message}`);
      // Keep connection for debugging — do not auto-disconnect.
    } finally {
      sending = false;
    }
  };
  void pulse();
  keepTimer = setInterval(() => void pulse(), KEEP_MS);
}

async function testForward() {
  if (!characteristic) return;
  try {
    setStatus("Testing forward write…", true);
    const { payload, mode } = await send("F");
    log(`TEST OK → ${payload} via ${mode}`);
    setStatus(`TEST OK → ${payload} (${mode})`, true);
    await new Promise((r) => setTimeout(r, 450));
    const stop = await send("S");
    log(`TEST stop → ${stop.payload}`);
  } catch (err) {
    setStatus(`TEST FAILED: ${err.message}`, false);
    log(`TEST FAILED: ${err.message}`);
  }
}

async function connect() {
  if (!navigator.bluetooth) {
    setStatus("Web Bluetooth unavailable on this browser");
    log("Need Android Chrome, or Bluefy on iPhone. Safari cannot do Web Bluetooth.");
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

    const p = characteristic.properties || {};
    log(
      `Connected. props write=${Boolean(p.write)} writeWithoutResponse=${Boolean(
        p.writeWithoutResponse
      )}`
    );

    setConnected(true);
    setStatus(`Connected to ${device?.name || "Yaron-BLE"}`, true);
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
  let pressed = false;

  const down = (e) => {
    e.preventDefault();
    if (pressed) return;
    pressed = true;
    try {
      btn.setPointerCapture?.(e.pointerId);
    } catch {
      /* ignore */
    }
    log(`Press ${cmd}`);
    startHold(cmd, btn);
  };

  const up = (e) => {
    e.preventDefault();
    if (!pressed) return;
    pressed = false;
    log(`Release ${cmd}`);
    if (cmd !== "S") void stopMotors();
  };

  // Pointer + touch for broader iPhone/Bluefy support.
  btn.addEventListener("pointerdown", down);
  btn.addEventListener("pointerup", up);
  btn.addEventListener("pointercancel", up);
  btn.addEventListener("touchstart", down, { passive: false });
  btn.addEventListener("touchend", up, { passive: false });
  btn.addEventListener("touchcancel", up, { passive: false });
}

els.btnConnect.addEventListener("click", () => void connect());
els.btnDisconnect.addEventListener("click", () => void disconnect());
els.btnTest.addEventListener("click", () => void testForward());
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
log("v1.0.2 Ready. After connect, tap Test Forward once and read the log.");
