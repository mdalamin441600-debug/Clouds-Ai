const fs = require("fs");
const path = require("path");

const manifestPath = "android/app/src/main/AndroidManifest.xml";
if (fs.existsSync(manifestPath)) {
  let xml = fs.readFileSync(manifestPath, "utf8");
  if (!xml.includes("android.permission.INTERNET")) {
    xml = xml.replace(
      "<application",
      '<uses-permission android:name="android.permission.INTERNET" />\n    <application'
    );
  }
  if (!xml.includes("android.permission.ACCESS_NETWORK_STATE")) {
    xml = xml.replace(
      "<application",
      '<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />\n    <application'
    );
  }
  if (!xml.includes("android:usesCleartextTraffic")) {
    xml = xml.replace(
      "<application",
      '<application android:usesCleartextTraffic="true" android:hardwareAccelerated="true"'
    );
  }
  xml = xml.replace(
    /android:screenOrientation="[^"]*"/g,
    'android:screenOrientation="unspecified"'
  );
  fs.writeFileSync(manifestPath, xml, "utf8");
}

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

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);

    Window window = getWindow();
    if (window != null) {
      window.addFlags(android.view.WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
      window.setStatusBarColor(Color.parseColor("#0B0F17"));
      window.setNavigationBarColor(Color.parseColor("#0B0F17"));
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
        window.setNavigationBarContrastEnforced(false);
      }
      View decorView = window.getDecorView();
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
        int flags = decorView.getSystemUiVisibility();
        flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
        decorView.setSystemUiVisibility(flags);
      }
    }

    if (this.bridge != null && this.bridge.getWebView() != null) {
      WebView webView = this.bridge.getWebView();
      webView.setBackgroundColor(Color.parseColor("#0B0F17"));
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
}
`;
  fs.writeFileSync(mainActivityPath, javaCode, "utf8");
}
`;
