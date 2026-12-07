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
  if (!xml.includes("android:usesCleartextTraffic")) {
    xml = xml.replace(
      "<application",
      '<application android:usesCleartextTraffic="true"'
    );
  }
  fs.writeFileSync(manifestPath, xml, "utf8");
}

const gradlePropPath = "android/gradle.properties";
if (fs.existsSync(gradlePropPath)) {
  let props = fs.readFileSync(gradlePropPath, "utf8");
  const fastProps = [
    "org.gradle.daemon=true",
    "org.gradle.parallel=true",
    "org.gradle.caching=true",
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
  let javaCode = fs.readFileSync(mainActivityPath, "utf8");
  if (!javaCode.includes("setMixedContentMode")) {
    javaCode = javaCode.replace(
      "import com.getcapacitor.BridgeActivity;",
      "import com.getcapacitor.BridgeActivity;\nimport android.os.Bundle;\nimport android.webkit.WebSettings;"
    );
    javaCode = javaCode.replace(
      /public class MainActivity extends BridgeActivity\s*\{[\s\S]*?\n\}/,
      `public class MainActivity extends BridgeActivity {
  @Override
  public void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    if (this.bridge != null && this.bridge.getWebView() != null) {
      WebSettings s = this.bridge.getWebView().getSettings();
      s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
      s.setDomStorageEnabled(true);
      s.setDatabaseEnabled(true);
      s.setCacheMode(WebSettings.LOAD_DEFAULT);
      s.setBuiltInZoomControls(false);
      s.setDisplayZoomControls(false);
      s.setSupportZoom(false);
    }
  }
}`
    );
    fs.writeFileSync(mainActivityPath, javaCode, "utf8");
  }
}
