// Patches the generated Android project:
// 1. Adds CAMERA permission to AndroidManifest.xml
// 2. Adds a native SaveAs plugin (Android Storage Access Framework) so users can pick any save location & filename
const fs = require('fs');
const path = require('path');

const androidRoot = path.resolve(__dirname, '..', 'android', 'app', 'src', 'main');
const manifestPath = path.join(androidRoot, 'AndroidManifest.xml');
const pkgDir = path.join(androidRoot, 'java', 'tw', 'local', 'invoicescanner');

// 1. Patch AndroidManifest.xml
if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found at', manifestPath);
  process.exit(1);
}
let xml = fs.readFileSync(manifestPath, 'utf8');
const additions = [
  '    <uses-permission android:name="android.permission.CAMERA" />',
  '    <uses-feature android:name="android.hardware.camera" android:required="false" />',
];
const missing = additions.filter((line) => !xml.includes(line.trim()));
if (missing.length) {
  xml = xml.replace('</manifest>', missing.join('\n') + '\n</manifest>');
  fs.writeFileSync(manifestPath, xml, 'utf8');
  console.log('Patched AndroidManifest.xml with CAMERA permission.');
}

// 2. Write SaveAsPlugin.java
fs.mkdirSync(pkgDir, { recursive: true });
const pluginJava = `package tw.local.invoicescanner;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;

@CapacitorPlugin(name = "SaveAs")
public class SaveAsPlugin extends Plugin {
    private String pendingContent;

    @PluginMethod
    public void save(PluginCall call) {
        String fileName = call.getString("fileName", "invoices.csv");
        String mimeType = call.getString("mimeType", "text/csv");
        pendingContent = call.getString("content", "");

        Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType(mimeType);
        intent.putExtra(Intent.EXTRA_TITLE, fileName);
        startActivityForResult(call, intent, "onSaveResult");
    }

    @ActivityCallback
    private void onSaveResult(PluginCall call, ActivityResult result) {
        String content = pendingContent;
        pendingContent = null;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            call.reject("canceled");
            return;
        }
        Uri uri = result.getData().getData();
        try (OutputStream os = getContext().getContentResolver().openOutputStream(uri)) {
            if (os == null) {
                call.reject("cannot open output stream");
                return;
            }
            os.write(content.getBytes(StandardCharsets.UTF_8));
            os.flush();
            JSObject ret = new JSObject();
            ret.put("uri", uri.toString());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("write failed: " + e.getMessage());
        }
    }
}
`;
fs.writeFileSync(path.join(pkgDir, 'SaveAsPlugin.java'), pluginJava, 'utf8');
console.log('Created SaveAsPlugin.java');

// 3. Register SaveAsPlugin in MainActivity.java
const mainActivityPath = path.join(pkgDir, 'MainActivity.java');
const mainActivityJava = `package tw.local.invoicescanner;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SaveAsPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`;
fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8');
console.log('Updated MainActivity.java to register SaveAsPlugin.');
