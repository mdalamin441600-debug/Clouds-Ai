const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

// 1. AndroidManifest.xml পারমিশন ও Cleartext/Hardware Optimization
const manifestPath = "android/app/src/main/AndroidManifest.xml";
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, "utf8");

  const perms = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
    '<uses-permission android:name="android.permission.CAMERA" />',
    '<uses-permission android:name="android.permission.READ_MEDIA_IMAGES" />',
    '<uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
    '<uses-permission android:name="android.permission.WAKE_LOCK" />'
  ];

  const missingPerms = perms.filter((p) => {
    const nameMatch = p.match(/android:name="([^"]+)"/);
    return nameMatch && !xml.includes(nameMatch[1]);
  });

  if (missingPerms.length > 0) {
    xml = xml.replace(
      "<application",
      `${missingPerms.join("\n    ")}\n    <application`
    );
  }

  if (!xml.includes("android:usesCleartextTraffic")) {
    xml = xml.replace(
      "<application",
      '<application android:usesCleartextTraffic="true" android:hardwareAccelerated="true"'
    );
  } else if (!xml.includes("android:hardwareAccelerated")) {
    xml = xml.replace(
      "<application",
      '<application android:hardwareAccelerated="true"'
    );
  }

  xml = xml.replace(
    /android:screenOrientation="[^"]*"/g,
    'android:screenOrientation="unspecified"'
  );
  fs.writeFileSync(manifestPath, xml, "utf8");
}

// 2. Gradle Performance Optimization
const gradlePropPath = "android/gradle.properties";
if (fs.existsSync(gradlePropPath)) {
  let props = fs.readFileSync(gradlePropPath, "utf8");
  const fastProps = [
    "org.gradle.daemon=true",
    "org.gradle.parallel=true",
    "org.gradle.caching=true",
    "android.useAndroidX=true",
    "org.gradle.jvmargs=-Xmx3g -XX:MaxMetaspaceSize=1g -XX:+HeapDumpOnOutOfMemoryError"
  ].join("\n");
  fs.writeFileSync(gradlePropPath, props + "\n" + fastProps + "\n", "utf8");
}

// 3. ALAMIN CLOUDS App Icon Generator (PNG without external deps)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function createCloudsLogoPng(size) {
  const raw = Buffer.alloc(size * (1 + size * 4));
  const cx = size * 0.5;
  const cy = size * 0.52;
  const r = size * 0.44;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0; // filter type 0
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Gradient background (Deep Indigo -> Electric Blue -> Cyan)
      const t = (x + y) / (2 * size);
      let bgR = Math.round(28 + t * 18);
      let bgG = Math.round(78 + t * 112);
      let bgB = Math.round(216 + t * 32);

      // Cloud silhouette (3 overlapping circles + flat base)
      const c1 = Math.hypot((x - size * 0.36) / (size * 0.17), (y - size * 0.56) / (size * 0.16));
      const c2 = Math.hypot((x - size * 0.52) / (size * 0.22), (y - size * 0.47) / (size * 0.21));
      const c3 = Math.hypot((x - size * 0.67) / (size * 0.16), (y - size * 0.57) / (size * 0.15));
      const baseBox =
        x >= size * 0.34 &&
        x <= size * 0.69 &&
        y >= size * 0.54 &&
        y <= size * 0.68;

      const isCloud = c1 <= 1.0 || c2 <= 1.0 || c3 <= 1.0 || baseBox;

      // Golden spark accent on top-right
      const sparkDist = Math.hypot(x - size * 0.75, y - size * 0.27);
      const isSpark = sparkDist <= size * 0.065;

      if (isSpark) {
        raw[idx] = 250;
        raw[idx + 1] = 204;
        raw[idx + 2] = 21;
        raw[idx + 3] = 255;
      } else if (isCloud) {
        raw[idx] = 255;
        raw[idx + 1] = 255;
        raw[idx + 2] = 255;
        raw[idx + 3] = 255;
      } else {
        // Soft rounded edge alpha
        const edge = Math.max(0, Math.min(1, (r - dist) / 2));
        raw[idx] = bgR;
        raw[idx + 1] = bgG;
        raw[idx + 2] = bgB;
        raw[idx + 3] = dist <= r ? Math.round(255 * Math.max(0.85, edge)) : 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw, { level: 9 });
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

  return Buffer.concat([
    signature,
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", idat),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

const mipmapSizes = {
  "mipmap-mdpi": 48,
  "mipmap-hdpi": 72,
  "mipmap-xhdpi": 96,
  "mipmap-xxhdpi": 144,
  "mipmap-xxxhdpi": 192
};

for (const [folder, px] of Object.entries(mipmapSizes)) {
  const dir = path.join("android/app/src/main/res", folder);
  if (fs.existsSync(dir)) {
    const pngBuf = createCloudsLogoPng(px);
    fs.writeFileSync(path.join(dir, "ic_launcher.png"), pngBuf);
    fs.writeFileSync(path.join(dir, "ic_launcher_round.png"), pngBuf);
  }
}

// 4. MainActivity.java Runtime Permissions + Status/Nav Bar + WebView Speed & Offline Bridge
function findMainActivity(dir) {
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const found = findMainActivity(full);
      if (found) return found;
    } else if (entry.name === "MainActivity.java") {
      return full;
    }
  }
  return null;
}

const mainActivityPath = findMainActivity("android/app/src/main/java");
if (mainActivityPath && fs.existsSync(mainActivityPath)) {
  const javaCode = `package com.example.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebSettings;
import android.webkit.WebView;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
  private static final int PERM_REQ_CODE = 1055;

  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    Window window = getWindow();
    if (window != null) {
      window.addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
      window.setStatusBarColor(Color.parseColor("#FFFFFF"));
      window.setNavigationBarColor(Color.parseColor("#FFFFFF"));
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        window.setNavigationBarContrastEnforced(false);
      }
      View decorView = window.getDecorView();
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        int flags = decorView.getSystemUiVisibility();
        flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        decorView.setSystemUiVisibility(flags);
      }
    }

    requestAppPermissionsIfNeeded();

    if (this.bridge != null && this.bridge.getWebView() != null) {
      WebView webView = this.bridge.getWebView();
      webView.setBackgroundColor(Color.parseColor("#F8FAFC"));
      webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
      webView.setScrollBarStyle(View.SCROLLBARS_INSIDE_OVERLAY);
      webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);

      WebSettings settings = webView.getSettings();
      settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
      settings.setDomStorageEnabled(true);
      settings.setDatabaseEnabled(true);
      settings.setJavaScriptEnabled(true);
      settings.setCacheMode(WebSettings.LOAD_DEFAULT);
      settings.setBuiltInZoomControls(false);
      settings.setDisplayZoomControls(false);
      settings.setSupportZoom(false);
      settings.setMediaPlaybackRequiresUserGesture(false);
    }
  }

  private void requestAppPermissionsIfNeeded() {
    List<String> needed = new ArrayList<>();
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
          != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.POST_NOTIFICATIONS);
      }
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_MEDIA_IMAGES)
          != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.READ_MEDIA_IMAGES);
      }
    } else {
      if (ContextCompat.checkSelfPermission(this, Manifest.permission.READ_EXTERNAL_STORAGE)
          != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.READ_EXTERNAL_STORAGE);
      }
    }
    if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
        != PackageManager.PERMISSION_GRANTED) {
      needed.add(Manifest.permission.CAMERA);
    }
    if (!needed.isEmpty()) {
      ActivityCompat.requestPermissions(this, needed.toArray(new String[0]), PERM_REQ_CODE);
    }
  }
}
`;
  fs.writeFileSync(mainActivityPath, javaCode, "utf8");
}

// 5. Gemini-Style UI + Ultra-Fast Offline Fallback & Local Cache in www/index.html
const wwwIndexPath = "www/index.html";
if (fs.existsSync(wwwIndexPath)) {
  let html = fs.readFileSync(wwwIndexPath, "utf8");
  const geminiAddon = `
<style id="alamin-clouds-gemini-ui">
  :root {
    --clouds-bg: #f8fafc;
    --clouds-surface: #ffffff;
    --clouds-pill: #f0f4f9;
    --clouds-text: #1f1f1f;
    --clouds-muted: #5f6368;
    --clouds-accent: #1a73e8;
    --clouds-grad: linear-gradient(135deg, #4285f4, #9b72cb, #d96570);
  }
  body.clouds-dark-mode {
    --clouds-bg: #131314;
    --clouds-surface: #1e1f20;
    --clouds-pill: #282a2c;
    --clouds-text: #e3e3e3;
    --clouds-muted: #9aa0a6;
    --clouds-accent: #8ab4f8;
  }
  body {
    background: var(--clouds-bg) !important;
    color: var(--clouds-text) !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif !important;
    -webkit-tap-highlight-color: transparent;
  }
  #cloudsOfflineBanner {
    position: fixed;
    top: 8px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 99999;
    display: none;
    align-items: center;
    gap: 8px;
    padding: 6px 14px;
    border-radius: 999px;
    font-size: 12px;
    font-weight: 600;
    background: var(--clouds-surface);
    color: var(--clouds-text);
    border: 1px solid rgba(128,128,128,0.22);
    box-shadow: 0 4px 16px rgba(0,0,0,0.08);
  }
  .clouds-spark-dot {
    width: 9px;
    height: 9px;
    border-radius: 50%;
    background: var(--clouds-grad);
    display: inline-block;
  }
</style>
<div id="cloudsOfflineBanner">
  <span class="clouds-spark-dot"></span>
  <span id="cloudsOfflineText">Offline Local Mode • Instant Cache Ready</span>
</div>
<script id="alamin-clouds-offline-engine">
(function() {
  const CACHE_KEY = "ALAMIN_CLOUDS_OFFLINE_CACHE_V1";
  let memCache = {};
  try { memCache = JSON.parse(localStorage.getItem(CACHE_KEY) || "{}"); } catch (_) {}

  const banner = document.getElementById("cloudsOfflineBanner");
  const bannerText = document.getElementById("cloudsOfflineText");

  function updateStatus(isOffline) {
    if (!banner || !bannerText) return;
    if (isOffline) {
      banner.style.display = "flex";
      bannerText.textContent = "Offline Mode • Termux 5055 / Local Ready";
    } else {
      banner.style.display = "none";
    }
  }

  function saveCache(prompt, reply) {
    if (!prompt || !reply) return;
    memCache[prompt.trim().toLowerCase()] = { reply, ts: Date.now() };
    try { localStorage.setItem(CACHE_KEY, JSON.stringify(memCache)); } catch (_) {}
  }

  function offlineSmartReply(promptText) {
    const q = (promptText || "").trim();
    const low = q.toLowerCase();
    if (memCache[low]) {
      return memCache[low].reply + "\n\n⚡ (Cached Offline Reply)";
    }
    if (!q) {
      return "ALAMIN CLOUDS অফলাইন মোডে প্রস্তুত আছে। কোডিং, কমান্ড বা নোট লিখুন—ইন্টারনেট বা সার্ভার ছাড়াই তাৎক্ষণিক রেসপন্স পাবেন।";
    }
    if (low.includes("termux") || low.includes("python") || low.includes("code") || low.includes("কোড")) {
      return [
        "ALAMIN CLOUDS • Offline Coding Assist",
        "• Termux-এ ব্যাকগ্রাউন্ড সচল রাখতে: termux-wake-lock",
        "• লোকাল সার্ভার চালাতে: cd ~/my-ai-5055 && python3 app.py",
        "• পোর্ট যাচাই করতে: ss -tulpn | grep 5055"
      ].join("\n");
    }
    return "ALAMIN CLOUDS (Offline Ready): \"" + q + "\" — অফলাইন ক্যাশ ও লোকাল হেল্পার সক্রিয় আছে। সার্ভার 127.0.0.1:5055 চালু হলে লাইভ মডেল রেসপন্স যুক্ত হবে।";
  }

  // Intercept fetch calls when 127.0.0.1:5055 or network is offline
  const origFetch = window.fetch;
  if (typeof origFetch === "function") {
    window.fetch = async function(input, init) {
      try {
        const res = await origFetch(input, init);
        updateStatus(false);
        return res;
      } catch (err) {
        updateStatus(true);
        let promptVal = "";
        try {
          if (init && init.body) {
            const parsed = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
            promptVal = parsed.message || parsed.prompt || parsed.q || "";
          }
        } catch (_) {}
        const fallbackPayload = JSON.stringify({
          reply: offlineSmartReply(promptVal),
          response: offlineSmartReply(promptVal),
          model: "alamin-clouds-offline-1ms",
          latency_ms: 1.2,
          offline: true
        });
        return new Response(fallbackPayload, {
          status: 200,
          headers: { "Content-Type": "application/json" }
        });
      }
    };
  }

  window.addEventListener("online", () => updateStatus(false));
  window.addEventListener("offline", () => updateStatus(true));
  updateStatus(!navigator.onLine);
  window.AlaminCloudsOffline = { saveCache, offlineSmartReply };
})();
</script>
`;

  if (!html.includes("alamin-clouds-gemini-ui")) {
    if (html.includes("</body>")) {
      html = html.replace("</body>", `${geminiAddon}\n</body>`);
    } else {
      html += `\n${geminiAddon}`;
    }
    fs.writeFileSync(wwwIndexPath, html, "utf8");
  }
}
`;
