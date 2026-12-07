name: Build Clouds Ai APK

on:
  workflow_dispatch:
  push:
    branches: [ main, master ]

jobs:
  build:
    runs-on: ubuntu-latest
    env:
      ANDROID_HOME: /usr/local/lib/android/sdk
      ANDROID_SDK_ROOT: /usr/local/lib/android/sdk
    steps:
      - name: Checkout code
        uses: actions/checkout@v4

      - name: Setup Node.js
        uses: actions/setup-node@v4
        with:
          node-version: '22'

      - name: Setup Java
        uses: actions/setup-java@v5
        with:
          distribution: 'temurin'
          java-version: '21'

      - name: Initialize & Optimize Native Android project
        run: |
          mkdir -p .github/scripts
          cat << 'EOF' > .github/scripts/patch_android.js
          const fs = require("fs");
          const path = require("path");
          const zlib = require("zlib");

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
            const missing = perms.filter((p) => {
              const m = p.match(/android:name="([^"]+)"/);
              return m && !xml.includes(m[1]);
            });
            if (missing.length > 0) {
              xml = xml.replace("<application", `${missing.join("\n    ")}\n    <application`);
            }
            xml = xml.replace(/android:theme="[^"]*"/g, "");
            if (!xml.includes("android:usesCleartextTraffic")) {
              xml = xml.replace("<application", '<application android:usesCleartextTraffic="true" android:hardwareAccelerated="true" android:theme="@android:style/Theme.Material.Light.NoActionBar"');
            }
            xml = xml.replace(/android:screenOrientation="[^"]*"/g, 'android:screenOrientation="unspecified"');
            fs.writeFileSync(manifestPath, xml, "utf8");
          }

          const gradlePropPath = "android/gradle.properties";
          if (fs.existsSync(gradlePropPath)) {
            let props = fs.readFileSync(gradlePropPath, "utf8");
            props += "\norg.gradle.daemon=true\norg.gradle.parallel=true\norg.gradle.caching=true\nandroid.useAndroidX=true\norg.gradle.jvmargs=-Xmx2560m -XX:MaxMetaspaceSize=768m\n";
            fs.writeFileSync(gradlePropPath, props, "utf8");
          }

          function crc32(buf) {
            let c = 0xffffffff;
            for (let i = 0; i < buf.length; i++) {
              c ^= buf[i];
              for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
            }
            return (c ^ 0xffffffff) >>> 0;
          }
          function pngChunk(type, data) {
            const len = Buffer.alloc(4);
            len.writeUInt32BE(data.length, 0);
            const t = Buffer.from(type, "ascii");
            const crc = Buffer.alloc(4);
            crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
            return Buffer.concat([len, t, data, crc]);
          }
          function makeLogo(size) {
            const raw = Buffer.alloc(size * (1 + size * 4));
            for (let y = 0; y < size; y++) {
              const rs = y * (1 + size * 4);
              raw[rs] = 0;
              for (let x = 0; x < size; x++) {
                const i = rs + 1 + x * 4;
                const c1 = Math.hypot((x - size * 0.35) / (size * 0.17), (y - size * 0.57) / (size * 0.16));
                const c2 = Math.hypot((x - size * 0.52) / (size * 0.22), (y - size * 0.47) / (size * 0.21));
                const c3 = Math.hypot((x - size * 0.68) / (size * 0.16), (y - size * 0.58) / (size * 0.15));
                const base = x >= size * 0.33 && x <= size * 0.70 && y >= size * 0.54 && y <= size * 0.69;
                const spark = Math.hypot(x - size * 0.76, y - size * 0.26) <= size * 0.068;
                if (spark) { raw[i] = 250; raw[i + 1] = 204; raw[i + 2] = 21; raw[i + 3] = 255; }
                else if (c1 <= 1 || c2 <= 1 || c3 <= 1 || base) { raw[i] = 255; raw[i + 1] = 255; raw[i + 2] = 255; raw[i + 3] = 255; }
                else { raw[i] = 37; raw[i + 1] = 99; raw[i + 2] = 235; raw[i + 3] = 255; }
              }
            }
            const ihdr = Buffer.alloc(13);
            ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
            const idat = zlib.deflateSync(raw, { level: 9 });
            return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]), pngChunk("IHDR", ihdr), pngChunk("IDAT", idat), pngChunk("IEND", Buffer.alloc(0))]);
          }
          const sizes = { "mipmap-mdpi": 48, "mipmap-hdpi": 72, "mipmap-xhdpi": 96, "mipmap-xxhdpi": 144, "mipmap-xxxhdpi": 192 };
          for (const [f, px] of Object.entries(sizes)) {
            const d = path.join("android/app/src/main/res", f);
            if (fs.existsSync(d)) {
              const b = makeLogo(px);
              fs.writeFileSync(path.join(d, "ic_launcher.png"), b);
              fs.writeFileSync(path.join(d, "ic_launcher_round.png"), b);
            }
          }

          function findMain(dir) {
            if (!fs.existsSync(dir)) return null;
            for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
              const p = path.join(dir, e.name);
              if (e.isDirectory()) { const r = findMain(p); if (r) return r; }
              else if (e.name === "MainActivity.java") return p;
            }
            return null;
          }
          const mainPath = findMain("android/app/src/main/java");
          if (mainPath && fs.existsSync(mainPath)) {
            const javaSrc = `package com.example.app;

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
            private static final String PREFS = "alamin_clouds_prefs";
            private static final String K_TOK = "api_token";
            private static final String K_EP = "api_endpoint";
            private static final String DEF_EP = "http://127.0.0.1:5055/api/chat";
            private final ExecutorService pool = Executors.newSingleThreadExecutor();
            private LinearLayout chatList, root, topBar, statusCard, inputBar;
            private ScrollView scroll;
            private EditText input;
            private TextView statusTv, tokenTv, titleTv;
            private boolean dark = false;

            @Override
            protected void onCreate(Bundle savedInstanceState) {
              super.onCreate(savedInstanceState);
              Window w = getWindow();
              if (w != null) {
                w.addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
                w.setStatusBarColor(Color.parseColor("#F8FAFC"));
                w.setNavigationBarColor(Color.parseColor("#F8FAFC"));
              }
              askPerms();
              buildUI();
              applyTheme();
              addMsg("ALAMIN CLOUDS", "Native মোড চালু হয়েছে! অফলাইনে কোডিং, Termux (127.0.0.1:5055) কানেকশন এবং Token সেট/চেঞ্জ সব প্রস্তুত।", false);
            }

            private void askPerms() {
              if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return;
              List<String> list = new ArrayList<>();
              if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                if (checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) list.add(Manifest.permission.POST_NOTIFICATIONS);
                if (checkSelfPermission(Manifest.permission.READ_MEDIA_IMAGES) != PackageManager.PERMISSION_GRANTED) list.add(Manifest.permission.READ_MEDIA_IMAGES);
              } else {
                if (checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) list.add(Manifest.permission.READ_EXTERNAL_STORAGE);
              }
              if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) list.add(Manifest.permission.CAMERA);
              if (!list.isEmpty()) requestPermissions(list.toArray(new String[0]), 2055);
            }

            private int dp(int v) {
              return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
            }

            private GradientDrawable pill(int bg, int rDp, int stroke) {
              GradientDrawable g = new GradientDrawable();
              g.setColor(bg);
              g.setCornerRadius(dp(rDp));
              if (stroke != 0) g.setStroke(dp(1), stroke);
              return g;
            }

            private void buildUI() {
              root = new LinearLayout(this);
              root.setOrientation(LinearLayout.VERTICAL);
              root.setLayoutParams(new ViewGroup.LayoutParams(-1, -1));

              topBar = new LinearLayout(this);
              topBar.setOrientation(LinearLayout.HORIZONTAL);
              topBar.setGravity(Gravity.CENTER_VERTICAL);
              topBar.setPadding(dp(14), dp(12), dp(14), dp(10));

              titleTv = new TextView(this);
              titleTv.setText("ALAMIN CLOUDS");
              titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
              titleTv.setTypeface(Typeface.DEFAULT_BOLD);
              titleTv.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1f));

              Button tokBtn = new Button(this);
              tokBtn.setText("Token");
              tokBtn.setAllCaps(false);
              tokBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
              LinearLayout.LayoutParams bLp = new LinearLayout.LayoutParams(-2, dp(36));
              bLp.setMarginEnd(dp(6));
              tokBtn.setLayoutParams(bLp);
              tokBtn.setOnClickListener(v -> showTokenDialog());

              Button thmBtn = new Button(this);
              thmBtn.setText("Theme");
              thmBtn.setAllCaps(false);
              thmBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
              thmBtn.setLayoutParams(new LinearLayout.LayoutParams(-2, dp(36)));
              thmBtn.setOnClickListener(v -> { dark = !dark; applyTheme(); });

              topBar.addView(titleTv); topBar.addView(tokBtn); topBar.addView(thmBtn);
              root.addView(topBar);

              statusCard = new LinearLayout(this);
              statusCard.setOrientation(LinearLayout.HORIZONTAL);
              statusCard.setGravity(Gravity.CENTER_VERTICAL);
              statusCard.setPadding(dp(12), dp(8), dp(12), dp(8));
              LinearLayout.LayoutParams scLp = new LinearLayout.LayoutParams(-1, -2);
              scLp.setMargins(dp(12), dp(2), dp(12), dp(6));
              statusCard.setLayoutParams(scLp);

              statusTv = new TextView(this);
              statusTv.setText("Offline + Termux 5055 Ready");
              statusTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
              statusTv.setTypeface(Typeface.DEFAULT_BOLD);
              statusTv.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1f));

              tokenTv = new TextView(this);
              tokenTv.setText(tokLabel());
              tokenTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);

              statusCard.addView(statusTv); statusCard.addView(tokenTv);
              root.addView(statusCard);

              scroll = new ScrollView(this);
              scroll.setFillViewport(true);
              scroll.setLayoutParams(new LinearLayout.LayoutParams(-1, 0, 1f));
              chatList = new LinearLayout(this);
              chatList.setOrientation(LinearLayout.VERTICAL);
              chatList.setPadding(dp(12), dp(8), dp(12), dp(16));
              scroll.addView(chatList);
              root.addView(scroll);

              inputBar = new LinearLayout(this);
              inputBar.setOrientation(LinearLayout.HORIZONTAL);
              inputBar.setGravity(Gravity.CENTER_VERTICAL);
              inputBar.setPadding(dp(10), dp(8), dp(10), dp(10));
              LinearLayout.LayoutParams ibLp = new LinearLayout.LayoutParams(-1, -2);
              ibLp.setMargins(dp(10), dp(4), dp(10), dp(10));
              inputBar.setLayoutParams(ibLp);

              input = new EditText(this);
              input.setHint("Ask ALAMIN CLOUDS...");
              input.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
              input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE);
              input.setMaxLines(4);
              input.setBackgroundColor(Color.TRANSPARENT);
              input.setPadding(dp(8), dp(6), dp(8), dp(6));
              input.setLayoutParams(new LinearLayout.LayoutParams(0, -2, 1f));

              Button send = new Button(this);
              send.setText("Send");
              send.setAllCaps(false);
              send.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
              send.setLayoutParams(new LinearLayout.LayoutParams(-2, dp(40)));
              send.setOnClickListener(v -> onSend());

              inputBar.addView(input); inputBar.addView(send);
              root.addView(inputBar);

              setContentView(root);
            }

            private void applyTheme() {
              int bg = dark ? Color.parseColor("#131314") : Color.parseColor("#F8FAFC");
              int card = dark ? Color.parseColor("#1E1F20") : Color.parseColor("#F0F4F9");
              int txt = dark ? Color.parseColor("#E3E3E3") : Color.parseColor("#1F1F1F");
              int muted = dark ? Color.parseColor("#9AA0A6") : Color.parseColor("#5F6368");
              int brd = dark ? Color.parseColor("#33363A") : Color.parseColor("#DCE3EC");
              root.setBackgroundColor(bg); topBar.setBackgroundColor(bg); titleTv.setTextColor(txt);
              statusCard.setBackground(pill(card, 16, brd));
              statusTv.setTextColor(dark ? Color.parseColor("#8AB4F8") : Color.parseColor("#1A73E8"));
              tokenTv.setTextColor(muted);
              inputBar.setBackground(pill(card, 24, brd));
              input.setTextColor(txt); input.setHintTextColor(muted);
            }

            private String getTok() {
              return getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(K_TOK, "");
            }

            private String getEp() {
              return getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(K_EP, DEF_EP);
            }

            private String tokLabel() {
              String t = getTok().trim();
              if (t.isEmpty()) return "Token: None";
              return t.length() <= 6 ? "Token: ***" : "Token: " + t.substring(0, 3) + "..." + t.substring(t.length() - 3);
            }

            private void showTokenDialog() {
              LinearLayout box = new LinearLayout(this);
              box.setOrientation(LinearLayout.VERTICAL);
              box.setPadding(dp(18), dp(12), dp(18), dp(6));
              final EditText tBox = new EditText(this);
              tBox.setHint("Token লিখুন বা পরিবর্তন করুন");
              tBox.setText(getTok());
              tBox.setSingleLine(true);
              final EditText eBox = new EditText(this);
              eBox.setHint("Endpoint URL");
              eBox.setText(getEp());
              eBox.setSingleLine(true);
              box.addView(tBox); box.addView(eBox);

              new AlertDialog.Builder(this)
                .setTitle("Token & Endpoint Settings")
                .setView(box)
                .setPositiveButton("Save", (d, w) -> {
                  String ep = eBox.getText().toString().trim();
                  if (ep.isEmpty()) ep = DEF_EP;
                  getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                    .putString(K_TOK, tBox.getText().toString().trim())
                    .putString(K_EP, ep).apply();
                  tokenTv.setText(tokLabel());
                  addMsg("ALAMIN CLOUDS", "টোকেন আপডেট হয়েছে (" + tokLabel() + ")।", false);
                })
                .setNeutralButton("Clear", (d, w) -> {
                  getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().remove(K_TOK).apply();
                  tokenTv.setText(tokLabel());
                  addMsg("ALAMIN CLOUDS", "টোকেন ক্লিয়ার করা হয়েছে।", false);
                })
                .setNegativeButton("Cancel", null).show();
            }

            private void onSend() {
              String q = input.getText().toString().trim();
              if (q.isEmpty()) return;
              input.setText("");
              addMsg("You", q, true);
              statusTv.setText("Working...");
              final String tok = getTok(), ep = getEp();
              pool.execute(() -> {
                String ans = callServer(ep, tok, q);
                if (ans == null) ans = offlineReply(q, tok);
                final String out = ans;
                runOnUiThread(() -> {
                  addMsg("ALAMIN CLOUDS", out, false);
                  statusTv.setText("Offline + Termux 5055 Ready");
                });
              });
            }

            private String callServer(String ep, String tok, String q) {
              HttpURLConnection c = null;
              try {
                c = (HttpURLConnection) new URL(ep).openConnection();
                c.setConnectTimeout(1200); c.setReadTimeout(4500);
                c.setRequestMethod("POST"); c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                if (!tok.isEmpty()) { c.setRequestProperty("Authorization", "Bearer " + tok); c.setRequestProperty("X-Bot-Token", tok); }
                String body = "{\"message\":\"" + q.replace("\\", "\\\\").replace("\"", "\\\"").replace("\n", "\\n") + "\",\"token\":\"" + tok.replace("\"", "\\\"") + "\"}";
                try (OutputStream os = c.getOutputStream()) { os.write(body.getBytes(StandardCharsets.UTF_8)); }
                if (c.getResponseCode() >= 200 && c.getResponseCode() < 300) {
                  StringBuilder sb = new StringBuilder();
                  try (BufferedReader br = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                    String line; while ((line = br.readLine()) != null) sb.append(line);
                  }
                  return sb.toString().trim();
                }
                return null;
              } catch (Exception e) { return null; }
              finally { if (c != null) c.disconnect(); }
            }

            private String offlineReply(String q, String tok) {
              String low = q.toLowerCase();
              String tMsg = tok.isEmpty() ? "Token সেট করা নেই (ওপরের Token বাটনে দিন)" : "Token সক্রিয় (" + tokLabel() + ")";
              if (low.contains("termux") || low.contains("python") || low.contains("code") || low.contains("কোড")) {
                return "Offline Coding Assist:\n• termux-wake-lock\n• cd ~/my-ai-5055 && python3 app.py\n• " + tMsg;
              }
              return "Offline Ready:\n\"" + q + "\"\n\n• লোকাল মোড কাজ করছে।\n• Termux 5055 চালু থাকলে লাইভ রেসপন্স যুক্ত হবে।\n• " + tMsg;
            }

            private void addMsg(String who, String text, boolean user) {
              LinearLayout b = new LinearLayout(this);
              b.setOrientation(LinearLayout.VERTICAL);
              b.setPadding(dp(14), dp(10), dp(14), dp(10));
              LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
              lp.setMargins(user ? dp(48) : dp(4), dp(5), user ? dp(4) : dp(48), dp(5));
              lp.gravity = user ? Gravity.END : Gravity.START;
              b.setLayoutParams(lp);
              int bg = user ? Color.parseColor("#1A73E8") : (dark ? Color.parseColor("#1E1F20") : Color.parseColor("#FFFFFF"));
              int brd = user ? 0 : (dark ? Color.parseColor("#33363A") : Color.parseColor("#E2E8F0"));
              b.setBackground(pill(bg, 18, brd));

              TextView wTv = new TextView(this);
              wTv.setText(who); wTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11); wTv.setTypeface(Typeface.DEFAULT_BOLD);
              wTv.setTextColor(user ? Color.parseColor("#DBEAFE") : (dark ? Color.parseColor("#8AB4F8") : Color.parseColor("#1A73E8")));

              TextView mTv = new TextView(this);
              mTv.setText(text); mTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
              mTv.setTextColor(user ? Color.WHITE : (dark ? Color.parseColor("#E3E3E3") : Color.parseColor("#1F1F1F")));
              LinearLayout.LayoutParams mLp = new LinearLayout.LayoutParams(-2, -2);
              mLp.setTopMargin(dp(2)); mTv.setLayoutParams(mLp);

              b.addView(wTv); b.addView(mTv);
              chatList.addView(b);
              scroll.post(() -> scroll.fullScroll(View.FOCUS_DOWN));
            }

            @Override
            protected void onDestroy() { pool.shutdownNow(); super.onDestroy(); }
          }
          `;
            fs.writeFileSync(mainPath, javaSrc, "utf8");
          }
          EOF
          npm init -y
          npm install --no-audit --no-fund @capacitor/core @capacitor/cli @capacitor/android
          npx cap add android
          node .github/scripts/patch_android.js
          npx cap sync android

      - name: Build Debug APK Fast
        run: |
          cd android
          chmod +x gradlew
          ./gradlew assembleDebug --parallel

      - name: Upload APK Artifact
        uses: actions/upload-artifact@v4
        with:
          name: Clouds-Ai-APK
          path: android/app/build/outputs/apk/debug/app-debug.apk
