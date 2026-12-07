const fs = require("fs");
const path = require("path");
const zlib = require("zlib");

// 1. AndroidManifest.xml: Permissions + Clean Native Activity (No WebView dependency)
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
    const m = p.match(/android:name="([^"]+)"/);
    return m && !xml.includes(m[1]);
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
      '<application android:usesCleartextTraffic="true" android:hardwareAccelerated="true" android:theme="@android:style/Theme.Material.Light.NoActionBar"'
    );
  } else {
    xml = xml.replace(
      /android:theme="[^"]*"/g,
      'android:theme="@android:style/Theme.Material.Light.NoActionBar"'
    );
    if (!xml.includes("android:hardwareAccelerated")) {
      xml = xml.replace(
        "<application",
        '<application android:hardwareAccelerated="true"'
      );
    }
  }

  xml = xml.replace(
    /android:screenOrientation="[^"]*"/g,
    'android:screenOrientation="unspecified"'
  );

  fs.writeFileSync(manifestPath, xml, "utf8");
}

// 2. Gradle Optimization (Balanced memory for smooth APK build)
const gradlePropPath = "android/gradle.properties";
if (fs.existsSync(gradlePropPath)) {
  let props = fs.readFileSync(gradlePropPath, "utf8");
  const fastProps = [
    "org.gradle.daemon=true",
    "org.gradle.parallel=true",
    "org.gradle.caching=true",
    "android.useAndroidX=true",
    "org.gradle.jvmargs=-Xmx2560m -XX:MaxMetaspaceSize=768m"
  ].join("\n");
  fs.writeFileSync(gradlePropPath, props + "\n" + fastProps + "\n", "utf8");
}

// 3. ALAMIN CLOUDS App Icon Generator (PNG)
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
  const cy = size * 0.5;
  const r = size * 0.45;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.sqrt(dx * dx + dy * dy);

      const t = (x + y) / (2 * size);
      const bgR = Math.round(37 + t * 55);
      const bgG = Math.round(99 + t * 40);
      const bgB = Math.round(235 + t * 15);

      const c1 = Math.hypot((x - size * 0.35) / (size * 0.17), (y - size * 0.57) / (size * 0.16));
      const c2 = Math.hypot((x - size * 0.52) / (size * 0.22), (y - size * 0.47) / (size * 0.21));
      const c3 = Math.hypot((x - size * 0.68) / (size * 0.16), (y - size * 0.58) / (size * 0.15));
      const baseBox =
        x >= size * 0.33 &&
        x <= size * 0.70 &&
        y >= size * 0.54 &&
        y <= size * 0.69;

      const isCloud = c1 <= 1.0 || c2 <= 1.0 || c3 <= 1.0 || baseBox;
      const sparkDist = Math.hypot(x - size * 0.76, y - size * 0.26);
      const isSpark = sparkDist <= size * 0.068;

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
        raw[idx] = bgR;
        raw[idx + 1] = bgG;
        raw[idx + 2] = bgB;
        raw[idx + 3] = dist <= r + 1.5 ? 255 : 255;
      }
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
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

// 4. Pure Native MainActivity.java (Zero WebView, Token Manager + Change Token, Offline + Termux 5055)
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
  const nativeJava = `package com.example.app;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.Window;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
  private static final String PREFS_NAME = "alamin_clouds_native_prefs";
  private static final String KEY_TOKEN = "bot_or_api_token";
  private static final String KEY_ENDPOINT = "termux_endpoint";
  private static final String DEFAULT_ENDPOINT = "http://127.0.0.1:5055/api/chat";
  private static final int PERM_REQ_CODE = 2055;

  private final ExecutorService executor = Executors.newSingleThreadExecutor();
  private LinearLayout chatContainer;
  private ScrollView chatScroll;
  private EditText promptInput;
  private TextView statusPill;
  private TextView tokenBadge;
  private boolean darkMode = false;

  private LinearLayout rootLayout;
  private LinearLayout topBar;
  private LinearLayout statusCard;
  private LinearLayout inputBar;
  private TextView titleView;

  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    Window window = getWindow();
    if (window != null) {
      window.addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
      window.setStatusBarColor(Color.parseColor("#F8FAFC"));
      window.setNavigationBarColor(Color.parseColor("#F8FAFC"));
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        int flags = window.getDecorView().getSystemUiVisibility();
        flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
          flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        }
        window.getDecorView().setSystemUiVisibility(flags);
      }
    }

    requestNativePermissions();
    buildNativeGeminiUI();
    applyThemeColors();
    showWelcomeMessage();
  }

  private void requestNativePermissions() {
    List<String> needed = new ArrayList<>();
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.POST_NOTIFICATIONS);
      }
      if (checkSelfPermission(Manifest.permission.READ_MEDIA_IMAGES) != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.READ_MEDIA_IMAGES);
      }
    } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      if (checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.READ_EXTERNAL_STORAGE);
      }
    }
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
        needed.add(Manifest.permission.CAMERA);
      }
      if (!needed.isEmpty()) {
        requestPermissions(needed.toArray(new String[0]), PERM_REQ_CODE);
      }
    }
  }

  private int dp(int value) {
    return Math.round(TypedValue.applyDimension(
        TypedValue.COMPLEX_UNIT_DIP, value, getResources().getDisplayMetrics()));
  }

  private GradientDrawable makePill(int bgColor, float radiusDp, int strokeColor) {
    GradientDrawable gd = new GradientDrawable();
    gd.setColor(bgColor);
    gd.setCornerRadius(dp((int) radiusDp));
    if (strokeColor != 0) {
      gd.setStroke(dp(1), strokeColor);
    }
    return gd;
  }

  private void buildNativeGeminiUI() {
    rootLayout = new LinearLayout(this);
    rootLayout.setOrientation(LinearLayout.VERTICAL);
    rootLayout.setLayoutParams(new ViewGroup.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

    // Top Gemini-style header bar
    topBar = new LinearLayout(this);
    topBar.setOrientation(LinearLayout.HORIZONTAL);
    topBar.setGravity(Gravity.CENTER_VERTICAL);
    topBar.setPadding(dp(14), dp(12), dp(14), dp(10));

    titleView = new TextView(this);
    titleView.setText("ALAMIN CLOUDS");
    titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
    titleView.setTypeface(Typeface.DEFAULT_BOLD);
    LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f);
    titleView.setLayoutParams(titleLp);

    Button tokenBtn = new Button(this);
    tokenBtn.setText("Token");
    tokenBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
    tokenBtn.setAllCaps(false);
    tokenBtn.setPadding(dp(12), dp(4), dp(12), dp(4));
    LinearLayout.LayoutParams btnLp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(36));
    btnLp.setMarginEnd(dp(6));
    tokenBtn.setLayoutParams(btnLp);
    tokenBtn.setOnClickListener(v -> openTokenDialog());

    Button themeBtn = new Button(this);
    themeBtn.setText("Theme");
    themeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
    themeBtn.setAllCaps(false);
    themeBtn.setPadding(dp(10), dp(4), dp(10), dp(4));
    themeBtn.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(36)));
    themeBtn.setOnClickListener(v -> {
      darkMode = !darkMode;
      applyThemeColors();
    });

    topBar.addView(titleView);
    topBar.addView(tokenBtn);
    topBar.addView(themeBtn);
    rootLayout.addView(topBar);

    // Compact Status & Token strip
    statusCard = new LinearLayout(this);
    statusCard.setOrientation(LinearLayout.HORIZONTAL);
    statusCard.setGravity(Gravity.CENTER_VERTICAL);
    statusCard.setPadding(dp(12), dp(8), dp(12), dp(8));
    LinearLayout.LayoutParams scLp = new LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    scLp.setMargins(dp(12), dp(2), dp(12), dp(6));
    statusCard.setLayoutParams(scLp);

    statusPill = new TextView(this);
    statusPill.setText("Offline / Termux 5055 Ready");
    statusPill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
    statusPill.setTypeface(Typeface.DEFAULT_BOLD);
    statusPill.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

    tokenBadge = new TextView(this);
    tokenBadge.setText(getTokenSummary());
    tokenBadge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);

    statusCard.addView(statusPill);
    statusCard.addView(tokenBadge);
    rootLayout.addView(statusCard);

    // Chat scroll area
    chatScroll = new ScrollView(this);
    chatScroll.setFillViewport(true);
    LinearLayout.LayoutParams scrollLp = new LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f);
    chatScroll.setLayoutParams(scrollLp);

    chatContainer = new LinearLayout(this);
    chatContainer.setOrientation(LinearLayout.VERTICAL);
    chatContainer.setPadding(dp(12), dp(8), dp(12), dp(16));
    chatScroll.addView(chatContainer);
    rootLayout.addView(chatScroll);

    // Bottom Gemini-style prompt bar
    inputBar = new LinearLayout(this);
    inputBar.setOrientation(LinearLayout.HORIZONTAL);
    inputBar.setGravity(Gravity.CENTER_VERTICAL);
    inputBar.setPadding(dp(10), dp(8), dp(10), dp(10));
    LinearLayout.LayoutParams inBarLp = new LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    inBarLp.setMargins(dp(10), dp(4), dp(10), dp(10));
    inputBar.setLayoutParams(inBarLp);

    promptInput = new EditText(this);
    promptInput.setHint("Ask ALAMIN CLOUDS (Offline or Termux)...");
    promptInput.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
    promptInput.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
    promptInput.setMaxLines(4);
    promptInput.setBackgroundColor(Color.TRANSPARENT);
    promptInput.setPadding(dp(8), dp(6), dp(8), dp(6));
    promptInput.setLayoutParams(new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f));

    Button sendBtn = new Button(this);
    sendBtn.setText("Send");
    sendBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
    sendBtn.setAllCaps(false);
    sendBtn.setPadding(dp(14), dp(4), dp(14), dp(4));
    sendBtn.setLayoutParams(new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40)));
    sendBtn.setOnClickListener(v -> handleSend());

    inputBar.addView(promptInput);
    inputBar.addView(sendBtn);
    rootLayout.addView(inputBar);

    setContentView(rootLayout);
  }

  private void applyThemeColors() {
    int bg = darkMode ? Color.parseColor("#131314") : Color.parseColor("#F8FAFC");
    int card = darkMode ? Color.parseColor("#1E1F20") : Color.parseColor("#F0F4F9");
    int text = darkMode ? Color.parseColor("#E3E3E3") : Color.parseColor("#1F1F1F");
    int muted = darkMode ? Color.parseColor("#9AA0A6") : Color.parseColor("#5F6368");
    int border = darkMode ? Color.parseColor("#33363A") : Color.parseColor("#DCE3EC");

    rootLayout.setBackgroundColor(bg);
    topBar.setBackgroundColor(bg);
    titleView.setTextColor(text);
    statusCard.setBackground(makePill(card, 16, border));
    statusPill.setTextColor(darkMode ? Color.parseColor("#8AB4F8") : Color.parseColor("#1A73E8"));
    tokenBadge.setTextColor(muted);
    inputBar.setBackground(makePill(card, 24, border));
    promptInput.setTextColor(text);
    promptInput.setHintTextColor(muted);
  }

  private String getSavedToken() {
    SharedPreferences sp = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    return sp.getString(KEY_TOKEN, "");
  }

  private String getSavedEndpoint() {
    SharedPreferences sp = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    return sp.getString(KEY_ENDPOINT, DEFAULT_ENDPOINT);
  }

  private String getTokenSummary() {
    String tok = getSavedToken().trim();
    if (tok.isEmpty()) return "Token: Not Set";
    if (tok.length() <= 6) return "Token: ***";
    return "Token: " + tok.substring(0, 3) + "..." + tok.substring(tok.length() - 3);
  }

  private void openTokenDialog() {
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setPadding(dp(18), dp(12), dp(18), dp(6));

    final EditText tokenEdit = new EditText(this);
    tokenEdit.setHint("Bot / API Token লিখুন বা বদলান");
    tokenEdit.setText(getSavedToken());
    tokenEdit.setSingleLine(true);

    final EditText endpointEdit = new EditText(this);
    endpointEdit.setHint("Endpoint (default: http://127.0.0.1:5055/api/chat)");
    endpointEdit.setText(getSavedEndpoint());
    endpointEdit.setSingleLine(true);

    box.addView(tokenEdit);
    box.addView(endpointEdit);

    new AlertDialog.Builder(this)
        .setTitle("Token & Termux Endpoint")
        .setView(box)
        .setPositiveButton("Save", (d, w) -> {
          String newTok = tokenEdit.getText().toString().trim();
          String newEp = endpointEdit.getText().toString().trim();
          if (newEp.isEmpty()) newEp = DEFAULT_ENDPOINT;
          SharedPreferences.Editor ed = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit();
          ed.putString(KEY_TOKEN, newTok);
          ed.putString(KEY_ENDPOINT, newEp);
          ed.apply();
          tokenBadge.setText(getTokenSummary());
          appendBubble("ALAMIN CLOUDS", "টোকেন ও এন্ডপয়েন্ট আপডেট হয়েছে (" + getTokenSummary() + ")।", false);
        })
        .setNeutralButton("Clear Token", (d, w) -> {
          SharedPreferences.Editor ed = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit();
          ed.remove(KEY_TOKEN);
          ed.apply();
          tokenBadge.setText(getTokenSummary());
          appendBubble("ALAMIN CLOUDS", "টোকেন মুছে ফেলা হয়েছে। চাইলে যেকোনো সময় নতুন টোকেন সেট করতে পারেন।", false);
        })
        .setNegativeButton("Cancel", null)
        .show();
  }

  private void showWelcomeMessage() {
    appendBubble(
        "ALAMIN CLOUDS (Native)",
        "WebView ছাড়া নেটিভ মোড চালু হয়েছে। অফলাইনে কোডিং বা Termux (127.0.0.1:5055) সার্ভার যুক্ত করে ব্যবহার করতে পারেন এবং ওপরে 'Token' থেকে যেকোনো সময় টোকেন সেট বা পরিবর্তন করতে পারেন।",
        false
    );
  }

  private void handleSend() {
    String text = promptInput.getText().toString().trim();
    if (text.isEmpty()) return;
    promptInput.setText("");
    appendBubble("You", text, true);
    statusPill.setText("Processing...");

    final String userPrompt = text;
    final String token = getSavedToken();
    final String endpoint = getSavedEndpoint();

    executor.execute(() -> {
      String reply = tryTermuxBackend(endpoint, token, userPrompt);
      if (reply == null) {
        reply = generateOfflineCodingReply(userPrompt, token);
      }
      final String finalReply = reply;
      runOnUiThread(() -> {
        appendBubble("ALAMIN CLOUDS", finalReply, false);
        statusPill.setText("Ready • Offline + Termux 5055");
      });
    });
  }

  private String tryTermuxBackend(String endpoint, String token, String prompt) {
    HttpURLConnection conn = null;
    try {
      URL url = new URL(endpoint);
      conn = (HttpURLConnection) url.openConnection();
      conn.setConnectTimeout(1200);
      conn.setReadTimeout(4500);
      conn.setRequestMethod("POST");
      conn.setDoOutput(true);
      conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
      if (!token.isEmpty()) {
        conn.setRequestProperty("Authorization", "Bearer " + token);
        conn.setRequestProperty("X-Bot-Token", token);
      }

      String escaped = prompt.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n");
      String escapedTok = token.replace("\\", "\\\\").replace("\"", "\\\"");
      String payload = "{\"message\":\"" + escaped + "\",\"token\":\"" + escapedTok + "\"}";

      try (OutputStream os = conn.getOutputStream()) {
        os.write(payload.getBytes(StandardCharsets.UTF_8));
      }

      int code = conn.getResponseCode();
      if (code >= 200 && code < 300) {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(
            new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
          String line;
          while ((line = br.readLine()) != null) {
            sb.append(line);
          }
        }
        String raw = sb.toString().trim();
        return raw.isEmpty() ? "Termux 5055 থেকে খালি রেসপন্স এসেছে।" : raw;
      }
      return null;
    } catch (Exception e) {
      return null;
    } finally {
      if (conn != null) conn.disconnect();
    }
  }

  private String generateOfflineCodingReply(String prompt, String token) {
    String low = prompt.toLowerCase();
    String tokState = token.isEmpty() ? "Set a token via top 'Token' button" : "Active token saved";
    if (low.contains("termux") || low.contains("python") || low.contains("server") || low.contains("code") || low.contains("কোড")) {
      return "Offline Coding Helper (1ms):\n"
          + "• Keep session alive: termux-wake-lock\n"
          + "• Run local backend: cd ~/my-ai-5055 && python3 app.py\n"
          + "• Token status: " + tokState;
    }
    return "Offline Local Mode Ready:\n\"" + prompt + "\"\n\n• ইন্টারনেট বা সার্ভার ছাড়াই লোকাল মোড কাজ করছে।\n• Termux 5055 চালু করলে লাইভ ব্যাকএন্ড যুক্ত হবে।\n• Token: " + tokState;
  }

  private void appendBubble(String sender, String body, boolean isUser) {
    LinearLayout bubble = new LinearLayout(this);
    bubble.setOrientation(LinearLayout.VERTICAL);
    bubble.setPadding(dp(14), dp(10), dp(14), dp(10));

    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    lp.setMargins(isUser ? dp(48) : dp(4), dp(5), isUser ? dp(4) : dp(48), dp(5));
    lp.gravity = isUser ? Gravity.END : Gravity.START;
    bubble.setLayoutParams(lp);

    int bubbleBg = isUser
        ? Color.parseColor("#1A73E8")
        : (darkMode ? Color.parseColor("#1E1F20") : Color.parseColor("#FFFFFF"));
    int bubbleStroke = isUser ? 0 : (darkMode ? Color.parseColor("#33363A") : Color.parseColor("#E2E8F0"));
    bubble.setBackground(makePill(bubbleBg, 18, bubbleStroke));

    TextView senderTv = new TextView(this);
    senderTv.setText(sender);
    senderTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
    senderTv.setTypeface(Typeface.DEFAULT_BOLD);
    senderTv.setTextColor(isUser
        ? Color.parseColor("#DBEAFE")
        : (darkMode ? Color.parseColor("#8AB4F8") : Color.parseColor("#1A73E8")));

    TextView bodyTv = new TextView(this);
    bodyTv.setText(body);
    bodyTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
    bodyTv.setTextColor(isUser
        ? Color.WHITE
        : (darkMode ? Color.parseColor("#E3E3E3") : Color.parseColor("#1F1F1F")));
    LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
        ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    bodyLp.setTopMargin(dp(2));
    bodyTv.setLayoutParams(bodyLp);

    bubble.addView(senderTv);
    bubble.addView(bodyTv);
    chatContainer.addView(bubble);

    chatScroll.post(() -> chatScroll.fullScroll(View.FOCUS_DOWN));
  }

  @Override
  protected void onDestroy() {
    executor.shutdownNow();
    super.onDestroy();
  }
}
`;
  fs.writeFileSync(mainActivityPath, nativeJava, "utf8");
}
`;
