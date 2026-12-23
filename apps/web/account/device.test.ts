import { expect, test } from "vitest";
import { deviceName } from "./device";

// Copied from the browsers, because they pretend to be each other.
const agents = {
  chromeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  edgeWindows:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  operaMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0",
  safariMac:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15",
  firefoxLinux:
    "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  chromeIphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.0.0 Mobile/15E148 Safari/604.1",
  safariIpad:
    "Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1",
  chromeAndroid:
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  curl: "curl/8.7.1",
};

test.each([
  [agents.chromeWindows, "Chrome on Windows"],
  [agents.edgeWindows, "Edge on Windows"],
  [agents.operaMac, "Opera on macOS"],
  [agents.chromeAndroid, "Chrome on Android"],
  [agents.safariMac, "Safari on macOS"],
  [agents.chromeIphone, "Chrome on iOS"],
  [agents.safariIpad, "Safari on iPadOS"],
  [agents.firefoxLinux, "Firefox on Linux"],
  [agents.curl, "Command line"],
  ["SomeUnknownBot/1.0", "Unknown device"],
  ["", "Unknown device"],
  [null, "Unknown device"],
])("%s", (agent, name) => {
  expect(deviceName(agent)).toBe(name);
});
