# Android app (Capacitor)

The Android app is a thin, secure shell that opens your live SSC Ranker Pro website.
Every update you deploy to the website reaches the app at once, with no Play Store update.

## What you need
- Your website already live on HTTPS (see "Deploy to Hostinger" in the main README).
- [Android Studio](https://developer.android.com/studio) installed.
- Node.js 22.

## Steps
1. Open `capacitor.config.ts` and set `APP_URL` to your domain, for example `https://sscrankerpro.in`.
2. In this `mobile` folder run:
   ```
   npm install
   npm run add:android
   npm run sync
   npm run open
   ```
3. Android Studio opens. Press the green Run button to try it on a phone or emulator.
4. To publish: **Build > Generate Signed Bundle / APK > Android App Bundle**, then upload the `.aab` file in the Google Play Console.

## Block screenshots during tests (recommended)
Open `android/app/src/main/java/in/sscrankerpro/app/MainActivity.java` and replace it with:
```java
package in.sscrankerpro.app;

import android.os.Bundle;
import android.view.WindowManager;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
  }
}
```
This stops screenshots and screen recording of questions inside the app.
